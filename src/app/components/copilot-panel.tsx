"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { Icon } from "./brand";
import { JabotiAsciiScene } from "./jaboti-ascii-scene";
import {
  copilotAction,
  approveCopilotCustomerAction,
  decisionCopilotAction,
} from "@/app/actions/copilot";
import type { CopilotResult } from "@/server/ai/orchestrator";
import type { Proposal } from "@/server/ai/proposals";

const labels: Record<string, string> = {
  anthropic: "Claude",
  foundry: "Azure Foundry",
  openai: "OpenAI",
  gemini: "Gemini",
  "microsoft-decision": "Microsoft Decisions",
};
type Reply = { question: string; result: CopilotResult; proposals: Proposal[] };
function errorMessage(code: string) {
  if (code === "AI_USAGE_LIMIT")
    return "Limite do piloto atingido ou outra consulta em andamento. Aguarde antes de tentar novamente.";
  if (code === "AI_PROPOSAL_INVALID")
    return "A proposta expirou, foi alterada ou pertence a outro acesso. Solicite uma nova proposta.";
  if (
    code === "AI_FORBIDDEN" ||
    code === "FORBIDDEN" ||
    code === "UNAUTHENTICATED"
  )
    return "Seu acesso mudou. Entre novamente e confira a equipe selecionada.";
  return `Não foi possível concluir (${code}). Nenhum cadastro é confirmado por uma resposta do modelo. Você pode tentar novamente.`;
}
function CustomerProposal({
  proposal,
  slug,
}: {
  proposal: Proposal;
  slug: string;
}) {
  const [pending, start] = useTransition(),
    [state, setState] = useState("review"),
    [error, setError] = useState(""),
    [href, setHref] = useState("");
  if (state === "rejected")
    return (
      <p>
        Proposta descartada. Peça uma nova proposta com os dados corrigidos.
      </p>
    );
  if (state === "done")
    return (
      <p role="status">
        Cliente cadastrado. <Link href={href}>Abrir cadastro confirmado</Link>
      </p>
    );
  return (
    <section
      className="copilot-proposal"
      aria-label="Revisar cadastro proposto"
    >
      <h3>Revisar novo cliente</h3>
      <dl>
        <dt>Nome</dt>
        <dd>{proposal.values.displayName}</dd>
        <dt>Tipo</dt>
        <dd>
          {proposal.values.kind === "PERSON" ? "Pessoa física" : "Empresa"}
        </dd>
      </dl>
      <p>Cria apenas este cadastro. Não cria demanda ou cobrança.</p>
      {proposal.duplicates.length ? (
        <div>
          <strong>Possíveis cadastros existentes</strong>
          <ul>
            {proposal.duplicates.map((row) => (
              <li key={row.href}>
                <Link href={row.href}>{row.name}</Link>
              </li>
            ))}
          </ul>
          <p>Confira antes de criar outro cliente.</p>
        </div>
      ) : (
        <p>
          Nenhum candidato pelo início deste nome. Isso não garante ausência de
          duplicidade.
        </p>
      )}
      <p>
        Revisão válida até{" "}
        {new Date(proposal.expiresAt).toLocaleTimeString("pt-BR")}.
      </p>
      {error ? (
        <p role="alert" className="error-message">
          {error}
        </p>
      ) : null}
      <div className="overview-actions">
        <button
          className="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              try {
                const result = await approveCopilotCustomerAction(
                  slug,
                  proposal.token,
                  true,
                );
                if (result.ok) {
                  setHref(result.href);
                  setState("done");
                } else setError(errorMessage(result.error));
              } catch {
                setError(
                  "Resultado incerto. Tente confirmar esta mesma proposta: a chave é preservada para impedir cadastro duplicado.",
                );
              }
            })
          }
        >
          {pending ? "Confirmando…" : "Confirmar criação deste cliente"}
        </button>
        <button
          className="button button-outline"
          disabled={pending}
          onClick={() => setState("rejected")}
        >
          Descartar proposta
        </button>
      </div>
    </section>
  );
}
export function CopilotPanel({
  slug,
  providers,
  initialProvider,
  decisionsEnabled,
}: {
  slug: string;
  providers: string[];
  initialProvider: string;
  decisionsEnabled: boolean;
}) {
  const message = useRef<HTMLTextAreaElement>(null);
  const [provider, setProvider] = useState(
    providers.includes(initialProvider)
      ? "auto"
      : (providers[0] ?? initialProvider),
  );
  const [prompt, setPrompt] = useState(""),
    [replies, setReplies] = useState<Reply[]>([]),
    [error, setError] = useState(""),
    [pending, start] = useTransition();
  return (
    <div
      className={`copilot-layout ${replies.length ? "has-replies" : "is-empty"}`}
    >
      <aside className="copilot-guide">
        <h2>Como posso ajudar</h2>
        <p>
          Consulte fatos da equipe ou prepare um cliente para conferir antes de
          cadastrar.
        </p>
        {[
          "Quais situações precisam da minha atenção hoje?",
          "Encontre os clientes com nome começando por Silva.",
          "Quais demandas estão abertas?",
          "Quais serviços estão em andamento?",
        ].map((example) => (
          <button
            key={example}
            type="button"
            className="button button-outline"
            disabled={pending}
            onClick={() => {
              setPrompt(example);
              message.current?.focus();
            }}
          >
            <Icon name="arrow" size={16} />
            {example}
          </button>
        ))}
        <p className="supporting-copy">
          Piloto com dados de teste. A consulta envia o texto e os resumos
          necessários ao provedor escolhido. O histórico fica nesta página e
          cada pergunta é independente.
        </p>
      </aside>
      <section
        className="copilot-conversation"
        aria-label="Consultas ao copiloto"
        aria-busy={pending}
      >
        {!replies.length ? (
          <div className="copilot-welcome">
            <JabotiAsciiScene />
            <p className="eyebrow">
              <span className="live-dot" /> Seu espaço para clarear ideias
            </p>
            <h2>
              Um olhar atento.
              <br />
              <span>O próximo passo mais claro.</span>
            </h2>
            <p>O que vamos cuidar na sua operação?</p>
          </div>
        ) : null}
        {!providers.length ? (
          <p role="status">
            Configure uma chave e o identificador de modelo no servidor para
            começar.
          </p>
        ) : null}
        <div className="copilot-replies" aria-live="polite">
          {replies.map((reply, index) => (
            <article key={index} className="copilot-reply">
              <h2>{reply.question}</h2>
              <p className="copilot-answer">{reply.result.text}</p>
              {reply.result.references.length ? (
                <nav aria-label="Registros consultados">
                  <ul>
                    {reply.result.references.map((record) => (
                      <li key={record.href}>
                        <Link href={record.href}>{record.label}</Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              ) : null}
              {reply.proposals.map((proposal) => (
                <CustomerProposal
                  key={proposal.token}
                  proposal={proposal}
                  slug={slug}
                />
              ))}
              <p className="supporting-copy">
                {labels[reply.result.provider]} · {reply.result.model} ·{" "}
                {(reply.result.elapsedMs / 1000).toFixed(1)}s ·{" "}
                {reply.result.inputTokens} tokens de entrada /{" "}
                {reply.result.outputTokens} de saída
                {reply.result.fallback
                  ? " · provedor alternativo utilizado"
                  : ""}
              </p>
              <details>
                <summary>
                  Consultas executadas ({reply.result.traces.length})
                </summary>
                {reply.result.traces.map((trace) => (
                  <div key={trace.callId}>
                    <h3>
                      {trace.name} · {trace.elapsedMs}ms
                    </h3>
                    <p>Chamada {trace.callId} · concluída</p>
                    <pre>{trace.arguments}</pre>
                    <pre>{trace.output}</pre>
                  </div>
                ))}
              </details>
            </article>
          ))}
        </div>
        {pending ? (
          <p className="copilot-pending" role="status">
            <Icon name="copilot" size={16} /> Consultando sua pergunta. Aguarde
            o resultado.
          </p>
        ) : null}
        <form
          className="copilot-compose"
          onSubmit={(event) => {
            event.preventDefault();
            setError("");
            const question = prompt.trim();
            start(async () => {
              try {
                const response = await copilotAction(slug, question, provider);
                if (response.ok) {
                  setReplies((previous) => [
                    ...previous.slice(-7),
                    {
                      question,
                      result: response.result,
                      proposals: response.proposals,
                    },
                  ]);
                  setPrompt("");
                } else setError(errorMessage(response.error));
              } catch {
                setError(
                  "A conexão foi interrompida. Sua pergunta foi preservada; tente novamente.",
                );
              }
            });
          }}
        >
          <label htmlFor="copilot-message">
            Sua pergunta ou cadastro para preparar
          </label>
          <textarea
            ref={message}
            id="copilot-message"
            required
            maxLength={4000}
            rows={3}
            value={prompt}
            disabled={pending}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder="O que precisa de atenção na operação?"
          />
          {error ? (
            <p role="alert" className="error-message">
              {error}
            </p>
          ) : null}
          <div className="copilot-compose-footer">
            <div className="copilot-provider-control">
              <label htmlFor="copilot-provider">Provedor</label>
              <select
                id="copilot-provider"
                value={provider}
                disabled={pending}
                onChange={(event) => setProvider(event.target.value)}
              >
                {providers.includes(initialProvider) ? (
                  <option value="auto">
                    Padrão: {labels[initialProvider]} (permite alternativo
                    configurado)
                  </option>
                ) : null}
                {providers.map((id) => (
                  <option key={id} value={id}>
                    {labels[id]} (sem troca automática)
                  </option>
                ))}
              </select>
            </div>
            <button
              className="button"
              disabled={pending || !providers.length || !prompt.trim()}
            >
              {pending ? "Consultando…" : "Enviar pergunta"}
              <Icon name="arrow" size={17} />
            </button>
          </div>
          {decisionsEnabled ? (
            <details className="copilot-experiment">
              <summary>Laboratório · Microsoft Decisions</summary>
              <button
                type="button"
                className="button button-outline"
                disabled={pending || !prompt.trim()}
                onClick={() => {
                  setError("");
                  const question = prompt.trim();
                  start(async () => {
                    try {
                      const response = await decisionCopilotAction(
                        slug,
                        question,
                      );
                      if (response.ok) {
                        setReplies((previous) => [
                          ...previous.slice(-7),
                          { question, result: response.result, proposals: [] },
                        ]);
                        setPrompt("");
                      } else setError(errorMessage(response.error));
                    } catch {
                      setError("Falha na consulta Decisions. Tente novamente.");
                    }
                  });
                }}
              >
                Testar esta pergunta com Microsoft Decisions
              </button>
              <p className="supporting-copy">
                Experimento de seleção tipada: atenção, demandas ou serviços.
                Sem texto generativo ou cadastro.
              </p>
            </details>
          ) : null}
        </form>
      </section>
    </div>
  );
}
