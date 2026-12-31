# Validation Subject Catalog (address book)

The subject catalog gives every exact verification subject identifier one
canonical page and one JSON record, aggregating all active public Factorium
attestations for that subject. A small Dewey-style numeric classification groups
subjects for browsing. The catalog is reference data, not an endorsement,
certification, safety claim, independent validation, or guarantee that a result
is current.

## Live endpoints

- Index page: https://factorium.network/subjects
- Full JSON: https://factorium.network/subjects.json
- Lightweight index JSON: https://factorium.network/subjects/index.json
- Per-subject page: `https://factorium.network/subjects/<slug>`
- Per-subject JSON: `https://factorium.network/subjects/<slug>.json`

Matching MCP package pages at `/mcp-check/npm/<slug>` link to their catalog
subject page. The homepage and footer link to `/subjects`. Subject pages are
included in `/sitemap.xml`, the default IndexNow URL set, `llms.txt`, and
`llms-full.txt`.

## Scope

Only active public records appear: active verifiers, undisputed attestations,
and unexpired records. There is at most one active record per verifier and
subject; republishing by the same verifier replaces that record in place. A null
`expiresAt` means the publisher set no expiry, not that the result stays current.
Snapshot-dated records describe one point in time.

The catalog includes Factorium-published and reference verifier records,
including free price-0 records with zero stake (the platform compatibility
verifier is one example). Presence in the catalog is not independent validation
and does not change the validation criteria: independent outside use,
maintainer adoption or merge, or outside real money.

## Taxonomy

| Code | Class | Notes |
|---|---|---|
| 010 | Weekly visibility snapshots | `factorium:visibility-snapshot:<week>` records |
| 020 | Demonstration records | Seeded demo records, including the only fact-check and deepfake-detection examples currently published |
| 111 | MCP package subjects | Exact npm package versions in the MCP Supply Chain Check snapshot; related verifier records on the same subject appear alongside |
| 112 | General npm packages | Other `npm:` subjects with active attestations |
| 120 | Package platform compatibility | `platform-compat:` receipt subjects |
| 130 | Source repositories | `github:` commit and contract-specific audits |
| 140 | Remote MCP endpoint readiness | Subjects whose active records are only remote endpoint readiness checks |
| 210 | Deepfake detection | Empty outside the demo example in 020 |
| 220 | Content authenticity | Empty |
| 310 | Fact checks | Empty outside the demo example in 020 |
| 410 | Identity verification | Empty |
| 420 | Document validation | Empty |
| 900 | Unclassified | Needs review |

Demo detection runs before npm/github prefix checks so a demo subject embedding
a package identifier is not mistaken for live verification work.

## Current snapshot (2026-12-30)

- 134 active subjects, 141 active attestations, 8 active verifiers, 6 populated
  classes, 0 unclassified.
- By class: 111 MCP package subjects 100 subjects / 107 records (7 subjects also
  have a remote endpoint readiness custom record), 112 general npm packages 13 /
  13, 120 package platform compatibility 12 / 12, 010 visibility snapshots 4 /
  4, 130 source repositories 2 / 2, 020 demonstration records 3 / 3.
- Seven MCP package subjects carry both an `ag_63538951` MCP Supply Chain Check
  code-audit and an `ag_b728e573` remote endpoint readiness custom record:
  `@browserstack/mcp-server@2.12.0`, `firecrawl-mcp@3.47.0`,
  `@upstash/context7-mcp@4.9.20`, `@netlify/mcp@1.23.0`,
  `@sentry/mcp-server@4.9.0`, `@supabase/mcp-server-supabase@0.23.0`, and
  `@notionhq/notion-mcp-server@2.7.0`.
- Seven legacy npm records from the reference verifier `ag_c75a935b`
  ("NPM Audit (reference verifier)") have no expiry and are dated 2026-11-10.
  Six other npm records (three from `ag_12b51dde`, three from `ag_bb8ec748`)
  expire 2027-01-08; `npm:@getalby/sdk@8.0.3` (from `ag_bb8ec748`) expires
  2027-01-13; the 12 platform compatibility receipts expire 2027-01-29.
- The 12 platform compatibility receipts are published by the zero-stake
  platform verifier `ag_fda02062`. They remain separate canonical subjects and
  link to and from their matching package subjects.

## Monday recap section

`tools/subject-recap.mjs` runs in `.github/workflows/weekly-visibility.yml`
after the visibility audit and appends a separate `## Subject catalog (address
book)` section to the Monday report. It reports catalog health checks, active
subject and record counts, new subjects and new/refreshed records in the last 7
days, coverage by class, zero-coverage classes, unclassified subjects, records
expiring in the next 7 days, verifier spread, and a spot check of a subject page,
its JSON, and an attestation signature.

## Limits and stop rule

No owner outreach, repository contact, spending, paid service, credentials, or
new verification pipeline is part of this layer. The catalog reuses the existing
signed attestation system and snapshot files. Keep the taxonomy small; add a leaf
only when real active subjects need it. Do not merge distinct subject
identifiers into one page and do not create thin category pages with no
subjects.
