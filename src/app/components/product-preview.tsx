"use client";
import { useState } from "react";
import { Brand, Icon } from "./brand";
const screens = [
  {
    label: "Demandas",
    icon: "intake" as const,
    title: "Cada pedido, um começo.",
    subtitle: "O próximo passo fica fácil de encontrar.",
    rows: [
      {
        initial: "AC",
        name: "Ana Costa",
        detail: "Instalação de luminárias · Sala comercial",
        status: "Nova demanda",
      },
      {
        initial: "EV",
        name: "Estúdio Vila",
        detail: "Manutenção preventiva · Equipamentos",
        status: "Qualificada",
      },
      {
        initial: "CF",
        name: "Casa Flores",
        detail: "Ajuste de acabamento · Atendimento",
        status: "Qualificada",
      },
    ],
  },
  {
    label: "Clientes",
    icon: "customers" as const,
    title: "Pessoas antes de processos.",
    subtitle: "O contexto certo para atender melhor.",
    rows: [
      {
        initial: "AC",
        name: "Ana Costa",
        detail: "Cliente pessoa física · Contato cadastrado",
        status: "Ativo",
      },
      {
        initial: "EV",
        name: "Estúdio Vila",
        detail: "Cliente empresa · Local de serviço",
        status: "Ativo",
      },
      {
        initial: "CF",
        name: "Casa Flores",
        detail: "Cliente empresa · Contato cadastrado",
        status: "Ativo",
      },
    ],
  },
  {
    label: "Serviços",
    icon: "jobs" as const,
    title: "O combinado ganha caminho.",
    subtitle: "Sua equipe sabe por onde começar.",
    rows: [
      {
        initial: "01",
        name: "Instalação de luminárias",
        detail: "Ana Costa · Sala comercial",
        status: "Em preparação",
      },
      {
        initial: "02",
        name: "Manutenção preventiva",
        detail: "Estúdio Vila · Equipamentos",
        status: "Em andamento",
      },
      {
        initial: "03",
        name: "Ajuste de acabamento",
        detail: "Casa Flores · Atendimento",
        status: "Em preparação",
      },
    ],
  },
] as const;
export function ProductPreview() {
  const [selected, setSelected] = useState(0);
  const screen = screens[selected] ?? screens[0];
  return (
    <div className="product-preview">
      <div className="preview-bar">
        <Brand />
        <span className="preview-example">Exemplo ilustrativo</span>
        <span className="preview-avatar">EV</span>
      </div>
      <div className="preview-main">
        <div
          className="preview-tabs"
          role="tablist"
          aria-label="Explorar exemplo do produto"
        >
          {screens.map((s, i) => (
            <button
              key={s.label}
              id={`preview-tab-${i}`}
              role="tab"
              aria-selected={selected === i}
              aria-controls="preview-panel"
              tabIndex={selected === i ? 0 : -1}
              onClick={() => setSelected(i)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  const next =
                    (selected + (e.key === "ArrowRight" ? 1 : 2)) % 3;
                  setSelected(next);
                  document.getElementById(`preview-tab-${next}`)?.focus();
                }
              }}
            >
              <Icon name={s.icon} size={16} />
              {s.label}
            </button>
          ))}
        </div>
        <div
          id="preview-panel"
          role="tabpanel"
          aria-labelledby={`preview-tab-${selected}`}
        >
          <div className="preview-heading">
            <span className="preview-eyebrow">ESTÚDIO VILA · SEU ESPAÇO</span>
            <h2>{screen.title}</h2>
            <p>{screen.subtitle}</p>
          </div>
          <div className="preview-records" key={selected}>
            {screen.rows.map((r, i) => (
              <div className="preview-record" key={r.name}>
                <span className={`record-avatar avatar-${i}`}>{r.initial}</span>
                <div>
                  <strong>{r.name}</strong>
                  <p>{r.detail}</p>
                </div>
                <span
                  className={`record-status ${i === 0 ? "status-warm" : ""}`}
                >
                  {r.status}
                </span>
                <Icon name="arrow" size={16} />
              </div>
            ))}
          </div>
          <div className="preview-note">
            <span className="note-mark">
              <Icon name="check" size={17} />
            </span>
            <p>
              Pequenos detalhes.
              <strong> Um trabalho que inspira confiança.</strong>
            </p>
          </div>
        </div>
      </div>
      <div className="preview-footer">
        <span className="live-dot" />
        <span>Da conversa à execução, com contexto.</span>
        <span aria-hidden="true">↗</span>
      </div>
    </div>
  );
}
