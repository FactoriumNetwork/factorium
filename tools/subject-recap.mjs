#!/usr/bin/env node
/**
 * Monday subject catalog recap ("address book" tab).
 *
 * Reads the live subject catalog, reports catalog health, new subjects and
 * new/refreshed records in the last 7 days, class coverage, zero-coverage
 * classes, unclassified subjects, records expiring soon, and verifier spread.
 * Appends a markdown section to REPORT_FILE when set.
 *
 * This is public reference data reporting only. Catalog pages and records do
 * not count as independent outside use, maintainer adoption, or real money.
 */
import { appendFileSync } from 'fs';

const BASE = (process.env.FACTORIUM_BASE_URL || 'https://factorium.network').replace(/\/$/, '');
const DAY_MS = 86400000;
const LOOKBACK_DAYS = 7;
const EXPIRY_WARN_DAYS = 7;

async function get(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Factorium-Subject-Recap/1.0 (+https://factorium.network/subjects)' },
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { ok: res.ok, status: res.status, text, json };
  } finally {
    clearTimeout(t);
  }
}

function dateOnly(value) {
  return typeof value === 'string' ? value.slice(0, 10) : '';
}

function timeMs(value) {
  const n = Date.parse(value || '');
  return Number.isFinite(n) ? n : 0;
}

function subjectActivityMs(subject) {
  const stamps = [];
  for (const a of subject.attestations || []) {
    if (a.createdAt) stamps.push(timeMs(a.createdAt));
    if (a.refreshedAt) stamps.push(timeMs(a.refreshedAt));
  }
  return Math.max(0, ...stamps);
}

function recordLatestMs(a) {
  return Math.max(timeMs(a.createdAt), timeMs(a.refreshedAt));
}

