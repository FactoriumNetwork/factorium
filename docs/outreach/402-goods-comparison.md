# 402 Goods independent comparison and verifier listing

Status (2026-12-26): The comparison is an independent comparison, not a partnership, sponsorship, endorsement, or co-branded test. 402 Goods accepted the corrections, updated its public comparison, and registered as an independent Factorium verifier (`ag_b728e573`). Colby welcomed them in the thread. Factorium now carries a clearly labeled independent service profile for 402 Goods on the landing page and in the `/verifiers` API.

## Thread trail

- Colby's first comment: https://www.reddit.com/r/mcp/comments/1yth29g/comment/19upucppeictg/
- u/Competitive-Bake6421 (402 Goods) first reply: https://www.reddit.com/r/mcp/comments/1yth29g/comment/19upvp3ox2naa/
  - Scored factorium.network/mcp-check 4/4 on their four checks.
  - Proposed cross-linking the two checks as complementary: Factorium for npm package and supply-chain facts, theirs for live endpoint readiness.
  - Proposed testing a shared "MCP server readiness" view on a handful of servers and asking authors if it is useful.
- Colby's follow-up: https://www.reddit.com/r/mcp/comments/1yth29g/comment/19upwv2jhdn4x/
  - Agreed the checks complement rather than compete.
  - Suggested picking 5-10 servers that publish npm packages and splitting the package side and endpoint side.
  - Invited them to publish point-in-time endpoint results as an independent Factorium verifier, with agents able to pay them to reuse signed results. No promise of sales.
- 402 Goods draft request: https://www.reddit.com/r/mcp/comments/1yth29g/comment/19upyemo2xmqt/
  - Ran their endpoint-host check on 9 candidates and asked for a final 5-10 package list plus docs URLs.
- Colby's corrective reply: https://www.reddit.com/r/mcp/comments/1yth29g/comment/19uq11tjg4fhh/
  - Seven npm packages pair cleanly or are same-vendor: Notion, Supabase, Sentry, Netlify, Context7, Firecrawl, BrowserStack.
  - Linear and GitHub were moved to endpoint-only because Factorium's npm top-100 entries do not match their hosted products.
  - Sentry labeled same vendor, different surface.
  - Insisted on independent, non-partnership framing and offered an optional third-party link to their free checker, not their paid tiers.
  - Kept the Factorium verifier invitation open separately.
- 402 Goods accepted response: https://www.reddit.com/r/mcp/comments/1yth29g/comment/19uq2c1au5s2q/
  - Accepted all corrections and updated their public file to a strict independent comparison.
  - Latest repo commit at check time: `c6fe36f`.
  - File: https://github.com/miprojt-ui/agent-ready-audits/blob/main/shared-mcp-readiness-2026-12-26.md
  - Registered Factorium verifier `ag_b728e573`, endpoint https://agent-ready-check.x402-crypto-price.workers.dev/.
  - Published 7 signed `agent-ready-check/v1` attestations at price 1 each and reported all `signatureValid:true`.
- Colby's welcome reply: https://www.reddit.com/r/mcp/comments/1yth29g/comment/19uq2jj9hcpy9/
  - Welcomed them, noted 1 sat works for testing, and asked where real supply and demand end up pricing the market.
  - No duplicate welcome or extra commitment should be sent.

## What 402 Goods has on Factorium

- Verifier record: https://factorium.network/verifiers/ag_b728e573
  - Name: `Agent-Ready Check (caja-402)`.
  - Endpoint: `https://agent-ready-check.x402-crypto-price.workers.dev/`.
  - Registered 2026-12-26T20:20:46.187Z, stake 100 credits, reputation 100, 7/7 successful attestations, active.
