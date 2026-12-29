// @vitest-environment happy-dom

import type { GitHubReviewThread } from "@stagereview/types/review";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { toast } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ReviewThreadView } from "../review-thread";

const resolveGitHub = vi.hoisted(() => vi.fn());
vi.mock("@/lib/review-context", () => ({
	useReviewContext: () => ({ github: "available", canWriteToGitHub: true, resolveGitHub }),
}));
vi.mock("@/lib/use-viewer", () => ({ useViewer: () => ({ name: "Me", avatarUrl: null }) }));
vi.mock("../review-comment-content", () => ({ ReviewCommentContent: () => null }));

afterEach(cleanup);

const thread: GitHubReviewThread = {
	id: "T",
	source: "github",
	threadNodeId: "T",
	filePath: "a.ts",
	side: "additions",
	startSide: "additions",
	isResolved: false,
	viewerCanResolve: true,
	viewerCanUnresolve: true,
	viewerCanReply: false,
	subjectType: "LINE",
	startLine: null,
	endLine: null,
	originalStartLine: null,
	originalLine: 7,
	diffHunk: "",
	comments: [
		{
			id: "C",
			nodeId: "C",
			body: "Hi",
			state: "submitted",
			author: { login: "someone", avatarUrl: null },
			createdAt: "2026-01-01T00:00:00Z",
			bodyHtml: "<p>Hi</p>",
			htmlUrl: "https://github.com/owner/repo/pull/1#discussion_r1",
		},
	],
};

it("shows the resolve button as busy until the request settles, even when it fails", async () => {
	const toastError = vi.spyOn(toast, "error");
	let fail: (err: Error) => void = () => {};
	resolveGitHub.mockReturnValue(
		new Promise((_resolve, reject) => {
			fail = reject;
		}),
	);
	render(
		<TooltipProvider>
			<ReviewThreadView model={{ thread, githubAnchorEligible: false }} />
		</TooltipProvider>,
	);
	const button = screen.getByRole<HTMLButtonElement>("button", { name: "Mark as resolved" });

	fireEvent.click(button);
	expect(button.disabled).toBe(true);
	expect(button.querySelector(".animate-spin")).not.toBeNull();
	fireEvent.click(button);
	expect(resolveGitHub).toHaveBeenCalledOnce();

	await act(async () => fail(new Error("no")));
	expect(button.disabled).toBe(false);
	expect(button.querySelector(".animate-spin")).toBeNull();
	expect(toastError).toHaveBeenCalledOnce();
});
