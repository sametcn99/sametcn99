import { expect, test } from "bun:test";
import { DataFormatter } from "./DataFormatter";

test("shows five push rows with separate repository and date fields, then list items", () => {
	const events = Array.from({ length: 6 }, (_, index) => ({
		id: String(index),
		type: "PushEvent",
		public: true,
		actor: {
			id: 1,
			login: "owner",
			gravatar_id: null,
			url: "",
			avatar_url: "",
		},
		repo: {
			id: 2,
			name: "owner/project",
			url: "https://api.github.com/repos/owner/project",
		},
		created_at: "2026-01-10T12:00:00Z",
		payload: {
			action: "push",
			ref: "refs/heads/main",
			commits: [{ sha: "abc123", message: `Change ${index}` }],
		},
	}));
	const { pushes } = DataFormatter.prepareActivityData(events);
	expect(pushes.visible).toHaveLength(5);
	expect(pushes.visible[0]).toMatchObject({
		description:
			"Pushed 1 commit to `main`: [Change 0](https://github.com/owner/project/commit/abc123)",
		repoName: "owner/project",
		repoUrl: "https://github.com/owner/project",
		date: "Jan 10, 2026",
	});
	expect(pushes.hidden).toEqual([
		"**Pushed 1 commit to `main` in [owner/project](https://github.com/owner/project): [Change 5](https://github.com/owner/project/commit/abc123)** *(Jan 10, 2026)*",
	]);
});
