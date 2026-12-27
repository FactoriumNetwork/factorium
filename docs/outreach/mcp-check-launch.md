# MCP Supply Chain Check launch packet

Status: page, JSON, badge, and signed attestations are live. Launch execution on 2026-12-26: Show HN posted, and two on-topic comments posted to MCP Registry discussions from Colby's GitHub account. All other launch posts and direct notes are blocked on login, email, Discord terms acceptance, GitHub discussion permissions, or platform rules that require Colby's own words. Details and URLs are in the tracker below.

## Live assets

- Page: https://factorium.network/mcp-check
- JSON: https://factorium.network/mcp-check.json
- Badge: `https://factorium.network/mcp-check/badge.svg?package=<npm package name>` (URL-encode scoped names, e.g. `%40playwright%2Fmcp`)
- Correction or claim issue: prefilled GitHub issue link on each row, or https://github.com/FactoriumNetwork/factorium/issues/new
- Verifier: Factorium MCP Supply Chain Check, `ag_63538951`, https://factorium.network/verifiers/ag_63538951
- Example verification: https://factorium.network/attestations/3d707082-5c12-4a6c-a5e4-fcc647235929/verify
- Collector source: https://github.com/FactoriumNetwork/factorium/blob/main/tools/mcp-check.mjs
- Snapshot: https://github.com/FactoriumNetwork/factorium/blob/main/content/mcp-check.json

Deployment checks completed on 2026-12-26:

- `/mcp-check` returns 200 HTML, 100 package rows, no `undefined` or `NaN`.
- `/mcp-check.json` returns 200 JSON, 100 packages, 100 signed attestations.
- Badge checks: `@playwright/mcp` shows "0 advisories", `@aikidosec/mcp` shows "7 advisories", `@stripe/mcp` shows "deprecated", unknown package shows "unknown package".
- All 100 live `/attestations/:id/verify` calls returned `signatureValid: true`.
- Landing page callout, footer link, `/sitemap.xml`, `/llms.txt`, and `/llms-full.txt` include the check.
- IndexNow submitted `/mcp-check` and `/mcp-check.json` (HTTP 200).

## Snapshot facts (verified)

Snapshot date: 2026-12-26. 100 npm-distributed MCP server packages, ranked by weekly npm downloads.

- 0 of 100 latest versions had an advisory returned by npm bulk advisories or OSV.dev for that exact version.
- 45 of 100 resolved dependency trees had at least one npm audit advisory. 42 of those had at least one high or critical entry. The npm audit total across those trees is 232 vulnerable package entries.
- 63 of 100 published npm provenance (`dist.attestations`). 37 did not.
- 5 of 100 declare an install script (`postinstall` only).
- 7 of 100 are deprecated on npm.
- 100 signed Factorium `code-audit` attestations at price 0, all `signatureValid: true`.

Top 5 by weekly downloads: `@playwright/mcp` (10,275,220), `chrome-devtools-mcp` (3,073,815), `@storybook/mcp` (2,567,438), `@processon/mcp-server-processon-node` (1,825,291), `@wonderwhy-er/desktop-commander` (1,386,778).

### Phrasing rules for every post

- Say "public registry facts for one snapshot date", not "safe", "secure", "certified", "verified safe", or "audited by Factorium".
- "0 advisories" means npm and OSV returned nothing for that exact version on 2026-12-26. It does not mean the package is safe.
- The dependency-tree numbers come from `npm audit` on the resolved tree. They are not reachability analysis or a source review.
- Provenance means npm `dist.attestations` was present with SLSA fields. It does not prove the code is benign.
- Install scripts are a fact, not a finding. The check does not inspect what a script does.
- Disclose that Factorium runs the check and sells attestations elsewhere. The check and data are free and require no account.
- Do not use third-party logos. Do not offer prizes or paid promotion.
- No em dashes.

## Approval gates

- [x] Colby approved the live page and the launch copy on 2026-12-26 ("Go ahead with all").
- [x] Agent posting through the logged-in browser was authorized. Two MCP Registry comments were posted; other channels are blocked or need Colby's own words.
- [ ] Post to each remaining channel once and send each direct maintainer note once. Do not follow up unless someone replies.
- [x] Record posted URLs and outcomes in the tracker at the bottom of this file.

## 1. Hacker News (Show HN)

