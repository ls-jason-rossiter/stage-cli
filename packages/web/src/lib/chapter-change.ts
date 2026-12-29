export const CHAPTER_CHANGE = {
	UPDATED: "Updated",
	NEW: "New",
} as const;
export type ChapterChange = (typeof CHAPTER_CHANGE)[keyof typeof CHAPTER_CHANGE];

/** Splits off the "Updated: " or "New: " marker that `stage-refresh` puts before a title. */
export function splitChapterTitle(title: string): { change: ChapterChange | null; title: string } {
	for (const change of Object.values(CHAPTER_CHANGE)) {
		const prefix = `${change}: `;
		if (title.startsWith(prefix)) return { change, title: title.slice(prefix.length) };
	}
	return { change: null, title };
}
