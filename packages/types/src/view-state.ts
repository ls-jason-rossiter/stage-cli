import { z } from "zod";

export const ViewStateSchema = z.object({
	chapterIds: z.array(z.string()),
	keyChangeIds: z.array(z.string()),
	filePaths: z.array(z.string()),
});
export type ViewState = z.infer<typeof ViewStateSchema>;

export const VIEW_SYNC_PROBLEM = {
	/** The PR has changed the file since the reviewed commit, or may have. */
	FILE_CHANGED: "file-changed",
	FAILED: "failed",
} as const;
export type ViewSyncProblem = (typeof VIEW_SYNC_PROBLEM)[keyof typeof VIEW_SYNC_PROBLEM];

/** Response to marking or unmarking: why the change was saved locally but not on GitHub. */
export const ViewSyncResultSchema = z.object({
	syncProblem: z.enum(VIEW_SYNC_PROBLEM).nullish(),
});

export const FileViewBodySchema = z.object({
	path: z.string().min(1),
});
export type FileViewBody = z.infer<typeof FileViewBodySchema>;

/**
 * Body for POST/DELETE /api/chapter-view/:chapterId. `runId` pins the run the
 * user was viewing so GitHub sync targets that run's pull request even when
 * the chapter's externalId fans out across several runs (re-imports of the
 * same scope). Optional so callers addressing a chapter row by uuid — which
 * already identifies its run — can omit it.
 */
export const ChapterViewBodySchema = z.object({
	runId: z.string().min(1).optional(),
});
export type ChapterViewBody = z.infer<typeof ChapterViewBodySchema>;
