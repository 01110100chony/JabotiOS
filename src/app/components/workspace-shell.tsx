"use client";
import { containDialogFocus } from "./create-panel";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { logoutAction } from "@/app/actions/auth";
import { Brand, Icon, type IconName } from "./brand";
import { ThemeControl } from "./theme";

type Workspace = Readonly<{
  name: string;
  slug: string;
  role: "OWNER" | "MANAGER" | "WORKER";
  timezone: string;
}>;
export function WorkspaceShell({
  organization,
  dateLabel,
  children,
  copilotEnabled = false,
}: {
  organization: Workspace;
  dateLabel: string;
  children: ReactNode;
  copilotEnabled?: boolean;
}) {
  const pathname = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  const command = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState("");
  const base = `/o/${organization.slug}`;
  const management = organization.role !== "WORKER";
  const links: {
    label: string;
    path: string;
    icon: IconName;
    group: string;
  }[] = [
    { label: "Visão geral", path: "", icon: "overview", group: "Seu espaço" },
    ...(management && copilotEnabled
      ? [
          {
            label: "Copiloto",
            path: "/copilot",
            icon: "copilot" as const,
            group: "Seu espaço",
          },
        ]
      : []),
    {
      label: management ? "Indicadores" : "Meus indicadores",
      path: "/analytics",
      icon: "analytics",
      group: "Seu espaço",
    },
    { label: "Serviços", path: "/jobs", icon: "jobs", group: "Seu espaço" },
    {
      label: "Produção têxtil",
      path: "/orders",
      icon: "orders",
      group: "Seu espaço",
    },
    {
      label: "Agenda",
      path: "/calendar",
      icon: "calendar",
      group: "Seu espaço",
    },
    ...(management
      ? [
          {
            label: "Demandas",
            path: "/intake",
            icon: "intake" as const,
            group: "Relacionamento",
          },
          {
            label: "Orçamentos",
            path: "/quotes",
            icon: "quotes" as const,
            group: "Relacionamento",
          },
          {
            label: "Clientes",
            path: "/customers",
            icon: "customers" as const,
            group: "Relacionamento",
          },
          {
            label: "Recorrências",
            path: "/recurrence",
            icon: "recurrence" as const,
            group: "Relacionamento",
          },
          {
            label: "Catálogo",
            path: "/catalog",
            icon: "catalog" as const,
            group: "Relacionamento",
          },
          {
            label: "Contas a receber",
            path: "/receivables",
            icon: "receivables" as const,
            group: "Financeiro",
          },
          {
            label: "Recebimentos",
            path: "/payments",
            icon: "payments" as const,
            group: "Financeiro",
          },
          {
            label: "Conciliação",
            path: "/reconciliation",
            icon: "reconciliation" as const,
            group: "Financeiro",
          },
        ]
      : []),
    ...(organization.role === "OWNER"
      ? [
          {
            label: "Configurações",
            path: "/settings",
            icon: "settings" as const,
            group: "Organização",
          },
        ]
      : []),
  ];
  const active = links.find((l) =>
    l.path
      ? pathname.startsWith(base + l.path)
      : pathname === base || pathname === `${base}/attention`,
  );
  const navigation = (
    <>
      <Link
        className="sidebar-brand"
        href={base}
        aria-label="jabotiOS — início"
      >
        <Brand light />
      </Link>
      <Link className="workspace-switch" href="/organizations">
        <span className="workspace-avatar">
          {organization.name.slice(0, 2).toUpperCase()}
        </span>
        <span>
          <strong>{organization.name}</strong>
          <small>
            {organization.role === "OWNER"
              ? "Proprietário"
              : organization.role === "MANAGER"
                ? "Gestor"
                : "Equipe operacional"}
          </small>
        </span>
        <span aria-hidden="true">⌄</span>
      </Link>
      <button
        className="sidebar-search"
        type="button"
        onClick={() => command.current?.showModal()}
      >
        <Icon name="search" size={17} />
        <span>Ir para uma página</span>
        <span aria-hidden="true">↗</span>
      </button>
      <nav aria-label="Navegação principal">
        {links.map((link, i) => (
          <div key={link.path}>
            {links[i - 1]?.group !== link.group ? (
              <p className="nav-group">{link.group}</p>
            ) : null}
            <Link
              className={`nav-link ${active?.path === link.path ? "nav-active" : ""}`}
              aria-current={active?.path === link.path ? "page" : undefined}
              data-nav-icon={link.icon}
              href={base + link.path}
              onClick={() => {
                if (menu.current) menu.current.open = false;
              }}
            >
              <Icon name={link.icon} size={19} />
              {link.label}
              {active?.path === link.path ? (
                <span className="active-dot" />
              ) : null}
            </Link>
          </div>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-note">
          <span className="small-orbit" aria-hidden="true" />
          <p>
            Feito para quem
            <br />
            <strong>faz acontecer.</strong>
          </p>
        </div>
        <form action={logoutAction}>
          <button className="sidebar-logout" type="submit">
            <Icon name="logout" size={18} />
            Sair
          </button>
        </form>
      </div>
    </>
  );
  return (
    <div className="workspace-layout">
      <a className="skip-link" href="#workspace-content">
        Pular para o conteúdo
      </a>
      <aside className="desktop-sidebar">{navigation}</aside>
      <details ref={menu} className="mobile-sidebar">
        <summary>
          <Brand />
          <span className="menu-label">
            <Icon name="menu" />
            Menu
          </span>
        </summary>
        <div className="mobile-menu">{navigation}</div>
      </details>
      <div className="workspace-body">
        <div className="workspace-topbar">
          <span>
            <span className="topbar-prefix">Seu espaço</span>
            <span aria-hidden="true"> / </span>
            {active?.label ?? "Detalhes"}
          </span>
          <div className="topbar-tools">
            <span className="topbar-date">
              {dateLabel}
              <span className="live-dot" />
              Seu horário local
            </span>
            <ThemeControl />
          </div>
        </div>
        <div id="workspace-content" className="workspace-content">
          {children}
        </div>
        <footer className="workspace-footer">
          <span>Menos ruído. Mais trabalho bem feito.</span>
          <span>jabotiOS · {new Date().getFullYear()}</span>
        </footer>
      </div>
      <dialog
        ref={command}
        className="command-dialog"
        onKeyDown={containDialogFocus}
        aria-label="Ir para uma página"
      >
        <div className="drawer-heading">
          <h2>Aonde vamos?</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Fechar navegação"
            onClick={() => command.current?.close()}
          >
            <Icon name="close" />
          </button>
        </div>
        <label htmlFor="navigation-query" className="sr-only">
          Buscar página
        </label>
        <input
          id="navigation-query"
          type="search"
          placeholder="Clientes, serviços, agenda…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="command-results">
          {links
            .filter((l) =>
              l.label
                .toLocaleLowerCase("pt-BR")
                .includes(search.toLocaleLowerCase("pt-BR")),
            )
            .map((l) => (
              <Link
                href={base + l.path}
                key={l.path}
                onClick={() => {
                  command.current?.close();
                  if (menu.current) menu.current.open = false;
                }}
              >
                <Icon name={l.icon} />
                {l.label}
                <Icon name="arrow" />
              </Link>
            ))}
        </div>
      </dialog>
    </div>
  );
}
