# JabotiOS

JabotiOS is a multi-tenant operations management platform for service businesses. It connects customer management, quotes, service execution and financial records in one application, keeping the history of each operation traceable from the initial request to payment.

## What it does

- **CRM and intake:** manage customers, contacts, service locations, requests and service catalogs.
- **Sales and operations:** create quotes, track acceptance, convert approved work into jobs and manage field visits, checklists and service documentation.
- **Finance:** track receivables, register and allocate payments, and handle adjustments and reversals without losing historical records.
- **Team management:** manage organizations, invitations and role-based access for owners, managers and workers.

An experimental AI copilot explores read-only business queries and proposals that require explicit confirmation before changing records.

## Engineering

The application uses Next.js, React and strict TypeScript, with PostgreSQL and Supabase for persistence, authentication and storage.

The main engineering challenge is keeping the system consistent across financial and operational workflows, particularly when different users act concurrently. The architecture emphasizes:

- Tenant isolation through PostgreSQL row-level security (RLS) and server-side authorization.
- Transactional writes, idempotent commands and concurrency controls.
- Explicit financial events and exact decimal arithmetic for auditable balances.
- Private, permission-scoped file storage and forward-only database migrations.

## Development

Use the Node.js version specified in [`.nvmrc`](.nvmrc), pnpm 11.19.0 and Docker with Docker Compose for integration tests.

```bash
git clone https://github.com/01110100chony/JabotiOS.git
cd JabotiOS
corepack enable
corepack prepare pnpm@11.19.0 --activate
pnpm install --frozen-lockfile
```

Copy [`.env.example`](.env.example) to `.env.local` and configure a dedicated development database and Supabase project with the appropriate runtime roles before starting authenticated workflows. Keep credentials server-side and out of version control.

```bash
pnpm dev
```

## Testing

The project includes Vitest and Playwright suites for business rules, database integrity, tenant isolation, concurrency, financial regression cases and browser workflows.

```bash
pnpm typecheck
pnpm lint
pnpm test:unit
pnpm db:reset:test
pnpm db:migrate:test
pnpm db:check
pnpm test:db
pnpm test:rls
pnpm test:concurrency
pnpm test:golden
```

The reset command recreates the disposable test database. Do not run it against a database or Docker project containing real data. Storage and browser suites are also defined in the [CI workflow](.github/workflows/ci.yml), including the isolated provider setup.

## Project status

JabotiOS is in active development. The [implementation status](IMPLEMENTATION_STATUS.md) records validated milestones, test evidence and outstanding release requirements. The [implementation plan](06_IMPLEMENTATION_PLAN.md) provides further architectural and domain details.

The AI copilot is experimental and disabled in production; the project does not claim a live payment-provider integration or a production-ready release.
