import "server-only";
import type { Pool } from "pg";
import { resolveOrganizationBySlug } from "../access/organization-context";
import { customerSearch } from "../customers-sales/crm-queries";
import { openIntake } from "../customers-sales/intake-queries";
import { attentionOverview } from "../execution/attention-queries";
import { openJobs } from "../execution/field-queries";
import { type ToolExecutor } from "./orchestrator";
import { customerValues, signProposal, type Proposal } from "./proposals";
import { AiError, object, type ToolDefinition } from "./types";

const schema = (
  properties: Record<string, unknown> = {},
): Record<string, unknown> => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
export const toolDefinitions: ToolDefinition[] = [
  {
    name: "get_demo_service_order",
    description:
      "Fixture sintética TEST-001 do laboratório, não é registro de negócio.",
    parameters: schema({
      order_reference: { type: "string", enum: ["TEST-001"] },
    }),
  },
  {
    name: "search_customers",
    description:
      "Busca clientes ativos pelo INÍCIO do nome. Até 10, sem dados de contato/documentos.",
    parameters: schema({
      prefix: { type: "string", minLength: 2, maxLength: 80 },
    }),
  },
  {
    name: "get_operational_attention",
    description:
      "Fila atual da home: recorrências, aceites sem conversão, serviços para conferir, entregas parciais. Não representa todos os atrasos.",
    parameters: schema(),
  },
  {
    name: "get_open_requests",
    description: "Até 10 demandas abertas ou qualificadas mais recentes.",
    parameters: schema(),
  },
  {
    name: "get_open_jobs",
    description: "Até 10 serviços Field em aberto mais recentes.",
    parameters: schema(),
  },
  {
    name: "prepare_customer",
    description:
      "Prepara cadastro de cliente, SEM gravar. Exige nome e tipo informados pelo usuário; revisão/aprovação explícita na interface.",
    parameters: schema({
      display_name: { type: "string", minLength: 1, maxLength: 120 },
      kind: { type: "string", enum: ["PERSON", "BUSINESS"] },
    }),
  },
];
export function validateToolArguments(
  name: string,
  raw: string,
): Record<string, unknown> {
  if (raw.length > 2000) throw new AiError("AI_ARGUMENTS_INVALID");
  let args;
  try {
    args = object(JSON.parse(raw));
  } catch {
    throw new AiError("AI_ARGUMENTS_INVALID");
  }
  const definition = toolDefinitions.find((tool) => tool.name === name);
  if (!definition) throw new AiError("AI_TOOL_UNKNOWN");
  const properties = object(definition.parameters.properties);
  if (
    Object.keys(args).sort().join(",") !==
    Object.keys(properties).sort().join(",")
  )
    throw new AiError("AI_ARGUMENTS_INVALID");
  if (
    name === "search_customers" &&
    (typeof args.prefix !== "string" ||
      args.prefix.trim().length < 2 ||
      args.prefix.length > 80)
  )
    throw new AiError("AI_ARGUMENTS_INVALID");
  if (name === "get_demo_service_order" && args.order_reference !== "TEST-001")
    throw new AiError("AI_ARGUMENTS_INVALID");
  if (name === "prepare_customer") customerValues(args);
  return args;
}
export function demoOrder() {
  return {
    fixture: true,
    order_reference: "TEST-001",
    status: "IN_PROGRESS",
    customer: "Cliente Teste",
    description: "Instalação de ar-condicionado",
    pending_steps: ["Checklist final"],
  };
}
export function createTools(
  pool: Pool,
  verifiedUserId: string,
  slug: string,
  expectedOrganizationId: string,
): ToolExecutor & { proposals: Proposal[] } {
  const proposals: Proposal[] = [];
  return {
    definitions: toolDefinitions,
    proposals,
    async execute(name, raw) {
      const args = validateToolArguments(name, raw);
      // Never reuse authority captured before an external model call.
      const org = await resolveOrganizationBySlug(pool, verifiedUserId, slug);
      if (
        !org ||
        org.id !== expectedOrganizationId ||
        (org.role !== "OWNER" && org.role !== "MANAGER")
      )
        throw new AiError("AI_FORBIDDEN");
      const context = { organizationId: org.id, verifiedUserId },
        base = `/o/${encodeURIComponent(org.slug)}`;
      if (name === "get_demo_service_order") return demoOrder();
      if (name === "search_customers") {
        if (typeof args.prefix !== "string")
          throw new AiError("AI_ARGUMENTS_INVALID");
        const result = await customerSearch(pool, context, {
          prefix: args.prefix,
          status: "ACTIVE",
          limit: 10,
        });
        return {
          searchMode: "NAME_PREFIX",
          total: result.total,
          items: result.items.map((row) => ({
            id: row.id,
            name: row.display_name.slice(0, 120),
            kind: row.kind,
            status: row.status,
            href: `${base}/customers/${row.id}`,
          })),
        };
      }
      if (name === "get_open_requests")
        return {
          items: (await openIntake(pool, { ...context, limit: 10 })).map(
            (row) => ({
              id: row.id,
              customer: row.customerDisplayName?.slice(0, 120),
              description: row.description.slice(0, 300),
              status: row.status,
              href: `${base}/intake#request-${row.id}`,
            }),
          ),
        };
      if (name === "get_open_jobs")
        return {
          items: (await openJobs(pool, { ...context, limit: 10 })).map(
            (row) => ({
              id: row.id,
              reference: row.public_number,
              title: row.title.slice(0, 200),
              status: row.status,
              href: `${base}/jobs/${row.id}`,
            }),
          ),
        };
      if (name === "get_operational_attention") {
        const overview = await attentionOverview(pool, context);
        return {
          hasOperationalData: overview.hasOperationalData,
          groups: overview.groups.map((group) => ({
            kind: group.kind,
            hasMore: group.hasMore,
            items: group.items.map((row) => ({
              id: row.id,
              customer: row.customer_name.slice(0, 120),
              title: row.title.slice(0, 200),
              reference: row.reference,
              reason: row.reason.slice(0, 500),
              date: row.display_date,
              href:
                group.kind === "acceptance"
                  ? `${base}/quotes/${row.aggregate_id}#quote-conversion`
                  : group.kind === "field"
                    ? `${base}/jobs/${row.aggregate_id}#readiness`
                    : group.kind === "partial"
                      ? `${base}/orders/${row.aggregate_id}`
                      : `${base}/recurrence?occurrence=${row.aggregate_id}#occurrence-${row.id}`,
            })),
          })),
        };
      }
      const values = customerValues(args);
      const matches = await customerSearch(pool, context, {
        prefix: values.displayName.slice(0, 80),
        status: "ACTIVE",
        limit: 5,
      });
      const duplicates = matches.items.map((row) => ({
        name: row.display_name.slice(0, 120),
        href: `${base}/customers/${row.id}`,
      }));
      const proposal = { values, duplicates, ...signProposal(values, context) };
      proposals.push(proposal);
      // Approval envelope never leaves the application for the LLM.
      return {
        status: "AWAITING_HUMAN_REVIEW",
        values,
        duplicates,
        effect: "Criar um cliente; sem demanda ou cobrança automática.",
      };
    },
  };
}
