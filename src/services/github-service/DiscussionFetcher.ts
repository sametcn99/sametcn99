import type { Octokit } from "@octokit/rest";

type Page<T> = {
	nodes: (T | null)[];
	pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

type CommentNode = DiscussionComment & { deletedAt: string | null };
type CommentThread = CommentNode & { id: string; replies: Page<CommentNode> };
type DiscussionNode = Pick<RepoDiscussion, "title" | "url" | "createdAt"> & {
	id: string;
	closed: boolean;
	answer: { id: string } | null;
	category: { name: string; isAnswerable: boolean };
	comments: Page<CommentThread>;
};

const pageInfo = "pageInfo { hasNextPage endCursor }";
const commentFields = "createdAt url deletedAt";
const replyFields = `nodes { ${commentFields} } ${pageInfo}`;
const threadFields = `
	nodes {
		id
		${commentFields}
		replies(first: 10) { ${replyFields} }
	}
	${pageInfo}
`;

/** Collects discussions and their comments across the owner's public repos. */
export class DiscussionFetcher implements IDataFetcher<RepoDiscussion[]> {
	constructor(
		private readonly octokit: Octokit,
		private readonly reposPromise: Promise<Repository[]>,
	) {}

	async fetch(): Promise<RepoDiscussion[]> {
		const repositories = (await this.reposPromise).filter(
			(repo) => !repo.private && repo.has_discussions,
		);
		const discussions: RepoDiscussion[] = [];

		for (const repo of repositories) {
			try {
				const fetchPage = async (cursor: string | null) => {
					const { repository } = await this.octokit.graphql<{
						repository: {
							isPrivate: boolean;
							discussions: Page<DiscussionNode>;
						} | null;
					}>(
						`query ProfileDiscussions($owner: String!, $name: String!, $cursor: String) {
							repository(owner: $owner, name: $name) {
								isPrivate
								discussions(first: 25, after: $cursor) {
									nodes {
										id title url createdAt closed
										answer { id }
										category { name isAnswerable }
										comments(first: 25) { ${threadFields} }
									}
									${pageInfo}
								}
							}
						}`,
						{ owner: repo.owner.login, name: repo.name, cursor },
					);
					return repository?.isPrivate
						? null
						: (repository?.discussions ?? null);
				};
				for await (const discussion of this.readPages(
					await fetchPage(null),
					fetchPage,
				)) {
					discussions.push(await this.summarize(discussion, repo));
				}
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				throw new Error(
					`Could not fetch discussions for ${repo.full_name}: ${message}`,
				);
			}
		}

		return discussions;
	}

	private async summarize(
		discussion: DiscussionNode,
		repo: Repository,
	): Promise<RepoDiscussion> {
		let commentCount = 0;
		let lastComment: DiscussionComment | null = null;
		const countComment = (comment: CommentNode | null) => {
			if (!comment || comment.deletedAt) return;
			commentCount++;
			if (!lastComment || comment.createdAt > lastComment.createdAt) {
				lastComment = { createdAt: comment.createdAt, url: comment.url };
			}
		};

		for await (const thread of this.readPages(discussion.comments, (cursor) =>
			this.fetchCommentPage<CommentThread>(discussion.id, cursor, "comments"),
		)) {
			countComment(thread);
			for await (const reply of this.readPages(thread.replies, (cursor) =>
				this.fetchCommentPage<CommentNode>(thread.id, cursor, "replies"),
			)) {
				countComment(reply);
			}
		}

		let status: RepoDiscussion["status"] = "Open";
		if (discussion.answer) status = "Answered";
		else if (discussion.closed) status = "Closed";
		else if (discussion.category.isAnswerable) status = "Unanswered";

		return {
			title: discussion.title,
			url: discussion.url,
			createdAt: discussion.createdAt,
			repoName: repo.name,
			repoUrl: repo.html_url,
			category: discussion.category.name,
			status,
			commentCount,
			lastComment,
		};
	}

	private async fetchCommentPage<T>(
		id: string,
		cursor: string,
		connection: "comments" | "replies",
	): Promise<Page<T> | null> {
		const type = connection === "comments" ? "Discussion" : "DiscussionComment";
		const fields = connection === "comments" ? threadFields : replyFields;
		const { node } = await this.octokit.graphql<{
			node: { page: Page<T> } | null;
		}>(
			`query ProfileDiscussionComments($id: ID!, $cursor: String!) {
				node(id: $id) {
					... on ${type} {
						page: ${connection}(first: 50, after: $cursor) { ${fields} }
					}
				}
			}`,
			{ id, cursor },
		);
		return node?.page ?? null;
	}

	private async *readPages<T>(
		page: Page<T> | null,
		loadNext: (cursor: string) => Promise<Page<T> | null>,
	): AsyncGenerator<T> {
		while (page) {
			for (const node of page.nodes) {
				if (node) yield node;
			}
			const { hasNextPage, endCursor } = page.pageInfo;
			page = hasNextPage && endCursor ? await loadNext(endCursor) : null;
		}
	}
}
