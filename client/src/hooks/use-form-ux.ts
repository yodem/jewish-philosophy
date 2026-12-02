"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { newSubmissionKey } from "@/lib/form-helpers";

type ActionStateLike = { successMessage?: string; zodErrors?: Record<string, string[]> | null };

/**
 * Idempotency key for the current submission. Stays the same while the user retries after a
 * validation/server/timeout failure; rotates after a successful submit.
 */
export function useSubmissionKey(state: ActionStateLike): [string, (key: string) => void] {
  const [key, setKey] = useState("");
  const lastState = useRef(state);

  useEffect(() => {
    setKey(newSubmissionKey());
  }, []);

  useEffect(() => {
    if (state === lastState.current) return;
    lastState.current = state;
    if (state.successMessage) setKey(newSubmissionKey());
  }, [state]);

  return [key, setKey];
}

/**
 * Synchronous double-submit guard. React queues every dispatch of a form action, so two submit
 * events in the same tick would run the action twice even with a disabled button.
 */
export function useSubmitGuard(isPending: boolean, state: unknown, setKey?: (key: string) => void) {
  const inFlight = useRef(false);
  // Signature of the content last sent with the current key. The server binds a key to its
  // payload (409 otherwise), so when the user edits the form after a failed attempt we rotate.
  const lastSignature = useRef<string | null>(null);

  useEffect(() => {
    if (!isPending) inFlight.current = false;
  }, [isPending]);

  useEffect(() => {
    inFlight.current = false;
    if ((state as ActionStateLike | null)?.successMessage) lastSignature.current = null;
  }, [state]);

  return useCallback((event: FormEvent<HTMLFormElement>) => {
    if (inFlight.current) {
      event.preventDefault();
      return;
    }
    inFlight.current = true;
    // The key is filled by an effect after hydration; a very fast submit could beat it.
    const keyInput = event.currentTarget.elements.namedItem("submissionKey");
    if (keyInput instanceof HTMLInputElement) {
      const signature = JSON.stringify(
        [...new FormData(event.currentTarget).entries()].filter(([name]) => name !== "submissionKey")
      );
      if (!keyInput.value || (lastSignature.current !== null && lastSignature.current !== signature)) {
        const fresh = newSubmissionKey();
        keyInput.value = fresh;
        setKey?.(fresh);
      }
      lastSignature.current = signature;
    }
  }, [setKey]);
}

/** After a failed validation, move focus to the first field marked aria-invalid. */
export function useFocusFirstInvalid(formRef: RefObject<HTMLFormElement | null>, state: ActionStateLike) {
  const lastState = useRef(state);

  useEffect(() => {
    if (state === lastState.current) return;
    lastState.current = state;
    if (!state.zodErrors || Object.keys(state.zodErrors).length === 0) return;
    const first = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    first?.focus();
  }, [state, formRef]);
}