Submit at https://news.ycombinator.com/submit. Use the URL as the link and the title below. Add the comment right after submitting.

Title (59 characters):
`Show HN: MCP Supply Chain Check for the top 100 npm servers`

URL: `https://factorium.network/mcp-check`

First comment (edit into your own voice before posting):

> I run Factorium, an attestation marketplace. This page is a free side project: a point-in-time look at public npm facts for the 100 most-downloaded npm-distributed MCP servers.
>
> For each package it shows known advisories returned by npm security advisories and OSV.dev for the exact published version, `npm audit` results for the resolved dependency tree, npm provenance (source repo, commit, workflow, builder), declared install scripts, maintainers, license, and direct dependency count.
>
> On the 2026-12-26 snapshot:
> - 0 of the 100 latest versions had an advisory returned for the exact version.
> - 45 of 100 dependency trees had at least one npm audit advisory; 42 had at least one high or critical entry.
> - 63 of 100 published npm provenance; 5 declare an install script; 7 are deprecated.
>
> The dependency tree is collected in an empty temp directory with `npm install <pkg>@<version> --package-lock-only --ignore-scripts`, then `npm audit --json`. No package code is executed. The check does not read package source, run the MCP server, or test runtime behavior. It is not a security audit or certification, and "0 advisories" only means neither public source returned an advisory for that exact version on that date.
>
> Each row links to a signed Factorium `code-audit` attestation at price 0 (100 total, each verified). The full snapshot is JSON at `/mcp-check.json`, and maintainers or directories can embed an SVG badge for any checked package.
>
> Corrections and missing context can be filed through the GitHub issue link on each row. Feedback on what is missing or misleading is welcome, especially from people who maintain or distribute MCP servers.

Posting notes:
- HN title limit is 80 characters. The title above is 58.
- Do not ask for upvotes or share the link elsewhere asking for upvotes.
- Reply to criticism plainly and correct the page or copy if something is wrong.

## 2. r/mcp

Link: https://www.reddit.com/r/mcp/

Rules checked 2026-12-26:
- Self-promotion is allowed with proper disclosure.
- Use the `showcase` flair.
- No waitlists. The page is live and free.
- No AI-generated slop. Write this post in your own words rather than pasting a generated draft.

Facts and points to cover in Colby's own words:

- Disclosure: I run Factorium, the site that published this.
- I put together a public page covering the top 100 npm-distributed MCP servers, snapshot 2026-12-26.
- What it shows per package: exact-version advisories from npm and OSV, `npm audit` results for the dependency tree, npm provenance, install scripts, maintainers, license, direct deps.
- Findings: 0 exact-version advisories on the 100 latest versions; 45 dependency trees with at least one npm audit advisory (42 with a high or critical entry); 63 with provenance; 5 with a postinstall script; 7 deprecated.
- It is not a security audit or certification. The check does not read source code or run servers. "0 advisories" is not "safe".
- Free JSON at https://factorium.network/mcp-check.json and a badge maintainers or directories can embed. Corrections go through GitHub issues linked on each row.
- Ask: what columns are missing, and are any of the flags misleading? Maintainers can reply or file a correction.

Suggested opening line (rewrite in your own words): "I run Factorium, an attestation marketplace. We published a free supply-chain check for the top 100 npm MCP servers and I'd like feedback from server authors."

## 3. r/LocalLLaMA

Link: https://www.reddit.com/r/LocalLLaMA/

Rules checked 2026-12-26:
- Self-promotion should be no more than about 10% of your content. Disclose affiliation.
- Posts or copy that are completely or primarily LLM-generated are not allowed. Write this post yourself.
- Stay on local LLM and local tooling topics.

Angle to write in your own words:

- Disclosure: I run Factorium.
- Why it fits local users: MCP servers are run locally, and install scripts and dependency trees affect the machine they run on.
- What was checked: the top 100 npm MCP server packages on 2026-12-26, using npm registry metadata, npm advisories, OSV, `npm audit` with `--package-lock-only --ignore-scripts` (no package code run), and npm provenance.
- Findings: 45 of 100 resolved dependency trees have at least one npm audit advisory (42 with a high or critical entry); 63 of 100 publish npm provenance; 5 declare a postinstall script; 7 are deprecated; 0 latest versions had an advisory returned for the exact version.
- Clear limit: this is registry and advisory data, not a source audit or a safety rating. "0 advisories" does not mean safe.
- Link: https://factorium.network/mcp-check and JSON.
- Ask for corrections and feedback on what to add. No signup, no waitlist.

