# M0.2 validation evidence

Date: 2026-09-15

Starting SHA: `a6b59a6621d2270390033b3229285b6162eb9484`
Database role / authority mode: not applicable; this step creates no database object or product authority path.

## Implemented surface

- One private root package managed by pnpm; no internal workspace package or monorepo was created.
- Exact direct dependency versions and a committed `pnpm-lock.yaml`.
- Node and pnpm pins through `.nvmrc`, `engines` and `packageManager`.
- Strict TypeScript configuration, minimal Next.js App Router application and minimal PWA manifest.
- Prettier formatting, ESLint with TypeScript and Next.js core-web-vitals rules, standalone typecheck and production build scripts.
- `.env.example` contains only a synthetic local PostgreSQL URL and no browser-public secret convention.
- `src/server/application-runtime.ts` imports `server-only`; its only consumer is a Server Component.

No domain entity, business table, SQL migration, RLS policy, product authentication, business feature, provider adapter, broad design system or deployment configuration was introduced.

## Pinned direct dependencies

| Package/runtime            |   Version | Selection evidence                                                        |
| -------------------------- | --------: | ------------------------------------------------------------------------- |
| Node.js                    | `24.14.1` | installed stable Node 24 runtime; satisfies Next.js 16 minimum Node 20.9  |
| pnpm                       | `11.19.0` | installed stable version used to create and verify the lockfile           |
| Next.js                    |  `16.3.5` | npm `latest` on 2026-09-15                                                |
| React / React DOM          |  `19.3.0` | npm `latest` on 2026-09-15                                                |
| TypeScript                 |   `6.0.3` | current stable API-compatible line accepted by `typescript-eslint@8.70.0` |
| ESLint                     | `10.10.0` | npm `latest` on 2026-09-15                                                |
| Prettier                   |   `3.9.6` | npm `latest` on 2026-09-15                                                |
| `@next/eslint-plugin-next` |  `16.3.5` | matches the pinned Next.js release                                        |
| `typescript-eslint`        |  `8.70.0` | exact version; peers accept ESLint 10 and TypeScript below 6.1            |
| `server-only`              |   `0.0.1` | stable boundary marker used by Next.js Server Components                  |

Primary compatibility references inspected:

- <https://nextjs.org/docs/app/getting-started/installation>
- <https://nextjs.org/docs/app/guides/upgrading/version-16>
- <https://www.npmjs.com/package/next?activeTab=versions>
- <https://www.npmjs.com/package/react?activeTab=versions>
- <https://www.npmjs.com/package/react-dom?activeTab=versions>
- <https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/>
- <https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/>
- <https://www.npmjs.com/package/eslint?activeTab=versions>
- <https://www.npmjs.com/package/prettier?activeTab=versions>

## Commands and final results

| Command                                                                                | Result                                                                                                 |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `pnpm install --frozen-lockfile --offline --reporter=append-only`                      | `PASS`; lockfile already up to date, exit 0                                                            |
| `pnpm peers check`                                                                     | `PASS`; no peer dependency issues found                                                                |
| `pnpm format:check`                                                                    | `PASS`; all matched files use Prettier style                                                           |
| `pnpm lint`                                                                            | `PASS`; zero warnings/errors                                                                           |
| `pnpm typecheck`                                                                       | `PASS`; `tsc --noEmit`, exit 0                                                                         |
| `pnpm build`                                                                           | `PASS`; Next.js 16.3.5 compiled, typechecked and generated `/`, `/_not-found`, `/manifest.webmanifest` |
| secret/public-prefix scan over `.env.example`, `src`, `package.json`, `next.config.ts` | expected no-match exit 1; no `NEXT_PUBLIC_`, service-role, private-key or secret identifier found      |
| server-boundary import scan                                                            | `PASS`; `server-only` marker and server-component consumer found                                       |
| `git diff --check`                                                                     | `PASS` before evidence write; repeated at step close                                                   |

## Controlled failures resolved

1. Registry access initially failed TLS validation. The install was repeated using Node's Windows system CA support; strict TLS validation remained enabled.
2. An interrupted install left an incomplete generated `node_modules`. Only that verified worktree-local ignored directory was removed, then rebuilt from the lockfile.
3. pnpm's default global virtual-store behavior differed between interactive and CI runs. `enableGlobalVirtualStore: false` now fixes one isolated layout for both modes.
4. `typescript@7.0.2` typechecked but failed lint because TypeScript 7.0 ships no programmatic API accepted by `typescript-eslint`. The compatible stable `typescript@6.0.3` line is pinned.
5. The aggregate `eslint-config-next` selected legacy plugins whose peer declarations excluded ESLint 10; downgrading ESLint 9 was rejected because that package line is deprecated. Direct current Next.js and TypeScript plugins preserve the required lint rules and pass `pnpm peers check` with ESLint 10.
6. The first sandboxed production build compiled but failed when Next.js attempted to spawn a worker (`spawn EPERM`). The identical command passed outside that sandbox restriction.

## Result

The exact-version lockfile installs frozen, the minimal application formats, lints, typechecks and builds, and the server-only boundary is active without a client-side secret surface. `M0.2 = PASS` once the post-evidence formatting and whitespace checks return exit 0.
