import Link from "next/link";

import { logoutAction } from "@/app/actions/auth";
import type { OrganizationChoice } from "@/server/access/organization-context";

import { MobileNavigation } from "./mobile-navigation";
import styles from "./app-shell.module.css";

type AppShellProps = Readonly<{
  organization: OrganizationChoice;
  userEmail: string | null;
  currentPage: "overview" | "customers" | "intake" | "catalog";
  children: React.ReactNode;
}>;

function ShellNavigation({
  organization,
  userEmail,
  currentPage,
}: Pick<AppShellProps, "organization" | "userEmail" | "currentPage">) {
  const base = `/o/${organization.slug}`;
  const links = [
    { href: base, label: "Visão geral", key: "overview", group: "Início" },
    ...(organization.role === "OWNER" || organization.role === "MANAGER"
      ? [
          {
            href: `${base}/customers`,
            label: "Clientes",
            key: "customers",
            group: "Relacionamento",
          },
          {
            href: `${base}/intake`,
            label: "Demandas",
            key: "intake",
            group: "Relacionamento",
          },
          {
            href: `${base}/catalog`,
            label: "Catálogo",
            key: "catalog",
            group: "Gestão",
          },
        ]
      : []),
    ...(organization.role === "OWNER"
      ? [
          {
            href: `${base}/settings`,
            label: "Configurações",
            key: "settings",
            group: "Gestão",
          },
        ]
      : []),
  ];

  return (
    <div className={styles.navigationContents}>
      <div className={styles.organizationBlock}>
        <span className={styles.contextLabel}>Organização ativa</span>
        <strong>{organization.name}</strong>
        <span className={styles.organizationRole}>{organization.role}</span>
      </div>
      <nav className={styles.navigation} aria-label="Navegação principal">
        {["Início", "Relacionamento", "Gestão"].map((group) => {
          const groupLinks = links.filter((link) => link.group === group);
          if (groupLinks.length === 0) return null;
          return (
            <div className={styles.navGroup} key={group}>
              <span className={styles.navGroupLabel}>{group}</span>
              {groupLinks.map((link) => (
                <Link
                  key={link.key}
                  className={`${styles.navLink} ${link.key === currentPage ? styles.navLinkActive : ""}`}
                  href={link.href}
                  aria-current={link.key === currentPage ? "page" : undefined}
                >
                  {link.label}
                </Link>
              ))}
            </div>
          );
        })}
      </nav>
      <div className={styles.navigationFooter}>
        <Link className={styles.switchLink} href="/organizations">
          Trocar organização
        </Link>
        {userEmail ? (
          <span className={styles.userEmail}>{userEmail}</span>
        ) : null}
        <form action={logoutAction}>
          <button className={styles.logoutButton} type="submit">
            Sair
          </button>
        </form>
      </div>
    </div>
  );
}

export function AppShell({
  organization,
  userEmail,
  currentPage,
  children,
}: AppShellProps) {
  const pageLabel = {
    overview: "Visão geral",
    customers: "Clientes",
    intake: "Demandas",
    catalog: "Catálogo",
  }[currentPage];
  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#conteudo">
        Pular para o conteúdo
      </a>
      <aside className={styles.sidebar} aria-label="Barra lateral">
        <Link className={styles.brand} href={`/o/${organization.slug}`}>
          jaboti<span>OS</span>
        </Link>
        <ShellNavigation
          organization={organization}
          userEmail={userEmail}
          currentPage={currentPage}
        />
      </aside>
      <div className={styles.workspace}>
        <MobileNavigation
          organizationName={organization.name}
          pageLabel={pageLabel}
        >
          <ShellNavigation
            organization={organization}
            userEmail={userEmail}
            currentPage={currentPage}
          />
        </MobileNavigation>
        <header className={styles.workspaceTopbar}>
          <span>Área de trabalho</span>
          <span className={styles.topbarDivider} aria-hidden="true">
            /
          </span>
          <strong>{pageLabel}</strong>
        </header>
        <main id="conteudo" className={styles.main} tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
