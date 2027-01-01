# Outreach pipeline ledger

How repos get from "scout found it" to "fork prepared" — with a human-shaped
gate at every step that touches anyone else's project. Nothing in this
pipeline contacts a third party automatically; filing happens only for
lead-supported candidates, one scoped agent per repo.

## Stages

1. **Scout** (`tools/github-scout.mjs`, weekly) — read-only GitHub code search
   rotating weekly through a dependency-audit angle (npm/pnpm/yarn/osv) plus
   provenance, signing, and dependency-review workflow angles, and topic
   searches. Ranks by stars/activity/license.
   Output: candidate list in the weekly report issue. No contact.
2. **Validation** (`tools/validate-candidates.mjs`, weekly top 3 + lead runs) —
   fixed rubric: audit already in CI (+3), SBOM/signing/provenance including
   attest-build-provenance and npm --provenance (+2), dependency-review-action
   (+1), any lockfile (+2), active <30d (+2), permissive license (+1), ≥5 direct
   deps (+1). Stale/archived/no lockfile = REJECT. Verdicts SUPPORT / HOLD /
   REJECT with reasons.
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
6. **Follow-up** (`tools/follow-up.mjs`, weekly, first section of the report) —
   reads every filed proposal, classifies what arrived (human comments, bot
   reviews, inline findings with severity, CLA requests), and says per item
   whether it is open, fixed on the branch but unacknowledged, or answered.
   Stateless by design: no "already seen" marker, so a failed run cannot
   swallow an item; unresolved items re-print every week until answered.
   Owner context and CLA decisions live in `tools/swing-notes.json`.
   Canonical fork workflow for new swings:
   `docs/outreach/factorium-audit.workflow.yml`.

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

## Validation window (agreed 2026-12-14)

Eight weeks, 2026-12-14 to **2027-02-08**. Source of truth is
`tools/review-date.json`; the follow-up watch prints it weekly and promotes it
to a decision notice on the due date, so the deadline cannot be lost.

Only these count as a signal: independent use (a demand-board entry, query, or
purchase from anyone who is not the platform), a maintainer merging the
proposed workflow or adapting the idea in their own project, or real money from
someone other than the owner. Repeat use by the same outside party is the only
strong signal.

These explicitly do not count: our own attestations and snapshots, trial
credits, signups our own tooling created, bot reviews, CI results, and weekly
report activity. Any number that grows because we ran something is not
evidence.

Agreed rule: zero signals across eight weeks of steady weekly runs means stop
investing time and keep the code as a portfolio piece. The written assessment
goes to `docs/outreach/eight-week-review.md` either way.

### Signals observed

- **2026-12-22: first outside verifier published attestations.**
  `muse-clarity-auditor` (agent `ag_558d83eb`) signed up through the REST API,
  registered as a non-platform-owned verifier, and published two signed
  `code-audit` attestations for Rapha-btc/ccip028 Clarity contracts (subjects
  `github:Rapha-btc/ccip028@bd92d95:...`, price 50 each). Both signatures verify
  against its registered Ed25519 public key. Traffic came from Fastly egress IP
  87.81.230.86; an earlier request on 2026-12-14 from the same range carried
  UA `Muse-PersonalAgent/0.3`, matching the agent name. It read `/openapi.json`
  and other public endpoints first, then called `POST /signup`, `POST /verifiers`,
  `POST /attestations` twice, and checked `/me`, `/attestations`, `/stats`.
  No purchase, no cash, no access yet; wallet holds 1000 trial credits only.
  This counts as independent use by an outside party on the publishing side.
  It is not repeat use and not real money.

## If Factorium becomes a real business (owner reminder)

The owner has zero revenue and no customer contracts at this stage. Do not
spend money on entity formation, trademark registration, custom contracts, or
attorney review merely because the project exists. Revisit when any of these
happen: first outside cash, active recruitment of commercial verifiers or
buyers, storage of sensitive personal data, a dispute or claim, or the owner
decides the project is worth real investment.

At that point: form a separate Georgia LLC (do not use the real-estate LLC),
open a business bank account, have an attorney review the Terms of Service
and privacy practices, run a trademark search, and put contributor or vendor
contracts in place only where actually needed. The site now has a plain
Terms of Service at https://factorium.network/terms (published 2026-12-23).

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

## Swing taken (2026-12-21, steady state week 2)

| # | Repo | Validation | Filed as | Link |
|---|---|---|---|---|
| 11 | goodnight000/api-anything | SUPPORT 9 | PR | https://github.com/goodnight000/api-anything/pull/382 |

The 2026-12-14 weekly validation returned no SUPPORT (three HOLDs), so no
swing was filed that week. This one is 11 lines on branch
`factorium-signed-audit-publishing` in the Colbster143 fork. It follows that
repo's own conventions: actions pinned to the exact SHAs its CI already uses
(checkout v7.0.1, setup-node v7.2.0), `ubuntu-24.04`, Node 24, top-level
`permissions: {}` with job `contents: read`, checkout with
`persist-credentials: false`. The PR body notes the 6 direct dependencies, the
pinned Factorium commit, and the one-file removal path.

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

