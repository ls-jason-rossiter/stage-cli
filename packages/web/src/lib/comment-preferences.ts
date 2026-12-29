import { useLocalStorage } from "./use-local-storage";

export const COMMENT_START_REVIEW_STORAGE_KEY = "comment-startReview";

export interface CommentAvailability {
	canWriteToGitHub: boolean;
	hasPendingReview: boolean;
}

export interface CommentControls {
	startReview: boolean;
	showStartReview: boolean;
}

/**
 * Resolves the stored preference against the GitHub state fetched for this run.
 * GitHub permits a current-head comment to join an older pending review, so an
 * existing review is always reused.
 */
export function resolveCommentControls(
	startReview: boolean,
	{ canWriteToGitHub, hasPendingReview }: CommentAvailability,
): CommentControls {
	return {
		startReview: hasPendingReview || startReview,
		showStartReview: canWriteToGitHub && !hasPendingReview,
	};
}

export function useCommentPreferences() {
	const [startReview, setStartReview] = useLocalStorage(COMMENT_START_REVIEW_STORAGE_KEY, true);
	return { startReview, setStartReview };
}