async function main() {
  const now = new Date();
  const nowMs = now.getTime();
  const cutoffMs = nowMs - LOOKBACK_DAYS * DAY_MS;
  const expiryCutoffMs = nowMs + EXPIRY_WARN_DAYS * DAY_MS;
  const lines = [];
  const checks = [];
  const check = (name, status, detail) => checks.push(`| ${name} | ${status} | ${detail} |`);

  const catalogRes = await get(`${BASE}/subjects.json`).catch((err) => ({ ok: false, status: 0, text: '', json: null, error: err.message }));
  const indexRes = await get(`${BASE}/subjects/index.json`).catch((err) => ({ ok: false, status: 0, text: '', json: null, error: err.message }));
  const pageRes = await get(`${BASE}/subjects`).catch((err) => ({ ok: false, status: 0, text: '', json: null, error: err.message }));
  const demandRes = await get(`${BASE}/demand?limit=100`).catch((err) => ({ ok: false, status: 0, text: '', json: null, error: err.message }));

  const catalog = catalogRes.json;
  const catalogOk = catalogRes.ok && catalog?.schema === 'factorium-subject-catalog/v1' && Array.isArray(catalog.subjects);
  check(
    'GET /subjects.json',
    catalogOk ? 'PASS' : 'FAIL',
    catalogOk ? `subjects=${catalog.subjects.length} records=${catalog.summary?.totalAttestations ?? 'n/a'}` : `HTTP ${catalogRes.status || 'error'}${catalogRes.error ? ` (${catalogRes.error})` : ''}`,
  );

  const indexOk = indexRes.ok && indexRes.json?.schema === 'factorium-subject-catalog-index/v1' && Array.isArray(indexRes.json?.subjects);
  check(
    'GET /subjects/index.json',
    indexOk && (!catalogOk || indexRes.json.subjects.length === catalog.subjects.length) ? 'PASS' : 'WARN',
    indexOk ? `entries=${indexRes.json.subjects.length}` : `HTTP ${indexRes.status || 'error'}`,
  );

  const pageOk = pageRes.ok && /Validation Subject Catalog/i.test(pageRes.text) && pageRes.text.includes('/subjects/');
  check('GET /subjects HTML index', pageOk ? 'PASS' : 'FAIL', pageOk ? `HTTP ${pageRes.status}` : `HTTP ${pageRes.status || 'error'}`);

  const demand = Array.isArray(demandRes.json?.demand) ? demandRes.json.demand : null;
  check(
    'GET /demand?limit=100',
    demand ? 'PASS' : 'WARN',
    demand ? `${demand.length} unmet-demand subject(s)` : `HTTP ${demandRes.status || 'error'}`,
  );

  if (!catalogOk) {
    lines.push(`## Subject catalog (address book) - ${now.toISOString()}`);
    lines.push('');
    lines.push(`The subject catalog could not be read from \`${BASE}/subjects.json\`. No catalog counts are reported this week.`);
    lines.push('');
    lines.push('| Check | Result | Detail |');
    lines.push('|---|---|---|');
    lines.push(...checks);
    lines.push('');
    const unavailable = lines.join('\n');
    if (process.env.REPORT_FILE) appendFileSync(process.env.REPORT_FILE, unavailable);
    console.log(unavailable);
    return;
  }

  const subjects = catalog.subjects;
  const allAttestations = subjects.flatMap((s) => s.attestations || []);
  const classByCode = new Map((catalog.taxonomy || []).map((c) => [c.code, c]));
  const summary = catalog.summary || {};
  const activeVerifierCount = new Set(allAttestations.map((a) => a.verifierId)).size;

  const newSubjects = subjects
    .filter((s) => timeMs(s.firstSeenAt) >= cutoffMs && timeMs(s.firstSeenAt) <= nowMs)
    .sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt));
  const recentRecords = allAttestations.filter((a) => {
    const t = recordLatestMs(a);
    return t >= cutoffMs && t <= nowMs;
  });
  const expiringSoon = [];
  for (const s of subjects) {
    for (const a of s.attestations || []) {
      const exp = timeMs(a.expiresAt);
      if (exp > nowMs && exp <= expiryCutoffMs) {
        expiringSoon.push({ subject: s.subject, slug: s.slug, classCode: s.classCode, expiresAt: a.expiresAt, verifierName: a.verifierName || a.verifierId });
      }
    }
  }
  expiringSoon.sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));

  const parentCodes = new Set((catalog.taxonomy || []).map((c) => c.parent).filter(Boolean));
  const gaps = (catalog.taxonomy || [])
    .filter((c) => !parentCodes.has(c.code) && c.subjectCount === 0)
    .map((c) => `${c.code} ${c.name}`);
  const unclassified = subjects.filter((s) => s.classCode === '900');

  // Live spot checks for the first catalog subject.
  let spotStatus = 'WARN';
  let spotDetail = 'no subjects in catalog';
  if (subjects.length > 0) {
    const first = subjects[0];
    try {
      const firstPage = await get(`${BASE}/subjects/${encodeURIComponent(first.slug)}`);
      const firstJson = await get(`${BASE}/subjects/${encodeURIComponent(first.slug)}.json`);
      const entry = firstJson.json?.subject;
      const firstAtt = first.attestations?.[0];
      let sig = null;
      if (firstAtt?.id) {
        const verified = await get(`${BASE}/attestations/${encodeURIComponent(firstAtt.id)}/verify`);
        sig = verified.json?.signatureValid;
      }
      const ok = firstPage.ok
        && firstJson.ok
        && firstJson.json?.schema === 'factorium-subject-catalog-entry/v1'
        && entry?.slug === first.slug
        && sig === true;
      spotStatus = ok ? 'PASS' : 'WARN';
      spotDetail = `${first.slug} page=${firstPage.status} json=${firstJson.status} signature=${sig}`;
    } catch (err) {
      spotDetail = `spot check failed: ${err.message}`;
    }
  }
  check('first subject page + JSON + signature', spotStatus, spotDetail);

  try {
    const sitemap = await get(`${BASE}/sitemap.xml`);
    const subjectPageUrls = (sitemap.text.match(/<loc>https:\/\/factorium\.network\/subjects\/[a-z0-9][a-z0-9-]*<\/loc>/g) || []).length;
    const hasIndex = sitemap.text.includes('https://factorium.network/subjects</loc>');
    const ok = sitemap.ok && hasIndex && subjectPageUrls >= subjects.length;
    check('sitemap lists subject index and pages', ok ? 'PASS' : 'WARN', `subjectPages=${subjectPageUrls} subjects=${subjects.length}`);
  } catch (err) {
    check('sitemap lists subject index and pages', 'WARN', err.message);
  }

  // Coverage and recent activity by class.
  const classRows = [];
  for (const c of catalog.taxonomy || []) {
    if (!c.subjectCount) continue;
    const classSubjects = subjects.filter((s) => s.classCode === c.code);
    const classRecent = classSubjects.reduce((sum, s) => sum + (s.attestations || []).filter((a) => {
      const t = recordLatestMs(a);
      return t >= cutoffMs && t <= nowMs;
    }).length, 0);
    const newCount = classSubjects.filter((s) => newSubjects.some((n) => n.slug === s.slug)).length;
    classRows.push(`| ${c.code} | ${c.name} | ${c.subjectCount} | ${c.attestationCount} | ${newCount} | ${classRecent} |`);
  }

  // Verifier spread, so outside activity is visible by name.
  const verifierMap = new Map();
  for (const s of subjects) {
    for (const a of s.attestations || []) {
      const key = a.verifierId;
      const entry = verifierMap.get(key) || { name: a.verifierName || key, id: key, records: 0, subjects: new Set() };
      entry.records += 1;
      entry.subjects.add(s.subject);
      verifierMap.set(key, entry);
    }
  }
  const verifierRows = [...verifierMap.values()]
    .sort((a, b) => b.records - a.records || String(a.name).localeCompare(String(b.name)))
    .map((v) => `| ${v.name} | ${v.id} | ${v.records} | ${v.subjects.size} |`);

  const newSubjectLines = newSubjects.slice(0, 12).map((s) => `- \`${s.subject}\` (${s.classCode}, ${s.attestationCount} active record(s), latest ${dateOnly(s.latestAt)})`);
  if (newSubjects.length > 12) newSubjectLines.push(`- ...and ${newSubjects.length - 12} more`);

  const expiringLines = expiringSoon.slice(0, 15).map((e) => `- \`${e.subject}\` expires ${dateOnly(e.expiresAt)} (${e.verifierName})`);
  if (expiringSoon.length > 15) expiringLines.push(`- ...and ${expiringSoon.length - 15} more`);

  const verifierSummary = [...verifierMap.values()]
    .map((v) => `${v.name} (${v.records})`)
    .join('; ');

  lines.push(`## Subject catalog (address book) - ${now.toISOString()}`);
  lines.push('');
  lines.push(
    `Bottom line: ${summary.totalSubjects} active subject(s) with ${summary.totalAttestations} active signed record(s) from ${activeVerifierCount} active verifier(s) across ${summary.populatedClasses} populated class(es). ` +
    `In the last ${LOOKBACK_DAYS} days: ${newSubjects.length} new subject(s), ${recentRecords.length} new or refreshed record(s). ` +
    `Unclassified: ${unclassified.length}. Records expiring in the next ${EXPIRY_WARN_DAYS} days: ${expiringSoon.length}.`,
  );
  lines.push('');
  if (unclassified.length > 0) {
    lines.push('Needs review:');
    for (const s of unclassified.slice(0, 15)) lines.push(`- \`${s.subject}\` is in 900 Unclassified.`);
    lines.push('');
  }
  if (expiringSoon.length > 0) {
    lines.push(`Records expiring in the next ${EXPIRY_WARN_DAYS} days (will drop out of the active catalog unless refreshed):`);
    lines.push(...expiringLines);
    lines.push('');
  }
  lines.push('### Catalog health');
  lines.push('');
  lines.push('| Check | Result | Detail |');
  lines.push('|---|---|---|');
  lines.push(...checks);
  lines.push('');
  lines.push('### Coverage by class');
  lines.push('');
  lines.push('| Code | Class | Subjects | Active records | New subjects (7d) | New/refreshed records (7d) |');
  lines.push('|---|---|---:|---:|---:|---:|');
  lines.push(...classRows);
  lines.push('');
  lines.push(`Leaf classes with zero active subjects: ${gaps.length ? gaps.join(', ') : 'none'}. 020 Demonstration records includes the only fact-check and deepfake-detection examples currently published.`);
  lines.push('');
  lines.push(`### New subjects in the last ${LOOKBACK_DAYS} days`);
  lines.push('');
  if (newSubjectLines.length) lines.push(...newSubjectLines);
  else lines.push('No new subject identifiers in the last 7 days.');
  lines.push('');
  lines.push('### Verifier activity in the catalog');
  lines.push('');
  if (verifierRows.length) {
    lines.push('| Verifier | ID | Active records | Subjects |');
    lines.push('|---|---|---:|---:|');
    lines.push(...verifierRows);
    lines.push('');
    lines.push(`Active catalog verifiers: ${verifierSummary}. New verifier names here are the signal to watch for outside participation.`);
  } else {
    lines.push('No active verifier records in the catalog.');
  }
  lines.push('');
  lines.push(`### Scope note`);
  lines.push('');
  lines.push(`Catalog: ${BASE}/subjects (JSON: ${BASE}/subjects.json, index: ${BASE}/subjects/index.json). ${catalog.scope || ''}`);
  lines.push('Catalog presence and this weekly recap are platform-published reference data, not outside validation, maintainer adoption, or real money.');
  lines.push('');

  const md = `${lines.join('\n')}\n`;
  if (process.env.REPORT_FILE) appendFileSync(process.env.REPORT_FILE, md);
  console.log(md);
}

main().catch((err) => {
  console.error(`[subject-recap] ERROR: ${err.message}`);
  process.exitCode = 1;
});
