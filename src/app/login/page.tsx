import { redirect } from "next/navigation";

import { loginAction } from "@/app/actions/auth";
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
    <main>
      <ClientScopeCleaner scope={null} />
      <section className="auth-card" aria-labelledby="login-title">
        <p className="eyebrow">Acesso seguro</p>
        <h1 id="login-title">Entrar no jabotiOS</h1>
        <p className="supporting-copy">
          Use a conta verificada vinculada à sua equipe.
        </p>
        {messages[errorKey] ? (
          <p className="form-message" role="alert">
            {messages[errorKey]}
          </p>
        ) : null}
        {parameters.logged_out === "1" ? (
          <p className="success-message">Sessão encerrada com segurança.</p>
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
          />
          <button type="submit">Entrar</button>
        </form>
      </section>
    </main>
  );
}
