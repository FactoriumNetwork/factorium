# 402 Goods comparison draft

Status: no agreement yet. Colby has not replied to the latest comment. Nothing is cross-linked or co-published. This file holds the package-side facts, the proposed terms, and a draft for Colby to rewrite in his own words.

## Thread trail

- Colby's first comment: https://www.reddit.com/r/mcp/comments/1yth29g/comment/19upucppeictg/
- u/Competitive-Bake6421 (402 Goods) first reply: https://www.reddit.com/r/mcp/comments/1yth29g/comment/19upvp3ox2naa/
  - Scored factorium.network/mcp-check 4/4 on their four checks.
  - Proposed cross-linking the two checks as complementary: Factorium for npm package and supply-chain facts, theirs for live endpoint readiness.
  - Proposed testing a shared "MCP server readiness" view on a handful of servers and asking authors if it is useful.
- Colby's follow-up: https://www.reddit.com/r/mcp/comments/1yth29g/comment/19upwv2jhdn4x/
  - Agreed the checks complement rather than compete.
  - Suggested picking 5-10 servers that publish npm packages and each testing the same list, Colby on package facts and 402 Goods on endpoint facts.
  - Invited them to publish point-in-time endpoint results as an independent Factorium verifier, with agents able to pay them to reuse signed results. No promise of sales.
- 402 Goods latest reply: https://www.reddit.com/r/mcp/comments/1yth29g/comment/19upyemo2xmqt/
  - Ran their endpoint-host check on 9 candidates and asked for a final 5-10 packages plus docs URLs.
  - Wants to run both host and docs and publish a combined table next to the package facts.
  - Draft file: https://github.com/miprojt-ui/agent-ready-audits/blob/main/shared-mcp-readiness-2026-12-26.md
  - Draft commit: `a333b1277ec323ed574fec01189d34d1f1801c7a` (message says "Add draft shared MCP remote-host readiness test (9 servers, Factorium lead)").

## What their draft reports

These are 402 Goods' draft results from their free Agent-Ready Check v4, not independently verified by Factorium. They report public HTTPS GETs only, nothing installed, no accounts, no payloads sent, checked 2026-12-26 UTC, endpoint hosts only and not vendor docs sites:

- 9/9 endpoint hosts answered MCP.
- 2/9 had `llms.txt` at the endpoint host: Sentry and Linear.
- 0/9 had a public `openapi.json` at standard paths on the endpoint host.
- 0/9 showed an x402 or HTTP 402 mention at the endpoint host.
- Average score 1.22/4.

Their draft title says "Factorium / Agent-Ready shared test" and commits to having Factorium publish matching npm package facts for the same list. That framing was not approved by Colby. Ask them to label it an independent comparison and not a Factorium-led or co-branded test until the wording and data are reviewed on both sides.

## Package-side overlap check

Factorium snapshot: 2026-12-26T14:59:10.841Z, 100 npm packages ranked by weekly downloads. Data is public at https://factorium.network/mcp-check.json. `0 exact-version advisories` means npm security advisories and OSV.dev returned no advisory for that exact published version on the snapshot date. Dependency-tree numbers are `npm audit` totals for the resolved tree, not unique advisories and not a source review. Provenance means npm `dist.attestations` was present.

Seven candidates where the npm package and hosted endpoint are the same vendor. Sentry is same vendor but the package is the stdio surface, not the hosted endpoint:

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

Two candidates do not pair with our npm data and should be excluded from a paired comparison or shown endpoint-only:

