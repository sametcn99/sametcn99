import { expect, test } from "bun:test";
import { Octokit } from "@octokit/rest";
import { DataFormatter } from "../../utils/DataFormatter";
import { ContributionFetcher } from "./ContributionFetcher";

function thread(path: string, visibility = "PUBLIC") {
	const [login, repo, type] = path.split("/");
	return {
		__typename:
			type === "pull"
				? "PullRequest"
				: type === "discussions"
					? "Discussion"
					: "Issue",
		url: `https://github.com/${path}`,
		title: path,
		author: { login: "someone" },
		state: "OPEN",
		createdAt: "2026-01-01T00:00:00Z",
		repository: {
			visibility,
			owner: { login },
			nameWithOwner: `${login}/${repo}`,
			url: `https://github.com/${login}/${repo}`,
		},
	};
}

async function fetchGroups(data: Record<string, unknown>) {
	const user = {
		issues: { nodes: [] },
		pullRequests: { nodes: [] },
		repositoryDiscussions: { nodes: [] },
		issueComments: { nodes: [] },
		repositoryDiscussionComments: { nodes: [] },
		contributionsCollection: { pullRequestReviewContributions: { nodes: [] } },
		...data,
	};
	const octokit = new Octokit({
		request: { fetch: async () => Response.json({ data: { user } }) },
	});
	const contributions = await new ContributionFetcher(octokit, "Sam").fetch();
	return DataFormatter.prepareContributionsData(contributions);
}

test("excludes owned, private and internal repositories, deleted and minimized comments", async () => {
	const discussion = thread("org/repo/discussions/1");
	const groups = await fetchGroups({
		issues: {
			nodes: [
				null,
				thread("sam/repo/issues/1"),
				thread("org/repo/issues/2", "PRIVATE"),
			],
		},
		pullRequests: { nodes: [thread("org/repo/pull/3", "INTERNAL")] },
		repositoryDiscussionComments: {
			nodes: [
				{ discussion, deletedAt: "2026-01-02" },
				{ discussion, isMinimized: true },
			],
		},
	});
	expect(groups).toEqual([]);
});

test("links the latest comment without losing authorship or duplicating a PR as an issue", async () => {
	const pr = {
		...thread("org/repo/pull/1"),
		state: "MERGED",
		author: { login: "sam" },
	};
	const discussion = { ...thread("org/repo/discussions/2"), isAnswered: true };
	const groups = await fetchGroups({
		pullRequests: { nodes: [pr] },
		issueComments: {
			nodes: [3, 2].map((day) => ({
				issue: thread("org/repo/issues/1"),
				pullRequest: pr,
				url: `${pr.url}#${day}`,
				createdAt: `2026-01-0${day}T00:00:00Z`,
			})),
		},
		repositoryDiscussionComments: {
			nodes: [
				{
					discussion,
					url: `${discussion.url}#reply`,
					createdAt: "2026-01-04T00:00:00Z",
				},
			],
		},
	});
	expect(groups.map((group) => group.heading)).toEqual([
		"Pull Requests",
		"Discussions",
	]);
	expect(groups[0]?.visible).toHaveLength(1);
	expect(groups[0]?.visible[0]).toMatchObject({
		opened: "Opened",
		status: "Merged",
		action: { label: "Commented", url: `${pr.url}#3` },
	});
	expect(groups[1]?.visible[0]).toMatchObject({
		opened: "",
		status: "Answered",
		action: { url: `${discussion.url}#reply` },
	});
});

test("sorts by personal activity and collapses threads beyond the first five", async () => {
	const groups = await fetchGroups({
		pullRequests: {
			nodes: Array.from({ length: 5 }, (_, i) =>
				thread(`org/repo/pull/${i + 1}`),
			),
		},
		contributionsCollection: {
			pullRequestReviewContributions: {
				nodes: [
					{
						occurredAt: "2026-01-05T00:00:00Z",
						pullRequest: thread("org/repo/pull/6"),
						pullRequestReview: {
							url: "https://github.com/org/repo/pull/6#review",
						},
					},
				],
			},
		},
	});
	expect(groups[0]?.visible).toHaveLength(5);
	expect(groups[0]?.hidden).toHaveLength(1);
	expect(groups[0]?.visible[0]).toMatchObject({
		opened: "",
		action: {
			label: "Reviewed",
			url: "https://github.com/org/repo/pull/6#review",
		},
	});
});
