import { ReviewResponseSchema } from "@stagereview/types/review";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	HEAD,
	makeClosedReview,
	makeCrossSideRangeReview,
	makeFileLevelThreadReview,
	REVIEW_QUERY_RESULT,
	ReviewRouteHarness,
} from "./review-test-harness.js";

let harness: ReviewRouteHarness;

beforeEach(async () => {
	harness = new ReviewRouteHarness();
	await harness.setup();
});

afterEach(async () => {
	vi.restoreAllMocks();
	await harness.teardown();
});

describe("review API — read", () => {
	it("rejects a cross-origin request for private draft review content", async () => {
		await harness.writeGhShim(REVIEW_QUERY_RESULT);
		const runId = harness.insertRun();

		const res = await harness.request(
			await harness.start(),
			"GET",
			`/api/runs/${runId}/review`,
			undefined,
			{ Origin: "https://evil.example" },
		);

		expect(res.status).toBe(403);
	});

	it("returns local-only when the run has no GitHub remote", async () => {
		const runId = harness.insertRun({ originUrl: null });
		harness.seedLocalThread();

		const res = await harness.request(await harness.start(), "GET", `/api/runs/${runId}/review`);

		expect(res.status).toBe(200);
		const review = ReviewResponseSchema.parse(JSON.parse(res.body));
		expect(review.github).toBe("none");
		expect(review.threads[0]?.source).toBe("local");
	});

	it("merges local, pending, and submitted GitHub threads", async () => {
		await harness.writeGhShim(REVIEW_QUERY_RESULT);
		const runId = harness.insertRun();
		harness.seedLocalThread();

		const res = await harness.request(await harness.start(), "GET", `/api/runs/${runId}/review`);

		const review = ReviewResponseSchema.parse(JSON.parse(res.body));
		expect(review.github).toBe("available");
		expect(review.pendingComments).toEqual([
			{
				id: "COMMENT_pending",
				databaseId: 1002,
				filePath: "src/bar.ts",
				line: 4,
				startLine: null,
				side: "LEFT",
				startSide: null,
				subjectType: "LINE",
				diffHunk: "@@ -3,3 +3,3 @@\n context\n-removed line\n+added line",
				originalLine: 4,
				originalStartLine: null,
				body: "Draft comment",
				bodyHtml: "<p>Draft comment</p>",
				htmlUrl: "https://github.com/owner/repo/pull/5#discussion_r2",
				createdAt: "2026-01-02T00:00:00Z",
				author: { login: "octocat", avatarUrl: "https://x/o.png" },
			},
		]);
		expect(review.threads.map((t) => t.comments[0]?.state).sort()).toEqual([
			"local",
			"pending",
			"submitted",
		]);
	});

	it("preserves both sides of a mixed-side GitHub range", async () => {
		await harness.writeGhShim(makeCrossSideRangeReview());
		const runId = harness.insertRun();

		const res = await harness.request(await harness.start(), "GET", `/api/runs/${runId}/review`);
		const body = JSON.parse(res.body) as {
			threads: Array<{ source: string; side: string; startSide?: string }>;
		};
		const githubThread = body.threads.find((thread) => thread.source === "github");

		expect(githubThread).toMatchObject({ side: "additions", startSide: "deletions" });
	});

	it("surfaces whole-file and outdated line threads without a live anchor", async () => {
		await harness.writeGhShim(makeFileLevelThreadReview());
		const runId = harness.insertRun();

		const res = await harness.request(await harness.start(), "GET", `/api/runs/${runId}/review`);

		const review = ReviewResponseSchema.parse(JSON.parse(res.body));
		expect(review.threads.map((t) => t.id).sort()).toEqual([
			"THREAD_file",
			"THREAD_outdated",
			"THREAD_sub",
		]);
		expect(review.threads.find((t) => t.id === "THREAD_file")).toMatchObject({
			source: "github",
			subjectType: "FILE",
			filePath: "src/foo.ts",
			startLine: null,
			endLine: null,
		});
		// Outdated threads carry the frozen original anchor instead of a live
		// line, so comment counts can still place them while inline rendering
		// skips them.
		expect(review.threads.find((t) => t.id === "THREAD_outdated")).toMatchObject({
			source: "github",
			subjectType: "LINE",
			filePath: "src/foo.ts",
			startLine: null,
			endLine: null,
			originalLine: 7,
			originalStartLine: null,
			diffHunk: "@@ -6,2 +6,2 @@\n-stale line\n+fresh line",
		});
	});

	it("keeps local threads visible when GitHub is offline", async () => {
		const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
		await harness.writeFailingGhShim();
		const runId = harness.insertRun();
		harness.seedLocalThread();

		const res = await harness.request(await harness.start(), "GET", `/api/runs/${runId}/review`);

		const review = ReviewResponseSchema.parse(JSON.parse(res.body));
		expect(review.github).toBe("offline");
		expect(review.threads).toHaveLength(1);
		expect(stderr).toHaveBeenCalledWith(expect.stringContaining("gh: authentication required"));
	});

	it("resolves a branch run's PR from its import-time branch, not the checkout", async () => {
		await harness.writeGhShim(REVIEW_QUERY_RESULT, { discoveredPullRequest: true });
		const runId = harness.insertRun({ prNumber: null, headRef: "feature" });

		const res = await harness.request(await harness.start(), "GET", `/api/runs/${runId}/review`);

		const review = ReviewResponseSchema.parse(JSON.parse(res.body));
		expect(review.github).toBe("available");
		expect(review.canWriteToGitHub).toBe(true);
		const calls = await harness.ghArgvCalls();
		const list = calls.find((args) => args[0] === "pr" && args[1] === "list");
		expect(list).toContain("--head");
		expect(list).toContain("feature");
		const view = calls.find((args) => args[0] === "pr" && args[1] === "view");
		expect(view?.[2]).toBe("5");
	});

	it("keeps checkout discovery for legacy runs without a recorded branch", async () => {
		await harness.writeGhShim(REVIEW_QUERY_RESULT, { discoveredPullRequest: true });
		const runId = harness.insertRun({ prNumber: null });

		const res = await harness.request(await harness.start(), "GET", `/api/runs/${runId}/review`);

		const review = ReviewResponseSchema.parse(JSON.parse(res.body));
		expect(review.github).toBe("available");
		const calls = await harness.ghArgvCalls();
		expect(calls.some((args) => args[0] === "pr" && args[1] === "list")).toBe(false);
		const view = calls.find((args) => args[0] === "pr" && args[1] === "view");
		expect(view?.[2]).toBe("--json");
	});

	it("reports offline when automatic pull request discovery fails", async () => {
		const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
		await harness.writeFailingGhShim();
		const runId = harness.insertRun({ prNumber: null });

		const res = await harness.request(await harness.start(), "GET", `/api/runs/${runId}/review`);

		const review = ReviewResponseSchema.parse(JSON.parse(res.body));
		expect(review.github).toBe("offline");
		expect(stderr).toHaveBeenCalledWith(expect.stringContaining("gh: authentication required"));
	});

	it("reports offline when the PR cannot be resolved", async () => {
		const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
		await harness.writeGhShim({
			data: { viewer: { login: "octocat" }, repository: { pullRequest: null } },
		});
		const runId = harness.insertRun();

		const res = await harness.request(await harness.start(), "GET", `/api/runs/${runId}/review`);

		const review = ReviewResponseSchema.parse(JSON.parse(res.body));
		expect(review.github).toBe("offline");
		expect(review.canWriteToGitHub).toBe(false);
		expect(stderr).toHaveBeenCalledWith(
			expect.stringContaining("Pull request not found on GitHub"),
		);
	});

	async function readReview(run: Parameters<typeof harness.insertRun>[0] = {}) {
		const runId = harness.insertRun(run);
		const res = await harness.request(await harness.start(), "GET", `/api/runs/${runId}/review`);
		return ReviewResponseSchema.parse(JSON.parse(res.body));
	}

	it("counts the commits a PR gained since the run", async () => {
		await harness.writeGhShim(REVIEW_QUERY_RESULT, { drift: { status: "ahead", ahead_by: 2 } });
		const reviewedSha = "1".repeat(40);

		const review = await readReview({ headSha: reviewedSha });

		expect(review.canWriteToGitHub).toBe(false);
		expect(review.writeBlock).toBe("head-moved");
		expect(review.drift).toEqual({
			prNumber: harness.pullRequestNumber,
			reviewedSha,
			headSha: HEAD,
			relation: "ahead",
			newCommits: 2,
			compareUrl: `https://github.com/owner/repo/compare/${reviewedSha}...${HEAD}`,
		});
	});

	it("keeps the PR's comments, without lines, once the PR has moved on", async () => {
		await harness.writeGhShim(REVIEW_QUERY_RESULT, { drift: { status: "ahead", ahead_by: 1 } });

		const review = await readReview({ headSha: "3".repeat(40) });

		expect(review.canWriteToGitHub).toBe(false);
		expect(review.threads.find((t) => t.id === "THREAD_sub")).toMatchObject({
			startLine: null,
			endLine: null,
			originalLine: 10,
			diffHunk: expect.stringContaining("+new submitted line"),
		});
	});

	it("still reports drift when GitHub can't compare the commits", async () => {
		await harness.writeGhShim(REVIEW_QUERY_RESULT, { drift: null });

		const review = await readReview({ headSha: "2".repeat(40) });

		expect(review.writeBlock).toBe("head-moved");
		expect(review.drift).toMatchObject({ relation: "unknown", newCommits: 0 });
	});

	it("explains every other reason GitHub writes are off", async () => {
		vi.spyOn(process.stderr, "write").mockImplementation(() => true);
		expect(await readReview({ originUrl: null })).toMatchObject({
			writeBlock: "no-pull-request",
			drift: null,
		});

		await harness.writeGhShim(REVIEW_QUERY_RESULT);
		expect(await readReview()).toMatchObject({ canWriteToGitHub: true, writeBlock: null });
		expect(await readReview({ committed: false })).toMatchObject({ writeBlock: "uncommitted" });

		await harness.writeGhShim(REVIEW_QUERY_RESULT, { mergeBaseOid: "d".repeat(40) });
		expect(await readReview()).toMatchObject({ writeBlock: "base-moved", drift: null });

		await harness.writeGhShim(makeClosedReview());
		expect(await readReview()).toMatchObject({ writeBlock: "closed" });

		await harness.writeFailingGhShim();
		expect(await readReview()).toMatchObject({ writeBlock: "offline" });
	});
});