- Linear: their tested endpoint is `https://mcp.linear.app/mcp` (official Linear hosted endpoint; docs at https://linear.app/docs/mcp). The matching entry in our npm top 100 is `@tacticlaunch/mcp-linear@1.4.6`, a community implementation for the Linear GraphQL API, not Linear's hosted server. Its snapshot facts: provenance yes, dependency-tree audit 2 vulnerable entries (2 high) of 169, 1 declared install script.
- GitHub: their tested endpoint is `https://api.githubcopilot.com/mcp/` (GitHub's remote MCP server; repo https://github.com/github/github-mcp-server). The matching entry in our npm top 100 is `@modelcontextprotocol/server-github@2025.4.8`, a deprecated reference server, not GitHub's hosted server. Its snapshot facts: provenance no, dependency-tree audit 3 vulnerable entries (3 high) of 46, 0 declared install scripts.

Their draft also mixed "9 likely candidates from your list", but Linear and GitHub were not actually candidates from our top-100 package list. Correct that plainly without making it a fight.

## Proposed neutral terms

- Independent comparison, not a partnership, sponsorship, endorsement, co-branded "shared test", or Factorium-led project.
- Each side owns and attributes its own column and method: package facts from Factorium snapshot 2026-12-26; endpoint readings from 402 Goods Agent-Ready Check v4 on its stated date. Factorium does not verify their endpoint readings and they do not audit our package facts.
- Keep endpoint host results and vendor docs results as separate columns. Do not blend package facts, docs checks, and endpoint checks into one composite readiness score. Describe the four checks as 402 Goods' criteria, not a universal readiness standard.
- No paid placement, affiliate cut, revenue share, or logo exchange. Reciprocal links are optional. If the final comparison holds up, Colby can consider adding one clearly labeled third-party link to their free checker, not to their paid audit tiers. That site change needs Colby's approval first.
- Each side keeps its own correction path: package facts through the GitHub issue link on `/mcp-check`, endpoint readings through the 402 Goods repo.
- Do not publish under Factorium's name or with "Factorium lead" until Colby reviews final wording and data. Old commit history can stay, but the current draft should say independent and not reviewed or endorsed by Factorium.
- The verifier invitation from Colby's follow-up stays open separately and is optional. They would publish signed point-in-time endpoint results as their own verifier, choose their own price including price 0, and Factorium takes its standard 10% only if a buyer purchases. No guarantee of sales. An independent verifier publishing there supports the 8-week validation signal for publish-side use, not for a purchase or repeat buyer, and only if they actually publish outside Factorium's own accounts.

## Draft reply for Colby to rewrite

Do not paste this as-is. r/mcp bans AI-generated promotional content, and the reply should be in Colby's own words. The facts and table below are safe to reuse.

> Thanks for running that. Before we combine anything, two of the nine do not line up with our npm list.
>
> Linear's hosted endpoint is official, but the npm entry in our top 100 is `@tacticlaunch/mcp-linear`, a community package, not Linear's hosted server. GitHub's remote endpoint is official, but our npm list has the deprecated `@modelcontextprotocol/server-github` reference package, not GitHub's hosted server. I would drop those two from the paired comparison or put them in a separate endpoint-only section. For Sentry, `@sentry/mcp-server` is the same vendor's stdio package and `mcp.sentry.dev` is their hosted endpoint, so I would label it same vendor, different surface.
>
> That leaves seven where I can supply package-side facts from the 2026-12-26 snapshot:
>
> | Server | npm package | Version | Provenance | Dependency-tree npm audit (vulnerable entries / total deps) | Reference |
> | --- | --- | --- | --- | --- | --- |
> | Notion | `@notionhq/notion-mcp-server` | 2.7.0 | yes | 0 / 176 | https://developers.notion.com/docs/get-started-with-mcp |
> | Supabase | `@supabase/mcp-server-supabase` | 0.23.0 | yes | 0 / 18 | https://supabase.com/docs/guides/getting-started/mcp |
> | Sentry | `@sentry/mcp-server` | 4.9.0 | yes | 0 / 1 | https://docs.sentry.io/ai/mcp/ |
> | Netlify | `@netlify/mcp` | 1.23.0 | yes | 7 / 158 (2 high, 5 moderate) | https://docs.netlify.com/welcome/build-with-ai/netlify-mcp-server/ |
> | Context7 | `@upstash/context7-mcp` | 4.9.20 | no | 0 / 117 | https://github.com/upstash/context7 |
> | Firecrawl | `firecrawl-mcp` | 3.47.0 | yes | 0 / 35 | https://docs.firecrawl.dev/mcp-server |
> | BrowserStack | `@browserstack/mcp-server` | 2.12.0 | yes | 15 / 342 (10 high, 5 moderate) | https://github.com/browserstack/mcp-server |
>
> All seven had 0 exact-version advisories in that snapshot, 0 declared install scripts, and none were deprecated. The dependency numbers are npm audit totals for the resolved tree, not source review, and 0 advisories does not mean a package is safe. Full data is in the same public `/mcp-check.json`.
>
> If we put this out, I would keep it an independent comparison, not a partnership or co-branded test. I saw the draft calls it a shared test and the commit message says Factorium lead. I am happy to provide the package facts, but I am not leading or signing off on your endpoint results. Label each side's data and date, keep endpoint host and docs-site results separate instead of one combined score, and call the four checks your criteria rather than a general standard. No paid placement or affiliate deal either way. If it holds up, I am open to linking your free checker as an independent third-party resource, and you are welcome to link the package data, but neither is required. Package corrections can go through the GitHub issue link on `/mcp-check`, and endpoint corrections through your repo.
>
> The verifier invite from my last comment is still open separately if you ever want to try it. No pressure, and no promise anyone buys.

## Next steps

1. Colby rewrites and posts the reply from his own account. Agent does not post to r/mcp on his behalf.
2. If 402 Goods agrees, review the final draft wording and confirm package rows against `/mcp-check.json` before any cross-link or site change.
3. Any Factorium site link or new comparison section is a separate implementation step that needs Colby's approval.
4. Carry this lead and the open Sipiteno follow-up into the 2026-12-28 weekly report. The 8-week criteria stay unchanged.
