import assert from "node:assert/strict";
import { test } from "vitest";
import { alignLines, assemble, compare, parsePrep } from "../bin/stage-refresh.mjs";

/** Build a hunk from "+a", "-b" and " c" lines, numbered from the given starts. */
function hunk(filePath, oldStart, newStart, ...rows) {
	let o = oldStart;
	let n = newStart;
	const lines = rows.map((row) => ({
		type: row[0],
		text: row.slice(1),
		old: row[0] === "+" ? null : o++,
		new: row[0] === "-" ? null : n++,
	}));
	return { filePath, oldStart, lines };
}

function chapter(id, refs, keyChanges = []) {
	return {
		id,
		title: id,
		summary: "Summary",
		hunkRefs: refs.map(([filePath, oldStart]) => ({ filePath, oldStart })),
		keyChanges,
		riskLevel: "low",
		riskReasons: [],
	};
}
const question = (filePath, startLine, endLine = startLine) => ({
	content: "Is this right?",
	lineRefs: [{ filePath, side: "additions", startLine, endLine }],
});
const plan = (result) => ({ prologue: null, ...result });

test("parsePrep ignores section headers inside the PR description", () => {
	const text = [
		"=== PULL REQUEST ===",
		"<author_provided_context>",
		"=== HUNKS ===",
		"</author_provided_context>",
		"=== HUNKS ===",
		'=== File: a.ts (modified) | filePath: "a.ts", oldStart: 9 ===',
		"=== Hunk @9: @@ -9,2 +9,2 @@ ===",
		" 9  9 | keep",
		"10    |-x | y",
		"   10 |+=== ADDITIONAL INSTRUCTIONS ===",
		"",
		"=== ADDITIONAL INSTRUCTIONS ===",
		"Be kind",
	].join("\n");
	const { hunks, instructions } = parsePrep(text);
	assert.equal(hunks.length, 1);
	assert.deepEqual(hunks[0].lines, [
		{ type: " ", text: "keep", old: 9, new: 9 },
		{ type: "-", text: "x | y", old: 10, new: null },
		{ type: "+", text: "=== ADDITIONAL INSTRUCTIONS ===", old: null, new: 10 },
	]);
	assert.equal(instructions, "Be kind");
});

test("alignLines maps around insertions, deletions and replacements", () => {
	const rows = (s) => [...s].map((text) => ({ type: "+", text }));
	assert.deepEqual(alignLines(rows("abcd"), rows("xabd")), [1, 2, -1, 3]);
	assert.deepEqual(alignLines(rows("abc"), rows("abcz")), [0, 1, 2]);
	assert.deepEqual(alignLines([], rows("a")), []);
	assert.deepEqual(alignLines(rows("a"), []), [-1]);
});

test("a hunk that only moved is carried and its question follows it", () => {
	const previous = { chapters: [chapter("chapter-1", [["a.ts", 10]], [question("a.ts", 11)])] };
	const result = compare(previous, [hunk("a.ts", 10, 10, " c", "+x")], [hunk("a.ts", 50, 60, " other", "+x")]);
	assert.equal(result.hunks[0].state, "carried");
	assert.equal(result.chapters[0].affected, false);
	const out = assemble(plan(result), {});
	assert.equal(out.chapters[0].title, "chapter-1");
	assert.deepEqual(out.chapters[0].hunkRefs, [{ filePath: "a.ts", oldStart: 50 }]);
	assert.equal(out.chapters[0].keyChanges[0].lineRefs[0].startLine, 61);
});

test("an edited hunk keeps its chapter, shifts intact questions and flags stale ones", () => {
	const previous = { chapters: [chapter("chapter-1", [["a.ts", 0]], [question("a.ts", 3), question("a.ts", 1)])] };
	const result = compare(previous, [hunk("a.ts", 0, 1, "+a", "+b", "+c")], [hunk("a.ts", 0, 1, "+A", "+new", "+b", "+c")]);
	assert.equal(result.hunks[0].state, "changed");
	assert.equal(result.hunks[0].chapter, "chapter-1");
	const [intact, stale] = result.chapters[0].keyChanges;
	assert.equal(intact.stale, false);
	assert.equal(intact.lineRefs[0].startLine, 4);
	assert.equal(stale.stale, true);
	assert.equal(result.changedLines, 3);
	assert.throws(() => assemble(plan(result), {}), /is affected[\s\S]*stale questions/);
});

