"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { CommandIdentity } from "./operation-key";

type Result = {
  error: string;
  nextOperationId?: string;
  redirectTo?: string;
} | void;
function RepeatButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending}>
      {pending ? "Conferindo operação…" : "Repetir mesma operação"}
    </button>
  );
}
function Fields({
  children,
  blocked,
}: {
  children: ReactNode;
  blocked: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <fieldset
      className="command-fields"
      disabled={pending || blocked}
      aria-busy={pending}
    >
      {children}
      {pending ? <p role="status">Registrando…</p> : null}
    </fieldset>
  );
}

// Presentation boundary only: the named server action retains all authorization
// and command validation. Uncertain transport results retain the same operation.
export function CommandForm({
  action,
  children,
  messages,
  className,
  style,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: {
  action: (form: FormData) => Promise<Result>;
  children: ReactNode;
  messages: Record<string, string>;
  className?: string;
  style?: CSSProperties;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  const router = useRouter();
  const formElement = useRef<HTMLFormElement>(null);
  const errorFeedback = useRef<HTMLParagraphElement>(null);
  const uncertainPayload = useRef<FormData | null>(null);
  const [confirmedKey, setConfirmedKey] = useState<string>();
  const [state, submit] = useActionState(
    async (_: Result, form: FormData): Promise<Result> => {
      try {
        const payload = uncertainPayload.current ?? form;
        uncertainPayload.current = payload;
        const result = await action(payload);
        uncertainPayload.current = null;
        return result;
      } catch (error) {
        // Next uses a redirect exception to complete successful server actions.
        if (
          typeof error === "object" &&
          error !== null &&
          "digest" in error &&
          typeof error.digest === "string" &&
          error.digest.startsWith("NEXT_REDIRECT")
        )
          throw error;
        return { error: "UNCERTAIN_RESULT" };
      }
    },
    undefined,
  );
  useEffect(() => {
    if (state?.error) errorFeedback.current?.focus();
  }, [state]);
  useEffect(() => {
    if (state?.nextOperationId && state.redirectTo) {
      formElement.current?.dispatchEvent(
        new CustomEvent("jabotios:form-success", { bubbles: true }),
      );
      setConfirmedKey(state.nextOperationId);
      const destination = new URL(state.redirectTo, window.location.href);
      if (
        destination.pathname !== window.location.pathname ||
        destination.search !== window.location.search
      )
        router.push(state.redirectTo);
    }
  }, [state, router]);
  return (
    <form
      ref={formElement}
      action={submit}
      className={className}
      style={style}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      onReset={(event) => event.preventDefault()}
    >
      {state?.error ? (
        <p
          role="alert"
          ref={errorFeedback}
          tabIndex={-1}
          className="error-message"
        >
          {messages[state.error] ??
            (state.error === "UNCERTAIN_RESULT"
              ? "Não foi possível confirmar o resultado. Confira o histórico e tente novamente com esta mesma operação."
              : "Não foi possível concluir. Confira os dados e tente novamente.")}
        </p>
      ) : null}
      {state?.nextOperationId && !state.error ? (
        <p role="status" className="command-success">
          Operação concluída. Os dados foram atualizados.
        </p>
      ) : null}
      <CommandIdentity.Provider value={confirmedKey}>
        <Fields
          key={confirmedKey}
          blocked={state?.error === "UNCERTAIN_RESULT"}
        >
          {children}
        </Fields>
      </CommandIdentity.Provider>
      {state?.error === "UNCERTAIN_RESULT" ? <RepeatButton /> : null}
    </form>
  );
}
