#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ASK_THRESHOLD = 0.1;
const CONTEXT_LINES = 6;
const MAX_REMOVED_LINES = 40;
const OTHER_CHANGES_ID = "chapter-other-changes";
const TITLE_MARKER = /^(?:Updated|New): /;
const RISK_LEVELS = ["high", "medium", "low", null];

const run = (cmd, args, opts = {}) =>
	execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...opts });
const git = (...args) => run("git", args).trim();
const stageBin = () => process.env.STAGE_BIN ?? "stagereview";
const isChange = (line) => line.type !== " ";
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ─── Reading Stage's data ───────────────────────────────────────────────────

/**
 * Parse the file written by `stagereview prep`. Going through prep, rather than
 * diffing here, keeps the set of hunks identical to the one `show` validates.
 */
export function parsePrep(text) {
	// The PR description is author-controlled, so skip past its fence before
	// looking for section headers.
	const fence = text.indexOf("</author_provided_context>");
	const marker = "=== HUNKS ===\n";
	const start = text.indexOf(marker, Math.max(fence, 0));
	if (start === -1) throw new Error("Unrecognised prep output: no HUNKS section");
	const preamble = text.slice(0, start).trim();
	const hunks = [];
	let instructions = "";
	let current = null;
	const lines = text.slice(start + marker.length).split("\n");
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (line === "=== ADDITIONAL INSTRUCTIONS ===") {
			instructions = lines.slice(i + 1).join("\n").trim();
			break;
		}
		const header = line.match(/^=== File: .* \| filePath: "(.*)", oldStart: (\d+) ===$/);
		if (header) {
			current = { filePath: header[1], oldStart: Number(header[2]), lines: [] };
			hunks.push(current);
			continue;
		}
		if (!current || line.startsWith("=== Hunk @")) continue;
		const bar = line.indexOf("|");
		if (bar === -1 || !/^[ \d]+$/.test(line.slice(0, bar))) continue;
		// Two equal-width, right-aligned number columns, each followed by a space.
		const width = bar / 2 - 1;
		const old = line.slice(0, width).trim();
		const next = line.slice(width + 1, bar).trim();
		current.lines.push({
			type: line[bar + 1],
			text: line.slice(bar + 2),
			old: old ? Number(old) : null,
			new: next ? Number(next) : null,
		});
	}
	return { preamble, hunks, instructions };
}

function prep(scopeArgs) {
	const file = run(stageBin(), ["prep", ...scopeArgs]).trim();
	try {
		return parsePrep(readFileSync(file, "utf8"));
	} finally {
		rmSync(file, { force: true });
	}
}

async function loadPreviousRun({ runId, prNumber }) {
	const root = git("rev-parse", "--show-toplevel");
	const hash = createHash("sha256").update(root).digest("hex").slice(0, 12);
	const dbPath = path.join(homedir(), ".stage", hash, "db.sqlite");
	if (!existsSync(dbPath)) throw new Error("No earlier Stage run for this repository. Use /stage-chapters first.");

	process.removeAllListeners("warning");
	const { DatabaseSync } = await import("node:sqlite");
	const db = new DatabaseSync(dbPath, { readOnly: true });
	try {
		let row;
		if (runId) row = db.prepare("SELECT * FROM chapter_run WHERE id = ?").get(runId);
		else if (prNumber !== null)
			row = db.prepare("SELECT * FROM chapter_run WHERE prNumber = ? ORDER BY createdAt DESC LIMIT 1").get(prNumber);
		if (!row) throw new Error(runId ? `Run ${runId} not found.` : `No earlier Stage run for PR #${prNumber}. Use /stage-chapters first.`);
		if (row.scopeKind !== "committed") throw new Error("Only committed diffs can be refreshed, not working-tree runs.");

		const scopeKey = `committed:${row.baseSha}:${row.headSha}:${row.mergeBaseSha}`;
		const otherChanges = createHash("sha256").update(`${scopeKey} ${OTHER_CHANGES_ID}`).digest("hex").slice(0, 24);
		const questions = db.prepare("SELECT content, lineRefs FROM key_change WHERE chapterId = ? ORDER BY rowid");
		const chapters = db
			.prepare("SELECT * FROM chapter WHERE runId = ? ORDER BY chapterIndex")
			.all(row.id)
			.filter((c) => c.externalId !== otherChanges)
			.map((c, i) => ({
				id: `chapter-${i + 1}`,
				title: c.title.replace(TITLE_MARKER, ""),
				summary: c.summary,
				hunkRefs: JSON.parse(c.hunkRefs),
				keyChanges: questions.all(c.id).map((q) => ({ content: q.content, lineRefs: JSON.parse(q.lineRefs) })),
				riskLevel: c.riskLevel,
				riskReasons: c.riskReasons ? JSON.parse(c.riskReasons) : [],
			}));
		return {
			runId: row.id,
			headSha: row.headSha,
			mergeBaseSha: row.mergeBaseSha,
			chapters,
			prologue: row.prologue ? JSON.parse(row.prologue) : null,
		};
	} finally {
		db.close();
	}
}

