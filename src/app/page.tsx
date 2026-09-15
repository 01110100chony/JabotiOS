import { applicationRuntime } from "@/server/application-runtime";

export default function HomePage() {
  return (
    <main>
      <section className="foundation-card">
        <p className="eyebrow">Milestone M0</p>
        <h1>jabotiOS</h1>
        <p>
          Base executável pronta para receber os próximos milestones somente
          após autorização explícita.
        </p>
        <span hidden>{applicationRuntime}</span>
      </section>
    </main>
  );
}
