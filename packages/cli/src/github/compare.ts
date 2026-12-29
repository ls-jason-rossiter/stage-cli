import { DRIFT_RELATION, type DriftRelation } from "@stagereview/types/review";
import { z } from "zod";
import { ghReadOrThrow } from "./exec.js";
import type { GitHubRepo } from "./repo.js";

const FAILURE_TTL_MS = 60_000;

const CompareSchema = z.object({
	status: z.enum(["ahead", "behind", "diverged", "identical"]),
	ahead_by: z.number().int().nonnegative(),
});

export interface CommitComparison {
	relation: DriftRelation;
	newCommits: number;
}

const UNKNOWN: CommitComparison = { relation: DRIFT_RELATION.UNKNOWN, newCommits: 0 };

// The review is polled, but two fixed commits always compare the same. Failures
// expire so a transient error, or a commit pushed later, gets another look.
const cache = new Map<string, { value: CommitComparison; expiresAt: number }>();

/** How `head` relates to `base`. Never throws: drift is still worth reporting without a count. */
export async function compareCommits(
	repoRoot: string,
	repo: GitHubRepo,
	base: string,
	head: string,
): Promise<CommitComparison> {
	const path = `repos/${repo.owner}/${repo.repo}/compare/${base}...${head}`;
	const cached = cache.get(path);
	if (cached && cached.expiresAt > Date.now()) return cached.value;
	try {
		const raw = await ghReadOrThrow(
			["api", `${path}?per_page=1`, "--jq", "{status, ahead_by}"],
			repoRoot,
		);
		const { status, ahead_by } = CompareSchema.parse(JSON.parse(raw));
		const value = status === "identical" ? UNKNOWN : { relation: status, newCommits: ahead_by };
		cache.set(path, { value, expiresAt: Number.POSITIVE_INFINITY });
		return value;
	} catch {
		cache.set(path, { value: UNKNOWN, expiresAt: Date.now() + FAILURE_TTL_MS });
		return UNKNOWN;
	}
}

const MAX_COMPARED_FILES = 300;

const ChangedPathsSchema = z.object({
	status: z.string(),
	fileCount: z.number().int().nonnegative(),
	paths: z.array(z.string()),
});

const changedPathsCache = new Map<
	string,
	{ value: ReadonlySet<string> | null; expiresAt: number }
>();

/**
 * Paths whose contents differ between `base` and a later `head`, including both
 * sides of a rename. Null when that can't be known: GitHub compares from the
 * merge base, so after a force-push it misses changes only `base` had, and it
 * cuts long file lists short.
 */
export async function getChangedPaths(
	repoRoot: string,
	repo: GitHubRepo,
	base: string,
	head: string,
): Promise<ReadonlySet<string> | null> {
	const path = `repos/${repo.owner}/${repo.repo}/compare/${base}...${head}`;
	const cached = changedPathsCache.get(path);
	if (cached && cached.expiresAt > Date.now()) return cached.value;
	try {
		const raw = await ghReadOrThrow(
			[
				"api",
				`${path}?per_page=1`,
				"--jq",
				"{status, fileCount: (.files | length), paths: [.files[] | .filename, (.previous_filename // empty)]}",
			],
			repoRoot,
		);
		const { status, fileCount, paths } = ChangedPathsSchema.parse(JSON.parse(raw));
		const isComplete = status === "ahead" && fileCount < MAX_COMPARED_FILES;
		const value = isComplete ? new Set(paths) : null;
		changedPathsCache.set(path, { value, expiresAt: Number.POSITIVE_INFINITY });
		return value;
	} catch {
		changedPathsCache.set(path, { value: null, expiresAt: Date.now() + FAILURE_TTL_MS });
		return null;
	}
}
