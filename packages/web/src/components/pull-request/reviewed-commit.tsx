import type { ChapterRun } from "@stagereview/types/chapters";
import { GitCommitHorizontal } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatTimeAgo } from "@/lib/format";
import { useReviewContext } from "@/lib/review-context";
import { shortSha } from "@/lib/review-status";
import { cn } from "@/lib/utils";

/** The commit this review was made against, highlighted once the PR moves past it. */
export function ReviewedCommit({ run }: { run: ChapterRun }) {
	const { drift } = useReviewContext();
	const sha = (
		<code className={cn("text-xs", run.commitUrl && "underline-offset-2 hover:underline")}>
			{shortSha(run.headSha)}
		</code>
	);
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<span
					className={cn(
						"inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-sm",
						drift ? "bg-amber-500/15 text-amber-700 dark:text-amber-400" : "text-muted-foreground",
					)}
				>
					<GitCommitHorizontal className="size-3.5" aria-hidden="true" />
					Reviewed at{" "}
					{run.commitUrl ? (
						<a href={run.commitUrl} target="_blank" rel="noopener noreferrer">
							{sha}
						</a>
					) : (
						sha
					)}
					{run.includesUncommitted && " + uncommitted changes"}
				</span>
			</TooltipTrigger>
			<TooltipContent>
				<p className="font-mono">{run.headSha}</p>
				<p>
					Review made {formatTimeAgo(run.generatedAt)} ({new Date(run.generatedAt).toLocaleString()}
					)
				</p>
				{drift && <p>The PR is now at {shortSha(drift.headSha)}</p>}
			</TooltipContent>
		</Tooltip>
	);
}
