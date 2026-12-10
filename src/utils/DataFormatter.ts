import { formatDateLong } from "./MarkdownUtils";

/** Shape used by the template when rendering blog post summaries. */
export interface FormattedPost {
	title: string;
	url: string;
	summary: string;
	publishedDate: string;
	updatedDate: string;
}

/** Shape used by the template when rendering repository information. */
export interface FormattedRepo {
	name: string;
	forkLabel: string;
	html_url: string;
	stargazers_count?: number;
	language?: string | null;
	description: string;
	dateStr: string;
	updatedAt: string;
	homepage?: string | null;
}

/** Shape used by the template when rendering releases. */
export interface FormattedRelease {
	repoName: string;
	repoUrl: string;
	tagName: string;
	name: string;
	html_url: string;
	publishedAt: string;
	isPrerelease: boolean;
}

/** Shape used by the template when rendering issues. */
export interface FormattedIssue {
	title: string;
	html_url: string;
	repositoryName: string;
	repositoryUrl: string;
	dateStr: string;
}

/** Shape used by the template when rendering pull requests. */
export interface FormattedPullRequest {
	title: string;
	html_url: string;
	repositoryName: string;
	repositoryUrl: string;
	dateStr: string;
	status: "merged" | "closed" | "waiting";
}

interface ActivityRow {
	action: string;
	detail?: string;
	repoJoin?: " " | " to ";
	repoName: string;
	repoUrl: string;
	date: string;
}

// biome-ignore lint/complexity/noStaticOnlyClass: utility class
export class DataFormatter {
	/** Keep the repository and timestamp separate from the event's linked description. */
	static formatActivity(event: GitHubEvent): ActivityRow | null {
		const repoName = event.repo.name;
		const repoUrl = `https://github.com/${repoName}`;
		const date = formatDateLong(event.created_at);
		const base = { repoName, repoUrl, date };
		let action: string;

		switch (event.type) {
			case "CreateEvent":
				if (
					event.payload &&
					"ref_type" in event.payload &&
					event.payload.ref_type === "repository"
				) {
					return { ...base, action: "Created repository", repoJoin: " " };
				}
				action = DataFormatter.formatCreateEvent(event);
				break;
			case "DeleteEvent":
				action = DataFormatter.formatDeleteEvent(event);
				break;
			case "PushEvent": {
				const push = DataFormatter.formatPushEvent(event, repoUrl);
				return push ? { ...base, ...push } : null;
			}
			case "IssuesEvent":
				action = DataFormatter.formatIssuesEvent(event);
				break;
			case "IssueCommentEvent":
				action = DataFormatter.formatIssueCommentEvent(event);
				break;
			case "PullRequestEvent":
				action = DataFormatter.formatPullRequestEvent(event, repoUrl);
				break;
			case "PullRequestReviewEvent":
				action = DataFormatter.formatPRReviewEvent(event, repoUrl);
				break;
			case "PullRequestReviewCommentEvent":
				action = DataFormatter.formatPRReviewCommentEvent(event, repoUrl);
				break;
			case "WatchEvent":
				return { ...base, action: "Starred", repoJoin: " " };
			case "ForkEvent": {
				const detail = DataFormatter.formatForkEvent(event);
				return detail
					? { ...base, action: "Forked", repoJoin: " ", detail }
					: null;
			}
			case "ReleaseEvent":
				action = DataFormatter.formatReleaseEvent(event);
				break;
			case "MemberEvent":
				action = DataFormatter.formatMemberEvent(event);
				return action ? { ...base, action, repoJoin: " to " } : null;
			default:
				action = (event.type ?? "").replace("Event", "");
		}
		return action ? { ...base, action } : null;
	}

	/** Retain the sentence format for events inside the expandable lists. */
	private static activityListItem(row: ActivityRow): string {
		const { action, detail, repoName, repoUrl, date } = row;
		const link = `[${repoName}](${repoUrl})`;
		const description = `${action}${row.repoJoin ?? " in "}${link}${detail ?? ""}`;
		return `**${description}**${date ? ` *(${date})*` : ""}`;
	}

