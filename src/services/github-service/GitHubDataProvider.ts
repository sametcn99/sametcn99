import { Octokit } from "@octokit/rest";
import { ContributionFetcher } from "./ContributionFetcher";
import { DiscussionFetcher } from "./DiscussionFetcher";
import { EventFetcher } from "./EventFetcher";
import { ForkFetcher } from "./ForkFetcher";
import { GitHubService } from "./GitHubService";
import { OpenIssueFetcher } from "./OpenIssueFetcher";
import { ProfileFetcher } from "./ProfileFetcher";
import { PullRequestFetcher } from "./PullRequestFetcher";
import { ReleaseFetcher } from "./ReleaseFetcher";
import { RepositoryFetcher } from "./RepositoryFetcher";
import { StargazerFetcher } from "./StargazerFetcher";
import { UserStatsFetcher } from "./UserStatsFetcher";
import { WorkflowFetcher } from "./WorkflowFetcher";

/** Aggregates fetchers to expose high-level GitHub data retrieval operations. */
export class GitHubDataProvider {
	private readonly octokit: Octokit;
	private readonly service: GitHubService;
	private readonly discussionsClient?: Octokit;

	/**
	 * Initializes the shared Octokit client and GitHub service helpers.
	 */
	constructor(username: string, token?: string, discussionsToken = token) {
		this.service = new GitHubService(username, token);
		this.octokit = new Octokit({ auth: token });
		if (discussionsToken) {
			this.discussionsClient =
				discussionsToken === token
					? this.octokit
					: new Octokit({ auth: discussionsToken });
		}
	}

	/** Returns the owner's repositories sorted by stargazers+activity. */
	async fetchRepositories(): Promise<Repository[]> {
		const fetcher = new RepositoryFetcher(this.service, this.octokit);
		return fetcher.fetch();
	}

	/** Pulls the user's recent public GitHub events (paginated). */
	async fetchEvents(): Promise<GitHubEvent[]> {
		const fetcher = new EventFetcher(this.service, this.octokit);
		return fetcher.fetch();
	}

	/** Returns open issues from the user's public repositories. */
	async fetchOpenIssues(
		reposData: Promise<Repository[]>,
	): Promise<RepoIssue[]> {
		const fetcher = new OpenIssueFetcher(this.service, this.octokit, reposData);
		return fetcher.fetch();
	}

	/** Returns all pull requests from the user's repositories. */
	async fetchPullRequests(
		reposData: Promise<Repository[]>,
	): Promise<RepoPullRequest[]> {
		const fetcher = new PullRequestFetcher(this.octokit, reposData);
		return fetcher.fetch();
	}

	/** Returns discussions from owned public repositories with Discussions enabled. */
	async fetchDiscussions(
		reposData: Promise<Repository[]>,
	): Promise<RepoDiscussion[]> {
		if (!this.discussionsClient) {
			console.warn(
				"Skipping discussions because the GitHub GraphQL API requires a token.",
			);
			return [];
		}
		return new DiscussionFetcher(this.discussionsClient, reposData).fetch();
	}

	/** Collects contributions to other owners' public repositories. */
	async fetchContributions(): Promise<Contribution[]> {
		if (!this.discussionsClient) return [];
		return new ContributionFetcher(
			this.discussionsClient,
			this.service.getUsername(),
		).fetch();
	}

	/** Retrieves the user profile, returning null when the request fails. */
	async fetchProfile(): Promise<UserProfile | null> {
		const fetcher = new ProfileFetcher(this.service, this.octokit);
		return fetcher.fetch();
	}

	/** Fetches the most recent workflow run for the repo matching the username. */
	async fetchWorkflow(): Promise<WorkflowRun | null> {
		const fetcher = new WorkflowFetcher(this.service, this.octokit);
		return fetcher.fetch();
	}

	/** Returns incoming stars and forks for the same set of public repositories. */
	async fetchStarsAndForks(
		reposData: Promise<Repository[]>,
	): Promise<StarOrFork[]> {
		const [stars, forks] = await Promise.all([
			new StargazerFetcher(this.octokit, reposData).fetch(),
			new ForkFetcher(this.octokit, reposData).fetch(),
		]);
		return [...stars, ...forks];
	}

	/** Fetches releases across owned repos, sorted by most recent. */
	async fetchReleases(reposData: Promise<Repository[]>): Promise<Release[]> {
		const fetcher = new ReleaseFetcher(this.octokit, reposData);
		return fetcher.fetch();
	}

	/**
	 * Builds aggregated stats using repository/user profile promises plus
	 * independent Octokit queries.
	 */
	async fetchUserStats(
		reposData: Promise<Repository[]>,
		userProfile: Promise<UserProfile | null>,
	): Promise<UserStats> {
		const fetcher = new UserStatsFetcher(
			this.service,
			this.octokit,
			reposData,
			userProfile,
		);
		return fetcher.fetch();
	}
}
