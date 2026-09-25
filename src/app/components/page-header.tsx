import styles from "./page-header.module.css";

type PageHeaderProps = Readonly<{
  context: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}>;

export function PageHeader({
  context,
  title,
  description,
  action,
}: PageHeaderProps) {
  return (
    <header className={styles.header}>
      <div className={styles.copy}>
        <p className={styles.context}>{context}</p>
        <h1>{title}</h1>
        {description ? (
          <p className={styles.description}>{description}</p>
        ) : null}
      </div>
      {action ? <div className={styles.action}>{action}</div> : null}
    </header>
  );
}
