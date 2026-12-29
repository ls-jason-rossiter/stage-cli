// @vitest-environment happy-dom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	COMMENT_START_REVIEW_STORAGE_KEY,
	resolveCommentControls,
	useCommentPreferences,
} from "../comment-preferences";

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("resolveCommentControls", () => {
	it("offers the stored review choice when GitHub accepts comments", () => {
		expect(
			resolveCommentControls(false, { canWriteToGitHub: true, hasPendingReview: false }),
		).toEqual({ startReview: false, showStartReview: true });
	});

	it("joins a pending review and hides the choice that no longer applies", () => {
		expect(
			resolveCommentControls(false, { canWriteToGitHub: true, hasPendingReview: true }),
		).toEqual({ startReview: true, showStartReview: false });
	});

	it("hides the choice when GitHub can't accept comments", () => {
		expect(
			resolveCommentControls(true, { canWriteToGitHub: false, hasPendingReview: false })
				.showStartReview,
		).toBe(false);
	});
});

describe("useCommentPreferences", () => {
	it("persists the review choice", () => {
		const { result } = renderHook(() => useCommentPreferences());
		expect(result.current.startReview).toBe(true);
		act(() => result.current.setStartReview(false));
		expect(result.current.startReview).toBe(false);
		expect(window.localStorage.getItem(COMMENT_START_REVIEW_STORAGE_KEY)).toBe("false");
	});
});