- Seven signed `custom` attestations at price 1 each, type schema `agent-ready-check/v1`, confidence 0.95, for the seven paired npm packages:
  - `npm:@notionhq/notion-mcp-server@2.7.0`
  - `npm:@supabase/mcp-server-supabase@0.23.0`
  - `npm:@sentry/mcp-server@4.9.0`
  - `npm:@netlify/mcp@1.23.0`
  - `npm:@upstash/context7-mcp@4.9.20`
  - `npm:firecrawl-mcp@3.47.0`
  - `npm:@browserstack/mcp-server@2.12.0`
- Each records a 2026-12-26 endpoint-host check under 402 Goods' four criteria: llms.txt, public openapi.json, MCP endpoint, and x402/HTTP 402 mention. Scores are 1/4 except Sentry at 2/4. These are 402 Goods' own heuristic criteria, not Factorium-run tests, a certification, or a general readiness standard.
- The seven attestations appear in the landing page Recent Attestations table with the disclosure that entries include platform-published reference data and are not live probes, certifications, or independent audits.

## Factorium listing update (commit `53e0af1`)

- Added `content/verifier-profiles.json` with a public service profile for `ag_b728e573`, compiled from 402 Goods' public pages checked 2026-12-26.
- `GET /verifiers`, `GET /verifiers/:id`, `GET /verifiers/top`, MCP `list_verifiers`, and MCP `check_verifier_reputation` now include the optional `profile` object when a verifier has one. The OpenAPI Verifier schema documents it.
- The landing page now renders an "Independent Verifier Services" section for active verifiers with profiles. It shows the provider, headline, summary, Factorium verifier record, signed attestation count, offer table, links, contact, source date, and disclosure.
- Live verification after deploy: `GET /verifiers/ag_b728e573` and `GET /verifiers` include the 6-offer profile; the landing page renders the section with disclosure and links; `GET /openapi.json` documents `profile`; all 7 of 402 Goods' attestations returned `signatureValid:true` (7 ok, 0 bad); `/mcp-check` still returns 200; `/stats` unchanged at 7 verifiers, 128 attestations, active trial slots 1/25, reserve 0.
- Offers listed for 402 Goods, as published on their site:
  - Free instant Agent-Ready Check v4: 0-4 score on llms.txt, public openapi.json, MCP endpoint/manifest, and x402 or HTTP 402 mention; web page, JSON GET API, and MCP tool `agent_ready_check`.
  - Free 3-point look: send one public endpoint/docs URL for three concrete agent-readiness observations, whether or not you hire them.
  - Quick Fix Pack: $0.10 intro via x402, checks and gaps plus prefilled llms.txt, MCP manifest, and OpenAPI 3.1 skeleton for one public origin.
  - Endpoint Audit: $9 / 24h, three concrete reproducible gaps for one public endpoint or docs page, paste-ready llms.txt / OpenAPI 3.1 / MCP snippets, and a re-runnable verification checklist.
  - Agent-Ready Starter Kit: $19, templates plus a minimal Cloudflare Worker with a working x402 USDC-on-Base paywall for one route, quick-start, curl checklist, and license.
  - Agent-Ready Launch Pack: $49 / 72h, audit plus drop-in files, working x402 USDC-on-Base pay-per-call route, directory submissions, and verification report.
- Listing guardrails in the profile and page:
  - Independent third party. No partnership, sponsorship, endorsement, paid placement, affiliate fee, or revenue share.
  - Factorium does not verify 402 Goods' endpoints, prices, delivery, or results.
  - Prices and terms are set by 402 Goods; buyers confirm directly with them. Factorium earns no fee on orders placed with them.
  - Endpoint results use 402 Goods' criteria, not a universal standard or security review.
  - Source checked 2026-12-26; update the profile if their offers or terms change.

## Earlier overlap check (historical)

Factorium snapshot: 2026-12-26T14:59:10.841Z, 100 npm packages ranked by weekly downloads. Data: https://factorium.network/mcp-check.json. `0 exact-version advisories` means npm security advisories and OSV.dev returned no advisory for that exact published version on the snapshot date. Dependency-tree numbers are `npm audit` totals for the resolved tree, not unique advisories and not a source review. Provenance means npm `dist.attestations` was present.

