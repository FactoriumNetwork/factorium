# Outreach pipeline ledger

How repos get from "scout found it" to "fork prepared" — with a human-shaped
gate at every step that touches anyone else's project. Nothing in this
pipeline contacts a third party automatically.

## Stages

1. **Scout** (`tools/github-scout.mjs`, weekly) — read-only GitHub code search
   for repos whose CI already runs `npm audit`. Ranks by stars/activity/license.
   Output: candidate list in the weekly report issue. No contact.
2. **Validation** (`tools/validate-candidates.mjs`, weekly top 3 + lead runs) —
   fixed rubric: audit already in CI (+3), any lockfile (+2), active <30d (+2),
   permissive license (+1), ≥5 direct deps (+1). Stale/archived/no lockfile =
   REJECT. Verdicts SUPPORT / HOLD / REJECT with reasons.
3. **Lead decision** — the lead agent reviews verdicts and picks at most a
   small number to support. SUPPORT means "prepare one scoped fork", never
   "contact them".
4. **Fork agent** — one use-specific agent per supported repo. Scope is
   mechanical and local: shallow-clone to a temp dir, one branch
   (`factorium-signed-audit-publishing`), add exactly one workflow file,
   draft the PR body to a local file. **No push, no fork, no PR, no comment,
   no secrets.** The lead agent reviews the diff and `git status` before
   anything is recorded here.
5. **Approval** — opening the fork/PR requires an explicit decision at this
   point (user or lead in-session). The PR body discloses the automated scout.

## Guardrails (why this cannot go rogue)

- Scout and validator are read-only GitHub API clients; they have no write paths.
- Fork agents run in throwaway temp clones with a deny-list in their task
  (no push/fork/PR/comment/credentials) and a single-file change budget.
- Every stage writes a record (weekly issue + this ledger) before the next
  stage is allowed to start.
- Worst case at any stage is a deletable temp directory.

## Current state (2026-12-09)

| Repo | Scout score | Validation | Lead decision | Stage |
|---|---|---|---|---|
| Vonage/vonage-node-sdk | 61 | REJECT (no lockfile) | — | closed |
| crossbario/autobahn-js | 57 | REJECT (no lockfile) | — | closed |
| **GlitterKill/sdl-mcp** | — | **SUPPORT** (score 7: lockfile, 24 deps, audit workflow, 505★, MCP-native audience) | **Supported** | Fork pushed (Colbster143/sdl-mcp, branch `factorium-signed-audit-publishing`, 1 file, 1 commit). PR creation via API was refused by GitHub ("does not have the correct permissions to execute CreatePullRequest"), so opening is a 2-click browser step for the account owner: https://github.com/GlitterKill/sdl-mcp/compare/main...Colbster143:factorium-signed-audit-publishing?expand=1 — title "Publish a signed dependency audit weekly (Factorium)", body per prepared draft (disclosed scout origin, delete-file-to-remove). Awaiting that click; then record PR URL here. |
| 18F/analytics-reporter | — | SUPPORT (score 7: lockfile, 15 deps, public-domain license, 669★) | Backup | Hold — credible but slower-moving; use if sdl-mcp declines or stalls. |
| harshitethic/chatgpt-bot-telegram | — | SUPPORT (score 7, small) | Not selected | Hold — valid but low reach; keep in pool. |
| SAP-samples/hana-developer-cli-tool-example | — | REJECT (no lockfile) | — | closed |
| hossein-zare/react-native-dropdown-picker | 20 | REJECT (stale) | — | closed |

Notes on the first fork: the added workflow publishes `--from-package-json`
weekly; maintainer setup is one local command + storing the credentials file
as a repo secret (both spelled out in the workflow comments and PR body).
Without the secret each CI run mints a fresh publisher identity — functional
but churny, hence the documented setup step.