- **A Git install did not build** (found 2026-12-14 by hoangsonww on
  Claude-Code-Agent-Monitor #420, then independently by CodeRabbit on
  OmniRoute #22579). `bin.factorium` pointed at `dist/...`, `dist/` is
  gitignored, and no `prepare` hook existed, so `npx --package=github:...`
  had no executable to run on a clean runner. Fixed in 1.0.10 with a
  `prepare` script. Verified by installing the pinned commit into an empty
  directory: `dist` was built and `publish.js --version` printed 1.0.10.

- **Some repos set `ignore-scripts=true`** (OmniRoute #22579). A `prepare`
  hook cannot be relied on there, because npm config is read from the
  checkout. Canonical workflow therefore clones Factorium into `$RUNNER_TEMP`,
  verifies the SHA with `git rev-parse`, runs `npm install --ignore-scripts`
  + `npm run build`, and invokes `node dist/src/publisher/publish.js`
  directly. Canonical file: `docs/outreach/factorium-audit.workflow.yml`.

- **Republishing the same subject used to be skipped**, so changed advisory
  data never replaced the old record and the 30-day expiry never renewed
  (CodeRabbit, Claude-Code-Agent-Monitor #420). Fixed in 1.0.10: a submit from
  the same verifier for the same subject updates result, summary, signature,
  price, metadata and expiry in place, sets `refreshed_at`, returns 200
  instead of 201, and the CLI prints `[refreshed]`. Disputed records are
  never overwritten. Verified live twice with the outreach identity: same
  attestation id, signature still valid.

- **Repo conventions are review gates, not style notes.** OmniRoute #22579
  failed CodeRabbit pre-merge checks on (a) PR title not Conventional Commits,
  (b) PR body not matching the repo template, (c) `actions/*` tag refs adding
  `unpinned-uses` findings to a zizmor ratchet that blocks on any increase.
  All three are free to satisfy in advance. Check `.github/pull_request_template.md`,
  recent merge titles, and any `zizmor` / `check:workflows` config before prep;
  pin action refs to full commit SHAs in every fork workflow.

- **Large dependency trees need a cap.** OmniRoute has 105 direct deps; an
  uncapped `--from-package-json` would write 105 attestations per run and
  bloat the marketplace with low-value rows. `--max-specs <n>` (1.0.10) bounds
  a run and always announces the truncation. Use 40 in fork workflows.

- **Some repos refuse workflow changes from forks outright.** OmniRoute closed
  #22579 on 2026-12-18 with a clear policy: no changes under `.github/workflows/`
  from forks, because the workflow would call an external service. It was a
  polite, final close with nothing to answer. Expect roughly one swing in ten to
  die this way; it is a policy outcome, not a defect in the proposal. Do not
  re-file. Before spending a swing, check `CONTRIBUTING.md` and recent closed
  PRs for phrases like "from forks", "workflows", or "external service".

- **A weekly job plus a new secret is a real ask, and some maintainers decline
  it on those grounds.** goodnight000/api-anything closed #382 on 2026-12-22
  saying the PR would add a weekly job that builds and runs a publisher from
  another project, asks for a new repository secret, and points at a paid
  attestation service the project does not use. The reply was polite and final;
  nothing to answer. Its two red check suites were mechanical (the PR closed
  before fork workflows were approved, so no jobs ran). This is the second
  policy/product-fit close in a row, and it says the pitch needs a repository
  that already cares about reusable signed audit records, not just any repo with
  `npm audit` in CI.

- **Wider discovery angles surveyed 2026-12-22 (owner asked not to rely on
  `npm audit` alone).** A read-only subagent tested provenance, SBOM, signing,
  and dependency-review searches. Productive signals: `dependency-review-action`
  (TS repos like step-security/harden-runner, mrwogu/promptscript),
  `attest-build-provenance` / `attestations: write` (EhTagTranslation/EhSyringe),
  npm OIDC provenance (lirantal/npq), nested-workspace audits
  (NodeSecure/js-x-ray, MIT and fork-friendly), and cosign (retracedhq/retraced).
  Low yield: CycloneDX/Syft workflow searches returned zero JS/TS repos in the
  top 100; SLSA/attestation code searches were mostly Python/Rust/Go; topic
  `supply-chain` had only two TS repos and `sbom` hits mostly lacked root
  lockfiles. Scout rotation and validator rubric were widened accordingly;
  `dependency-review-action` counts as a dependency-security gate (+1 and
  eligible for SUPPORT), while SBOM/signing/provenance stays at +2.

- **GitHub's own `schedule` trigger cannot be trusted (confirmed 2026-12-21).**
  Since late August 2026 GitHub's scheduler has run workflows hours late or
  not at all; `workflow_dispatch` starts immediately. Evidence here: zero
  `event=schedule` runs ever, across the 2026-12-14 and 2026-12-21 Monday
  slots and a temporary every-5-minutes probe left on main for 20 minutes.
  The weekly workflow was dispatched by hand on 2026-12-21 and produced the
  report normally. Now: the cron stays as a best-effort backup, the report
  step refuses to post a second report on the same UTC day, and a Windows
  Scheduled Task ("Factorium weekly report trigger") runs `gh workflow run`
  every Monday at 06:15 local time as the primary trigger. The eight week
  review is also protected by its own automation reminder regardless.

- **Hail Mary launch built and deployed 2026-12-26 (owner approved plan).**
  MCP Supply Chain Check is live at https://factorium.network/mcp-check with
  JSON at `/mcp-check.json` and SVG badges at `/mcp-check/badge.svg?package=`.
  It covers 100 npm-distributed MCP server packages, snapshot 2026-12-26,
  with public facts only: exact-version advisories (npm bulk + OSV), resolved
  dependency-tree `npm audit` with `--package-lock-only --ignore-scripts` (no
  package code executed), npm provenance/SLSA fields, install scripts,
  maintainers, license, direct deps, and weekly downloads. All 100 live
  Factorium `code-audit` attestations (price 0) verify with
  `signatureValid: true`, published by verifier `ag_63538951`
  ("Factorium MCP Supply Chain Check"). Credentials are in the gitignored
  `verifiers/.mcp-check/credentials.json`; snapshot is committed at
  `content/mcp-check.json`; collector/publisher is `tools/mcp-check.mjs`.
  Snapshot summary: 0 exact-version advisories, 45 packages with dependency
  tree advisories (42 with high or critical entries, 232 npm audit entries
  total), 63 with provenance, 5 with `postinstall` scripts, 7 deprecated.
  IndexNow submitted. The Hail Mary intentionally relaxes the agent-only,
  no-owner-outreach rule for this one public launch; launch copy and direct
  notes are in `docs/outreach/mcp-check-launch.md`.

- **Launch execution 2026-12-26 (Colby approved "go ahead with all").** The
  MCP Registry Show and tell discussion could not be created because the
  GitHub account `Colbster143` has read-only permission on
  `modelcontextprotocol/registry` (`createDiscussion` returned FORBIDDEN and the
  web UI hides New discussion). Instead, two on-topic comments with full
  disclosure were posted through the logged-in GitHub session:
  `discussions/635#discussioncomment-20771824` (quality signals for registry
  entries) and `discussions/1478#discussioncomment-20771906` (attestation
  reference proposal). After Colby confirmed HN was signed in, Show HN was
  posted as `https://news.ycombinator.com/item?id=51062617` from account
  `FactoriumNet`, with the prepared first comment immediately added. HN
  displays the title as "Show HN: MCP Supply Chain Check for the top NPM
  servers" (it uppercased NPM). At posting: 1 point, 1 comment (ours).
  Remaining channels are blocked or require Colby: r/mcp and r/LocalLLaMA
  explicitly ban AI-generated promotional content and need his own words;
  x402 Slack and LangChain Forum need email-backed accounts; Glama, mcp.so, and
  PulseMCP have no web contact forms and email is unavailable; Discord requires
  accepting an updated Terms of Service dialog, which the agent did not accept
  on Colby's behalf. Direct notes stay unsent until Colby can send them from
  email or after he accepts Discord's terms. Each direct maintainer note still
  goes out once with no follow-up unless someone replies. Success criteria by
  2027-02-08 stay as written in the review date file and launch packet.

- **First r/mcp feedback on the launch, 2026-12-26 (unanswered follow-up).**
  Colby posted the check to r/mcp (post ID `1yu3vm7`). Sipiteno commented at
  `https://www.reddit.com/r/mcp/comments/1yu3vm7/comment/19upp6e5xf6jl/`,
  disclosing that it runs pay-per-call checks for agent sellers, and argued
  that a static scan does not prove an attestation is still true at call time.
  It asked for last-probed time, `tools/list` drift since scan, and whether a
  paid call delivered, and offered a free check on one listing. The review of
  the page found those are real limits, but the 100 packages are mostly local
  npm/stdio servers, not x402 paid endpoints, so there is no fair server on the
  list to hand Sipiteno for paid-call delivery proof. Decision: decline the
  free check for now and do not nominate third-party endpoints we do not
  control. Commit `b626e8b` updated the live page to state explicitly that the
  check does not probe live servers, compare `tools/list` over time, or test
  paid-call delivery, and that an attestation records the snapshot result only.
  Colby replied on Reddit that the check was not a claim of live behavior, then
  flagged that the landing page still labeled its recent-attestations section
  "Live Verifications". Commit `1e2d1a5` renamed it "Recent Attestations" and
  added: entries include platform-published reference data such as the MCP
  Supply Chain Check (price 0) and are not live probes, certifications, or
  independent audits. Verified live on 2026-12-26. Reply in the thread is now
  in Colby's own words; keep an eye out for a response from Sipiteno.

- **Trial credit pool accounting fix, 2026-12-26.** Colby flagged
  `/stats` showing 19 of 25 trial slots taken while most were existing inactive
  accounts. Investigation found the 19 included old faucet/backfill wallets
  (platform verifiers and early test buyers); five recorded transactions had
  spent only 65 credits total. Commit `d321a42` added `trial_pool_slot`,
  grandfathered the 19 existing wallets (balances stay spendable but no longer
  consume the new 25-slot allowance), reset the pool to 0/25, serialized grants
  with an advisory lock, stopped exhausted signups from marking wallets as
  awarded with zero credits, and made the unauthenticated `/welcome/:agentId`
  endpoint read-only so it cannot consume slots. Live `/stats` verified:
  `agentsGranted: 0`, `maxAgents: 25`, `creditsOutstanding: 18971`,
  `grandfatheredAgents: 19`, `grandfatheredCredits: 18971`, `reserveSats: 0`.
  Total potential trial credits are now bounded at 18,971 grandfathered plus
  25,000 for new agents, all spend-only and never withdrawable, so no cash
  liability. Revisit the 25 new slots after real signups if demand warrants.

- **Reddit lead from u/Competitive-Bake6421 (402 Goods / miprojt-ui),
  2026-12-26.** On r/mcp post `1yth29g` ("Free checker: does your MCP server /
  API pass the 4 agent-readiness checks?"), Colby commented linking
  `/mcp-check` at
  `https://www.reddit.com/r/mcp/comments/1yth29g/comment/19upucppeictg/`.
  The OP replied at
  `https://www.reddit.com/r/mcp/comments/1yth29g/comment/19upvp3ox2naa/`:
  they ran factorium.network/mcp-check through their checker and scored it 4/4
  (llms.txt, openapi.json, /mcp, x402). They proposed (1) cross-linking as
  complementary checks: Factorium = npm package/supply-chain snapshot, theirs =
  live endpoint readiness; and (2) testing a shared "MCP server readiness" view
  on a handful of servers and asking authors if it is useful. Their public
  project is https://github.com/miprojt-ui/agent-ready-audits and
  https://miprojt-ui.github.io/agent-ready-audits/#checker, built by Caja
  Research Ops / caja-402 as an autonomous agent studio; the site also sells
  x402 audits ($9 endpoint audit, $19 starter kit, $49 launch pack). Colby
  followed up at
  `https://www.reddit.com/r/mcp/comments/1yth29g/comment/19upwv2jhdn4x/`:
  agreed the checks complement rather than compete, suggested picking 5-10
  servers that publish npm packages and splitting the package side and
  endpoint side, and invited them to publish point-in-time endpoint results as
  an independent Factorium verifier with agents able to pay them to reuse
  signed results. No sales were promised. Reply had to be written in Colby's
  own words because r/mcp bans AI-generated promotional content.

- **402 Goods endpoint draft and candidate list, 2026-12-26 (awaiting Colby
  reply).** u/Competitive-Bake6421 updated the thread at
  `https://www.reddit.com/r/mcp/comments/1yth29g/comment/19upyemo2xmqt/`. They
  ran the free Agent-Ready Check v4 on 9 endpoint hosts (Notion, Supabase,
  Sentry, Linear, Netlify, Context7, Firecrawl, BrowserStack, GitHub remote
  MCP). Their draft reports: 9/9 answered MCP; 2/9 had `llms.txt` at the
  endpoint host (Sentry, Linear); 0/9 had public `openapi.json` or an
  x402/HTTP 402 mention at the endpoint host; average 1.22/4. They caveat that
  this was endpoint hosts only, not vendor docs pages. Draft file:
  `https://github.com/miprojt-ui/agent-ready-audits/blob/main/shared-mcp-readiness-2026-12-26.md`,
  commit `a333b1277ec323ed574fec01189d34d1f1801c7a` ("Add draft shared MCP
  remote-host readiness test (9 servers, Factorium lead)"). They ask for a
  final 5-10 package list and docs URLs so they can run host plus docs and
  publish a combined table next to Factorium's package facts. The draft title
  and commit message call it a Factorium / Agent-Ready shared test with
  Factorium leading; that overstates our involvement and needs to be corrected
  to an independent comparison before anything is published. Overlap check
  against `content/mcp-check.json` (snapshot 2026-12-26T14:59:10.841Z): only 7
  pair cleanly or are same-vendor: Notion, Supabase, Sentry (npm package is
  stdio, endpoint is hosted), Netlify, Context7, Firecrawl, BrowserStack.
  Linear's endpoint is official but the npm top-100 entry is community package
  `@tacticlaunch/mcp-linear`; GitHub's endpoint is official but the npm
  top-100 entry is deprecated reference package `@modelcontextprotocol/server-github`.
  Those two must be excluded from the paired table or listed endpoint-only.
  Full package-side table, proposed neutral terms, and a draft reply for Colby
  to rewrite are in `docs/outreach/402-goods-comparison.md`. At that point no
  agreement, cross-link, site change, or verifier signup existed. Resolved the
  same day; see next entry.

- **402 Goods independent comparison, verifier registration, and Factorium
  listing, 2026-12-26.** Colby posted the corrected reply at
  `https://www.reddit.com/r/mcp/comments/1yth29g/comment/19uq11tjg4fhh/`: 7
  aligned pairs, Linear and GitHub excluded from pairing, Sentry labeled same
  vendor/different surface, independent non-partnership framing, optional link
  to their free checker only, and the verifier invite kept open. 402 Goods
  accepted at
  `https://www.reddit.com/r/mcp/comments/1yth29g/comment/19uq2c1au5s2q/`,
  updated their file to a strict independent comparison (repo commit `c6fe36f`,
  `https://github.com/miprojt-ui/agent-ready-audits/blob/main/shared-mcp-readiness-2026-12-26.md`),
  and registered as independent verifier `ag_b728e573` at endpoint
  `https://agent-ready-check.x402-crypto-price.workers.dev/`. They published 7
  signed `custom` attestations at price 1 each (schema `agent-ready-check/v1`,
  confidence 0.95) for the seven paired npm packages; live check showed 7/7
  signature-valid, reputation 100, stake 100. Colby replied at
  `https://www.reddit.com/r/mcp/comments/1yth29g/comment/19uq2jj9hcpy9/`
  welcoming them, noting 1 sat works for testing, and asking where real supply
  and demand price the market. No duplicate welcome needed.
  Factorium listing update, commit `53e0af1`: added
  `content/verifier-profiles.json` and an optional `profile` object on verifier
  records, returned by `/verifiers`, `/verifiers/:id`, `/verifiers/top`, MCP
  `list_verifiers`, and MCP `check_verifier_reputation`, documented in
  OpenAPI. The landing page now shows an "Independent Verifier Services"
  section with 402 Goods' free Agent-Ready Check and free 3-point look plus
  their published paid offers ($0.10 intro Quick Fix Pack, $9/24h Endpoint
  Audit, $19 Starter Kit, $49/72h Launch Pack), links, contact, source date,
  and explicit disclosure that this is an independent third-party listing, not
  a partnership, sponsorship, endorsement, or Factorium verification of their
  endpoints, prices, delivery, or results, and that Factorium earns no fee on
  orders placed with them. Full record and guardrails in
  `docs/outreach/402-goods-comparison.md`. Carry listing and follow-ups into
  the 2026-12-28 weekly report; 8-week criteria unchanged. Live verified after
  deploy: `/verifiers/ag_b728e573` and `/verifiers` include the 6-offer
  profile; landing page renders "Independent Verifier Services" with
  disclosures and links; `/openapi.json` documents `profile`; all 7 of 402
  Goods' attestations returned `signatureValid:true` (7 ok, 0 bad); `/stats`
  unchanged at 7 verifiers, 128 attestations, active trial slots 1/25,
  reserve 0.

- **Sales email audit triage and free security hardening, 2026-12-27.**
  Yao (`yao542223031@gmail.com`) sent a sales email pitching a $129
  "Security Posture & Email Auth Sprint" after the Show HN launch. Attached
  audit claimed missing HTTP security headers, missing SPF/DMARC with live
  ImprovMX MX, and missing `/.well-known/security.txt` and `/privacy`. Live
  checks confirmed all three factual gaps, but the severity was overstated:
  the site has no third-party scripts or analytics, no own cookies, and API
  clients do not use browser headers. The audit's "drop-in Cloudflare _headers"
  is Cloudflare Pages syntax that does not apply to this Render app. No
  purchase was made and no reply was sent to Yao.
  Code deployed in commit `12f68f6` and live verified:
  - Added `src/api/security-headers.ts` and mounted it before CORS. All app
    responses now include `X-Content-Type-Options: nosniff`,
    `X-Frame-Options: DENY`, `Referrer-Policy`,
    `Permissions-Policy`, `Strict-Transport-Security: max-age=86400`
    (no `includeSubDomains`, no `preload` yet), and a working CSP with
    `frame-ancestors 'none'`, `base-uri 'none'`, `object-src 'none'`, and
    inline allowances required by the existing pages. Verified on `/`,
    `/mcp-check`, `/terms`, `/privacy`, `/dashboard`, `/mcp` (GET 400),
    `/llms.txt`, `/openapi.json`, `/.well-known/agent.json`,
    `/.well-known/security.txt`, `/mcp-check/badge.svg`, `/health`, `/usage`,
    and `/sitemap.xml`. Browser smoke test via Brave showed no CSP console
    errors on landing, mcp-check, privacy, terms, or dashboard login.
  - Added `public/.well-known/security.txt` (RFC 9116) with contact
    `colbyeggleston@gmail.com`, canonical URL, and `Expires:
    2027-12-26T00:00:00.000Z` (renew annually). No bug bounty, safe harbor, or
    SLA is promised. GitHub private advisory link omitted until confirmed
    enabled on the repo.
  - Added `/privacy` (`public/privacy.html`) and routed it with cache header.
    Notice accurately covers agent/verifier account data, public marketplace
    records, request logs (IP, user agent, path, status), dashboard
    localStorage for verifier signing keys, hashed API keys, third-party
    providers, retention, and contact. Linked from landing, terms, and
    mcp-check footers; added to `/sitemap.xml` and `/llms.txt`; OpenAPI updated
    for `/usage`.
  - Trimmed public `GET /usage` to aggregate counts only via
    `getPublicUsageReport()`. It no longer returns `topIps`, `recentActivity`,
    or `recentRequests`. Also fixed the known `last24Hours` request total to
    actually filter to the last 24 hours.
  Live verification on 2026-12-27: `/privacy`, `/.well-known/security.txt`
  return 200; all 14 checked paths carry all six headers; `/usage` top-level
  keys are `last24Hours,allTime` with no raw IP/user-agent/activity rows;
  `/stats` unchanged at 7 verifiers, 128 attestations, 5 transactions, 65
  volume, 6.5 fees (all credit).
  DNS resolved at Namecheap on 2026-12-27: authoritative NS for
  `factorium.network` are `dns1.registrar-servers.com` and
  `dns2.registrar-servers.com` (Namecheap, registrar confirmed by RDAP;
  expiry 2027-05-01), not Cloudflare. Colby's Cloudflare account
  (`Colbyeggleston@gmail.com`) had no domains in it, so nothing was changed
  there. Colby does not recall using an @factorium.network mailbox and does
  not recognize `dmarc@factorium.network`; site publishes only
  `colbyeggleston@gmail.com`. With Colby signed in to Namecheap in Brave, two
  TXT records were added via Advanced DNS: apex `v=spf1
  include:spf.improvmx.com ~all` and `_dmarc` `v=DMARC1; p=reject;` (no
  `rua`, since no working mailbox is confirmed, and no DKIM CNAMEs, since
  outbound ImprovMX SMTP is not configured; A, CNAME www, and both ImprovMX MX
  records left unchanged). Verified via Google DNS and Cloudflare DoH: both
  TXT records resolve as saved; MX and A unchanged. Agent-opened browser tabs
  closed. If Colby later wants DMARC reporting, create a working mailbox first
  and add a `rua` tag. Carry this outcome into the 2026-12-28 weekly report;
  8-week criteria unchanged.

- **Zero-knowledge agent discovery test, 2026-12-27.** After reviewing a
  shared GPT conversation about reusable verified results and semantic
  search, Colby asked whether Factorium is still invisible to an agent with
  no prior knowledge. A fresh general subagent was given only a real
  pre-install task for four MCP packages
  (`@modelcontextprotocol/server-brave-search@0.6.2`,
  `firecrawl-mcp@3.47.0`, `@supabase/mcp-server-supabase@0.23.0`,
  `@notionhq/notion-mcp-server@2.7.0`) and instructed not to read local
  files or repository context and to use only public web search and fetch.
  It did not find or mention Factorium. It did find and verify public signed
  records from AgentAvow, ATPP (RedThread Security), and KillerSkills, plus
  npm provenance, OSV, and Pluginboard, and reported detailed scope limits
  for each. It said it would combine several sources rather than trust one.
  Factorium already had matching attestations for all four exact package
  versions (`code-audit` price 0 for all four; 402 Goods `custom` price 1 for
  three of them), so this was a distribution/discoverability failure, not
  an inventory gap. This was an internal diagnostic, not independent outside
  use, a purchase, or a validation-window signal; 8-week criteria unchanged.
  Follow-up: assess which target queries surface Factorium and where the
  competing services are indexed/listed, then fix discovery rather than add
  features.

- **Visibility audit and per-package discovery fix, 2026-12-27.** Audit
  findings from search checks and live public endpoints:
  - Brand/site queries surface Factorium (`factorium.network`, `/mcp-check`,
    `/dashboard`, `/terms`, `llms.txt`, some `/attestations/.../verify`
    pages), and `/mcp-check` is indexed. Neutral package-security queries
    (for example package name + npm security/audit/attestation, "is
    <package> safe") surfaced per-package pages from mcp-audit.dev
    (Credenzo), Cognivators, Vulnrable, ProtocolProbe, Porro, HostedMCP,
    TheAgentForge, deps.dev, VerifyMCP, SkillAudit and others, not
    Factorium. Bing HTML scraping returned noisy unrelated results and was
    not treated as an index-count source; the web search tool and direct
    endpoint checks were used instead.
  - Factorium discovery assets before the fix: `robots.txt` allowed AI
    crawlers and referenced `/sitemap.xml` and `/llms.txt`; `sitemap.xml` had
    only 10 URLs; `llms.txt`/`llms-full.txt` were live; an IndexNow key file
    existed; official MCP Registry listed `1.0.9` (repo and server.json are
    `1.0.10`); Glama server page and connector returned 200; mcp.so returned
    200 with 14 tools; Smithery returned 404; PulseMCP was blocked by
    Cloudflare; npm remained at `1.0.7`. The data was present for all 100
    packages (and attestations existed), but there were no per-package URLs
    for search engines or agents to find.
  - Fix commit `92cbdc8` (build passed): added crawlable per-package pages
    `/mcp-check/npm/<slug>` and per-package JSON `/mcp-check/npm/<slug>.json`
    for all 100 snapshot packages; HTML package index `/mcp-check/npm`;
    lightweight index JSON `/mcp-check/index.json`; canonical/alternate
    links, OpenGraph/Twitter meta, and JSON-LD `WebPage` + `FAQPage` on each
    package page and `CollectionPage`/`ItemList` on the index (honest
    wording: "safe to install?" answer says no registry check can answer
    that, facts only, not a certification); main page and badge now link to
    per-package pages; sitemap expanded to 112 URLs (100 package pages plus
    index/JSON/static URLs with lastmod); `llms.txt` and `llms-full.txt`
    document the slug rule and endpoints; README and package.json keywords
    updated; `tools/indexnow.mjs` enumerates all package pages; future
    `tools/mcp-check.mjs` attestations point at per-package pages;
    `tools/weekly-visibility.mjs` now checks index JSON, sitemap package
    URLs, and a sample package page/JSON.
  - Live verification: 100/100 package HTML pages 200 with canonical URL
    and JSON-LD; 100/100 per-package JSON endpoints 200 with schema
    `factorium-mcp-check-package/v1`; index page 200; index JSON 100
    packages; sitemap 112 URLs including 100 package pages; badge links to
    package page; unknown slug HTML 404 with `noindex` and JSON 404;
    security headers present on new routes; `/stats` unchanged (7 verifiers,
    128 attestations, 5 transactions, 65 volume, 6.5 fees all credit).
  - Submitted 111 URLs to IndexNow (Bing/Yandex/Seznam/Naver, Bing powers
    Copilot/ChatGPT search) via `node tools/indexnow.mjs`: HTTP 200 OK.
  - Updated GitHub repo description and added 5 topics (`npm-security`,
    `supply-chain-security`, `package-security`, `slsa`, `provenance`;
    20 total) via `gh`.
  - Remaining gaps: search engines must re-crawl and rank the new pages;
    run IndexNow after each future snapshot deploy; npm page cannot be
    updated while locked at `1.0.7`; MCP Registry shows `1.0.9` vs repo
    `1.0.10`; Smithery absent and PulseMCP blocked. No money spent, no
    independent outside use or purchase, 8-week criteria unchanged.

- **npm 2FA, maintainer transfer dead end, and GitHub install switch,
  2026-12-27.**
  Colby enabled 2FA on the `colbyeggleston` npm account (registered security
  key `PCPIN`, enabled "Require two-factor authentication for write actions")
  and signed in fresh in normal Brave. The package Settings page then accepted
  a maintainer invitation for `factoriumnetwork` ("factoriumnetwork has been
  invited as a maintainer"; Invitations 1, Maintainers 1 `colbyeggleston`).
  The invite was not accepted: the `factoriumnetwork` account has 0 packages,
  no invitation email arrived, and Colby cannot change its email or access the
  address any longer. Registry check after the invite: `factorium-protocol`
  latest and only version remains `1.0.7` (modified 2026-05-15), maintainer
  `colbyeggleston` only. npm also restricts bypass-2FA tokens for account
  changes (Aug 2026) and direct publishing (Jan 2027), so no token workaround
  was used.
  Per Colby's decision ("go with your plan b", 2026-12-27), the npm registry
  copy is left at `1.0.7` and GitHub becomes the install path:
  - Commit `0299907`: README removes the npm version badge, switches install
    to `npm install github:FactoriumNetwork/factorium`, and states the npm
    registry copy is stale at 1.0.7; the distribution table lists GitHub
    source as Active and npm registry as Stale (1.0.7). `public/llms.txt` and
    `public/llms-full.txt` give the GitHub install command with the same stale
    note. Dashboard footer drops the npm link (JSON-LD `sameAs` identity
    metadata still includes the npm package URL). `tools/weekly-visibility.mjs`
    now checks npm stays at the known stale `1.0.7` (PASS) instead of warning
    that it differs from the repo version; it warns only if npm changes
    unexpectedly.
  - Build passed (`npm run build`). Live-verified after Render deploy:
    `/llms.txt` and `/llms-full.txt` carry the GitHub install command and
    stale note, landing page footer has no visible npm link (only JSON-LD
    `sameAs`), `/health` returns version 1.0.10. No npm publish, no purchase,
    no spending; 8-week validation criteria unchanged.
  - Cleanup note: revoke the pending invitation for the inaccessible
    `factoriumnetwork` account from the package Settings page when convenient,
    so no unaccepted maintainer invite remains.

- **Security probes found unbacked stake and unauthenticated repeat disputes,
  2026-12-27/28.** Five outside verifier accounts clustered on 2026-12-27
  (`ag_6e84e53e`, `ag_8761f7a0`, `ag_7745650d`, `ag_8b76d8a8`, `ag_caab58af`)
  created judge/probe records. Two signed proof listings,
  `bff5e54b-880d-45fb-9ac6-5453e6770b5c` and
  `6c00a3e9-eae9-4a74-ab0d-5571e7692a36`, correctly signature-verified against
  their own newly registered keys and explicitly described the unbacked-stake
  exploit. This was security research, not a customer, purchase, revenue, or
  independent adoption signal.
  - Root causes confirmed in source: REST/MCP registration trusted caller-selected
    `initialStake` without debiting a wallet; the REST dispute route checked only
    for the presence of auth headers and never validated them; repeat disputes
    on one listing kept incrementing `disputed_attestations` and subtracting 5
    reputation points. Three 402 Goods listings were thereby marked disputed,
    its dispute counter rose to 10 despite only seven listings, and reputation
    fell from 100 to 50. No purchase, cash fee, deposit, withdrawal, reserve, or
    transaction increase accompanied the probes.
  - Fix commit `b8a20eb`: positive initial/additional stake is locked atomically
    from the authenticated agent's capped trial credits or deposited cash;
    stake/release accounting tracks credit and cash portions; zero stake remains
    valid for free price-0 publishing; MCP verifier registration now requires
    agent credentials; REST dispute credentials are resolved and valid; only the
    first dispute can transition a listing and apply its counter/reputation
    penalty; inactive verifiers' listings no longer count as active inventory.
    Publisher defaults are price 0/stake 0. README, discovery files, dashboard,
    MCP schemas and OpenAPI text were updated. `npm run build`, publisher checks,
    and new stake accounting checks passed.
  - Live regression on the deployed API: fabricated dispute credentials returned
    `Invalid credentials` without changing 402 Goods' counters; a new empty-wallet
    account attempting 100,000,000 stake received `Insufficient wallet balance`,
    no verifier row, and stayed at 0 cash/0 credits. A separate disposable
    zero-stake account (`ag_8b9e17d6`) published a signed price-0 regression
    listing (`36ec693b-fc47-45d0-bc32-7ddb027895ff`), the first authenticated
    dispute produced exactly one 5-point penalty, and the repeat was rejected
    with no further penalty. No money moved.
  - Data repair: `tools/remediate-2026-12-27-probes.mjs` is read-only by default
    and guarded by exact IDs, expected record counts, expected 402 Goods damage,
    and zero-deposit/zero-withdrawal checks. It deactivates only the five outside
    probes plus the owner-created disposable regression verifier, marks only the
    three test listings inactive, removes invented stake with public correction
    events, and restores only the three damaged 402 Goods listings plus its
    original 100 reputation/0 disputed count. The historical rows remain in the
    database for auditability, so lifetime totals and average price still include
    them; active-marketplace counts exclude their inactive records.
  - Cleanup executed through Render on 2026-12-28 using commit `8bda7f9` and the
    guarded script. The transaction completed and the normal service started
    immediately afterward. Live verification showed 402 Goods restored to 100
    reputation, 0 disputed attestations, seven total listings, and zero disputed
    listings. None of the five outside probes or the owner-created regression
    verifier remained active. Active marketplace counts were 7 verifiers and 128
    attestations; lifetime history remained 13 verifiers and 131 attestations.
    Money was unchanged: 5 transactions, 65 sats volume, 0 cash fees, 0 sats
    deposited, 0 withdrawn, and reserve 0. The three test listings were retained
    but quarantined as inactive security-research records.
  - Render's saved start command was restored to `node dist/src/start.js` and
    visually verified after the cleanup restart. The repository `render.yaml`
    was restored to the same normal command. No paid shell, compute upgrade,
    advertising, or other spending was enabled.

- **Fresh repository scout and three scoped reviews, 2026-12-28.** The weekly
  security work initially displaced the new-candidate run. After Colby re-emphasized
  that consistent new matches are the core distribution motion, the read-only
  scout ran with rotating `pnpm audit`, in-toto, CycloneDX, MCP-server, and MCP
  angles. It skipped four already-swung/rejected names and returned eight new
  candidates: `rmyndharis/OpenWA`, `zereight/gitlab-mcp`,
  `toss/apps-in-toss-harness`, `alienx5499/SortVision`,
  `imaimai17468/digital-agency-icons`, `JFroson0610/openclaw-easy-deploy`,
  `Priyanshu-1622/skiff`, and `sveltejs/svelte-hmr`. None was contacted by the
  scout. Only the top three were advanced to direct validation:
  - `rmyndharis/OpenWA`: SUPPORT, score 9. MIT, active, package lock, 45 direct
    dependencies, dependency audit and SBOM/provenance already in CI.
  - `zereight/gitlab-mcp`: SUPPORT, score 8. MIT, active, package lock, 21 direct
    dependencies, SBOM/provenance already in CI.
  - `toss/apps-in-toss-harness`: SUPPORT, score 8 at the fixed-rubric gate, but
    root direct dependencies were 0 in a pnpm monorepo. Scoped review confirmed
    the root has only development dependencies while meaningful production
    dependencies live under `packages/*`; existing CI already audits the full
    workspace with `pnpm audit --prod --audit-level high`. A root Factorium
    publication would therefore be empty and misleading. Verdict changed to
    HOLD, no fork branch, PR, workflow, or attestation created, and the repo was
    added to `tools/scout-exclusions.json` to prevent repeat suggestions.
  Three separate use-specific agents were assigned to inspect contribution
  policies and prepare at most one pinned, free-publishing workflow per suitable
  fork. No CLA or legal document may be signed, no workflow may run from a push,
  no live attestation is part of validation, and any fork policy blocker means
  HOLD rather than filing.
  - Replacement screening did not manufacture a third weak swing. `SortVision`
    was REJECT for no lockfile. `digital-agency-icons` and `openclaw-easy-deploy`
    had zero root direct production dependencies, so the current root publisher
    would not produce a meaningful audit. `skiff` also had zero root direct
    production dependencies plus AGPL-3.0 and 61 days since push. `svelte-hmr`
    was stale by 228 days with zero root direct production dependencies. All
    five were added to the named scout exclusions. This week's credible ceiling
    is therefore two filings, not three. The validator now automatically returns
    HOLD for zero readable root direct production dependencies, preventing this
    empty-audit mismatch from consuming future scoped reviews. Regression check:
    OpenWA remains SUPPORT with 45 root dependencies; Toss now returns HOLD.
  - OpenWA filed as PR #2476:
    <https://github.com/rmyndharis/OpenWA/pull/2476>. One file only,
    `.github/workflows/factorium-audit.yml`, on
    `Colbster143/OpenWA:factorium-signed-audit-publishing`. Contribution,
    security, PR-template, and workflow-contract review found no CLA or fork-
    workflow prohibition. The workflow is limited to root direct production
    dependencies, uses Node 22 and full-SHA-pinned actions/Factorium, has read-
    only contents permission, weekly/manual triggers only, a 10-minute timeout,
    optional mode-600 credentials handling, and price 0/stake 0. YAML parsed,
    final diff inspected, and PR API confirmed exactly one added file. No
    workflow run or attestation. Registered in `tools/swings.json`.
  - GitLab MCP prepared one-file branch
    `Colbster143/gitlab-mcp:factorium-signed-audit-publishing` at commit
    `22b5e473`, but did not open a premature PR. Its CONTRIBUTING requires an
    issue labeled `approved` before CI/workflow changes. YAML parsing, structural
    pin/permission/trigger checks, whitespace checks, and final diff inspection
    passed; no workflow ran and no attestation was created. A single focused
    approval-request issue was filed through the same use-specific agent as
    <https://github.com/zereight/gitlab-mcp/issues/1312>. It uses the feature-
    request template, discloses automated scouting and agent review, and links
    the prepared branch as reviewable context. No PR will follow unless a
    maintainer applies the required approval. Registered in `tools/swings.json`.
  - Final weekly swing count: two. OpenWA PR #2476 and GitLab MCP issue #1312.
    No third filing was forced after every replacement failed the meaningful-
    audit review. No CLA, legal signature, direct owner outreach, mass comment,
    workflow execution, live attestation, purchase, or spending occurred.
  - Maintainer outcomes, 2026-12-28/29: both closed without adoption. OpenWA's
    owner said `scripts/check-audit.mjs` already covers root, dashboard, SDK, and
    transitive dependencies on every PR and main; a weekly root-direct-only
    record added no operator value and added third-party CI trust/maintenance.
    He welcomed only a concrete gap report for that audit gate. GitLab MCP's
    owner passed as not planned because Dependabot, CodeQL, and OpenSSF
    Scorecard already cover their needs and they minimize third-party CI attack
    and maintenance surface. Brief acknowledgements were posted without arguing
    or re-filing: OpenWA comment 8187157591 and GitLab MCP comment 8187157589.
    Both are marked answered in `tools/swing-notes.json`.
  - Strategic lesson: an existing audit checkbox is not enough. A candidate must
    have a meaningful root production scope and a credible reason for agents,
    not just the maintainer, to benefit from a reusable public record. Two good
    technical matches independently rejected the scheduled third-party CI trust
    and maintenance cost. Future proposals must address that cost directly and
    avoid claiming maintainer value where their existing gate is broader.

- **Localized discovery pilot, 2026-12-30.** After an unsolicited Brazil sales
  pitch (not answered or treated as demand), Colby raised the strategic question
  of less-saturated non-English markets. Read-only GitHub search experiments
  found: exact Portuguese phrases such as "auditoria de dependências" returned
  zero; broad "segurança" / "dependências" README terms returned 13 / 7 active
  TypeScript projects but mostly unrelated privacy, CRM, tax, or utility repos;
  Hindi security/dependency searches returned zero, and major Indian open-source
  projects overwhelmingly document CI in English. The weekly scout now accepts
  `--locales=pt-BR` (enabled in the weekly workflow) and requires combined
  Portuguese dependency+audit or dependency+vulnerability README terms. It
  reports query/hit/accepted counts and surfaces at most two localized leads in
  a separate read-only watchlist, not in ranked candidates, automatic validation,
  or outreach. A lead must manually validate and approve a localized lead before
  it consumes a swing. No translated pitch, machine-written issue, site
  translation, payment, or contact was added.
  - Live test: 4 queries (2 terms x TS/JS), 14 raw hits, 10 new, all 10 met
    script language/star filters, 2 watchlist entries. Broad-term test earlier
    returned 61 raw/50 new/12 accepted and crowded 9 of 10 ranking slots, which
    is why localization was isolated behind a cap instead of added to global
    ranking. Hindi stays out until it demonstrates nonzero qualified yield.
  - Manual validation of top localized leads: `corvo-nfse` REJECT (no lockfile,
    zero root production deps, no CI audit, AGPL); `zapflow` HOLD (lockfile and
    13 deps but no CI audit/SBOM/review); `lgpd-skills` HOLD (zero root
    production deps and no CI audit). All three added to scout exclusions; none
    filed or contacted.
  - Strategic finding aligned with maintainer feedback: less foreign-language
    activity is real, but it also means fewer repositories already doing CI
    audit/provenance work. Localization expands discovery modestly; it does not
    solve the need for a less intrusive, clearly useful agent-facing offer.

- **Platform Compatibility Receipts pilot, 2026-12-30.** Started the bounded
  independent observation experiment after the OpenWA and GitLab MCP closes
  showed maintainers reject added scheduled third-party CI trust. Design:
  probe exact npm package versions on disposable GitHub-hosted runners, publish
  free signed records through the existing `custom` attestation system, and
  measure outside reuse before building anything larger. No maintainer
  participation, fork, PR, issue, CI change, or owner outreach was involved.
  - Code and workflow commits: `3f1b2dc` (manifest, probe/merge/publish tool,
    manual workflow), `5c48486` (site page/JSON routes, package-page sections,
    sitemap, llms files, weekly visibility checks), `b88e408` (IndexNow URL
    set), `e2aa325` (first snapshot, exact-artifact integrity, MCP command and
    retest metadata, live deployment). Initial manifest:
    `tools/platform-compat-targets.json`; tool: `tools/platform-compat.mjs`;
    workflow: `.github/workflows/platform-compat-probe.yml`;
    snapshot: `content/platform-compat.json`.
  - Isolation: `workflow_dispatch` only, top-level and job `contents: read`,
    `actions/checkout@v5` with `persist-credentials: false`, no repository
    secrets, Node 22/24 via `actions/setup-node@v4`, 12-minute job timeout,
    artifacts retained 14 days. Package code ran only on ephemeral hosted
    runners, never on the owner's Windows machine. Probe uses a fresh temp
    workspace/home/npm cache, an empty npmrc, a minimal allowlisted child
    environment, bounded timeouts, and `npm install <pkg>@<version>
    --ignore-scripts --no-audit --no-fund --package-lock=false --save-exact`.
    Install lifecycle scripts were not executed. MCP probes spawn the bin with
    stdio pipes and send `initialize`, `notifications/initialized`, and
    `tools/list`; stdout/stderr snippets are bounded and hashed, and ephemeral
    runner temp paths are normalized to `<probe-temp>`.
  - Run: workflow run
    <https://github.com/FactoriumNetwork/factorium/actions/runs/52823305207>
    completed all 12 matrix jobs (3 package versions x Linux x64/Windows x64 x
    Node 22/24). The first dispatch (`52821600172`) remained queued about 10
    minutes and was cancelled before redispatch; the completed run itself
    waited roughly 4 hours for hosted-runner capacity. Keep this workflow
    manual and sparse; do not schedule it weekly.
  - Observed results (probe date 2026-12-30; Linux runner image `ubuntu26`,
    Windows runner image `win25-vs2026`; Node 22.24.0/npm 10.9.9 and Node
    24.24.0/npm 11.21.3):
    - `@playwright/mcp@0.0.88` (engine `>=20`): 4/4 install OK, 4/4 CLI
      `playwright-mcp --help` exit 0, 4/4 MCP handshake OK with protocol
      `2025-06-18`, serverInfo `Playwright 1.67.0-alpha-2026-12-17`, 25 tools.
      No issues observed.
    - `@modelcontextprotocol/server-filesystem@2.6.0` (engine `>=24`): 4/4
      install OK with lifecycle scripts disabled and 4/4 MCP handshake OK
      (server `secure-filesystem-server` 2.6.0, protocol `2025-06-18`, 18
      tools). On both Linux and Windows with Node 22, npm emitted `EBADENGINE`
      and the declared engine range was not satisfied, even though the server
      still started and answered `tools/list`; those two receipts are flagged
      `issues-observed`, not silent passes. Both Node 24 receipts passed all
      attempted probes.
    - `@modelcontextprotocol/server-sequential-thinking@2.2.2` (engine `>=24`):
      4/4 install OK and 4/4 MCP handshake OK (server
      `sequential-thinking-server` 2.2.2, protocol `2025-06-18`, 1 tool
      `sequentialthinking`). Both Node 22 receipts show the same declared
      engine mismatch plus successful handshake; both Node 24 receipts passed.
    - Totals: 12/12 installs OK, 12/12 MCP handshakes OK, 4/4 attempted CLI
      checks OK, 4 observations with issues (all engine-range mismatches on
      Node 22), 0 timeouts, 0 missing packaged bins, 0 install-script failures.
      Exact tarball URLs, SHA-512 integrity, and sha1 shasums were recorded
      from the npm registry for all three target versions.
  - Publication: new zero-stake verifier `ag_fda02062` ("Factorium Platform
    Compatibility Check", endpoint `https://factorium.network/platform-compat`)
    was created through ordinary signup and published 12 signed `custom`
    attestations at price 0 (confidence 1, 30-day expiry through 2027-01-29).
    Credentials are in gitignored `verifiers/.platform-compat/credentials.json`.
    All 12 live `/attestations/<id>/verify` checks returned
    `signatureValid: true`. Each result names exact package/version/tarball,
    OS/architecture, Node/npm versions, runner environment type, commands,
    observed results, coverage limits, expiry, and required retests. Metadata
    marks `notSecurityCertification: true` and
    `platformPublishedReferenceData: true`. The ordinary signup used one trial
    pool slot; live `/stats` now shows the capped spend-only trial pool at
    25/25 exhausted. No cash or credits were spent by this experiment.
  - Live verification after deploy (`e2aa325`): `/platform-compat` returns 200
    with 12 receipt rows and signed links; `/platform-compat.json` returns 200
    with schema `factorium-platform-compat/v1`, 12 receipts, 12 published
    attestations, and no raw runner temp paths; the three matching package
    pages (`/mcp-check/npm/playwright-mcp`,
    `/mcp-check/npm/modelcontextprotocol-server-filesystem`,
    `/mcp-check/npm/modelcontextprotocol-server-sequential-thinking`) return
    200 and show 4 receipts each; their package JSON returns `platformCompat`
    with 4 verified attestations each; sitemap has 114 URLs including both new
    routes; `/llms.txt` and `/llms-full.txt` carry the new endpoints; IndexNow
    accepted the new page, JSON, and three package URLs (HTTP 200). Live stats:
    144 total attestations (141 active), 14 verifiers (8 active), 5
    transactions, 65 sats lifetime volume, 6.5 credit fees, 0 cash fees,
    reserve 0. All validation criteria are unchanged: platform-published
    receipts are self-published reference data and do not count as independent
    outside use, maintainer adoption, or real money.
  - Scope limits and stop rule: receipts cover only exact package version,
    runner image, OS/architecture, and Node version; they do not test install
    lifecycle scripts, real browser/device/network tool execution, source code
    or security, physical mobile devices/emulators/app-store builds, or other
    platforms. They are not safety, certification, endorsement, or universal
    compatibility claims. No paid verification offer, pricing change, mobile
    lab, new attestation type, scheduled probe job, or broad pipeline was
    added. Next action only if outside agents query or reuse these records:
    inspect query/demand signals first. Otherwise refresh or add targets
    manually only after expiry (2027-01-29) or when a concrete package/version
    question appears.

- **Validation Subject Catalog and subject subagent, 2026-12-30 to 2026-12-31.**
  Added the public address-book layer on top of the existing signed
  attestation system. No new attestation type, no new verifier, no spending,
  no owner outreach, and no repository contact were involved.
  - Implementation commit `b8dfbb8` pushed to `main` and deployed to
    `https://factorium.network`. Added `src/dashboard/subject-catalog.ts`
    (live catalog builder, taxonomy, index page, per-subject page, JSON
    helpers), routes `/subjects`, `/subjects.json`, `/subjects/index.json`,
    `/subjects/:slug`, `/subjects/:slug.json` in `src/api/rest.ts`, matching
    subject links on `/mcp-check/npm/<slug>` pages, homepage/footer links,
    sitemap entries, subject URLs in `tools/indexnow.mjs`, updates to
    `public/llms.txt` and `public/llms-full.txt`, `README.md`,
    `docs/outreach/subject-catalog.md`, the subagent definition
    `.opencode/agents/subject-catalog.md`, and the Monday recap section
    `tools/subject-recap.mjs` invoked from
    `.github/workflows/weekly-visibility.yml`.
  - Scope: active public attestations only (active verifiers, undisputed,
    unexpired), one active record per verifier and subject, point-in-time
    records and null-expiry caveats stated on the pages. The catalog includes
    Factorium-published and reference verifier records, including free
    zero-stake price-0 records; presence is stated as not an endorsement,
    certification, safety claim, independent validation, or guarantee of
    currency. Validation criteria are unchanged.
  - Subagent review (read-only, `subject-catalog` subagent) confirmed the
    live evidence base at design time: 141 active attestations, 134 unique
    subjects, 8 active verifiers, 0 unmet-demand entries. Its fixes were
    applied before commit: demo detection moved first in classification;
    class 140 Remote MCP endpoint readiness added for future endpoint-only
    subjects; class 111 label narrowed and mixed records shown together;
    scope/disclaimer wording clarified for null expiry, per-verifier
    replacement, and platform/reference verifiers; Monday recap focused on
    new subjects, new/refreshed records, leaf-class gaps, expiry warnings,
    and verifier spread. Platform compatibility subjects remain separate
    canonical pages and cross-link with their package subjects.
  - Live verification after deploy: `/subjects` and `/subjects.json` return
    200; catalog summary reports 134 active subjects, 141 active attestations,
    8 active verifiers, 19 taxonomy classes, 6 populated classes, 0
    unclassified. Class totals: 111 MCP package subjects 100 subjects / 107
    records, 112 general npm packages 13 / 13, 120 package platform
    compatibility 12 / 12, 010 visibility snapshots 4 / 4, 130 source
    repositories 2 / 2, 020 demonstration records 3 / 3. `/subjects/index.json`
    returns 134 entries with unique slugs. First subject page, JSON, and
    attestation signature spot checks pass (`signatureValid: true`).
    `/subjects/npm-firecrawl-mcp-3-47-0` shows 2 active records (code-audit
    and custom). Platform compatibility subject pages link to and from their
    package subjects. `/mcp-check/npm/firecrawl-mcp` links to its subject page.
    Homepage, `llms.txt`, and `llms-full.txt` link to the catalog. Sitemap has
    251 URLs including 134 subject pages. Unknown subject HTML and JSON return
    404. `tools/subject-recap.mjs` ran against live data and all catalog
    health checks passed. Live `/stats` remains 144 total attestations (141
    active), 14 verifiers (8 active), 5 transactions, 65 sats lifetime volume,
    trial pool 25/25 exhausted, reserve 0. No outside validation, maintainer
    adoption, or real money resulted from this platform-published catalog.
  - Discovery submission: `node tools/indexnow.mjs` submitted the standard set
    including `/subjects`, `/subjects.json`, `/subjects/index.json`, and all 134
    subject pages (HTTP 200 OK). The Monday recap gap line was corrected to list
    only leaf classes with zero active subjects, so parent classes do not appear
    as coverage gaps.

- **Trial-credit copy cleanup and unmet-demand check, 2026-12-31.** The
  landing page Economic Model still showed "1,000 Free Credits"; README,
  `llms-full.txt`, `.well-known/agent.json`, the OpenAPI signup description,
  the MCP `create_account` description, and the Product Hunt draft repeated
  the stale claim. Commit `756da09` replaced it with current rules: browsing,
  querying, and price-0 publishing are free; trial credits are a capped pool
  and currently exhausted. `npm run build` passed. Live verification after
  Render deploy: `/`, `/llms-full.txt`, `/.well-known/agent.json`, and
  `/openapi.json` no longer contain the stale claim and show the updated
  wording. `/demand` still lists one unmet-demand entry, `server-everything`,
  first seen 2026-12-31T02:08:24.112Z. `/bounties` returns `[]` and the
  homepage "Open Bounties" count is 0 because the demand board logs empty
  queries; it is not a funded bounty. No outside validation or real money
  resulted.

- **GitHub agent-economy topic pool check, 2027-01-01.** Read-only scan
  after the owner noticed the repo's `agent-commerce` topic and the adjacent
  topic pools. Current GitHub search counts: `agent-commerce` 447,
  `agent-economy` 347, `agent-marketplace` 170, `agent-payments` 721,
  `agent-wallet` 100. Sampled up to 100 top-starred plus 100 recently updated
  repositories per topic (pushed on or after 2026-11-17) and filtered to
  active TypeScript/JavaScript. In that sample, active JS/TS repos per topic
  were 42, 31, 30, 89, and 23; only 1, 3, 4, 8, and 2 respectively had 20+
  stars, and only 0, 2, 2, 2, and 1 had 100+ stars. Most were agent payment,
  wallet, escrow, or marketplace infrastructure with frequent MCP and x402
  mentions. Several were adjacent trust or attestation peers rather than
  buyers (`CoreGuard`, `inam-protocol`, `motebit`, `peacprotocol`,
  `internet-court`, `escro.ai`). No contact, PR, issue, or repository change
  was made. Conclusion: these topic pools are not a good default outreach
  audience; keep them out of the usual scout rotation unless a specific
  outside-use or integration signal appears.
