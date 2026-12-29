import type { GitHubOutdatedReviewThread } from "@stagereview/types/review";
import { ChevronRight, History } from "lucide-react";
import { useState } from "react";
import { ReviewCommentDiffPreview } from "@/components/conversation/review-comment-diff-preview";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { COMMENT_SIDE, type CommentSide, DIFF_SIDE, type DiffSide } from "@/lib/diff-types";
import { useReviewContext } from "@/lib/review-context";
import { cn } from "@/lib/utils";
import { ReviewThreadView } from "./review-thread";

function toCommentSide(side: DiffSide): CommentSide {
	return side === DIFF_SIDE.DELETIONS ? COMMENT_SIDE.LEFT : COMMENT_SIDE.RIGHT;
}

interface OutdatedCommentsProps {
	threads: readonly GitHubOutdatedReviewThread[];
	/** Set when no chapter shows the threads' files. */
	isWithoutChapter?: boolean;
	className?: string;
}

/** PR comments that have no line in the diff on screen, with the code they were made on. */
export function OutdatedComments({
	threads,
	isWithoutChapter = false,
	className,
}: OutdatedCommentsProps) {
	const { drift } = useReviewContext();
	const openCount = threads.filter((thread) => !thread.isResolved).length;
	// Follows the threads until the reader chooses, so late-loading ones still open it.
	const [userOpen, setUserOpen] = useState<boolean | null>(null);
	const isOpen = userOpen ?? openCount > 0;

	if (threads.length === 0) return null;

	const title = drift ? "Comments on this PR" : "Outdated comments";
	const reason = isWithoutChapter
		? "These are on files that no chapter shows."
		: drift
			? "The PR has moved on, so these can't be matched to the code below."
			: "The code these were made on has since changed.";

	return (
		<Collapsible
			open={isOpen}
			onOpenChange={setUserOpen}
			className={cn("rounded-lg border bg-muted/30", className)}
		>
			<CollapsibleTrigger className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-accent/50">
				<ChevronRight
					className={cn("size-4 shrink-0 text-muted-foreground", isOpen && "rotate-90")}
					aria-hidden="true"
				/>
				<History className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				<span className="font-semibold">{title}</span>
				<span className="text-muted-foreground">
					{openCount} open, {threads.length - openCount} resolved
				</span>
			</CollapsibleTrigger>
			<CollapsibleContent className="space-y-4 px-3 pb-3">
				<p className="text-muted-foreground text-sm">
					{reason} The original code is shown with each.
				</p>
				{threads.map((thread) => (
					<OutdatedThread key={thread.id} thread={thread} />
				))}
			</CollapsibleContent>
		</Collapsible>
	);
}

function OutdatedThread({ thread }: { thread: GitHubOutdatedReviewThread }) {
	const { originalLine, originalStartLine } = thread;
	const lines =
		originalStartLine !== null && originalStartLine !== originalLine
			? `lines ${originalStartLine}-${originalLine}`
			: `line ${originalLine}`;
	return (
		<article className="space-y-2">
			<p className="break-all text-muted-foreground text-xs">
				<span className="font-mono text-foreground">{thread.filePath}</span>, originally {lines}
			</p>
			{!thread.isResolved && thread.diffHunk !== "" && (
				<div className="overflow-hidden rounded-md border">
					<ReviewCommentDiffPreview
						thread={{
							path: thread.filePath,
							side: toCommentSide(thread.side),
							startSide: toCommentSide(thread.startSide),
							diffPreview: {
								diffHunk: thread.diffHunk,
								line: originalLine,
								startLine: originalStartLine,
							},
						}}
					/>
				</div>
			)}
			<ReviewThreadView model={{ thread, githubAnchorEligible: false }} />
		</article>
	);
}
