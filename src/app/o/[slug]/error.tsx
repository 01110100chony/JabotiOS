"use client";
export default function WorkspaceError({ reset }: { reset: () => void }) {
  return (
    <main className="app-shell">
      <section className="workspace-card" role="alert">
        <p className="eyebrow">Uma pausa no caminho</p>
        <h1>Não foi possível abrir esta área.</h1>
        <p>
          Tente carregar novamente. Se uma operação estava em envio, confira seu
          histórico antes de registrá-la outra vez.
        </p>
        <button onClick={reset}>Tentar carregar novamente</button>
      </section>
    </main>
  );
}
