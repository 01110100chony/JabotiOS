"use client";

import { useSyncExternalStore } from "react";
import { Icon } from "./brand";

const key = "jabotios:appearance";
type Appearance = "light" | "dark" | "system";

function preference(): Appearance {
  const value = document.documentElement.dataset.appearance;
  return value === "light" || value === "dark" ? value : "system";
}
function apply(value: Appearance) {
  document.documentElement.dataset.appearance = value;
  document.documentElement.dataset.theme =
    value === "system"
      ? matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : value;
}
function subscribe(notify: () => void) {
  const media = matchMedia("(prefers-color-scheme: dark)");
  const update = () => {
    apply(preference());
    notify();
  };
  const storage = (event: StorageEvent) => {
    if (event.key !== key && event.key !== null) return;
    const value = event.newValue;
    apply(value === "light" || value === "dark" ? value : "system");
    notify();
  };
  media.addEventListener("change", update);
  window.addEventListener("storage", storage);
  window.addEventListener("jabotios:appearance-change", update);
  // Also catches a system change made before entering the workspace.
  update();
  return () => {
    media.removeEventListener("change", update);
    window.removeEventListener("storage", storage);
    window.removeEventListener("jabotios:appearance-change", update);
  };
}
const subscribeHydration = () => () => {};
const hydrated = () => true;
const serverHydrated = () => false;
export function ThemeControl() {
  const ready = useSyncExternalStore(
    subscribeHydration,
    hydrated,
    serverHydrated,
  );
  const value = useSyncExternalStore(subscribe, preference, () => "system");
  return (
    <label className="theme-control">
      <Icon name="appearance" size={16} />
      <span className="sr-only">Aparência</span>
      <select
        aria-label="Aparência"
        value={value}
        disabled={!ready}
        onChange={(event) => {
          const next = event.target.value;
          if (next !== "light" && next !== "dark" && next !== "system") return;
          apply(next);
          try {
            localStorage.setItem(key, next);
          } catch {
            // The active tab still works when browser storage is unavailable.
          }
          window.dispatchEvent(new Event("jabotios:appearance-change"));
        }}
      >
        <option value="light">Claro</option>
        <option value="dark">Escuro</option>
        <option value="system">Sistema</option>
      </select>
    </label>
  );
}
