# Outreach pipeline ledger

How repos get from "scout found it" to "fork prepared" — with a human-shaped
gate at every step that touches anyone else's project. Nothing in this
pipeline contacts a third party automatically; filing happens only for
lead-supported candidates, one scoped agent per repo.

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
   "contact them automatically".
4. **Fork agent** — one use-specific agent per supported repo. Scope is
   mechanical and local: shallow-clone to a temp dir, one branch
   (`factorium-signed-audit-publishing`), add exactly one workflow file,
   draft the PR body to a local file. The lead agent reviews the diff and
   `git status` before anything leaves the machine.
5. **Filing** — fork pushed under the project account, then PR opened;
   if the owner has PRs disabled (compare-page banner / API 404), the same
   proposal is filed as an Issue instead. PR/issue bodies disclose the
   automated scout origin and that deleting the workflow file removes it.

## Guardrails (why this cannot go rogue)

- Scout and validator are read-only GitHub API clients; they have no write paths.
- Fork agents run in throwaway temp clones with a single-file change budget
  and a deny-list in their task (no push/PR/comment/secrets during prep).
- Filing is a separate lead-run step, recorded here per repo, after the
  fork diff is reviewed.
- Worst case at any stage before filing is a deletable temp directory.

## Cadence

- **Week 1 exception (2026-12-09): 10 swings** — deliberate early push for
  feedback on obstacles (PR-disabled repos, monorepo root-deps, maintainer
  response patterns).
- **Steady state: 3 swings/week.** The weekly validator shortlists the top 3;
  the lead supports from those reports. No bulk filing beyond that.

## Swings taken (2026-12-09)

| # | Repo | Validation | Filed as | Link |
|---|---|---|---|---|
| 1 | GlitterKill/sdl-mcp | SUPPORT 7 | Issue (owner disabled PRs) | https://github.com/GlitterKill/sdl-mcp/issues/60 |
| 2 | hoangsonww/Claude-Code-Agent-Monitor | SUPPORT 9 | PR | https://github.com/hoangsonww/Claude-Code-Agent-Monitor/pull/420 |
| 3 | Bitterbot-AI/bitterbot-desktop | SUPPORT 9 | PR | https://github.com/Bitterbot-AI/bitterbot-desktop/pull/421 |
| 4 | cheaper-inference/OmniRoute | SUPPORT 9 | PR | https://github.com/cheaper-inference/OmniRoute/pull/22579 |
| 5 | ruvnet/ruflo | SUPPORT 9 | PR | https://github.com/ruvnet/ruflo/pull/5324 |
| 6 | fonoster/fonoster | SUPPORT 8 | PR | https://github.com/fonoster/fonoster/pull/1460 |
| 7 | LibreChat-AI/LibreChat | SUPPORT 8 | PR | https://github.com/LibreChat-AI/LibreChat/pull/19934 |
| 8 | 18F/analytics-reporter | SUPPORT 7 | PR | https://github.com/18F/analytics-reporter/pull/1113 |
| 9 | harshitethic/chatgpt-bot-telegram | SUPPORT 7 | PR | https://github.com/harshitethic/chatgpt-bot-telegram/pull/20 |
| 10 | geezerrrr/agent-town | SUPPORT 6 | PR | https://github.com/geezerrrr/agent-town/pull/11 |

Each swing added exactly one file (`.github/workflows/factorium-audit.yml`,
44 lines) on branch `factorium-signed-audit-publishing` in the
Colbster143 fork. Maintainer setup: run the publisher once locally, store
credentials as repo secret `FACTORIUM_PUBLISHER_CREDS` (documented in the
workflow comments and each PR body).

## Rejected / held during selection (2026-12-09)

- REJECT: Vonage/vonage-node-sdk, crossbario/autobahn-js, SAP-samples/hana-developer-cli-tool-example (no lockfile);
  hossein-zare/react-native-dropdown-picker (stale); activepieces/activepieces, can1357/oh-my-pi, iOfficeAI/AionUi (rubric).
- HOLD (not swung): upstash/context7, ChromeDevTools/chrome-devtools-mcp,
  CopilotKit/CopilotKit — huge MCP repos but root package.json has ~0 direct
  dependencies (monorepos), so `--from-package-json` at the root would publish
  nothing. Legitimate only if the publisher learns monorepo/package-path
  support; promising future work, not today's swing.
- HOLD: morluto/rea, koala73/worldmonitor, CherryHQ/cherry-studio, QwenLM/qwen-code,
  different-ai/openwork, nirholas/universal-crypto-mcp — score 4–6, kept in pool.

## Lessons so far

- Confirm PRs are enabled before fork prep (sdl-mcp wasted a cycle; its
  maintainer disables PRs repo-wide). Filing fallback = Issue.
- Code-search pool repeats the same hits; topic searches (topic:mcp,
  topic:ai-agent) widen it materially. Busy repos have enormous PR numbers
  (e.g. OmniRoute #22579) — expect most drive-by PRs to be ignored; responses
  from smaller repos are the realistic signal.
- Monorepo root-deps≈0 is common among flagship MCP repos; supporting
  per-package publishing would unlock that whole class.
- **Pin the publisher to an immutable commit SHA in every fork workflow**
  (added 2026-12-11). First substantive maintainer feedback came from
  ruvnet/ruflo nightly triage: running unpinned third-party code from a
  GitHub branch ref in CI, plus holding a secret, is a supply-chain trust
  decision. Response pushed: workflow now pins
  `github:FactoriumNetwork/factorium#ab5aa84d2939d371dda94391dc9c669c16acb03a`
  and a reply was posted on the PR. Future fork prep must pin the then-current
  Factorium main SHA; a future pinned npm release would be cleaner still.
