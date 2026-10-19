"use client";

import { useRef, useEffect, type ReactNode, type KeyboardEvent } from "react";
import { useFormStatus } from "react-dom";
import { Icon } from "./brand";

export function containDialogFocus(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== "Tab") return;
  const focusable = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>(
      'button, input:not([type="hidden"]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => !el.matches(":disabled") && el.getClientRects().length > 0);
  const first = focusable.at(0),
    last = focusable.at(-1);
  if (!first || !last) {
    event.preventDefault();
    return;
  }
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export function SubmitButton({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending}>
      {pending ? "Salvando…" : children}
      <Icon name={pending ? "shield" : "arrow"} size={17} />
    </button>
  );
}
export function CreatePanel({
  title,
  trigger,
  children,
}: {
  title: string;
  trigger: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const completed = () => element?.close();
    element?.addEventListener("jabotios:form-success", completed);
    return () =>
      element?.removeEventListener("jabotios:form-success", completed);
  }, []);
  return (
    <div className="create-panel">
      <button
        className="create-trigger"
        type="button"
        onClick={() => dialog.current?.showModal()}
      >
        <Icon name="plus" size={18} />
        {trigger}
      </button>
      <dialog
        ref={dialog}
        className="form-drawer"
        onKeyDown={containDialogFocus}
        aria-label={title}
        onClick={(e) => {
          if (
            e.target === e.currentTarget &&
            e.clientX < e.currentTarget.getBoundingClientRect().left
          )
            dialog.current?.close();
        }}
      >
        <div className="drawer-heading">
          <div>
            <p className="eyebrow">Um novo começo</p>
            <h2>{title}</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Fechar painel"
            onClick={() => dialog.current?.close()}
          >
            <Icon name="close" />
          </button>
        </div>
        <p className="supporting-copy">
          Preencha os detalhes. O resto fica organizado por aqui.
        </p>
        {children}
      </dialog>
    </div>
  );
}
