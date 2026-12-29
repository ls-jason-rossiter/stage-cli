import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "@/components/ui/sonner";
import { CommentMarkdownEditor } from "./comment-markdown-editor";

interface CheckboxControl {
	checked: boolean;
	disabled?: boolean;
	onCheckedChange?: (checked: boolean) => void;
}

interface CommentFormControls {
	startReview?: CheckboxControl;
}

interface CommentFormProps {
	/** Label for the primary submit button (e.g. "Comment", "Reply", "Update"). */
	label: string;
	onSubmit: (body: string) => void | Promise<void>;
	onCancel: () => void;
	placeholder?: string;
	error?: string | null;
	/** Pre-fill the textarea when editing an existing comment. */
	initialBody?: string;
	/** Reports each edit so a parent can persist an in-progress draft across remounts. */
	onBodyChange?: (body: string) => void;
	autoFocus?: boolean;
	/** Compact destination/review choices shown in the editor footer. */
	controls?: CommentFormControls;
	/** Why the comment can't be sent right now. Keeps the text but blocks submitting. */
	blockedReason?: string | null;
	/** Enables suggested changes for a new line-anchored GitHub comment. */
	allowsSuggestedChanges?: boolean;
}

export function CommentForm({
	label,
	onSubmit,
	onCancel,
	placeholder = "Leave a comment",
	error,
	initialBody,
	onBodyChange,
	autoFocus = true,
	controls,
	blockedReason = null,
	allowsSuggestedChanges = false,
}: CommentFormProps) {
	const [body, setBody] = useState(initialBody ?? "");
	const [isSubmitting, setIsSubmitting] = useState(false);
	const startReviewId = useId();
	const textareaRef = useRef<HTMLTextAreaElement>(null);
	const submittingRef = useRef(false);
	const hasContent = body.trim().length > 0;

	useEffect(() => {
		if (!autoFocus) return;
		const textarea = textareaRef.current;
		if (!textarea) return;
		textarea.focus();
		textarea.selectionStart = textarea.value.length;
		textarea.selectionEnd = textarea.value.length;
	}, [autoFocus]);

	// Losing GitHub access mid-edit (e.g. the PR gained a commit) unmounts reply and
	// edit forms from above, so hand the text back rather than dropping it.
	const persistsDraft = onBodyChange !== undefined;
	const unsentRef = useRef<string | null>(null);
	unsentRef.current =
		persistsDraft || !hasContent || body === (initialBody ?? "") ? null : body.trim();
	const cancelledRef = useRef(false);
	const mountedRef = useRef(true);
	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			if (cancelledRef.current || submittingRef.current || unsentRef.current === null) return;
			offerUnsentText(unsentRef.current);
		};
	}, []);

	function cancel() {
		cancelledRef.current = true;
		onCancel();
	}

	async function runSubmit() {
		const trimmed = body.trim();
		if (!trimmed || submittingRef.current || blockedReason !== null) return;
		submittingRef.current = true;
		setIsSubmitting(true);
		try {
			await onSubmit(trimmed);
			setBody("");
		} catch {
			// The caller surfaces the error; preserve the body so the user can retry.
			if (!mountedRef.current && !persistsDraft) offerUnsentText(trimmed);
		} finally {
			submittingRef.current = false;
			setIsSubmitting(false);
		}
	}

	function handleKeyDown(e: KeyboardEvent) {
		if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
			e.preventDefault();
			void runSubmit();
		}
		if (e.key === "Escape") {
			e.preventDefault();
			cancel();
		}
	}

	return (
		<div className="animate-in fade-in-0 slide-in-from-bottom-1 duration-150">
			<CommentMarkdownEditor
				value={body}
				onChange={(value) => {
					setBody(value);
					onBodyChange?.(value);
				}}
				textareaRef={textareaRef}
				disabled={isSubmitting}
				placeholder={placeholder}
				onKeyDown={handleKeyDown}
				minRows={2}
				maxRows={12}
				className="rounded-xl border border-border bg-card transition-shadow has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-ring/20"
				textareaClassName="max-h-[12rem] overflow-y-auto"
				previewClassName="max-h-[12rem] overflow-y-auto"
				showSuggestion={allowsSuggestedChanges}
			>
				{error && <p className="mt-2 text-destructive text-xs">{error}</p>}
				{blockedReason && (
					<p className="mt-2 text-amber-700 text-xs dark:text-amber-400">
						{blockedReason} Your text is still here to copy.
					</p>
				)}
				<div className="mt-2 flex items-center justify-between gap-2">
					<div className="flex items-center gap-3">
						{controls?.startReview && (
							<FormCheckbox
								id={startReviewId}
								label="Start a review"
								control={controls.startReview}
								disabled={isSubmitting}
							/>
						)}
					</div>
					<div className="flex items-center gap-2">
						<Button variant="ghost" size="sm" onClick={cancel} disabled={isSubmitting}>
							Cancel
						</Button>
						<Button
							size="sm"
							variant={hasContent ? "default" : "secondary"}
							onClick={() => void runSubmit()}
							disabled={!hasContent || isSubmitting || blockedReason !== null}
						>
							{isSubmitting ? "Submitting…" : label}
						</Button>
					</div>
				</div>
			</CommentMarkdownEditor>
		</div>
	);
}

function offerUnsentText(text: string) {
	toast.warning("Your comment wasn't sent", {
		description: text.length > 120 ? `${text.slice(0, 120)}…` : text,
		duration: Number.POSITIVE_INFINITY,
		closeButton: true,
		action: {
			label: "Copy text",
			onClick: () => {
				void navigator.clipboard.writeText(text).catch(() => offerUnsentText(text));
			},
		},
	});
}

function FormCheckbox({
	id,
	label,
	control,
	disabled,
}: {
	id: string;
	label: string;
	control: CheckboxControl;
	disabled: boolean;
}) {
	return (
		<label
			htmlFor={id}
			className="flex cursor-pointer select-none items-center gap-1.5 has-[:disabled]:cursor-not-allowed"
		>
			<Checkbox
				id={id}
				checked={control.checked}
				onCheckedChange={(checked) => control.onCheckedChange?.(checked === true)}
				disabled={disabled || control.disabled}
			/>
			<span className="text-muted-foreground text-xs">{label}</span>
		</label>
	);
}
