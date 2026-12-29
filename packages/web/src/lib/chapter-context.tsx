import type { Chapter } from "@stagereview/types/chapters";
import type { GitHubOutdatedReviewThread, ReviewThread } from "@stagereview/types/review";
import { createContext, type ReactNode, use, useMemo } from "react";
import {
	buildChapterCommentCountsMap,
	buildHunkRangeIndex,
	buildRenameMap,
	type PlacedOutdatedThreads,
	placeOutdatedThreads,
} from "./comment-counts";
import { filterFilesForChapter } from "./filter-files-for-chapter";
import { parsePatchToFileDiffs } from "./parse-diff";
import { useReviewContext } from "./review-context";
import { useChapters } from "./use-chapters";
import { useDiffPatch } from "./use-diff-patch";

export interface ChapterLineCounts {
	linesAdded: number;
	linesDeleted: number;
}

interface ChapterContextValue {
	runId: string;
	chapters: readonly Chapter[];
	chapterLineCountsMap: ReadonlyMap<string, ChapterLineCounts>;
	// Threads matched to each chapter's hunk ranges, keyed by chapter id.
	chapterCommentCounts: ReadonlyMap<string, number>;
	// Threads with no line in this diff, matched to the chapter showing their file.
	outdatedThreads: PlacedOutdatedThreads<GitHubOutdatedReviewThread>;
}

const NO_OUTDATED_THREADS: PlacedOutdatedThreads<GitHubOutdatedReviewThread> = {
	byChapter: new Map(),
	withoutChapter: [],
};

function isOutdatedReviewThread(thread: ReviewThread): thread is GitHubOutdatedReviewThread {
	return "originalLine" in thread;
}

const ChapterContext = createContext<ChapterContextValue | null>(null);

function buildChapterLineCountsMap(
	chapters: readonly Chapter[],
	patch: string | undefined,
): ReadonlyMap<string, ChapterLineCounts> {
	const map = new Map<string, ChapterLineCounts>();
	if (!patch) return map;
	for (const chapter of chapters) {
		const entries = filterFilesForChapter(patch, chapter.hunkRefs);
		let linesAdded = 0;
		let linesDeleted = 0;
		for (const entry of entries) {
			linesAdded += entry.file.additions;
			linesDeleted += entry.file.deletions;
		}
		map.set(chapter.id, { linesAdded, linesDeleted });
	}
	return map;
}

export function ChapterProvider({ runId, children }: { runId: string; children: ReactNode }) {
	const { data: chaptersData } = useChapters(runId);
	const { data: diffData } = useDiffPatch(runId);
	const { threads } = useReviewContext();

	const chapters = useMemo<readonly Chapter[]>(() => {
		if (!chaptersData?.chapters) return [];
		return [...chaptersData.chapters].sort((a, b) => a.order - b.order);
	}, [chaptersData?.chapters]);

	const chapterLineCountsMap = useMemo(
		() => buildChapterLineCountsMap(chapters, diffData?.patch),
		[chapters, diffData?.patch],
	);

	const fileDiffs = useMemo(
		() => (diffData?.patch ? parsePatchToFileDiffs(diffData.patch) : []),
		[diffData?.patch],
	);
	const hunkRangeIndex = useMemo(() => buildHunkRangeIndex(fileDiffs), [fileDiffs]);

	const isLoaded = diffData !== undefined && chapters.length > 0;
	const outdatedThreads = useMemo(
		() =>
			isLoaded
				? placeOutdatedThreads(
						chapters,
						hunkRangeIndex,
						buildRenameMap(fileDiffs),
						threads.filter(isOutdatedReviewThread),
					)
				: NO_OUTDATED_THREADS,
		[isLoaded, chapters, hunkRangeIndex, fileDiffs, threads],
	);

	const chapterCommentCounts = useMemo(
		() => buildChapterCommentCountsMap(chapters, hunkRangeIndex, threads, outdatedThreads),
		[chapters, hunkRangeIndex, threads, outdatedThreads],
	);

	const value = useMemo<ChapterContextValue>(
		() => ({ runId, chapters, chapterLineCountsMap, chapterCommentCounts, outdatedThreads }),
		[runId, chapters, chapterLineCountsMap, chapterCommentCounts, outdatedThreads],
	);

	return <ChapterContext value={value}>{children}</ChapterContext>;
}

export function useChapterContext(): ChapterContextValue {
	const ctx = use(ChapterContext);
	if (!ctx) {
		throw new Error("useChapterContext must be used within a ChapterProvider");
	}
	return ctx;
}
