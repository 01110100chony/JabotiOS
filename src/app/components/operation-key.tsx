"use client";
import { createContext, useContext, useState } from "react";
export const CommandIdentity = createContext<string | undefined>(undefined);
export function OperationKey({ initialValue }: { initialValue: string }) {
  const [value] = useState(initialValue);
  const confirmedNext = useContext(CommandIdentity);
  return (
    <input
      type="hidden"
      name="clientOperationId"
      value={confirmedNext ?? value}
    />
  );
}