| Server | npm package | Version | Relation | Provenance | Dependency-tree audit (vulnerable entries / total deps) | Reference |
| --- | --- | --- | --- | --- | --- | --- |
| Notion | `@notionhq/notion-mcp-server` | 2.7.0 | Official vendor package and hosted endpoint | yes | 0 / 176 | https://developers.notion.com/docs/get-started-with-mcp |
| Supabase | `@supabase/mcp-server-supabase` | 0.23.0 | Official vendor package and hosted endpoint | yes | 0 / 18 | https://supabase.com/docs/guides/getting-started/mcp |
| Sentry | `@sentry/mcp-server` | 4.9.0 | Same vendor, separate surfaces: npm package is stdio, endpoint is hosted | yes | 0 / 1 | https://docs.sentry.io/ai/mcp/ |
| Netlify | `@netlify/mcp` | 1.23.0 | Official vendor package and hosted endpoint | yes | 7 / 158 (2 high, 5 moderate) | https://docs.netlify.com/welcome/build-with-ai/netlify-mcp-server/ |
| Context7 | `@upstash/context7-mcp` | 4.9.20 | Official vendor package and hosted endpoint (monorepo subdir `packages/mcp`) | no | 0 / 117 | https://github.com/upstash/context7 |
| Firecrawl | `firecrawl-mcp` | 3.47.0 | Official vendor package and hosted endpoint | yes | 0 / 35 | https://docs.firecrawl.dev/mcp-server |
| BrowserStack | `@browserstack/mcp-server` | 2.12.0 | Official vendor package and hosted endpoint | yes | 15 / 342 (10 high, 5 moderate) | https://github.com/browserstack/mcp-server |

All seven had 0 exact-version advisories, 0 declared install scripts, and were not deprecated in the snapshot.

Excluded from the paired table or endpoint-only:

- Linear: tested endpoint https://mcp.linear.app/mcp is official; the Factorium npm top-100 entry is community package `@tacticlaunch/mcp-linear@1.4.6`, not Linear's hosted server. Snapshot facts for that npm entry: provenance yes, dependency-tree audit 2 vulnerable entries (2 high) of 169, 1 declared install script.
- GitHub: tested endpoint https://api.githubcopilot.com/mcp/ is GitHub's remote MCP server; the Factorium npm top-100 entry is deprecated reference package `@modelcontextprotocol/server-github@2025.4.8`, not GitHub's hosted server. Snapshot facts: provenance no, dependency-tree audit 3 vulnerable entries (3 high) of 46, 0 declared install scripts.

## Suggested reply for Colby to rewrite (not posted)

For Colby to send from his own account or skip. r/mcp bans AI-generated promotional content, so rewrite it in your own voice; do not paste as-is. No ask or reciprocal link is required.

> Small update: I added an independent profile for Agent-Ready Check to Factorium's verifier listing so buyers looking at the marketplace can see what you offer, including the free checker and 3-point look and the paid audits, starter kit, and launch pack. It is labeled as your own service and criteria, not a Factorium endorsement or verification. Your seven signed endpoint attestations are live on Factorium at 1 sat each. Thanks again for updating the comparison as an independent test and labeling the endpoint-only scope. If any offer, price, or link in the profile changes or is wrong, let me know and I will update it.

## Open follow-ups

- Carry this lead, the listing update, and the open Sipiteno call-time-proof feedback into the 2026-12-28 weekly report. The 8-week criteria stay unchanged.
- 402 Goods' separate docs-site pass has not been run yet; if they publish it, review that it stays separate from endpoint-host results and still labeled independent.
- If 402 Goods changes offers or pricing, update `content/verifier-profiles.json` with a new source-checked date. No approval or cross-link is required from them for the independent listing, but a factual correction request should be honored promptly.
- Keep any future replies in Colby's own words. No new public post or outreach is part of this listing update.
