"use client";

import { useState, useEffect, useId, useRef } from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Input } from "@/components/ui/input";
import { Combobox } from "@/components/ui/combobox";
import { submitContactAction } from "@/data/action";
import { SnackbarProvider, useSnackbar } from 'notistack';
import { useEmailCategories } from "@/hooks/use-email-categories";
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

function SubmitButton() {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed text-primary-foreground font-bold py-4 px-6 rounded-lg transition-all transform active:scale-95 shadow-md flex items-center justify-center gap-2 cursor-pointer"
    >
      {pending ? "שולחים..." : "שלחו הודעה"}
    </button>
  );
}

function ContactFormInner() {
  const [state, formAction, isPending] = useActionState(submitContactAction, initialState);
  // Only the category lives in state (the combobox is not a native input); the text fields are
  // uncontrolled and get their value back from the action state after a failed submit.
  const [category, setCategory] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const uid = useId();
  const { enqueueSnackbar } = useSnackbar();
  const { emailCategories, loadingEmailCategories } = useEmailCategories();
  const handleSubmit = useSubmitGuard(isPending, state);
  useFocusFirstInvalid(formRef, state);
  const values = state.values;
  const errors = state.zodErrors;
  const invalid = (field: string) => (errors?.[field] ? true : undefined);
  const describedBy = (field: string) => (errors?.[field] ? `${uid}-${field}-error` : undefined);

  useEffect(() => {
    if (state === initialState) return;
    if (state.successMessage) {
      enqueueSnackbar(state.successMessage, { variant: 'success' });
      setCategory('');
    }
    if (state.errorMessage || state.strapiErrors) {
      enqueueSnackbar(state.errorMessage || state.strapiErrors, { variant: 'error' });
    }
  }, [state, enqueueSnackbar]);

  const handleCategoryChange = (value: string) => setCategory(value);

  const categoryOptions = emailCategories.map(category => ({
    value: category.id.toString(),
    label: category.name,
    description: category.description
  }));

  return (
    <form ref={formRef} action={formAction} onSubmit={handleSubmit} noValidate className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <input type="hidden" name="category" value={category} />

      {/* Name Field */}
      <div className="space-y-2">
        <label htmlFor="name" className="block text-sm font-bold text-foreground">
          שם מלא
        </label>
        <Input
          id="name"
          name="name"
          defaultValue={values?.name ?? ""}
          required
          aria-required="true"
          aria-invalid={invalid("name")}
          aria-describedby={describedBy("name")}
          placeholder="שם מלא"
          className={`w-full px-4 py-3 rounded-lg border border-input focus:border-primary focus:ring-2 focus:ring-ring/20 outline-none transition-all text-foreground bg-background ${
            state.zodErrors?.name ? "border-destructive" : ""
          }`}
        />
        {state.zodErrors?.name && (
          <p id={`${uid}-name-error`} className="text-destructive text-sm">{state.zodErrors.name[0]}</p>
        )}
      </div>

      {/* Email Field */}
      <div className="space-y-2 text-right">
        <label htmlFor="email" className="block text-sm font-bold text-foreground">
          אימייל
        </label>
        <Input
          id="email"
          name="email"
          type="email"
          dir="ltr"
          defaultValue={values?.email ?? ""}
          required
          aria-required="true"
          aria-invalid={invalid("email")}
          aria-describedby={describedBy("email")}
          placeholder="email@example.com"
          className={`w-full px-4 py-3 rounded-lg border border-input focus:border-primary focus:ring-2 focus:ring-ring/20 outline-none transition-all text-foreground bg-background text-right ${
            state.zodErrors?.email ? "border-destructive" : ""
          }`}
        />
        {state.zodErrors?.email && (
          <p id={`${uid}-email-error`} className="text-destructive text-sm">{state.zodErrors.email[0]}</p>
        )}
      </div>

      {/* Category Field */}
      <div className="space-y-2">
        <label htmlFor="category" className="block text-sm font-bold text-foreground">
          קטגוריה
        </label>
        <Combobox
          options={categoryOptions}
          value={category}
          id="category"
          invalid={invalid("category")}
          onValueChange={handleCategoryChange}
          placeholder={loadingEmailCategories ? "טוענים קטגוריות..." : "בחרו קטגוריה"}
          emptyMessage="לא נמצאו קטגוריות"
          disabled={loadingEmailCategories}
          className={`w-full px-4 py-3 rounded-lg border border-input focus:border-primary focus:ring-2 focus:ring-ring/20 outline-none transition-all text-foreground bg-background ${
            state.zodErrors?.category ? "border-destructive" : ""
          }`}
        />
        {state.zodErrors?.category && (
          <p id={`${uid}-category-error`} className="text-destructive text-sm">{state.zodErrors.category[0]}</p>
        )}
      </div>

      {/* Subject Field */}
      <div className="space-y-2">
        <label htmlFor="subject" className="block text-sm font-bold text-foreground">
          נושא הפנייה
        </label>
        <Input
          id="subject"
          name="subject"
          defaultValue={values?.subject ?? ""}
          required
          aria-required="true"
          aria-invalid={invalid("subject")}
          aria-describedby={describedBy("subject")}
          placeholder="מה נושא הפנייה?"
          className={`w-full px-4 py-3 rounded-lg border border-input focus:border-primary focus:ring-2 focus:ring-ring/20 outline-none transition-all text-foreground bg-background ${
            state.zodErrors?.subject ? "border-destructive" : ""
          }`}
        />
        {state.zodErrors?.subject && (
          <p id={`${uid}-subject-error`} className="text-destructive text-sm">{state.zodErrors.subject[0]}</p>
        )}
      </div>

      {/* Message Field */}
      <div className="space-y-2 md:col-span-2">
        <label htmlFor="message" className="block text-sm font-bold text-foreground">
          תוכן ההודעה
        </label>
        <textarea
          id="message"
          name="message"
          defaultValue={values?.message ?? ""}
          required
          aria-required="true"
          aria-invalid={invalid("message")}
          aria-describedby={describedBy("message")}
          rows={5}
          placeholder="כתבו כאן את הודעתכם..."
          className={`w-full px-4 py-3 rounded-lg border ${
            state.zodErrors?.message ? "border-destructive" : "border-input"
          } focus:border-primary focus:ring-2 focus:ring-ring/20 outline-none transition-all text-foreground bg-background resize-none`}
        />
        {state.zodErrors?.message && (
          <p id={`${uid}-message-error`} className="text-destructive text-sm">{state.zodErrors.message[0]}</p>
        )}
      </div>

      {/* Submit Button */}
      <div className="md:col-span-2 pt-4">
        <SubmitButton />
      </div>
    </form>
  );
}

export default function ContactForm() {
  return (
    <SnackbarProvider maxSnack={3} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
      <ContactFormInner />
    </SnackbarProvider>
  );
}
