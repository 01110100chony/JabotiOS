"use client";
import { useActionState, useState } from "react";
import type { CapabilityLinkState } from "@/server/customers-sales/quote-link-management";
export function QuoteLinkForm({
  action,
  label,
}: {
  action: (
    previous: CapabilityLinkState,
    form: FormData,
  ) => Promise<CapabilityLinkState>;
  label: string;
}) {
  const [state, formAction, pending] = useActionState(action, {
    path: null,
    error: null,
  });
  const [copied, setCopied] = useState(false);
  return (
    <form action={formAction} className="stack-form">
      <button type="submit" disabled={pending}>
        {pending ? "Gerando…" : label}
      </button>
      {state.error ? <p role="alert">{state.error}</p> : null}
      {state.path ? (
        <div className="stack-form">
          <a href={state.path} target="_blank" rel="noreferrer">
            Abrir link
          </a>
          <input aria-label={`Link: ${label}`} readOnly value={state.path} />
          <button
            type="button"
            className="secondary-button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  new URL(state.path ?? "", window.location.origin).href,
                );
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? "Copiado" : "Copiar link"}
          </button>
        </div>
      ) : null}
    </form>
  );
}