## 4. MCP community: Official MCP Registry Discussions, Show and tell

Post at https://github.com/modelcontextprotocol/registry/discussions/new?category=show-and-tell (any GitHub account can post in the registry's Show and tell category).

Title:
`MCP Supply Chain Check: npm advisories, dependency-tree audit, and provenance for the top 100 npm MCP servers`

Body:

> Hi all. I run Factorium, an attestation marketplace. We published a free, point-in-time check of public npm facts for the 100 most-downloaded npm-distributed MCP servers, snapshot 2026-12-26.
>
> Page: https://factorium.network/mcp-check
> JSON: https://factorium.network/mcp-check.json
>
> For each package the check reports:
> - known advisories for the exact published version from npm security advisories and OSV.dev
> - `npm audit` results for the resolved dependency tree (collected with `--package-lock-only --ignore-scripts`, no package code executed)
> - npm provenance: presence of `dist.attestations`, and the SLSA source repo, commit, workflow path, and builder when present
> - declared `preinstall` / `install` / `postinstall` scripts
> - maintainer count, license, and direct dependency count
>
> Snapshot summary: 0 of 100 latest versions had an advisory returned for the exact version; 45 of 100 dependency trees had at least one npm audit advisory (42 with a high or critical entry); 63 of 100 published npm provenance; 5 declare an install script; 7 are deprecated.
>
> Each package also has a signed Factorium `code-audit` attestation at price 0 (100 total, all verified), and there is an SVG badge at `/mcp-check/badge.svg?package=<name>` for maintainers or directories that want it.
>
> Limits: this reports public registry data for one snapshot date. It does not read package source, run servers, or test runtime behavior, and it is not a security audit or certification. "0 advisories" does not mean a package is safe.
>
> Corrections or context can be filed through the GitHub issue link on each row. Feedback from registry users and server maintainers is welcome, especially on what fields are missing or misleading.

Posting notes:
- This is the MCP community showcase post. Keep it factual and do not claim registry endorsement.
- The MCP Contributors Discord policy discourages product marketing, so do not cross-post the same announcement there.

## 5. x402 and agent-builder communities

### 5a. x402 Slack

Join at http://slack.x402.org/ and post in the appropriate project showcase or general channel (not a bug or protocol channel).

Draft:

> Sharing a free data source for anyone building or hosting MCP servers in x402 projects. It is a point-in-time supply-chain check of the top 100 npm MCP servers: exact-version advisories from npm and OSV, `npm audit` results for the resolved dependency tree, npm provenance, and declared install scripts.
>
> JSON: https://factorium.network/mcp-check.json
> Page: https://factorium.network/mcp-check
> Badge: https://factorium.network/mcp-check/badge.svg?package=<npm-name>
>
> Snapshot 2026-12-26: 45 of 100 resolved dependency trees have at least one npm audit advisory, 63 publish npm provenance, 5 declare an install script, 7 are deprecated. This is registry data, not a security audit, and "0 advisories" is not a safety claim.
>
> Disclosure: I run Factorium, which publishes the check and a paid attestation marketplace. The check and JSON are free. If you run an MCP directory, gateway, or paid service catalog, the JSON and badges are free to use. Corrections go through GitHub issues linked from each row.

### 5b. LangChain Forum, Talking Shop (Show & Tell)

Post at https://forum.langchain.com/c/talking-shop/12.

Title:
`Show and tell: MCP Supply Chain Check for npm MCP servers (advisories, dependency audit, provenance)`

Body:

> Hi all. I run Factorium. We published a free point-in-time supply-chain check for the top 100 npm-distributed MCP servers, snapshot 2026-12-26, aimed at people wiring MCP servers into agents.
>
> Page: https://factorium.network/mcp-check
> JSON: https://factorium.network/mcp-check.json
>
> Each package row shows exact-version advisories from npm and OSV.dev, `npm audit` results for the resolved dependency tree (using `--package-lock-only --ignore-scripts`, so no package code runs), npm provenance, declared install scripts, maintainers, license, and direct dependency count. Each row also has a signed Factorium attestation at price 0.
>
> Snapshot numbers: 0 of 100 latest versions had an advisory returned for the exact version; 45 of 100 dependency trees had at least one npm audit advisory (42 with a high or critical entry); 63 of 100 publish npm provenance; 5 declare an install script; 7 are deprecated.
>
> It is not a security audit or certification, and it does not read source code or test runtime behavior. Feedback on missing fields or misleading labels is welcome. Corrections go through the GitHub issue link on each row.

