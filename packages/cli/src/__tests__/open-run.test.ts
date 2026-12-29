import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { closeDb, getDb } from "../db/client.js";
import { chapterRun } from "../db/schema/index.js";
import { insertChaptersFile } from "../runs/import-chapters.js";
import { openRun } from "../show.js";
import { makeFixture, makeRepoContext } from "./fixtures.js";

const openBrowser = vi.hoisted(() => vi.fn());
vi.mock("open", () => ({ default: openBrowser }));

let tmpDir: string;

vi.mock("../db/path.js", () => ({ getDbPath: () => path.join(tmpDir, "db.sqlite") }));

beforeEach(async () => {
	tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "stage-cli-open-run-"));
	openBrowser.mockReset();
	closeDb();
});

afterEach(async () => {
	closeDb();
	vi.restoreAllMocks();
	await fs.rm(tmpDir, { recursive: true, force: true });
});

it("reopens a saved run without importing it again", async () => {
	vi.spyOn(process.stdout, "write").mockReturnValue(true);
	const { runId } = insertChaptersFile(getDb(), makeFixture(), makeRepoContext());

	const closed = openRun(runId);
	await vi.waitFor(() => expect(openBrowser).toHaveBeenCalledOnce());
	const url = String(openBrowser.mock.calls[0]?.[0]);
	expect(url).toContain(`/runs/${runId}`);
	expect(getDb().select().from(chapterRun).all()).toHaveLength(1);

	process.emit("SIGTERM");
	await closed;
	await expect(fetch(url)).rejects.toThrow();
});

it("says when the run isn't saved for this repository", async () => {
	await expect(openRun("missing")).rejects.toThrow("Run missing not found in this repository.");
	expect(openBrowser).not.toHaveBeenCalled();
});
