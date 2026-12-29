import { describe, expect, it } from "vitest";
import { splitChapterTitle } from "../chapter-change";

describe("splitChapterTitle", () => {
	it.each([
		["Updated: Run the conversation", "Updated", "Run the conversation"],
		["New: Move the addon", "New", "Move the addon"],
		["Newer tokens: rotate them", null, "Newer tokens: rotate them"],
		["Show what was Updated: dates", null, "Show what was Updated: dates"],
	])("splits %s", (raw, change, title) => {
		expect(splitChapterTitle(raw)).toEqual({ change, title });
	});
});
