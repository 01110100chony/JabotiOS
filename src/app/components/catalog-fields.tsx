"use client";
import { useId, useState } from "react";

export function CatalogPriceField({
  initialMinor = "",
}: {
  initialMinor?: string;
}) {
  const id = useId();
  const [value, setValue] = useState(
    initialMinor
      ? `${initialMinor.padStart(3, "0").slice(0, -2)},${initialMinor.padStart(3, "0").slice(-2)}`
      : "",
  );
  const valid = /^\d+(?:[,.]\d{0,2})?$/u.test(value);
  const [whole, fraction = ""] = value.split(/[,.]/u);
  const minor = valid
    ? BigInt(`${whole}${fraction.padEnd(2, "0")}`).toString()
    : "";
  return (
    <div>
      <label htmlFor={id}>Preço padrão (R$) · opcional</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        pattern="[0-9]+([,.][0-9]{1,2})?"
        title="Use reais e até duas casas decimais, como 25,00."
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Ex.: 25,00"
        maxLength={20}
      />
      <input name="defaultUnitPriceMinor" type="hidden" value={minor} />
    </div>
  );
}
export function CatalogChecklistField() {
  const id = useId();
  const [value, setValue] = useState("");
  const items = value
    .split("\n")
    .map((v) => v.trim())
    .filter(Boolean);
  return (
    <div>
      <label htmlFor={id}>Checklist do serviço · opcional</label>
      <textarea
        id={id}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={"Uma verificação por linha.\nEx.: Conferir o acabamento"}
        maxLength={10000}
      />
      <small className="supporting-copy">
        Um cuidado por linha, na ordem do trabalho.
      </small>
      <input
        type="hidden"
        name="templateConfig"
        value={JSON.stringify(items.length ? { checklist: items } : {})}
      />
      {items.length ? (
        <div className="checklist-tags" aria-label="Prévia do checklist">
          {items.map((item, i) => (
            <span key={i}>{item}</span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