	/** Categorizes public events for the README. */
	static prepareActivityData(events: GitHubEvent[], releases: Release[] = []) {
		const groups = {
			pushes: [] as ActivityRow[],
			pullRequests: [] as ActivityRow[],
			comments: [] as ActivityRow[],
			releases: [] as ActivityRow[],
			stars: [] as ActivityRow[],
			others: [] as ActivityRow[],
		};

		for (const event of events) {
			const formatted = DataFormatter.formatActivity(event);
			if (!formatted) continue;

			switch (event.type) {
				case "PushEvent":
					groups.pushes.push(formatted);
					break;
				case "PullRequestEvent":
				case "PullRequestReviewEvent":
					if (!DataFormatter.isDependabotPullRequestEvent(event)) {
						groups.pullRequests.push(formatted);
					}
					break;
				case "IssueCommentEvent":
				case "PullRequestReviewCommentEvent":
					if (!DataFormatter.isDependabotPullRequestEvent(event)) {
						groups.comments.push(formatted);
					}
					break;
				case "ReleaseEvent":
					if (releases.length === 0) {
						groups.releases.push(formatted);
					}
					break;
				case "WatchEvent":
					groups.stars.push(formatted);
					break;
				default:
					groups.others.push(formatted);
					break;
			}
		}

		for (const release of releases) {
			groups.releases.push({
				action: `Published release [${release.tag_name}](${release.html_url})`,
				repoName: release.repo_name,
				repoUrl: release.repo_html_url,
				date: formatDateLong(release.published_at),
			});
		}

		const splitGroup = (items: ActivityRow[], limit: number) => ({
			visible: items.slice(0, limit).map(({ action, detail, ...row }) => ({
				...row,
				description: action + (detail ?? ""),
			})),
			hidden: items.slice(limit).map(DataFormatter.activityListItem),
			length: items.length,
		});

		return {
			pushes: splitGroup(groups.pushes, 5),
			pullRequests: splitGroup(groups.pullRequests, 5),
			comments: splitGroup(groups.comments, 5),
			releases: splitGroup(groups.releases, 5),
			stars: splitGroup(groups.stars, 5),
			others: splitGroup(groups.others, 5),
		};
	}

	/** Excludes activity related to pull requests opened by Dependabot. */
	private static isDependabotPullRequestEvent(event: GitHubEvent): boolean {
		if (!event.payload) {
			return false;
		}

		let opener: string | null | undefined;
		if ("pull_request" in event.payload) {
			const pullRequest = (
				event.payload as {
					pull_request?: { user?: { login?: string | null } | null };
				}
			).pull_request;
			opener = pullRequest?.user?.login;
		} else if (event.type === "IssueCommentEvent" && "issue" in event.payload) {
			const issue = (
				event.payload as {
					issue?: {
						pull_request?: unknown;
						user?: { login?: string | null } | null;
					};
				}
			).issue;
			if (!issue?.pull_request) {
				return false;
			}
			opener = issue.user?.login;
		}

		opener = opener?.toLowerCase();
		return opener === "dependabot[bot]" || opener === "dependabot";
	}

	/** Converts a repository issue into the data needed by the template. */
	static formatIssue(issue: RepoIssue): FormattedIssue {
		const issueUrl = issue.html_url;
		const repositoryUrl = issueUrl.replace(/\/issues\/\d+$/, "");
		const repositoryName = repositoryUrl
			.replace("https://github.com/", "")
			.trim();
		const updated = issue.updated_at ? formatDateLong(issue.updated_at) : "";

		return {
			title: issue.title,
			html_url: issueUrl,
			repositoryName,
			repositoryUrl,
			dateStr: updated ? `Updated ${updated}` : "",
		};
	}

	/** Organizes all open issues into a single list for the template. */
	static prepareIssuesData(issues: RepoIssue[]): {
		visible: FormattedIssue[];
		hidden: FormattedIssue[];
		length: number;
		hasAny: boolean;
	} {
		const formatted = issues.map((i) => DataFormatter.formatIssue(i));

		return {
			visible: formatted.slice(0, 5),
			hidden: formatted.slice(5),
			length: formatted.length,
			hasAny: issues.length > 0,
		};
	}

	/** Converts a pull request into the data needed by the template. */
	static formatPullRequest(pullRequest: RepoPullRequest): FormattedPullRequest {
		const pullRequestUrl = pullRequest.html_url;
		const repositoryUrl = pullRequestUrl.replace(/\/pull\/\d+$/, "");
		const repositoryName = repositoryUrl
			.replace("https://github.com/", "")
			.trim();
		const updated = pullRequest.updated_at
			? formatDateLong(pullRequest.updated_at)
			: "";

		return {
			title: pullRequest.title,
			html_url: pullRequestUrl,
			repositoryName,
			repositoryUrl,
			dateStr: updated ? `Updated ${updated}` : "",
			status: pullRequest.merged_at
				? "merged"
				: pullRequest.state === "open"
					? "waiting"
					: "closed",
		};
	}

