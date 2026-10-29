import Link from "next/link";
import { redirect } from "next/navigation";
import { loginAction } from "@/app/actions/auth";
import { Brand, Icon } from "@/app/components/brand";
import { SubmitButton } from "@/app/components/create-panel";
import { ClientScopeCleaner } from "@/app/components/client-scope-cleaner";
import { safeInternalPath } from "@/server/auth/redirect";
import { supabaseConfigurationAvailable } from "@/server/auth/supabase";
import { verifiedSessionOrNull } from "@/server/auth/session";
export const dynamic = "force-dynamic";
type LoginPageProps = Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;
const messages: Record<string, string> = {
  callback: "Não foi possível concluir a autenticação.",
  invalid_credentials: "Email ou senha inválidos.",
  auth_unavailable:
    "Não foi possível entrar agora. Tente novamente em instantes.",
  rate_limited: "Muitas tentativas. Aguarde alguns minutos.",
};
export default async function LoginPage({ searchParams }: LoginPageProps) {
  const parameters = await searchParams;
  if (supabaseConfigurationAvailable()) {
    const session = await verifiedSessionOrNull();
    if (session) redirect("/organizations");
  }
  const errorKey = typeof parameters.error === "string" ? parameters.error : "";
  const nextPath = safeInternalPath(
    typeof parameters.next === "string" ? parameters.next : null,
  );
  return (
    <main className="auth-layout">
      <ClientScopeCleaner scope={null} />
      <div className="auth-main">
        <Link href="/" aria-label="jabotiOS — início">
          <Brand />
        </Link>
        <section className="auth-card" aria-labelledby="login-title">
          <p className="eyebrow">Bom ter você por aqui</p>
          <h1 id="login-title">Entrar no jabotiOS</h1>
          <p className="supporting-copy">
            Seu dia de trabalho, com tudo no lugar.
            <br />
            Entre com a conta da sua equipe.
          </p>
          {messages[errorKey] ? (
            <p className="form-message" role="alert">
              {messages[errorKey]}
            </p>
          ) : null}
          {parameters.logged_out === "1" ? (
            <p className="success-message" role="status">
              Sessão encerrada com segurança.
            </p>
          ) : null}
          <form action={loginAction} className="stack-form">
            <input name="next" type="hidden" value={nextPath} />
            <label htmlFor="email">Email</label>
            <input
              autoComplete="email"
              id="email"
              maxLength={254}
              name="email"
              required
              type="email"
              placeholder="voce@suaempresa.com.br"
            />
            <label htmlFor="password">Senha</label>
            <input
              autoComplete="current-password"
              id="password"
              maxLength={128}
              minLength={8}
              name="password"
              required
              type="password"
              placeholder="Sua senha de acesso"
            />
            <SubmitButton>Entrar</SubmitButton>
          </form>
        </section>
        <div className="auth-footer">
          <Icon name="shield" size={15} />
          Seu espaço. Sua equipe. Cada acesso com cuidado.
        </div>
      </div>
      <aside className="auth-story" aria-label="Uma rotina com mais clareza">
        <p className="eyebrow">Trabalho bem feito, de ponta a ponta</p>
        <h2>
          Você cuida
          <br />
          do trabalho.
          <br />
          <em>
            A gente ajuda
            <br />a dar o ritmo.
          </em>
        </h2>
        <p>
          Uma boa operação não precisa ser complicada. Precisa fazer sentido
          para quem está nela.
        </p>
        <div className="auth-path">
          <div>
            <span>01</span>
            <p>Acolha cada pedido.</p>
          </div>
          <div>
            <span>02</span>
            <p>Deixe o combinado claro.</p>
          </div>
          <div>
            <span>03</span>
            <p>Faça acontecer, em equipe.</p>
          </div>
        </div>
        <span className="closing-pattern" aria-hidden="true" />
        <span className="auth-story-footer">
          FEITO NO BRASIL. NO SEU RITMO.
        </span>
      </aside>
    </main>
  );
}
