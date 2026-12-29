import { CHAPTER_CHANGE, type ChapterChange } from "@/lib/chapter-change";
import { cn } from "@/lib/utils";

const CHANGE_COLORS: Record<ChapterChange, string> = {
	[CHAPTER_CHANGE.UPDATED]: "bg-blue-600 text-white",
	[CHAPTER_CHANGE.NEW]: "bg-violet-600 text-white",
};

/** Row edge matching the badge, for scanning a list of chapters. */
export const CHANGE_EDGE_COLORS: Record<ChapterChange, string> = {
	[CHAPTER_CHANGE.UPDATED]: "bg-blue-600",
	[CHAPTER_CHANGE.NEW]: "bg-violet-600",
};

/** Marks a chapter whose code or text changed in the last refresh. */
export function ChapterChangeBadge({
	change,
	isViewed = false,
	className,
}: {
	change: ChapterChange;
	isViewed?: boolean;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center rounded px-1.5 py-1 font-bold text-[0.625rem] uppercase leading-none tracking-wide",
				isViewed ? "bg-muted text-muted-foreground" : CHANGE_COLORS[change],
				className,
			)}
		>
			{change}
		</span>
	);
}
