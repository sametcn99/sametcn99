/** biome-ignore-all lint/correctness/noUnusedVariables: . */
/** Normalized feed item shape used to render blog posts. */
type FeedItem = {
	id: string;
	url: string;
	title: string;
	summary: string;
	date_published?: string;
	date_modified?: string;
};

/** Aggregated counts surfaced to the README template. */
type UserStats = {
	totalStars: number;
	commitsLast7Days: number | string;
	totalRepos: number;
	activeRepos: number;
	forkedRepos: number;
	archivedRepos: number;
	totalGists: number;
	accountAge: string;
	topLanguages: string;
};

/** Repository payload returned by Octokit listForUser. */
type Repository =
	import("@octokit/rest").RestEndpointMethodTypes["repos"]["listForUser"]["response"]["data"][number] & {
		parent?: { full_name: string } | null;
	};

/** Release payload returned when listing releases for a repo. */
type GitHubRelease =
	import("@octokit/rest").RestEndpointMethodTypes["repos"]["listReleases"]["response"]["data"][number];

/** Normalised release shape used in the template. */
type Release = {
	repo_name: string;
	repo_html_url: string;
	tag_name: string;
	release_name: string;
	html_url: string;
	published_at: string | null;
	is_prerelease: boolean;
};

/** An incoming star or fork of one of the profile owner's repositories. */
type StarOrFork = {
	action: "starred" | "forked";
	login: string;
	userUrl: string;
	repoName: string;
	repoUrl: string;
	date: string | null;
};

/** Activity payload returned when listing public events for a user. */
type GitHubEvent =
	import("@octokit/rest").RestEndpointMethodTypes["activity"]["listPublicEventsForUser"]["response"]["data"][number];

/** User profile payload returned by Octokit getByUsername. */
type UserProfile =
	import("@octokit/rest").RestEndpointMethodTypes["users"]["getByUsername"]["response"]["data"];

/** Workflow run payload returned when listing workflow runs. */
type WorkflowRun =
	import("@octokit/rest").RestEndpointMethodTypes["actions"]["listWorkflowRuns"]["response"]["data"]["workflow_runs"][number];

/** Issue payload returned when listing repository issues. */
type RepoIssue =
	import("@octokit/rest").RestEndpointMethodTypes["issues"]["listForRepo"]["response"]["data"][number];

/** Pull request payload returned when listing pull requests for a repo. */
type RepoPullRequest =
	import("@octokit/rest").RestEndpointMethodTypes["pulls"]["list"]["response"]["data"][number];

type DiscussionComment = {
	createdAt: string;
	url: string;
};

/** Public discussion and its visible comments, including threaded replies. */
type RepoDiscussion = {
	title: string;
	url: string;
	createdAt: string;
	repoName: string;
	repoUrl: string;
	category: string;
	status: "Answered" | "Closed" | "Unanswered" | "Open";
	commentCount: number;
	lastComment: DiscussionComment | null;
};

/** A public issue, pull request or discussion in another owner's repository. */
type Contribution = {
	kind: "Issue" | "PullRequest" | "Discussion";
	title: string;
	url: string;
	repoName: string;
	repoUrl: string;
	status: "Open" | "Closed" | "Merged" | "Answered";
	authored: boolean;
	action?: { label: "Commented" | "Reviewed"; url: string; date: string };
	date: string;
};

/** Contract implemented by each GitHub/feed fetcher in this repo. */
interface IDataFetcher<T> {
	fetch(): Promise<T>;
}