// ─── Comparing the two diffs ────────────────────────────────────────────────

/** Map each old line index to its new index, or -1 where the line is gone. */
export function alignLines(oldLines, newLines) {
	const key = (l) => l.type + l.text;
	const map = new Array(oldLines.length).fill(-1);
	if (oldLines.length === newLines.length && oldLines.every((l, i) => key(l) === key(newLines[i]))) {
		return map.map((_, i) => i);
	}
	const dir = mkdtempSync(path.join(tmpdir(), "stage-refresh-"));
	try {
		writeFileSync(path.join(dir, "a"), oldLines.map((l) => `${key(l)}\n`).join(""));
		writeFileSync(path.join(dir, "b"), newLines.map((l) => `${key(l)}\n`).join(""));
		const res = spawnSync(
			"git",
			["-c", "core.autocrlf=false", "diff", "--no-index", "--no-color", "--no-ext-diff", "--text", "-U0", "a", "b"],
			{ cwd: dir, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
		);
		if (res.status > 1 || res.error) throw new Error(`git diff failed: ${res.stderr || res.error}`);
		let o = 0;
		let n = 0;
		const copyUntil = (oldEnd) => {
			while (o < oldEnd) map[o++] = n++;
		};
		for (const m of res.stdout.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
			const oldCount = m[2] === undefined ? 1 : Number(m[2]);
			const newCount = m[4] === undefined ? 1 : Number(m[4]);
			// With a zero count git reports the line before the change.
			copyUntil(oldCount === 0 ? Number(m[1]) : Number(m[1]) - 1);
			o += oldCount;
			n += newCount;
		}
		copyUntil(oldLines.length);
		return map;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const signature = (hunk) =>
	createHash("sha256")
		.update(hunk.lines.filter(isChange).map((l) => l.type + l.text).join("\n"))
		.digest("hex");

function groupBy(items, keyOf) {
	const groups = new Map();
	for (const item of items) {
		const key = keyOf(item);
		if (groups.has(key)) groups.get(key).push(item);
		else groups.set(key, [item]);
	}
	return groups;
}

/**
 * Pair hunks whose changed lines are identical, ignoring line numbers and
 * context. Repeated identical hunks are paired in order only when that can't
 * put one in the wrong chapter.
 */
function matchHunks(oldHunks, newHunks) {
	const pairs = [];
	const pairUp = (keyOf, eligible) => {
		const free = (hunks) => hunks.filter((h) => !h.matched && eligible(h));
		const olds = groupBy(free(oldHunks), keyOf);
		for (const [key, news] of groupBy(free(newHunks), keyOf)) {
			const candidates = olds.get(key);
			if (!candidates) continue;
			const oneChapter = new Set(candidates.map((h) => h.chapter)).size === 1;
			if (candidates.length !== news.length && !oneChapter) continue;
			for (let i = 0; i < Math.min(candidates.length, news.length); i++) {
				candidates[i].matched = news[i].matched = true;
				pairs.push([candidates[i], news[i]]);
			}
		}
	};
	pairUp((h) => `${h.filePath}\0${signature(h)}`, () => true);
	// Moved or renamed files. Short hunks are too likely to match by chance.
	pairUp(signature, (h) => h.lines.filter(isChange).length >= 5);
	return pairs;
}

export function compare(previous, oldHunksRaw, newHunksRaw) {
	const chapterOf = new Map();
	for (const c of previous.chapters) for (const r of c.hunkRefs) chapterOf.set(`${r.filePath}\0${r.oldStart}`, c.id);

	const oldHunks = oldHunksRaw
		.map((h) => ({ ...h, chapter: chapterOf.get(`${h.filePath}\0${h.oldStart}`) }))
		.filter((h) => h.chapter);
	const newHunks = newHunksRaw.map((h, i) => ({ ...h, id: `H${i + 1}` }));
	const lineMap = new Map();
	const recordLines = (from, fromHunk, to, toHunk) => {
		for (const side of ["old", "new"]) {
			if (from[side] === null || to[side] === null) continue;
			lineMap.set(`${fromHunk.filePath}\0${side}\0${from[side]}`, {
				filePath: toHunk.filePath,
				line: to[side],
				hunk: toHunk.id,
			});
		}
	};

	for (const [before, after] of matchHunks(oldHunks, newHunks)) {
		after.chapter = before.chapter;
		after.state = "carried";
		alignLines(before.lines, after.lines).forEach((to, from) => {
			if (to !== -1) recordLines(before.lines[from], before, after.lines[to], after);
		});
	}

	const affected = new Set();
	const removed = [];
	const newByFile = groupBy(newHunks.filter((h) => !h.matched), (h) => h.filePath);
	const oldByFile = groupBy(oldHunks.filter((h) => !h.matched), (h) => h.filePath);
	for (const [filePath, olds] of oldByFile) {
		for (const h of olds) affected.add(h.chapter);
		if (!newByFile.has(filePath)) removed.push(...olds);
	}

	for (const [filePath, news] of newByFile) {
		const flatten = (hunks) => hunks.flatMap((hunk) => hunk.lines.map((line) => ({ hunk, line })));
		const before = flatten(oldByFile.get(filePath) ?? []);
		const after = flatten(news);
		const map = alignLines(before.map((x) => x.line), after.map((x) => x.line));
		const known = new Set(map);
		const votes = new Map(news.map((h) => [h, new Map()]));
		for (const h of news) h.view = [];
		let next = 0;
		const emitUntil = (end) => {
			for (; next < end; next++) {
				const { hunk, line } = after[next];
				hunk.view.push({ mark: known.has(next) ? " " : ">", line });
			}
		};
		map.forEach((to, from) => {
			const source = before[from];
			if (to === -1) {
				const target = (after[next] ?? after.at(-1)).hunk;
				target.view.push({ mark: "<", line: source.line });
				return;
			}
			emitUntil(to + 1);
			const target = after[to];
			recordLines(source.line, source.hunk, target.line, target.hunk);
			const tally = votes.get(target.hunk);
			const weight = isChange(source.line) ? 100 : 1;
			tally.set(source.hunk.chapter, (tally.get(source.hunk.chapter) ?? 0) + weight);
		});
		emitUntil(after.length);

		const fileChapters = new Set(oldHunks.filter((h) => h.filePath === filePath).map((h) => h.chapter));
		for (const hunk of news) {
			const ranked = [...votes.get(hunk)].sort((a, b) => b[1] - a[1]);
			hunk.state = ranked.length > 0 ? "changed" : "new";
			hunk.chapter = ranked[0]?.[0] ?? (fileChapters.size === 1 ? [...fileChapters][0] : null);
			hunk.ambiguous = ranked.length > 1 || (ranked.length === 0 && hunk.chapter !== null);
			if (hunk.chapter) affected.add(hunk.chapter);
		}
	}

	const chapters = previous.chapters.map((c) => ({
		...c,
		affected: affected.has(c.id),
		keyChanges: c.keyChanges.map((q) => remapQuestion(q, lineMap)),
	}));
	const changedLines = newHunks
		.filter((h) => h.view)
		.reduce((sum, h) => sum + h.view.filter((v) => v.mark !== " " && isChange(v.line)).length, 0) +
		removed.reduce((sum, h) => sum + h.lines.filter(isChange).length, 0);
	const totalLines = newHunks.reduce((sum, h) => sum + h.lines.filter(isChange).length, 0);
	return { chapters, hunks: newHunks, removed, changedLines, totalLines };
}

/** Move a question's line references to the new diff; flag it if any line under it changed. */
function remapQuestion(question, lineMap) {
	const lineRefs = [];
	let stale = false;
	for (const ref of question.lineRefs) {
		const side = ref.side === "additions" ? "new" : "old";
		const at = (line) => lineMap.get(`${ref.filePath}\0${side}\0${line}`);
		const first = at(ref.startLine);
		let intact = Boolean(first);
		for (let l = ref.startLine; intact && l <= ref.endLine; l++) {
			const target = at(l);
			intact = target?.hunk === first.hunk && target.line === first.line + (l - ref.startLine);
		}
		if (!intact) {
			stale = true;
			continue;
		}
		lineRefs.push({
			filePath: first.filePath,
			side: ref.side,
			startLine: first.line,
			endLine: first.line + (ref.endLine - ref.startLine),
		});
	}
	return { content: question.content, lineRefs, stale };
}

// ─── The agent's brief ──────────────────────────────────────────────────────

const formatLine = (l) => `${String(l.old ?? "").padStart(5)} ${String(l.new ?? "").padStart(5)} |${l.type}${l.text}`;

function renderHunk(hunk) {
	if (hunk.state === "new") return hunk.lines.map(formatLine).join("\n");
	const keep = new Set();
	hunk.view.forEach((v, i) => {
		if (v.mark === " ") return;
		for (let j = i - CONTEXT_LINES; j <= i + CONTEXT_LINES; j++) keep.add(j);
	});
	const out = [];
	let skipped = 0;
	const flush = () => {
		if (skipped) out.push(`  … ${plural(skipped, "unchanged line")}`);
		skipped = 0;
	};
	hunk.view.forEach((v, i) => {
		if (!keep.has(i)) {
			skipped++;
			return;
		}
		flush();
		out.push(`${v.mark} ${formatLine(v.line)}`);
	});
	flush();
	return out.join("\n");
}

const describeRef = (r) => `${r.filePath}:${r.startLine}-${r.endLine} (${r.side})`;

function renderBrief(plan, preamble, instructions, commits) {
	const filesOf = (id) => [...new Set(plan.hunks.filter((h) => h.chapter === id).map((h) => h.filePath))];
	const out = [preamble, "", "=== COMMITS SINCE LAST REVIEW ===", commits, "", "=== CURRENT OVERVIEW ===", JSON.stringify(plan.prologue), "", "=== CHAPTERS ==="];
	for (const c of plan.chapters) {
		out.push(`\n[${c.id}] ${c.title} | risk: ${c.riskLevel}${c.affected ? " | AFFECTED" : ""}`, c.summary);
		if (!c.affected) continue;
		out.push(`Risk reasons: ${JSON.stringify(c.riskReasons)}`, `Files: ${filesOf(c.id).join(", ") || "(none left)"}`);
		for (const q of c.keyChanges) {
			const where = q.lineRefs.map(describeRef).join(", ") || "none";
			out.push(`Question${q.stale ? " (STALE: code under it changed)" : ""}: ${q.content}\n  lines now: ${where}`);
		}
	}
	out.push("", "=== CHANGED HUNKS ===");
	for (const h of plan.hunks.filter((x) => x.state !== "carried")) {
		const place = h.chapter ? `placed in ${h.chapter}${h.ambiguous ? " (UNSURE)" : ""}` : "NEEDS A CHAPTER";
		out.push(`\n--- ${h.id} | ${h.filePath} | ${h.state} | ${place}`, renderHunk(h));
	}
	if (plan.removed.length) {
		out.push("", "=== REMOVED FROM THE PR ===");
		for (const h of plan.removed) {
			const lines = h.lines.filter(isChange);
			out.push(`\n--- ${h.filePath} | was in ${h.chapter}`, lines.slice(0, MAX_REMOVED_LINES).map(formatLine).join("\n"));
			if (lines.length > MAX_REMOVED_LINES) out.push(`  … ${plural(lines.length - MAX_REMOVED_LINES, "more line")}`);
		}
	}
	if (instructions) out.push("", "=== ADDITIONAL INSTRUCTIONS ===", instructions);
	return `${out.join("\n")}\n`;
}

// ─── Building the new chapters ──────────────────────────────────────────────

export function assemble(plan, update) {
	const errors = [];
	const known = new Map(plan.chapters.map((c) => [c.id, c]));
	const edits = new Map();
	const order = plan.chapters.map((c) => c.id);
	for (const edit of update.chapters ?? []) {
		if (edits.has(edit.id)) errors.push(`${edit.id} appears twice in "chapters"`);
		edits.set(edit.id, edit);
		if (known.has(edit.id)) continue;
		if (!/^new-\d+$/.test(edit.id ?? "")) errors.push(`Unknown chapter "${edit.id}"; new chapters use ids like new-1`);
		for (const field of ["title", "summary", "keyChanges", "riskReasons"]) if (!edit[field]) errors.push(`${edit.id} needs "${field}"`);
		if (!edit.riskLevel) errors.push(`${edit.id} needs "riskLevel"`);
		const at = edit.after ? order.indexOf(edit.after) : order.length - 1;
		if (edit.after && at === -1) errors.push(`${edit.id}: "after" names an unknown chapter "${edit.after}"`);
		order.splice(at + 1, 0, edit.id);
	}

	const hunkIds = new Map(plan.hunks.map((h) => [h.id, h]));
	const placement = new Map(plan.hunks.map((h) => [h.id, h.chapter]));
	for (const [id, chapter] of Object.entries(update.assignments ?? {})) {
		if (!hunkIds.has(id)) errors.push(`assignments: unknown hunk ${id}`);
		else if (hunkIds.get(id).state === "carried") errors.push(`assignments: ${id} is unchanged and can't be moved`);
		else if (!order.includes(chapter)) errors.push(`assignments: ${id} goes to unknown chapter "${chapter}"`);
		else placement.set(id, chapter);
	}
	for (const [id, chapter] of placement) if (!chapter) errors.push(`${id} (${hunkIds.get(id).filePath}) needs a chapter in "assignments"`);

	const touched = new Set(plan.chapters.filter((c) => c.affected).map((c) => c.id));
	for (const h of plan.hunks) if (h.state !== "carried" && placement.get(h.id)) touched.add(placement.get(h.id));

	const chapters = [];
	for (const id of order) {
		const base = known.get(id);
		const edit = edits.get(id);
		const hunks = plan.hunks.filter((h) => placement.get(h.id) === id);
		if (hunks.length === 0) {
			if (!base) errors.push(`${id} has no hunks`);
			continue;
		}
		if (touched.has(id) && !edit) errors.push(`${id} is affected: add it to "chapters", with {"id": "${id}", "unchanged": true} if its text still holds`);
		if (base && !edit?.keyChanges && base.keyChanges.some((q) => q.stale)) errors.push(`${id} has stale questions: supply its full "keyChanges" list`);

		const merged = { ...base, ...edit };
		if (!RISK_LEVELS.includes(merged.riskLevel)) errors.push(`${id}: invalid riskLevel "${merged.riskLevel}"`);
		const keyChanges = merged.keyChanges ?? [];
		for (const q of keyChanges) {
			if (!q.content || !q.lineRefs?.length) errors.push(`${id}: a question is missing its content or lineRefs`);
			for (const ref of q.lineRefs ?? []) if (!refInside(ref, hunks)) errors.push(`${id}: ${describeRef(ref)} is not inside one of its hunks`);
		}
		const edited = edit && ["title", "summary", "keyChanges", "riskLevel", "riskReasons"].some((f) => f in edit);
		const marker = base ? (touched.has(id) || edited ? "Updated: " : "") : "New: ";
		chapters.push({
			id: `chapter-${chapters.length + 1}`,
			order: chapters.length + 1,
			title: marker + (merged.title ?? "").replace(TITLE_MARKER, ""),
			summary: merged.summary,
			hunkRefs: orderHunks(hunks, base).map((h) => ({ filePath: h.filePath, oldStart: h.oldStart })),
			keyChanges: keyChanges.map(({ content, lineRefs }) => ({ content, lineRefs })),
			riskLevel: merged.riskLevel,
			riskReasons: merged.riskReasons,
		});
	}
	if (errors.length) throw new Error(`The update needs fixing:\n${errors.map((e) => `- ${e}`).join("\n")}`);
	const prologue = plan.prologue || update.prologue ? { ...plan.prologue, ...update.prologue } : null;
	return { chapters, ...(prologue && { prologue }) };
}

function refInside(ref, hunks) {
	const side = ref.side === "additions" ? "new" : ref.side === "deletions" ? "old" : null;
	if (!side || !(ref.startLine >= 1) || !(ref.endLine >= ref.startLine)) return false;
	return hunks.some((h) => {
		if (h.filePath !== ref.filePath) return false;
		const numbers = h.lines.map((l) => l[side]).filter((n) => n !== null);
		return numbers.length > 0 && ref.startLine >= numbers[0] && ref.endLine <= numbers.at(-1);
	});
}

/** Keep the chapter's existing file order, then file layout within each file. */
function orderHunks(hunks, base) {
	const rank = new Map();
	for (const r of base?.hunkRefs ?? []) if (!rank.has(r.filePath)) rank.set(r.filePath, rank.size);
	for (const h of hunks) if (!rank.has(h.filePath)) rank.set(h.filePath, rank.size);
	return [...hunks].sort((a, b) => rank.get(a.filePath) - rank.get(b.filePath) || a.oldStart - b.oldStart);
}

// ─── Commands ───────────────────────────────────────────────────────────────

const pullRequest = (ref) => JSON.parse(run("gh", ["pr", "view", ref, "--json", "number,headRefOid,baseRefName"]));

async function planCommand(opts) {
	if (Boolean(opts.pr) === Boolean(opts.base && opts.compare)) throw new Error("Pass either --pr <number-or-url>, or both --base and --compare.");
	if (!opts.pr && !opts.run) throw new Error("--base/--compare also needs --run <id> to name the run being refreshed.");

	const pr = opts.pr ? pullRequest(opts.pr) : null;
	const previous = await loadPreviousRun({ runId: opts.run, prNumber: pr?.number ?? null });
	let head;
	let base;
	if (pr) {
		git("fetch", "--quiet", "--no-tags", "origin", `pull/${pr.number}/head`, pr.baseRefName);
		head = pr.headRefOid;
		base = git("merge-base", `origin/${pr.baseRefName}`, head);
	} else {
		head = git("rev-parse", "--verify", `${opts.compare}^{commit}`);
		base = git("merge-base", opts.base, head);
	}
	if (head === previous.headSha && base === previous.mergeBaseSha) {
		return report({ status: "up-to-date", runId: previous.runId, head });
	}
	try {
		git("cat-file", "-e", `${previous.headSha}^{commit}`);
	} catch {
		return report({ status: "fresh", reason: "The commit reviewed last time is no longer available locally." });
	}

	const scopeArgs = pr ? ["--pr", String(pr.number)] : ["--base", base, "--compare", head];
	const current = prep(scopeArgs);
	if (pr && pullRequest(opts.pr).headRefOid !== head) throw new Error("The PR changed while it was being read. Run plan again.");
	const before = prep(["--base", previous.mergeBaseSha, "--compare", previous.headSha]);
	const result = compare(previous, before.hunks, current.hunks);

	const plan = { version: 1, pr: pr?.number ?? null, scopeArgs, head, prologue: previous.prologue, ...result };
	const pending = plan.hunks.filter((h) => h.state !== "carried");
	const ratio = plan.totalLines ? plan.changedLines / plan.totalLines : 1;
	const stats = {
		hunks: { total: plan.hunks.length, carried: plan.hunks.length - pending.length, changedOrNew: pending.length, removed: plan.removed.length },
		changedLines: plan.changedLines,
		changedShare: `${(ratio * 100).toFixed(1)}%`,
		affectedChapters: plan.chapters.filter((c) => c.affected).map((c) => c.id),
	};
	if (ratio > ASK_THRESHOLD && !opts.force) {
		return report({ status: "choose", reason: `${stats.changedShare} of the diff's changed lines are different, over the ${ASK_THRESHOLD * 100}% limit.`, ...stats });
	}

	const dir = opts.out ? path.resolve(opts.out) : mkdtempSync(path.join(tmpdir(), "stage-refresh-"));
	mkdirSync(dir, { recursive: true });
	const planFile = path.join(dir, "plan.json");
	writeFileSync(planFile, JSON.stringify(plan));
	const stale = plan.chapters.some((c) => c.keyChanges.some((q) => q.stale));
	if (pending.length === 0 && plan.removed.length === 0 && !stale) {
		const file = path.join(dir, "chapters.json");
		writeFileSync(file, JSON.stringify(assemble(plan, {}), null, 1));
		return report({ status: "carried", plan: planFile, chapters: file, ...stats });
	}
	for (const c of plan.chapters) {
		const body = plan.hunks.filter((h) => h.chapter === c.id).map((h) => `--- ${h.id} | ${h.filePath}\n${h.lines.map(formatLine).join("\n")}`);
		writeFileSync(path.join(dir, `${c.id}.txt`), body.join("\n\n"));
	}
	let commits;
	try {
		git("merge-base", "--is-ancestor", previous.headSha, head);
		commits = git("log", "--oneline", `${previous.headSha}..${head}`);
	} catch {
		commits = "(history was rewritten, so the new commits can't be listed)";
	}
	const brief = path.join(dir, "brief.txt");
	writeFileSync(brief, renderBrief(plan, current.preamble, current.instructions, commits));
	report({ status: "refresh", plan: planFile, brief, briefTokensApprox: Math.round(readFileSync(brief, "utf8").length / 3.5), ...stats });
}

function applyCommand([planFile, updateFile]) {
	if (!planFile || !updateFile) throw new Error("Usage: stage-refresh apply <plan.json> <update.json>");
	const plan = JSON.parse(readFileSync(planFile, "utf8"));
	const result = assemble(plan, JSON.parse(readFileSync(updateFile, "utf8")));
	const file = path.join(path.dirname(path.resolve(planFile)), "chapters.json");
	writeFileSync(file, JSON.stringify(result, null, 1));
	report({ chapters: file, titles: result.chapters.map((c) => c.title) });
}

function showCommand([planFile]) {
	if (!planFile) throw new Error("Usage: stage-refresh show <plan.json>");
	const plan = JSON.parse(readFileSync(planFile, "utf8"));
	const file = path.join(path.dirname(path.resolve(planFile)), "chapters.json");
	// Stage matches hunks by position only, so newer code could slip in under
	// text written for older code.
	if (plan.pr && pullRequest(String(plan.pr)).headRefOid !== plan.head) throw new Error("The PR has moved on again since this plan. Run plan again.");
	const res = spawnSync(stageBin(), ["show", ...plan.scopeArgs, file], { stdio: "inherit" });
	process.exitCode = res.status ?? 1;
}

function report(value) {
	process.stdout.write(`${JSON.stringify(value, null, 1)}\n`);
}

async function main() {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			pr: { type: "string" },
			base: { type: "string" },
			compare: { type: "string" },
			run: { type: "string" },
			out: { type: "string" },
			force: { type: "boolean" },
		},
	});
	const [command, ...rest] = positionals;
	if (command === "plan") await planCommand(values);
	else if (command === "apply") applyCommand(rest);
	else if (command === "show") showCommand(rest);
	else throw new Error("Usage: stage-refresh <plan|apply|show>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main().catch((err) => {
		process.stderr.write(`${err.message}\n`);
		process.exitCode = 1;
	});
}
