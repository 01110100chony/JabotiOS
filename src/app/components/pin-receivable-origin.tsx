"use client";
import { useEffect } from "react";

// Pin this unsent manual command without a second navigation. Next's native
// history integration keeps subsequent searches and RSC refreshes on this URL.
export function PinReceivableOrigin({
  originKey,
  operationId,
}: {
  originKey: string;
  operationId: string;
}) {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (
      url.searchParams.get("originKey") === originKey &&
      url.searchParams.get("retryOperation") === operationId
    )
      return;
    url.searchParams.set("originKey", originKey);
    url.searchParams.set("retryOperation", operationId);
    window.history.replaceState(null, "", url);
  }, [originKey, operationId]);
  return null;
}