	/** Organizes all pull requests into a single list for the template. */
	static preparePullRequestsData(pullRequests: RepoPullRequest[]): {
		visible: FormattedPullRequest[];
		hidden: FormattedPullRequest[];
		length: number;
		hasAny: boolean;
	} {
		const formatted = pullRequests.map((pullRequest) =>
			DataFormatter.formatPullRequest(pullRequest),
		);

		return {
			visible: formatted.slice(0, 5),
			hidden: formatted.slice(5),
			length: formatted.length,
			hasAny: pullRequests.length > 0,
		};
	}

	/** Sorts by the last comment, then lists threads awaiting a first comment by creation date. */
	static prepareDiscussionsData(discussions: RepoDiscussion[]) {
		const activityDate = (discussion: RepoDiscussion) =>
			discussion.lastComment?.createdAt ?? discussion.createdAt;
		const formatted = discussions
			.toSorted(
				(a, b) =>
					Number(Boolean(b.lastComment)) - Number(Boolean(a.lastComment)) ||
					activityDate(b).localeCompare(activityDate(a)) ||
					a.url.localeCompare(b.url),
			)
			.map((discussion) => ({
				...discussion,
				lastCommentDate: formatDateLong(discussion.lastComment?.createdAt),
				startedDate: formatDateLong(discussion.createdAt),
			}));

		return {
			visible: formatted.slice(0, 5),
			hidden: formatted.slice(5),
			length: formatted.length,
		};
	}

	/** Show each thread once, ordered by the profile owner's latest action. */
	static prepareContributionsData(contributions: Contribution[]) {
		const latest = new Map<string, Contribution>();
		for (const item of contributions) {
			const previous = latest.get(item.url);
			if (!previous || previous.date < item.date) latest.set(item.url, item);
		}
		const groups = [
			{ kind: "Issue", heading: "Issues", label: "Issue" },
			{ kind: "PullRequest", heading: "Pull Requests", label: "Pull Request" },
			{ kind: "Discussion", heading: "Discussions", label: "Discussion" },
		];
		const sorted = [...latest.values()].sort(
			(a, b) => b.date.localeCompare(a.date) || a.url.localeCompare(b.url),
		);
		return groups
			.map(({ kind, heading, label }) => {
				const rows = sorted
					.filter((item) => item.kind === kind)
					.map((item) => ({
						...item,
						opened: item.authored
							? kind === "Discussion"
								? "Started"
								: "Opened"
							: "",
						dateStr: formatDateLong(item.date).replaceAll(" ", "\u00a0"),
					}));
				return {
					heading,
					label,
					plural: heading.toLowerCase(),
					visible: rows.slice(0, 5),
					hidden: rows.slice(5),
				};
			})
			.filter((group) => group.visible.length);
	}

