"use client";
import { useActionState, useRef } from "react";

// Keep the exact submitted command through a lost response. The forms lock
// editing until this payload has a known outcome; their domain action is intact.
type RecoverableState = {
  error: string;
  ok?: boolean;
  nextOperationId?: string;
};
export function useRecoverableActionState(
  action: (
    previous: RecoverableState,
    form: FormData,
  ) => Promise<RecoverableState>,
  initial: RecoverableState,
) {
  const uncertainPayload = useRef<FormData | null>(null);
  return useActionState(
    async (
      previous: RecoverableState,
      form: FormData,
    ): Promise<RecoverableState> => {
      const payload = uncertainPayload.current ?? form;
      uncertainPayload.current = payload;
      try {
        const result = await action(previous, payload);
        uncertainPayload.current = null;
        return result;
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "digest" in error &&
          typeof error.digest === "string" &&
          error.digest.startsWith("NEXT_REDIRECT")
        )
          throw error;
        return { ...initial, error: "UNCERTAIN_RESULT" };
      }
    },
    initial,
  );
}
