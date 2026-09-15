# M0.1 preflight evidence

Date: 2026-09-15

Worktree: `C:\Users\garot\.codex\worktrees\0871\JabotiOS`
Starting SHA: `a6b59a6621d2270390033b3229285b6162eb9484`

## Adoption and scope

- `docs/implementation/06_IMPLEMENTATION_PLAN.md` is version `1.1-final` and has status `READY_FOR_CODEX_EXECUTION`.
- `docs/schema_contracts/CONTRACT_ERRATA_03_04_v1.md` has status `ADOPTED_NARROW_CONTRACT_ERRATA`.
- `docs/schema_contracts/POST_FREEZE_CONTRACT_VALIDATION.md` records both errata items as adopted, the final plan hash, `FREEZE_CONFLICTS: NONE_AFTER_ERRATA_03_001`, and `PLAN_STATUS = READY_FOR_CODEX_EXECUTION`.
- Commit `6ab502637956112d7368e1a79d3c2ea17df5b3f1` added the final plan and errata; commit `a6b59a6621d2270390033b3229285b6162eb9484` recorded the canonical final handoff adoption.
- The user explicitly authorized milestone M0 in the current session. M1 and later milestones remain out of scope.

## Git baseline

| Check                         | Observed result                            |
| ----------------------------- | ------------------------------------------ |
| `git status --short --branch` | `## HEAD (no branch)`; no changed paths    |
| `git rev-parse HEAD`          | `a6b59a6621d2270390033b3229285b6162eb9484` |
| `git branch --show-current`   | empty: detached `HEAD`                     |
| `git diff --check`            | exit 0, no output                          |
| nested `AGENTS.md` search     | only repository-root `AGENTS.md` exists    |

## Document hashes

The repository checkout uses CRLF working-tree bytes. Canonical hashes are calculated after CRLF-to-LF normalization and match every adopted value.

| Document                                                       | Raw checkout SHA-256                                               | Canonical LF SHA-256                                               |
| -------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `AGENTS.md`                                                    | not used as normative identity                                     | `e2ae9034bb92ab3e308f25f81b7f361897c4735cccf93084702f263bdc7a6993` |
| `docs/architecture/ARCHITECTURE_FREEZE_v1.md`                  | `963785cbeab77a28ebb3f7538e55feab8b1bc98e7cdac7c4b2861c54c8a1790b` | `f560ef92bc92394044ca1250153bb5c7d00f3ae1e1c4bbb81b3df0c787157cf3` |
| `docs/implementation/06_IMPLEMENTATION_PLAN.md`                | `ed595d645624023a4b2876d55dc4f42506ca84742d68a3457146b665beac8da6` | `6ba58c4d90efbb867a1de620d0f44e4fb7f9d51804f13df4d9626cacd4be3f0d` |
| `docs/schema_contracts/02_DOMAIN_DATA_MODEL_DETAILED.md`       | `ea826660826abb24ee32b5ba917a0d9a6c3b8b17a9a9b3912c54647937aa7e9e` | `f5724514949239592f9733f1fee9b970c28e061b8736bef6c757a2007cba3b1e` |
| `docs/schema_contracts/03_DATABASE_SCHEMA_AND_RLS.md`          | `8c1a91f00d4756a86e38e0069c52cb85f11282754358bd2eba2d9a21e80bd942` | `c547b3f77ff97616e1f50dc8fc568ac9583c578dea10a29b04fc9a90dda2274b` |
| `docs/schema_contracts/04_FINANCIAL_INVARIANTS_AND_GOLDENS.md` | `e3cad4988c8afc6e87a8b84f407fdf6dbce6f16ab5eab655e1b82bff894fd4a1` | `b985222e275d3e8936350e63e9ab689152ab4cd61be25373f8f507cc745306c4` |
| `docs/schema_contracts/05_ANALYTICS_METRICS_CONTRACT.md`       | `7f7199680ed0fd6c89e03b4d767455d026de7c44ff9ae6a5aa3a92bc2ccf00d2` | `74b5cc212a768a8936bed9b9e95ee70e2a99c3e0408b3071c62ab192fc6300a4` |
| `docs/schema_contracts/CONTRACT_ERRATA_03_04_v1.md`            | `217e97a2a2ba961d4fbfd399b4f891d1f14a2ad627d57de0c133801e0c1b8de4` | `4d01c11639985d66f031bd1a72721314c601c0c220aedae1e5eac549595dacd7` |
| `docs/schema_contracts/POST_FREEZE_CONTRACT_VALIDATION.md`     | `dd1d796dd1f06e250552eec16cf8847631a574df12aa1f013ec08da73264a5f3` | `1ea6c39c49c07381301a96f7bdd9e49ecb3b6e0e7a0b75bb283a834b7787baf2` |

The root, implementation, and schema-contract copies of `06_IMPLEMENTATION_PLAN.md` have the same length and canonical SHA-256. The user selected the implementation-path copy as the execution source.

## Initial inventory

The starting tree has 18 tracked files: governance/documentation plus `README.md`. It has no executable application, package manifest, lockfile, source directory, migration, tests, PostgreSQL harness, Supabase local configuration, or CI workflow. This matches the plan's greenfield baseline.

## Commands actually run

- `Get-Content -Raw -LiteralPath AGENTS.md`
- `git status --short --branch`
- `git rev-parse HEAD`
- `git branch --show-current`
- `git worktree list --porcelain`
- `git log -5 --oneline --decorate`
- `rg --files -g AGENTS.md -g !node_modules -g !**/.next/**`
- `rg --files docs`
- SHA-256 calculation over raw checkout bytes and CRLF-to-LF normalized bytes
- `git diff --check`
- `git diff --stat`
- `git diff --name-status`
- `git ls-files -s`
- targeted reads of M0, common obligations, initial ledger and M0-relevant Architecture Freeze sections
- adoption reads/searches across the errata, validation, final plan audit and adoption commits
- local tool version checks for Node, npm, Corepack, pnpm, Docker, Docker Compose, PostgreSQL client, Supabase CLI and Git

## Result

After the ledger and this evidence file were created, `git diff --check` returned exit 0 with no output.

`M0.1 = PASS`. The adoption, document identity, Git/worktree baseline, initial inventory, initial status snapshot and whitespace gate are all recorded. No application code was introduced by M0.1.