	/** Shares a single newest-first limit across stars and forks. */
	static prepareStarsAndForksData(entries: StarOrFork[]) {
		const recent = entries
			.toSorted((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
			.slice(0, 20)
			.map((entry) => ({ ...entry, date: formatDateLong(entry.date) }));

		return {
			visible: recent.slice(0, 5),
			hidden: recent.slice(5),
			length: recent.length,
		};
	}

	/**
	 * Splits releases into visible (latest 5) and remaining hidden for the template.
	 */
	static prepareReleasesData(releases: Release[]): {
		visible: FormattedRelease[];
		hidden: FormattedRelease[];
		length: number;
	} {
		const format = (entry: Release): FormattedRelease => ({
			repoName: entry.repo_name,
			repoUrl: entry.repo_html_url,
			tagName: entry.tag_name,
			name: entry.release_name,
			html_url: entry.html_url,
			publishedAt: entry.published_at ? formatDateLong(entry.published_at) : "",
			isPrerelease: entry.is_prerelease,
		});

		const formatted = releases.map(format);
		return {
			visible: formatted.slice(0, 5),
			hidden: formatted.slice(5),
			length: formatted.length,
		};
	}

	/** Converts a GitHub repository into the data needed by the template. */
	static formatRepo(repo: Repository): FormattedRepo {
		const created = repo.created_at ? formatDateLong(repo.created_at) : "";
		const updated = repo.pushed_at ? formatDateLong(repo.pushed_at) : "";

		let dateStr = "";
		if (created && updated) {
			dateStr = `Created: ${created} • Updated: ${updated}`;
		} else if (updated) {
			dateStr = `Updated: ${updated}`;
		}

		return {
			name: repo.name,
			forkLabel: repo.parent?.full_name ?? repo.full_name,
			html_url: repo.html_url,
			stargazers_count: repo.stargazers_count,
			language: repo.language,
			description: repo.description || "No description provided.",
			dateStr,
			updatedAt: updated,
			homepage: repo.homepage,
		};
	}

	/**
	 * Organizes repositories into recently updated and categorized groups
	 * (active, forked, archived) with pagination info for the template.
	 */
	static prepareRepoData(
		repos: Repository[],
		highlightNames: readonly string[] = [],
	): {
		highlights: FormattedRepo[];
		recentlyUpdated: FormattedRepo[];
		active: {
			visible: FormattedRepo[];
			hidden: FormattedRepo[];
			length: number;
		};
		forked: {
			visible: FormattedRepo[];
			hidden: FormattedRepo[];
			length: number;
		};
		archived: {
			visible: FormattedRepo[];
			hidden: FormattedRepo[];
			length: number;
		};
	} {
		// Exclude the personal repo `sametcn99` from lists
		const filteredRepos = repos.filter((r) => r.name !== "sametcn99");
		const repoByName = new Map(
			filteredRepos.map((repo) => [repo.name.toLowerCase(), repo]),
		);
		const highlights = highlightNames
			.map((name) => repoByName.get(name.toLowerCase()))
			.filter((repo): repo is Repository => Boolean(repo))
			.map((repo) => DataFormatter.formatRepo(repo));

		const recentlyUpdatedRaw = filteredRepos
			.filter((r) => !r.fork)
			.sort((a, b) => {
				const dateA = new Date(a.pushed_at || 0).getTime();
				const dateB = new Date(b.pushed_at || 0).getTime();
				return dateB - dateA;
			})
			.slice(0, 3);
		const sortedByStars = [...filteredRepos].sort(
			(a, b) => (b.stargazers_count || 0) - (a.stargazers_count || 0),
		);

		const activeRaw = sortedByStars.filter((r) => !r.fork && !r.archived);
		const forkedRaw = filteredRepos
			.filter((r) => r.fork && !r.archived)
			.sort((a, b) => {
				const dateA = new Date(a.pushed_at || 0).getTime();
				const dateB = new Date(b.pushed_at || 0).getTime();
				return dateB - dateA;
			});
		const archivedRaw = sortedByStars.filter((r) => r.archived);

		const splitGroup = (groupRepos: Repository[], limit: number) => {
			const visible = groupRepos
				.slice(0, limit)
				.map((r) => DataFormatter.formatRepo(r));
			const hidden = groupRepos
				.slice(limit)
				.map((r) => DataFormatter.formatRepo(r));
			return {
				visible,
				hidden,
				length: groupRepos.length,
			};
		};

		return {
			highlights,
			recentlyUpdated: recentlyUpdatedRaw.map((r) =>
				DataFormatter.formatRepo(r),
			),
			active: splitGroup(activeRaw, 5),
			forked: splitGroup(forkedRaw, 3),
			archived: splitGroup(archivedRaw, 3),
		};
	}

	/**
	 * Splits feed items into recent and older posts while formatting dates.
	 */
	static preparePostsData(posts: FeedItem[]): {
		recent: FormattedPost[];
		older: FormattedPost[];
	} {
		const getSortTime = (item: FeedItem): number => {
			const publishedAt = item.date_published
				? new Date(item.date_published).getTime()
				: 0;
			const updatedAt = item.date_modified
				? new Date(item.date_modified).getTime()
				: 0;

			return Math.max(publishedAt, updatedAt);
		};

		// Ensure posts are ordered newest -> oldest based on publish/update time.
		const sorted = posts.slice().sort((a, b) => {
			const ta = getSortTime(a);
			const tb = getSortTime(b);
			return tb - ta;
		});

		const format = (item: FeedItem): FormattedPost => {
			const publishedDate = item.date_published
				? formatDateLong(item.date_published)
				: "";
			const updatedDate = item.date_modified
				? formatDateLong(item.date_modified)
				: "";

			return {
				title: item.title,
				url: item.url,
				summary: item.summary,
				publishedDate,
				updatedDate,
			};
		};

		const recent = sorted.slice(0, 5).map(format);
		const older = sorted.slice(5).map(format);

		return { recent, older };
	}

	/**
	 * Describes new branches and tags.
	 */
	private static formatCreateEvent(event: GitHubEvent): string {
		if (event.payload && "ref_type" in event.payload) {
			const refType = (event.payload as { ref_type?: string }).ref_type;
			const ref = (event.payload as { ref?: string }).ref;
			if (refType === "branch") {
				return `Created branch \`${ref}\``;
			}
			if (refType === "tag") {
				return `Created tag \`${ref}\``;
			}
		}
		return "";
	}

	/** Describes deleted refs in repositories. */
	private static formatDeleteEvent(event: GitHubEvent): string {
		if (event.payload && "ref_type" in event.payload) {
			const refType = (event.payload as { ref_type?: string }).ref_type;
			const ref = (event.payload as { ref?: string }).ref;
			return `Deleted ${refType} \`${ref}\``;
		}
		return "";
	}

	/** Describes commits pushed to a repository branch. */
	private static formatPushEvent(
		event: GitHubEvent,
		repoUrl: string,
	): Pick<ActivityRow, "action" | "detail"> | null {
		if (event.payload) {
			const payload = event.payload as {
				size?: number;
				distinct_size?: number;
				ref?: string;
				head?: string;
				before?: string;
				commits?: { sha?: string; message?: string; url?: string }[];
			};
			if (!payload.ref && !payload.head && !payload.commits?.length) {
				return null;
			}

			const branch = payload.ref
				? payload.ref.replace(/^refs\/(heads|tags)\//, "")
				: "unknown ref";
			const commits = payload.commits ?? [];
			const commitCount =
				payload.size ?? payload.distinct_size ?? commits.length;
			const commitWord = commitCount === 1 ? "commit" : "commits";
			const pushAction =
				commitCount > 0 ? `Pushed ${commitCount} ${commitWord}` : "Pushed";
			const commitLinks = commits.slice(0, 3).map((commit) => {
				const message = DataFormatter.formatCommitMessage(commit.message);
				const commitUrl = commit.sha
					? `${repoUrl}/commit/${commit.sha}`
					: commit.url
						? commit.url
								.replace("api.github.com/repos", "github.com")
								.replace("/commits/", "/commit/")
						: "";

				return commitUrl ? `[${message}](${commitUrl})` : message;
			});
			const hiddenCommitCount = Math.max(commitCount - commitLinks.length, 0);
			let commitSummary = "";
			if (commitLinks.length) {
				commitSummary = `: ${commitLinks.join(", ")}${hiddenCommitCount > 0 ? ` and ${hiddenCommitCount} more` : ""}`;
			} else if (payload.head) {
				const shortHead = payload.head.slice(0, 7);
				const hasCompareRange =
					payload.before && !DataFormatter.isZeroSha(payload.before);
				commitSummary = hasCompareRange
					? `: [${payload.before?.slice(0, 7)}...${shortHead}](${repoUrl}/compare/${payload.before}...${payload.head})`
					: `: [${shortHead}](${repoUrl}/commit/${payload.head})`;
			}

			return {
				action: `${pushAction} to \`${branch}\``,
				detail: commitSummary,
			};
		}
		return null;
	}

	/** Identifies the all-zero SHA GitHub uses when a ref has no previous commit. */
	private static isZeroSha(sha: string): boolean {
		return /^0+$/.test(sha);
	}

	/** Keeps pushed commit messages compact and Markdown-link safe. */
	private static formatCommitMessage(message: string | undefined): string {
		const firstLine = message?.split("\n")[0]?.trim() || "commit";
		const compact =
			firstLine.length > 72 ? `${firstLine.slice(0, 69).trim()}...` : firstLine;
		return compact
			.replace(/\\/g, "\\\\")
			.replace(/\[/g, "\\[")
			.replace(/\]/g, "\\]");
	}

	/** Describes issues lifecycle events. */
	private static formatIssuesEvent(event: GitHubEvent): string {
		if (
			event.payload &&
			"action" in event.payload &&
			"issue" in event.payload
		) {
			const action = (event.payload as { action?: string }).action;
			const issue = (
				event.payload as { issue?: { number?: number; html_url?: string } }
			).issue;
			return `${action?.charAt(0).toUpperCase()}${action?.slice(1)} issue [#${issue?.number}](${issue?.html_url})`;
		}
		return "";
	}

	/** Describes when an issue receives a comment. */
	private static formatIssueCommentEvent(event: GitHubEvent): string {
		if (event.payload && "issue" in event.payload) {
			const issue = (
				event.payload as {
					issue?: { number?: number; title?: string; html_url?: string };
				}
			).issue;
			const issueLabel = issue?.title?.trim() || `#${issue?.number}`;
			return `Commented on issue [${issueLabel}](${issue?.html_url})`;
		}
		return "";
	}

	/** Notes a pull request action such as opened/closed/reopened. */
	private static formatPullRequestEvent(
		event: GitHubEvent,
		repoUrl: string,
	): string {
		if (
			event.payload &&
			"action" in event.payload &&
			"pull_request" in event.payload
		) {
			const action = (event.payload as { action?: string }).action;
			const pr = (
				event.payload as {
					pull_request?: {
						number?: number;
						title?: string;
						html_url?: string;
						url?: string;
					};
				}
			).pull_request;
			const prUrl =
				pr?.html_url ||
				(pr?.url
					? pr.url
							.replace("api.github.com/repos", "github.com")
							.replace("/pulls/", "/pull/")
					: `${repoUrl}/pull/${pr?.number}`);
			const pullRequestLink = DataFormatter.formatPullRequestLink(pr, prUrl);
			return `${action?.charAt(0).toUpperCase()}${action?.slice(1)} pull request ${pullRequestLink}`;
		}
		return "";
	}

	/** Builds a compact pull request link that includes its title when available. */
	private static formatPullRequestLink(
		pullRequest: { number?: number; title?: string } | null | undefined,
		pullRequestUrl: string,
	): string {
		const number =
			pullRequest?.number !== undefined
				? `#${pullRequest.number}`
				: "pull request";
		const title = pullRequest?.title?.trim();
		const label = title
			? `${number}: ${DataFormatter.formatCommitMessage(title)}`
			: number;

		return `[${label}](${pullRequestUrl})`;
	}

	/** Documents a review written on a pull request. */
	private static formatPRReviewEvent(
		event: GitHubEvent,
		repoUrl: string,
	): string {
		if (event.payload && "pull_request" in event.payload) {
			const pr = (
				event.payload as {
					pull_request?: {
						number?: number;
						title?: string;
						html_url?: string;
						url?: string;
					};
				}
			).pull_request;
			const prUrl =
				pr?.html_url ||
				(pr?.url
					? pr.url
							.replace("api.github.com/repos", "github.com")
							.replace("/pulls/", "/pull/")
					: `${repoUrl}/pull/${pr?.number}`);
			const pullRequestLink = DataFormatter.formatPullRequestLink(pr, prUrl);
			return `Reviewed pull request ${pullRequestLink}`;
		}
		return "";
	}

	/** Notes when a review comment is created on a pull request. */
	private static formatPRReviewCommentEvent(
		event: GitHubEvent,
		repoUrl: string,
	): string {
		if (event.payload && "pull_request" in event.payload) {
			const pr = (
				event.payload as {
					pull_request?: {
						number?: number;
						title?: string;
						html_url?: string;
						url?: string;
					};
				}
			).pull_request;
			const prUrl =
				pr?.html_url ||
				(pr?.url
					? pr.url
							.replace("api.github.com/repos", "github.com")
							.replace("/pulls/", "/pull/")
					: `${repoUrl}/pull/${pr?.number}`);
			const pullRequestLink = DataFormatter.formatPullRequestLink(pr, prUrl);
			return `Commented on pull request ${pullRequestLink}`;
		}
		return "";
	}

	/** Describes when the user forks a repository. */
	private static formatForkEvent(event: GitHubEvent): string {
		if (event.payload && "forkee" in event.payload) {
			const forkee = (
				event.payload as { forkee?: { full_name?: string; html_url?: string } }
			).forkee;
			return ` to [${forkee?.full_name}](${forkee?.html_url})`;
		}
		return "";
	}

	/** Notes a published release in a repository. */
	private static formatReleaseEvent(event: GitHubEvent): string {
		if (event.payload && "release" in event.payload) {
			const release = (
				event.payload as { release?: { tag_name?: string; html_url?: string } }
			).release;
			return `Published release [${release?.tag_name}](${release?.html_url})`;
		}
		return "";
	}

	/** Describes adding a collaborator to a repository. */
	private static formatMemberEvent(event: GitHubEvent): string {
		if (event.payload && "member" in event.payload) {
			const member = (event.payload as { member?: { login?: string } }).member;
			return `Added @${member?.login} as collaborator`;
		}
		return "";
	}
}
