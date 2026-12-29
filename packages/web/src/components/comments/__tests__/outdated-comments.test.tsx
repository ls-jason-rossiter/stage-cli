// @vitest-environment happy-dom

import type { GitHubOutdatedReviewThread, ReviewDrift } from "@stagereview/types/review";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OutdatedComments } from "../outdated-comments";

const review = vi.hoisted(() => ({ drift: null as ReviewDrift | null }));
vi.mock("@/lib/review-context", () => ({ useReviewContext: () => review }));
vi.mock("@/components/conversation/review-comment-diff-preview", () => ({
	ReviewCommentDiffPreview: () => <div>original code</div>,
}));
vi.mock("../review-thread", () => ({
	ReviewThreadView: ({ model }: { model: { thread: { id: string } } }) => (
		<div>thread {model.thread.id}</div>
	),
}));

afterEach(() => {
	cleanup();
	review.drift = null;
});

function outdated(id: string, isResolved = false): GitHubOutdatedReviewThread {
	return {
		id,
		source: "github",
		threadNodeId: id,
		filePath: "src/app.ts",
		side: "additions",
		startSide: "additions",
		isResolved,
		viewerCanResolve: true,
		viewerCanUnresolve: true,
		viewerCanReply: true,
		subjectType: "LINE",
		startLine: null,
		endLine: null,
		originalStartLine: null,
		originalLine: 7,
		diffHunk: "@@ -7 +7 @@\n-a\n+b",
		comments: [],
	};
}

describe("OutdatedComments", () => {
	it("renders nothing without threads", () => {
		expect(render(<OutdatedComments threads={[]} />).container.textContent).toBe("");
	});

	it("opens by default when a thread is unresolved, and can be collapsed", () => {
		render(<OutdatedComments threads={[outdated("A"), outdated("B", true)]} />);
		expect(screen.getByText("1 open, 1 resolved")).toBeTruthy();
		expect(screen.getByText("thread A")).toBeTruthy();
		expect(screen.getAllByText("original code")).toHaveLength(1);

		fireEvent.click(screen.getByRole("button"));
		expect(screen.queryByText("thread A")).toBeNull();
	});

	it("starts collapsed when everything is resolved", () => {
		render(<OutdatedComments threads={[outdated("A", true)]} />);
		expect(screen.queryByText("thread A")).toBeNull();
	});

	it("doesn't call comments outdated when it's the review that is old", () => {
		review.drift = {
			prNumber: 5,
			reviewedSha: "a",
			headSha: "b",
			relation: "ahead",
			newCommits: 1,
			compareUrl: "",
		};
		render(<OutdatedComments threads={[outdated("A")]} />);
		expect(screen.getByText("Comments on this PR")).toBeTruthy();
	});
});
