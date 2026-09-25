"use client";

import { useRef } from "react";

import styles from "./app-shell.module.css";

type MobileNavigationProps = Readonly<{
  organizationName: string;
  pageLabel: string;
  children: React.ReactNode;
}>;

export function MobileNavigation({
  organizationName,
  pageLabel,
  children,
}: MobileNavigationProps) {
  const opener = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  function open() {
    dialog.current?.showModal();
    closeButton.current?.focus();
  }

  function close() {
    dialog.current?.close();
  }

  return (
    <>
      <div className={styles.mobileHeader}>
        <button
          ref={opener}
          type="button"
          className={styles.menuButton}
          aria-haspopup="dialog"
          aria-controls="mobile-navigation"
          onClick={open}
        >
          <span className={styles.menuGlyph} aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          Menu
        </button>
        <div className={styles.mobileContext}>
          <span className={styles.mobileOrganization}>{organizationName}</span>
          <span className={styles.mobilePage}>{pageLabel}</span>
        </div>
      </div>
      <dialog
        ref={dialog}
        id="mobile-navigation"
        className={styles.drawer}
        aria-label="Navegação principal"
        onClose={() => opener.current?.focus()}
        onClick={(event) => {
          if (event.target === dialog.current) close();
        }}
      >
        <div className={styles.drawerHeading}>
          <span className={styles.brand}>
            jaboti<span>OS</span>
          </span>
          <button
            ref={closeButton}
            type="button"
            className={styles.closeButton}
            onClick={close}
          >
            Fechar
          </button>
        </div>
        {children}
      </dialog>
    </>
  );
}
