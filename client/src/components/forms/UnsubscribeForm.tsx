"use client";

import { unsubscribeAction } from "@/data/action";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardTitle, CardDescription } from "@/components/ui/card";
import { SnackbarProvider, useSnackbar } from 'notistack';
import React, { useRef } from "react";
import { useFocusFirstInvalid, useSubmitGuard } from "@/hooks/use-form-ux";

interface UnsubscribeState {
  zodErrors: Record<string, string[]> | null;
  strapiErrors: string;
  successMessage: string;
  errorMessage: string;
  values?: Record<string, string>;
}

const INITIAL_STATE: UnsubscribeState = {
  zodErrors: null,
  strapiErrors: "",
  errorMessage: "",
  successMessage: "",
};

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      disabled={pending}
      className={`w-full bg-red-600 hover:bg-red-700 text-white ${pending ? "opacity-50 cursor-not-allowed" : ""}`}
    >
      {pending ? "מבטל..." : "ביטול מנוי"}
    </Button>
  );
}

function UnsubscribeFormInner() {
  const [formState, formAction, isPending] = useActionState(
    unsubscribeAction,
    INITIAL_STATE
  );

  const formRef = useRef<HTMLFormElement>(null);
  const handleSubmit = useSubmitGuard(isPending, formState);
  useFocusFirstInvalid(formRef, formState);
  const zodErrors = formState?.zodErrors;
  const errorMessage = formState?.errorMessage || formState?.strapiErrors;
  const successMessage = formState?.successMessage;
  const { enqueueSnackbar } = useSnackbar();

  React.useEffect(() => {
    if (successMessage) {
      enqueueSnackbar(successMessage, { variant: 'success' });
    }
    if (errorMessage) {
      enqueueSnackbar(errorMessage, { variant: 'error' });
    }
  }, [successMessage, errorMessage, enqueueSnackbar]);

  return (
    <Card className="w-full max-w-md mx-auto bg-card/95 shadow-lg">
      <CardContent className="p-6">
        <CardTitle className="text-xl font-semibold mb-2 text-center text-foreground">
          ביטול מנוי
        </CardTitle>
        <CardDescription className="text-muted-foreground mb-6 text-center">
          הזינו את כתובת האימייל שלכם לביטול המנוי
        </CardDescription>

        <form ref={formRef} className="space-y-4" action={formAction} onSubmit={handleSubmit} noValidate>
          <div>
            <Input
              name="email"
              type="email"
              defaultValue={formState?.values?.email ?? ""}
              required
              aria-required="true"
              placeholder={zodErrors?.email?.[0] || "כתובת אימייל"}
              aria-invalid={!!zodErrors?.email?.[0]}
              className={zodErrors?.email?.[0] ? "border-destructive" : ""}
              dir="ltr"
            />
          </div>

          <SubmitButton />
        </form>

        {errorMessage && (
          <p className="mt-4 text-destructive text-sm text-center" role="alert">
            {errorMessage}
          </p>
        )}

        {successMessage && (
          <div className="mt-4 p-4 bg-ct-blog/10 border border-ct-blog/30 rounded-lg">
            <p className="text-green-800 text-sm text-center">
              {successMessage}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function UnsubscribeForm() {
  return (
    <SnackbarProvider
      maxSnack={3}
      preventDuplicate
      transitionDuration={2000}
      autoHideDuration={4000}
      anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
    >
      <UnsubscribeFormInner />
    </SnackbarProvider>
  );
}
