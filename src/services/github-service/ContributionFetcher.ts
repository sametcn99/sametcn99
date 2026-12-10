import type { Octokit } from "@octokit/rest";

type Thread = {
	title: string;
	url: string;
	createdAt: string;
	author: { login: string } | null;
	repository: {
		nameWithOwner: string;
		url: string;
		visibility: string;
		owner: { login: string };
	};
} & (
	| { __typename: "Issue" | "PullRequest"; state: "OPEN" | "CLOSED" | "MERGED" }
	| { __typename: "Discussion"; closed: boolean; isAnswered: boolean | null }
);

type Comment = { url: string; createdAt: string; isMinimized: boolean };
type Connection<T> = { nodes: (T | null)[] };
type UserActivity = {
	issues: Connection<Thread>;
	pullRequests: Connection<Thread>;
	repositoryDiscussions: Connection<Thread>;
	issueComments: Connection<
		Comment & { issue: Thread | null; pullRequest: Thread | null }
	>;
	repositoryDiscussionComments: Connection<
		Comment & { deletedAt: string | null; discussion: Thread | null }
	>;
	contributionsCollection: {
		pullRequestReviewContributions: Connection<{
			occurredAt: string;
			pullRequest: Thread | null;
			pullRequestReview: { url: string } | null;
		}>;
	};
};

const fields = `
	__typename title url createdAt author { login }
	repository { nameWithOwner url visibility owner { login } }
`;
const newest = "first: 100, orderBy: {field: CREATED_AT, direction: DESC}";
const query = `
	query ProfileContributions($login: String!) {
		user(login: $login) {
			issues(${newest}) { nodes { ...issue } }
			pullRequests(${newest}) { nodes { ...pr } }
			repositoryDiscussions(${newest}) { nodes { ...discussion } }
			issueComments(first: 100, orderBy: {field: UPDATED_AT, direction: DESC}) {
				nodes {
					url createdAt isMinimized
					issue { ...issue }
					pullRequest { ...pr }
				}
			}
			repositoryDiscussionComments(last: 100) {
				nodes { url createdAt isMinimized deletedAt discussion { ...discussion } }
			}
			contributionsCollection {
				pullRequestReviewContributions(first: 100) {
					nodes { occurredAt pullRequest { ...pr } pullRequestReview { url } }
				}
			}
		}
	}
	fragment issue on Issue { ${fields} state }
	fragment pr on PullRequest { ${fields} state }
	fragment discussion on Discussion { ${fields} closed isAnswered }
`;

function threadStatus(thread: Thread): Contribution["status"] {
	if (thread.__typename === "Discussion") {
		if (thread.isAnswered) return "Answered";
		return thread.closed ? "Closed" : "Open";
	}
	if (thread.state === "MERGED") return "Merged";
	return thread.state === "CLOSED" ? "Closed" : "Open";
}

/** Fetch the user's own actions, excluding mentions and other people's updates. */
export class ContributionFetcher implements IDataFetcher<Contribution[]> {
	constructor(
		private readonly octokit: Octokit,
		private readonly username: string,
	) {}

	async fetch(): Promise<Contribution[]> {
		const { user } = await this.octokit.graphql<{ user: UserActivity | null }>(
			query,
			{ login: this.username },
		);
		if (!user) return [];

		const contributions: Contribution[] = [];
		const login = this.username.toLowerCase();
		const add = (thread: Thread | null, action?: Contribution["action"]) => {
			if (!thread) return;
			const repo = thread.repository;
			if (
				repo.visibility !== "PUBLIC" ||
				repo.owner.login.toLowerCase() === login
			)
				return;

			contributions.push({
				kind: thread.__typename,
				title: thread.title,
				url: thread.url,
				repoName: repo.nameWithOwner,
				repoUrl: repo.url,
				status: threadStatus(thread),
				authored: !action || thread.author?.login.toLowerCase() === login,
				action,
				date: action?.date ?? thread.createdAt,
			});
		};

		for (const group of [
			user.issues,
			user.pullRequests,
			user.repositoryDiscussions,
		]) {
			for (const thread of group.nodes) add(thread);
		}
		for (const comment of user.issueComments.nodes) {
			if (!comment || comment.isMinimized) continue;
			// GitHub also exposes a pull request as an issue on its comments.
			add(comment.pullRequest ?? comment.issue, {
				label: "Commented",
				url: comment.url,
				date: comment.createdAt,
			});
		}
		for (const comment of user.repositoryDiscussionComments.nodes) {
			if (!comment || comment.isMinimized || comment.deletedAt) continue;
			add(comment.discussion, {
				label: "Commented",
				url: comment.url,
				date: comment.createdAt,
			});
		}
		for (const review of user.contributionsCollection
			.pullRequestReviewContributions.nodes) {
			if (!review?.pullRequestReview) continue;
			add(review.pullRequest, {
				label: "Reviewed",
				url: review.pullRequestReview.url,
				date: review.occurredAt,
			});
		}
		return contributions;
	}
}