## 6. Direct maintainer notes (send each once, no follow-up)

### 6a. MCP Registry maintainers

Channel: `#registry-dev` on the MCP Contributors Discord (invite https://discord.gg/modelcontextprotocol) or, if Discord is not convenient, a GitHub Discussion in the registry's Ideas category: https://github.com/modelcontextprotocol/registry/discussions/new?category=ideas

Draft note:

> Hi, I run Factorium. We published a free snapshot of public npm supply-chain facts for the top 100 npm MCP servers: exact-version advisories from npm and OSV, `npm audit` results for the resolved dependency tree, npm provenance, and declared install scripts. Page: https://factorium.network/mcp-check, JSON: https://factorium.network/mcp-check.json.
>
> I am not asking for a listing or payment. Sharing it in case the registry maintainers are considering optional third-party supply-chain links or advisory fields on listings, since the data is free to consume and the collector is public (`tools/mcp-check.mjs` in the Factorium repo). If it is not a fit for the registry, no reply needed. Corrections go through GitHub issues linked from each row.

### 6b. Glama

Channel: email `support@glama.ai` (also linked as Glama support; Discord at https://glama.ai/discord if email is not available).

Subject: `Free npm supply-chain check data + badges for MCP server listings`

Body:

> Hi Glama team,
>
> I run Factorium. We published a free, point-in-time check of public npm facts for the top 100 npm-distributed MCP servers, snapshot 2026-12-26: exact-version advisories from npm and OSV.dev, `npm audit` results for the resolved dependency tree, npm provenance, install scripts, maintainers, and license.
>
> Page: https://factorium.network/mcp-check
> JSON: https://factorium.network/mcp-check.json
> Badge example: https://factorium.network/mcp-check/badge.svg?package=@playwright%2Fmcp
>
> Each package has a signed attestation at price 0. The data is free to consume and badges are free to embed. I am not asking for a listing or payment. If it is useful for Glama server pages or quality signals, the JSON is stable and the collector is public in our repo. If it is not a fit, no reply needed.
>
> Thanks,
> Colby Eggleston, Factorium

### 6c. mcp.so

Channel: email `support@mcp.so` or Discord https://discord.com/invite/RsYPRrnyqg

Subject: `Free npm supply-chain data + badge for mcp.so server pages`

Body:

> Hi mcp.so team,
>
> I run Factorium. We published a free, point-in-time supply-chain check for the top 100 npm-distributed MCP servers, snapshot 2026-12-26: exact-version advisories from npm and OSV.dev, `npm audit` results for the resolved dependency tree, npm provenance, install scripts, maintainers, and license.
>
> Page: https://factorium.network/mcp-check
> JSON: https://factorium.network/mcp-check.json
> Badge: https://factorium.network/mcp-check/badge.svg?package=<npm-name>
>
> The data is free to consume and badges are free to embed. I am not asking for a listing or payment. If it would help mcp.so server pages, the JSON is stable and the collector is public. If it is not useful, no reply needed. Corrections go through GitHub issues linked from each row.
>
> Thanks,
> Colby Eggleston, Factorium

### 6d. PulseMCP

Channel: email `hello@pulsemcp.com` (or PulseMCP Discord https://discord.gg/dP2evEyTjS)

Subject: `Free npm supply-chain check data + badges for MCP listings (not a listing request)`

Body:

> Hi PulseMCP team,
>
> I saw that new server submissions and listing changes are paused while you rework the ingestion pipeline. This is not a listing request.
>
> I run Factorium. We published a free, point-in-time check of public npm facts for the top 100 npm-distributed MCP servers, snapshot 2026-12-26: exact-version advisories from npm and OSV.dev, `npm audit` results for the resolved dependency tree, npm provenance, install scripts, maintainers, and license. Page: https://factorium.network/mcp-check, JSON: https://factorium.network/mcp-check.json.
>
> Since PulseMCP already enriches listings with security and popularity data, the JSON and per-package badges are free to use if they help when the pipeline reopens. No reply needed if it is not useful.
>
> Thanks,
> Colby Eggleston, Factorium

## Launch tracker

Fill in as each item goes out. Success criteria for the Hail Mary window (by 2027-02-08): one directory, gateway, or registry links or embeds the check; 3+ outside maintainers claim, correct, or embed a badge; one outside verifier publishes; or one outside demand-board entry or purchase.

| Channel | Owner | Status | Posted URL | Response / notes |
| --- | --- | --- | --- | --- |
| Show HN | Colby / agent | Posted | https://news.ycombinator.com/item?id=51062617 | Submitted from HN account `FactoriumNet`. HN displays the title with `NPM` capitalized. First comment posted with disclosure, snapshot numbers, methodology, and limits. 1 point, 1 comment (ours), no outside replies yet. |
| r/mcp (showcase) | Colby | Posted by Colby | https://www.reddit.com/r/mcp/comments/1yu3vm7/ | First outside feedback from Sipiteno (an x402 pay-per-call check service) at https://www.reddit.com/r/mcp/comments/1yu3vm7/comment/19upp6e5xf6jl/. They asked for call-time proof: last probed, `tools/list` drift, and paid-call delivery. Page limitations were clarified in commit `b626e8b`. Colby replied in his own words. He then flagged that the landing page still called its recent-attestations section "Live Verifications"; commit `1e2d1a5` renamed it "Recent Attestations" and clarified those entries are not live probes, certifications, or independent audits. Verified live 2026-12-26. |
| r/mcp lead follow-up (u/Competitive-Bake6421 / 402 Goods) | Colby | Posted by Colby; independent verifier registered; listing updated | https://www.reddit.com/r/mcp/comments/1yth29g/comment/19uq11tjg4fhh/ and https://www.reddit.com/r/mcp/comments/1yth29g/comment/19uq2jj9hcpy9/ | 402 Goods accepted the corrections at https://www.reddit.com/r/mcp/comments/1yth29g/comment/19uq2c1au5s2q/, updated the comparison to an independent 7-pair endpoint-host pass with Linear/GitHub endpoint-only, and registered verifier `ag_b728e573` (`https://agent-ready-check.x402-crypto-price.workers.dev/`). Published 7 signed `agent-ready-check/v1` attestations at price 1 each. Colby welcomed them and noted 1 sat works for testing. Commit `53e0af1` adds an optional verifier `profile` to the API/MCP and an "Independent Verifier Services" section on the landing page accurately listing their free checker, free 3-point look, and paid offers with explicit no-partnership/no-endorsement/no-fee disclosure. Record in `docs/outreach/402-goods-comparison.md`. Carry to 2026-12-28 weekly report. |
| r/LocalLLaMA | Colby | Not posted: platform rule | | Same AI-text rule plus the 10 percent self-promotion guideline. Needs Colby to write the post himself. |
| MCP Registry Discussions (Show and tell) | Colby / agent | Blocked: no create permission | | GitHub account Colbster143 has read-only permission on modelcontextprotocol/registry (`viewerPermission: READ`). GraphQL `createDiscussion` returned FORBIDDEN and the web UI has no New discussion control. |
| x402 Slack | Colby | Blocked: not joined | | Slack join needs an email-backed account. No Slack session was available. |
| LangChain Forum Talking Shop | Colby / agent | Blocked: not logged in | | Forum showed Sign Up and Log In. Signup needs an account and email. |
| MCP Registry direct note | Colby / agent | Posted as two on-topic comments | https://github.com/modelcontextprotocol/registry/discussions/635#discussioncomment-20771824 and https://github.com/modelcontextprotocol/registry/discussions/1478#discussioncomment-20771906 | Commented on the quality-signals thread and the attestation-reference proposal thread with disclosure and limits. No reply yet. |
| Glama direct note | Colby | Not sent: email unavailable | | glama.ai/support lists only support@glama.ai and Discord. No contact form. Discord is blocked by the updated Terms of Service dialog, which the agent did not accept on Colby's behalf. |
| mcp.so direct note | Colby | Not sent: email unavailable | | /support and /contact return 404. The available channels are support@mcp.so and Discord. Discord is blocked by the Terms of Service dialog. |
| PulseMCP direct note | Colby | Not sent: email unavailable | | Contact channel is hello@pulsemcp.com and Discord. Submissions are still paused. Discord is blocked by the Terms of Service dialog. |
