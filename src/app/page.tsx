import Link from "next/link";

export default function HomePage() {
  return (
    <main>
      <section className="foundation-card">
        <p className="eyebrow">Operação simples, contexto explícito</p>
        <h1>jabotiOS</h1>
        <p>
          Acesse sua equipe com uma sessão verificada e escolha a organization
          antes de trabalhar.
        </p>
        <Link className="primary-link" href="/login">
          Entrar
        </Link>
      </section>
    </main>
  );
}
