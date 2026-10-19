import Link from "next/link";
import { Brand, Icon } from "@/app/components/brand";
import { ProductPreview } from "@/app/components/product-preview";

export default function HomePage() {
  return (
    <main className="landing">
      <header className="landing-nav">
        <Link href="/" aria-label="jabotiOS — início">
          <Brand />
        </Link>
        <nav aria-label="Navegação do site">
          <a href="#como-funciona">Como funciona</a>
          <a href="#feito-para-voce">Feito para você</a>
        </nav>
        <Link href="/login" className="button button-outline">
          Entrar
          <Icon name="arrow" size={17} />
        </Link>
      </header>
      <section className="landing-hero">
        <div className="hero-copy">
          <p className="eyebrow">
            <span className="live-dot" />
            Para quem faz acontecer
          </p>
          <h1>
            Seu trabalho
            <br />
            tem valor.
            <br />
            <em>
              Dê a ele
              <br className="desktop-break" /> um lugar.
            </em>
          </h1>
          <p className="hero-description">
            Do primeiro “oi” ao serviço bem feito.
            <br />
            Clientes, orçamentos e equipe em sintonia.
            <br />
            Um dia de trabalho com mais leveza.
          </p>
          <div className="hero-actions">
            <Link className="button" href="/login">
              Acessar minha equipe
              <Icon name="arrow" />
            </Link>
            <a className="quiet-link" href="#como-funciona">
              Conhecer o jabotiOS<span aria-hidden="true">↓</span>
            </a>
          </div>
          <div className="hero-signature">
            <span className="signature-line" />
            <p>
              Feito no Brasil.
              <br />
              <strong>Pensado para o seu ritmo.</strong>
            </p>
          </div>
        </div>
        <div className="hero-product">
          <div className="product-caption">
            <span>UM NOVO OLHAR PARA SUA OPERAÇÃO</span>
            <span aria-hidden="true">01 — 03</span>
          </div>
          <ProductPreview />
          <div className="hero-product-bottom">
            <span className="handwritten">
              Tudo conectado.
              <br />
              Você no controle.
            </span>
            <div className="product-mobile">
              <Icon name="check" size={17} />
              <div>
                <strong>Cabe no seu dia.</strong>
                <span>E na palma da sua mão.</span>
              </div>
              <svg
                width="26"
                height="40"
                viewBox="0 0 26 40"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="1"
                  y="1"
                  width="24"
                  height="38"
                  rx="5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <path d="M9 5h8M11 35h4" stroke="currentColor" />
              </svg>
            </div>
          </div>
        </div>
      </section>
      <section className="promise-strip" aria-label="O que importa">
        <span>
          <Icon name="customers" />
          Próximo de cada cliente
        </span>
        <span>
          <Icon name="shield" />
          Cuidado em cada detalhe
        </span>
        <span>
          <Icon name="jobs" />
          Clareza para quem executa
        </span>
      </section>
      <section id="como-funciona" className="flow-section">
        <div className="section-intro">
          <p className="eyebrow">Menos pontas soltas</p>
          <h2>
            O trabalho flui.
            <br />
            <em>Você respira.</em>
          </h2>
          <p>
            Um lugar para acolher cada pedido, preparar uma boa proposta e
            acompanhar o que foi combinado.
          </p>
        </div>
        <div className="flow-cards">
          {[
            {
              n: "01",
              icon: "intake" as const,
              title: "A conversa ganha contexto.",
              text: "Registre o pedido e conecte-o ao cliente. Nada precisa ficar só na sua cabeça.",
              label: "Demandas e clientes",
            },
            {
              n: "02",
              icon: "quotes" as const,
              title: "O combinado fica claro.",
              text: "Prepare orçamentos com revisões e preserve a proposta que o cliente aceitou.",
              label: "Orçamentos com histórico",
            },
            {
              n: "03",
              icon: "jobs" as const,
              title: "A equipe sabe o caminho.",
              text: "Organize serviços e visitas. Cada pessoa encontra o contexto do seu trabalho.",
              label: "Serviços e agenda",
            },
          ].map((c) => (
            <article key={c.n}>
              <div className="flow-card-top">
                <Icon name={c.icon} size={27} />
                <span>{c.n}</span>
              </div>
              <h3>{c.title}</h3>
              <p>{c.text}</p>
              <span className="flow-card-label">
                {c.label}
                <Icon name="arrow" size={16} />
              </span>
            </article>
          ))}
        </div>
      </section>
      <section id="feito-para-voce" className="closing-section">
        <div>
          <p className="eyebrow">Pequenas equipes. Trabalho de verdade.</p>
          <h2>
            Mais presença no trabalho.
            <br />
            <em>Menos peso na rotina.</em>
          </h2>
          <p>
            Para quem atende, conserta, instala e cuida.
            <br />
            Uma operação organizada começa com um bom lugar.
          </p>
        </div>
        <Link className="button button-lime" href="/login">
          Entrar no meu espaço
          <Icon name="arrow" />
        </Link>
        <span className="closing-pattern" aria-hidden="true" />
      </section>
      <footer className="landing-footer">
        <Brand />
        <p>Trabalho bem feito, de ponta a ponta.</p>
        <span>Brasil · {new Date().getFullYear()}</span>
      </footer>
    </main>
  );
}
