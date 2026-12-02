"use client";

import { useState, useEffect, useId, useRef } from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { submitQuestionAction } from "@/data/action";
import { SnackbarProvider, useSnackbar } from 'notistack';
import { useFocusFirstInvalid, useSubmissionKey, useSubmitGuard } from "@/hooks/use-form-ux";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

const initialState: {
  zodErrors: Record<string, string[]> | null;
  strapiErrors: string;
  successMessage: string;
  errorMessage: string;
  values?: Record<string, string>;
  slug?: string;
} = {
  zodErrors: null,
  strapiErrors: "",
  successMessage: "",
  errorMessage: "",
};

function SubmitButton() {
  const { pending } = useFormStatus();

  return (
    <Button
      type="submit"
      disabled={pending}
      className="w-auto text-white"
    >
      {pending ? "שולחים שאלה..." : "שלחו שאלה"}
    </Button>
  );
}

function QuestionFormInner() {
  const router = useRouter();
  const [state, formAction, isPending] = useActionState(submitQuestionAction, initialState);
  const [showForm, setShowForm] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  // Values echoed back by a failed submit only apply to the open form that produced them;
  // reopening after "cancel" starts empty.
  const [baselineState, setBaselineState] = useState(state);
  const formRef = useRef<HTMLFormElement>(null);
  const uid = useId();
  const { enqueueSnackbar } = useSnackbar();
  const [submissionKey, setSubmissionKey] = useSubmissionKey(state);
  const handleSubmit = useSubmitGuard(isPending, state, setSubmissionKey);
  useFocusFirstInvalid(formRef, state);
  const values = state === baselineState ? undefined : state.values;
  const errors = state.zodErrors;
  const invalid = (field: string) => (errors?.[field] ? true : undefined);
  const describedBy = (field: string) => (errors?.[field] ? `${uid}-${field}-error` : undefined);

  useEffect(() => {
    if (state === initialState) return;
    if (state.successMessage) {
      enqueueSnackbar(state.successMessage, { variant: 'success' });
      setDialogOpen(true);
    }
    if (state.errorMessage || state.strapiErrors) {
      enqueueSnackbar(state.errorMessage || state.strapiErrors, { variant: 'error' });
    }
  }, [state, enqueueSnackbar]);

  const handleDialogConfirm = () => {
    setDialogOpen(false);
    if (state.slug) {
      router.push(`/responsa/${state.slug}`);
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto rounded-lg p-6 mt-8 shadow-sm bg-card border border-border">
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>לעבור לעמוד השאלה?</DialogTitle>
            <DialogDescription>
              השאלה נשלחה בהצלחה! האם תרצו לעבור לעמוד השאלה?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>לא, תודה</Button>
            <Button onClick={handleDialogConfirm}>כן, עברו לעמוד השאלה</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {!showForm ? (
        <div className="text-center">
          <h3 className="text-xl font-semibold mb-4">יש לכם שאלה?</h3>
          <p className="mb-6 text-muted-foreground">
            שלחו את שאלתכם ונשיב בהקדם האפשרי.
          </p>
          <Button onClick={() => { setBaselineState(state); setShowForm(true); }}>שאלו שאלה חדשה</Button>
        </div>
      ) : (
        <>
          <h3 className="text-xl font-semibold mb-6">שאלו שאלה חדשה</h3>
          <form ref={formRef} action={formAction} onSubmit={handleSubmit} noValidate className="space-y-4">
            <input type="hidden" name="submissionKey" value={submissionKey} readOnly />
            <div>
              <label htmlFor="title" className="block text-sm font-medium mb-1">
                כותרת
              </label>
              <Input
                id="title"
                name="title"
                required
                aria-required="true"
                defaultValue={values?.title ?? ""}
                aria-invalid={invalid("title")}
                aria-describedby={describedBy("title")}
                placeholder="הכניסו כותרת קצרה ומתומצתת"
                className={`w-full px-4 py-3 rounded-lg border border-input focus:border-primary focus:ring-2 focus:ring-ring/20 outline-none transition-all text-foreground bg-background ${state.zodErrors?.title ? "border-destructive" : ""}`}
              />
              {state.zodErrors?.title && (
                <p id={`${uid}-title-error`} className="text-destructive text-sm mt-1">{state.zodErrors.title[0]}</p>
              )}
            </div>
            <div>
              <label htmlFor="questioneer" className="block text-sm font-medium mb-1">
                שם השואל
              </label>
              <Input
                id="questioneer"
                name="questioneer"
                required
                aria-required="true"
                defaultValue={values?.questioneer ?? ""}
                aria-invalid={invalid("questioneer")}
                aria-describedby={describedBy("questioneer")}
                placeholder="הכניסו את שמכם"
                className={`w-full ${state.zodErrors?.questioneer ? "border-destructive" : ""} bg-background text-foreground focus:ring-2 focus:ring-ring/20 focus:border-primary transition-all`}
              />
              {state.zodErrors?.questioneer && (
                <p id={`${uid}-questioneer-error`} className="text-destructive text-sm mt-1">{state.zodErrors.questioneer[0]}</p>
              )}
            </div>
            <div>
              <label htmlFor="questioneerEmail" className="block text-sm font-medium mb-1">
                כתובת אימייל <span className="text-muted-foreground">(אופציונלי)</span>
              </label>
              <Input
                id="questioneerEmail"
                name="questioneerEmail"
                type="email"
                defaultValue={values?.questioneerEmail ?? ""}
                aria-invalid={invalid("questioneerEmail")}
                aria-describedby={describedBy("questioneerEmail")}
                placeholder="הכניסו את כתובת האימייל שלכם (אופציונלי)"
                className={`w-full ${state.zodErrors?.questioneerEmail ? "border-destructive" : ""} bg-background text-foreground focus:ring-2 focus:ring-ring/20 focus:border-primary transition-all`}
              />
              {state.zodErrors?.questioneerEmail && (
                <p id={`${uid}-questioneerEmail-error`} className="text-destructive text-sm mt-1">{state.zodErrors.questioneerEmail[0]}</p>
              )}
              <p className="text-xs text-muted-foreground mt-1">אם תזינו כתובת אימייל, נשלח אליכם התראה כאשר תתקבל תשובה לשאלה</p>
            </div>
            <div>
              <label htmlFor="content" className="block text-sm font-medium mb-1">
                תוכן השאלה
              </label>
              <textarea
                id="content"
                name="content"
                defaultValue={values?.content ?? ""}
                required
                aria-required="true"
                aria-invalid={invalid("content")}
                aria-describedby={describedBy("content")}
                rows={6}
                placeholder="הסבירו את השאלה שלכם בפירוט"
                className={`w-full px-4 py-3 rounded-lg border border-input focus:border-primary focus:ring-2 focus:ring-ring/20 outline-none transition-all text-foreground bg-background resize-none ${
                  state.zodErrors?.content ? "border-destructive" : ""
                }`}
              />
              {state.zodErrors?.content && (
                <p id={`${uid}-content-error`} className="text-destructive text-sm mt-1">{state.zodErrors.content[0]}</p>
              )}
            </div>
            <div className="flex justify-between items-center gap-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowForm(false)}
              >
                ביטול
              </Button>
              <SubmitButton />
            </div>
          </form>
        </>
      )}
    </div>
  );
}

export default function QuestionForm() {
  return (
    <SnackbarProvider maxSnack={3} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
      <QuestionFormInner />
    </SnackbarProvider>
  );
}
