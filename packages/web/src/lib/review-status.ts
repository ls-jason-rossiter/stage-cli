import {
	DRIFT_RELATION,
	REVIEW_WRITE_BLOCK,
	type ReviewDrift,
	type ReviewWriteBlock,
} from "@stagereview/types/review";

export const NOT_IN_DIFF_MESSAGE = "GitHub only accepts comments on lines in the PR's diff.";

export function shortSha(sha: string): string {
	return sha.slice(0, 7);
}

export function driftTitle(drift: ReviewDrift): string {
	switch (drift.relation) {
		case DRIFT_RELATION.AHEAD:
			return `This PR has ${drift.newCommits} newer ${drift.newCommits === 1 ? "commit" : "commits"}. You're reviewing old code.`;
		case DRIFT_RELATION.DIVERGED:
			return "This PR's history was rewritten. You're reviewing old code.";
		case DRIFT_RELATION.BEHIND:
			return "This review includes commits that aren't on the PR.";
		case DRIFT_RELATION.UNKNOWN:
			return "This review doesn't match the PR's latest commit.";
	}
}

/** Whether re-running the review against the PR would fix the drift. */
export function isReviewOutdated(drift: ReviewDrift): boolean {
	return drift.relation !== DRIFT_RELATION.BEHIND;
}

export function refreshPrompt(prNumber: number): string {
	return `Update the Stage review of PR #${prNumber} to its latest commit.`;
}

/** Why commenting is off, phrased for the reviewer. */
export function writeBlockMessage(block: ReviewWriteBlock): string {
	switch (block) {
		case REVIEW_WRITE_BLOCK.NO_PULL_REQUEST:
			return "Commenting is off because this review isn't linked to a GitHub PR.";
		case REVIEW_WRITE_BLOCK.OFFLINE:
			return "Commenting is off because Stage couldn't reach the PR on GitHub. It will keep trying.";
		case REVIEW_WRITE_BLOCK.UNCOMMITTED:
			return "Commenting is off because this review includes uncommitted changes, which aren't on the PR.";
		case REVIEW_WRITE_BLOCK.HEAD_MOVED:
			return "Commenting is off because this review doesn't match the PR's latest commit.";
		case REVIEW_WRITE_BLOCK.BASE_MOVED:
			return "Commenting is off because the PR's base has changed since this review was made.";
		case REVIEW_WRITE_BLOCK.CLOSED:
			return "Commenting is off because this PR is closed.";
	}
}
