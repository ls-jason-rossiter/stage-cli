// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@/components/ui/sonner";
import { CommentForm } from "../comment-form";

beforeEach(() => {
	vi.spyOn(toast, "warning").mockReturnValue("toast");
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

function type(text: string) {
	fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
}

describe("CommentForm", () => {
	it("never offers a local-only comment", () => {
		render(<CommentForm label="Comment" onSubmit={vi.fn()} onCancel={vi.fn()} />);
		expect(screen.queryByRole("checkbox", { name: "Local" })).toBeNull();
	});

	it("keeps the text but won't submit once commenting is blocked", () => {
		const onSubmit = vi.fn();
		const form = (blockedReason: string | null) => (
			<CommentForm
				label="Comment"
				blockedReason={blockedReason}
				onSubmit={onSubmit}
				onCancel={vi.fn()}
			/>
		);
		const { rerender } = render(form(null));
		type("Half-written thought");
		rerender(form("The PR moved."));

		fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", metaKey: true });

		expect(onSubmit).not.toHaveBeenCalled();
		expect(screen.getByRole<HTMLButtonElement>("button", { name: "Comment" }).disabled).toBe(true);
		expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("Half-written thought");
		expect(screen.getByText(/The PR moved\./)).toBeTruthy();
	});

	it("hands back unsent text when the form is removed", () => {
		const { unmount } = render(<CommentForm label="Reply" onSubmit={vi.fn()} onCancel={vi.fn()} />);
		type("Unsent reply");
		unmount();
		expect(toast.warning).toHaveBeenCalledWith(
			"Your comment wasn't sent",
			expect.objectContaining({ description: "Unsent reply" }),
		);
	});

	it("stays quiet after a cancel, or when the parent keeps the draft", () => {
		const cancelled = render(<CommentForm label="Reply" onSubmit={vi.fn()} onCancel={vi.fn()} />);
		type("Never mind");
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		cancelled.unmount();

		const persisted = render(
			<CommentForm label="Comment" onSubmit={vi.fn()} onCancel={vi.fn()} onBodyChange={vi.fn()} />,
		);
		type("Saved elsewhere");
		persisted.unmount();

		expect(toast.warning).not.toHaveBeenCalled();
	});
});
