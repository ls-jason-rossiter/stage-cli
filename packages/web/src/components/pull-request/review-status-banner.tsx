import { REVIEW_WRITE_BLOCK } from "@stagereview/types/review";
import { Copy, ExternalLink, Info, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useReviewContext } from "@/lib/review-context";
import {
	driftTitle,
	isReviewOutdated,
	refreshPrompt,
	shortSha,
	writeBlockMessage,
} from "@/lib/review-status";

const WARNING_CN =
	"border-amber-500/60 bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100";

/** Says when the review no longer matches the PR, and why commenting is off. */
export function ReviewStatusBanner() {
	const { drift, writeBlock } = useReviewContext();

	if (drift) {
		const outdated = isReviewOutdated(drift);
		const copyPrompt = () =>
			navigator.clipboard.writeText(refreshPrompt(drift.prNumber)).then(
				() => toast.success("Copied. Paste it to your coding agent."),
				() => toast.error("Couldn't copy the update prompt"),
			);
		return (
			<div
				role="alert"
				className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border px-4 py-3 text-sm ${WARNING_CN}`}
			>
				<TriangleAlert className="size-5 shrink-0" aria-hidden="true" />
				<div className="min-w-0 flex-1 basis-72">
					<p className="font-semibold">{driftTitle(drift)}</p>
					<p>
						Reviewed at <code>{shortSha(drift.reviewedSha)}</code>, PR is now at{" "}
						<code>{shortSha(drift.headSha)}</code>. Commenting is off until they match.
					</p>
				</div>
				<div className="flex shrink-0 items-center gap-2">
					<Button asChild variant="outline" size="sm">
						<a href={drift.compareUrl} target="_blank" rel="noopener noreferrer">
							<ExternalLink className="size-3.5" />
							See changes
						</a>
					</Button>
					{outdated && (
						<Button size="sm" onClick={copyPrompt}>
							<Copy className="size-3.5" />
							Copy update prompt
						</Button>
					)}
				</div>
			</div>
		);
	}

	if (writeBlock === null) return null;
	const isWarning = writeBlock === REVIEW_WRITE_BLOCK.BASE_MOVED;
	const Icon = isWarning ? TriangleAlert : Info;
	return (
		<div
			role="status"
			className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
				isWarning ? WARNING_CN : "border-border bg-muted text-muted-foreground"
			}`}
		>
			<Icon className="size-4 shrink-0" aria-hidden="true" />
			{writeBlockMessage(writeBlock)}
		</div>
	);
}
