export default function LoadingWorkspace() {
  return (
    <div
      className="app-shell loading-workspace"
      role="status"
      aria-live="polite"
    >
      <p className="eyebrow">Seu espaço de trabalho</p>
      <h1>Preparando os detalhes…</h1>
      <div className="loading-line" />
      <div className="loading-line" />
      <p>Carregando os dados da sua equipe.</p>
    </div>
  );
}