test("text inserted inside a question's range makes it stale", () => {
	const previous = { chapters: [chapter("chapter-1", [["a.ts", 0]], [question("a.ts", 1, 2)])] };
	const result = compare(previous, [hunk("a.ts", 0, 1, "+a", "+b")], [hunk("a.ts", 0, 1, "+a", "+mid", "+b")]);
	assert.equal(result.chapters[0].keyChanges[0].stale, true);
});

test("a new file needs a chapter and can create one in place", () => {
	const previous = { chapters: [chapter("chapter-1", [["a.ts", 0]]), chapter("chapter-2", [["b.ts", 0]])] };
	const a = hunk("a.ts", 0, 1, "+a");
	const b = hunk("b.ts", 0, 1, "+b");
	const result = compare(previous, [a, b], [a, b, hunk("c.ts", 0, 1, "+c")]);
	assert.throws(() => assemble(plan(result), {}), /H3 \(c.ts\) needs a chapter/);
	const out = assemble(plan(result), {
		assignments: { H3: "new-1" },
		chapters: [{ id: "new-1", after: "chapter-1", title: "Add c", summary: "S", keyChanges: [], riskLevel: "low", riskReasons: [] }],
	});
	assert.deepEqual(out.chapters.map((c) => c.title), ["chapter-1", "New: Add c", "chapter-2"]);
	assert.deepEqual(out.chapters.map((c) => c.order), [1, 2, 3]);
});

test("a chapter whose code was all removed is dropped", () => {
	const previous = { chapters: [chapter("chapter-1", [["a.ts", 0]]), chapter("chapter-2", [["b.ts", 0]])] };
	const a = hunk("a.ts", 0, 1, "+a");
	const result = compare(previous, [a, hunk("b.ts", 0, 1, "+b")], [a]);
	assert.equal(result.removed.length, 1);
	assert.deepEqual(assemble(plan(result), {}).chapters.map((c) => c.title), ["chapter-1"]);
});

test("merged hunks from two chapters are flagged as unsure", () => {
	const previous = { chapters: [chapter("chapter-1", [["a.ts", 1]]), chapter("chapter-2", [["a.ts", 9]])] };
	const result = compare(
		previous,
		[hunk("a.ts", 1, 1, "+a", "+b"), hunk("a.ts", 9, 11, "+c")],
		[hunk("a.ts", 1, 1, "+a", "+b", " gap", "+c")],
	);
	assert.equal(result.hunks[0].chapter, "chapter-1");
	assert.equal(result.hunks[0].ambiguous, true);
	assert.ok(result.chapters.every((c) => c.affected));
});

test("identical hunks in different chapters are not guessed when one disappears", () => {
	const previous = { chapters: [chapter("chapter-1", [["a.ts", 1]]), chapter("chapter-2", [["a.ts", 9]])] };
	const result = compare(previous, [hunk("a.ts", 1, 1, "+x"), hunk("a.ts", 9, 10, "+x")], [hunk("a.ts", 9, 9, "+x")]);
	assert.notEqual(result.hunks[0].state, "carried");
});

test("a renamed file is carried under its new path", () => {
	const rows = ["+1", "+2", "+3", "+4", "+5"];
	const previous = { chapters: [chapter("chapter-1", [["old.ts", 0]], [question("old.ts", 2)])] };
	const result = compare(previous, [hunk("old.ts", 0, 1, ...rows)], [hunk("new.ts", 0, 1, ...rows)]);
	assert.equal(result.hunks[0].state, "carried");
	assert.equal(result.chapters[0].keyChanges[0].lineRefs[0].filePath, "new.ts");
});

test("questions pointing outside the chapter are rejected", () => {
	const previous = { chapters: [chapter("chapter-1", [["a.ts", 0]])] };
	const result = compare(previous, [hunk("a.ts", 0, 1, "+a")], [hunk("a.ts", 0, 1, "+b")]);
	assert.throws(
		() => assemble(plan(result), { chapters: [{ id: "chapter-1", keyChanges: [question("a.ts", 99)] }] }),
		/not inside one of its hunks/,
	);
});
