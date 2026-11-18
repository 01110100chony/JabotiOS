"use client";
export default function WorkspaceError({ retry }: { retry: () => void }) {
  return (
    <main className="app-shell">
      <section className="workspace-card" role="alert">
        <p className="eyebrow">Falha no carregamento</p>
        <h1>Não foi possível abrir esta área.</h1>
        <p>
          Tente carregar novamente. Se uma operação estava em envio, confira seu
          histórico antes de registrá-la outra vez.
        </p>
        <button onClick={() => retry()}>Tentar carregar novamente</button>
      </section>
    </main>
  );
}
