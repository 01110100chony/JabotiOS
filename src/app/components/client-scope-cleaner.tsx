"use client";

import { useEffect } from "react";

const ACTIVE_SCOPE_KEY = "jabotios:active-scope";
const DATA_PREFIX = "jabotios:data:";

function clearNamespacedData(storage: Storage): void {
  const keys = Array.from({ length: storage.length }, (_, index) =>
    storage.key(index),
  ).filter((key): key is string => Boolean(key));
  for (const key of keys) {
    if (key.startsWith(DATA_PREFIX)) storage.removeItem(key);
  }
}

export function ClientScopeCleaner({
  scope,
}: Readonly<{ scope: string | null }>) {
  useEffect(() => {
    const previousScope = localStorage.getItem(ACTIVE_SCOPE_KEY);
    if (scope === null || (previousScope && previousScope !== scope)) {
      clearNamespacedData(localStorage);
      clearNamespacedData(sessionStorage);
    }
    if (scope === null) {
      localStorage.removeItem(ACTIVE_SCOPE_KEY);
      sessionStorage.removeItem(ACTIVE_SCOPE_KEY);
    } else {
      localStorage.setItem(ACTIVE_SCOPE_KEY, scope);
      sessionStorage.setItem(ACTIVE_SCOPE_KEY, scope);
    }
  }, [scope]);

  return null;
}
