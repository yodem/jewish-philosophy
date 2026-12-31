"use client";

import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addCommentAction, addThreadAction } from "@/data/action";
import { useActionState } from "react";
import { trackCommentSubmission } from "@/lib/analytics";
import { CommentType, COMMENT_LABELS, COMMENT_FORM_LABELS } from "@/constants/comments";
import { useSnackbar } from 'notistack';
import { useFocusFirstInvalid, useSubmissionKey, useSubmitGuard } from "@/hooks/use-form-ux";

const initialState: {
  zodErrors: Record<string, string[]> | null;
  strapiErrors: string;
  successMessage: string;
  errorMessage: string;
  values?: Record<string, string>;
} = {
  zodErrors: null,
  strapiErrors: "",
  successMessage: "",
  errorMessage: "",
};

interface CommentFormProps {
  responsaSlug?: string;
  blogSlug?: string;
  onCommentAdded?: () => void;
  commentType?: CommentType;
  parentCommentSlug?: string;
  isThread?: boolean;
  onCancel?: () => void;
  isOpen?: boolean;
  showHeader?: boolean;
}

export default function CommentForm({
  responsaSlug,
  blogSlug,
  onCommentAdded,
  commentType = 'responsa',
  parentCommentSlug,
  isThread = false,
  onCancel,
  isOpen = true,
  showHeader = false
}: CommentFormProps) {
  const action = isThread ? addThreadAction : addCommentAction;
  const [state, formAction, isPending] = useActionState(action, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const lastHandledStateRef = useRef<typeof state | null>(null);
  const { enqueueSnackbar } = useSnackbar();
  const uid = useId();
  const [submissionKey, setSubmissionKey] = useSubmissionKey(state);
  const handleSubmit = useSubmitGuard(isPending, state, setSubmissionKey);
  useFocusFirstInvalid(formRef, state);

  // Handle successful comment submission. Keyed on the state object, not the message text:
  // every success carries the same message, so comparing text skipped the 2nd+ submission.
  useEffect(() => {
    if (state.successMessage && state !== lastHandledStateRef.current) {
      lastHandledStateRef.current = state;
      // Call the callback to refresh comments
      onCommentAdded?.();

      // Show success notification
      if (isThread) {
        // Show reply success notification for threads
        enqueueSnackbar(
          commentType === 'blog' ? 'המענה נשלח בהצלחה!' : 'התשובה למענה נשלחה בהצלחה!',
          { variant: 'success' }
        );
        // Hide form after showing notification
        setTimeout(() => {
          onCancel?.();
        }, 500);
      } else {
        // Show success notification for main comments
        enqueueSnackbar(
          commentType === 'blog' ? 'התגובה נשלחה בהצלחה!' : 'התשובה נשלחה בהצלחה!',
          { variant: 'success' }
        );
      }

      // Track successful comment submission
      trackCommentSubmission(commentType === 'blog' ? 'Blog Comment' : 'Responsa Comment', 0);
    }
  }, [state, onCommentAdded, commentType, isThread, onCancel, enqueueSnackbar]);

  const currentLabels = COMMENT_FORM_LABELS[commentType];
  const headerLabels = COMMENT_LABELS[commentType];

  // Don't render anything if the form is not open
  if (!isOpen) {
    return null;
  }

  return (
    <div className="bg-muted dark:bg-card p-6 rounded-lg relative">
      {showHeader && (
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-xl font-bold">
            {headerLabels.addCommentFull}
          </h3>
          {onCancel && (
            <Button
              type="button"
              onClick={onCancel}
              variant="ghost"
              size="sm"
              className="text-muted-foreground hover:text-foreground"
            >
              ביטול
            </Button>
          )}
        </div>
      )}


      <form ref={formRef} action={formAction} onSubmit={handleSubmit} noValidate className="space-y-4">
        <input type="hidden" name="submissionKey" value={submissionKey} readOnly />
        {responsaSlug && <input type="hidden" name="responsaSlug" value={responsaSlug} />}
        {blogSlug && <input type="hidden" name="blogSlug" value={blogSlug} />}
        {isThread && parentCommentSlug && <input type="hidden" name="parentCommentSlug" value={parentCommentSlug} />}

        <div>
          <label htmlFor="answerer" className="block text-sm font-medium mb-1">
            {currentLabels.nameLabel}
          </label>
          <Input
            id="answerer"
            name="answerer"
            defaultValue={state.values?.answerer ?? ""}
            required
            aria-required="true"
            aria-invalid={state.zodErrors?.answerer ? true : undefined}
            aria-describedby={state.zodErrors?.answerer ? `${uid}-answerer-error` : undefined}
            placeholder={currentLabels.namePlaceholder}
            className={state.zodErrors?.answerer ? "border-destructive" : ""}
          />
          {state.zodErrors?.answerer && (
            <p id={`${uid}-answerer-error`} className="text-destructive text-sm mt-1">{state.zodErrors.answerer[0]}</p>
          )}
        </div>

        <div>
          <label htmlFor="answer" className="block text-sm font-medium mb-1">
            {currentLabels.contentLabel}
          </label>
          <textarea
            id="answer"
            name="answer"
            defaultValue={state.values?.answer ?? ""}
            required
            aria-required="true"
            aria-invalid={state.zodErrors?.answer ? true : undefined}
            aria-describedby={state.zodErrors?.answer ? `${uid}-answer-error` : undefined}
            rows={6}
            placeholder={currentLabels.contentPlaceholder}
            className={`w-full rounded-md border ${
              state.zodErrors?.answer ? "border-destructive" : "border-border"
            } p-2 bg-card dark:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring`}
          />
          {state.zodErrors?.answer && (
            <p id={`${uid}-answer-error`} className="text-destructive text-sm mt-1">{state.zodErrors.answer[0]}</p>
          )}
        </div>



        <div className={isThread ? "flex gap-2" : ""}>
          <Button
            type="submit"
            disabled={isPending}
            className={isThread ? "flex-1" : "w-full"}
          >
            {currentLabels.submitButton}
          </Button>
          {isThread && onCancel && (
            <Button type="button" variant="outline" onClick={onCancel} className="flex-1">
              ביטול
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
