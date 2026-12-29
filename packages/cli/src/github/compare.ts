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
