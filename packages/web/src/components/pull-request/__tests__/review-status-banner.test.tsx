// @vitest-environment happy-dom

import type { ReviewDrift, ReviewWriteBlock } from "@stagereview/types/review";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewStatusBanner } from "../review-status-banner";

const review = vi.hoisted(() => ({
	drift: null as ReviewDrift | null,
	writeBlock: null as ReviewWriteBlock | null,
}));
vi.mock("@/lib/review-context", () => ({ useReviewContext: () => review }));

afterEach(cleanup);

const DRIFT: ReviewDrift = {
	prNumber: 5,
	reviewedSha: "a6fa8b8889",
	headSha: "127f836c70",
	relation: "ahead",
	newCommits: 2,
	compareUrl: "https://github.com/o/r/compare/a...b",
};

function renderWith(drift: ReviewDrift | null, writeBlock: ReviewWriteBlock | null) {
	Object.assign(review, { drift, writeBlock });
	return render(<ReviewStatusBanner />);
}

describe("ReviewStatusBanner", () => {
	it("renders nothing when the review matches the PR", () => {
		expect(renderWith(null, null).container.textContent).toBe("");
	});

	it("names both commits and how many landed", () => {
		renderWith(DRIFT, "head-moved");
		const text = screen.getByRole("alert").textContent;
		expect(text).toContain("This PR has 2 newer commits");
		expect(text).toContain("a6fa8b8");
		expect(text).toContain("127f836");
		expect(screen.getByRole("link").getAttribute("href")).toBe(DRIFT.compareUrl);
		expect(screen.getByRole("button", { name: "Copy update prompt" })).toBeTruthy();
	});

	it("doesn't call the review old when it's ahead of the PR", () => {
		renderWith({ ...DRIFT, relation: "behind", newCommits: 0 }, "head-moved");
		expect(screen.getByRole("alert").textContent).not.toContain("old code");
		expect(screen.queryByRole("button")).toBeNull();
	});

	it.each([
		["no-pull-request", /isn't linked to a GitHub PR/],
		["offline", /couldn't reach/],
		["uncommitted", /uncommitted changes/],
		["base-moved", /base has changed/],
		["closed", /is closed/],
	] as const)("explains %s", (block, message) => {
		renderWith(null, block);
		expect(screen.getByRole("status").textContent).toMatch(message);
	});
});
