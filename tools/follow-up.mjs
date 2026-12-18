#!/usr/bin/env node
/**
 * Follow-up watch — the first thing in the weekly report.
 *
 * Purpose (added 2026-12-14): reviewer findings arrived on two proposals and
 * went unnoticed for days, because the old watcher only reported a comment
 * count. Counting comments is not reading them. This script reads every
 * proposal, classifies what arrived, and states plainly whether a reply or a
 * decision is still outstanding.
 *
 * Stateless on purpose: there is no "already seen" marker anywhere, so a
 * missed or failed run cannot silently swallow an item. Every unresolved item
 * is re-printed each week until it is answered, closed, or merged.
 *
 * What it decides, per proposal:
 *   - replied      : we commented after the finding/comment
 *   - addressed    : we pushed a commit after it but never posted a reply
 *   - open         : nobody responded to it yet
 *
 * Human comments and bot reviews that request changes or carry a
 * Critical/Major finding are what counts. Bot walkthroughs and pure summaries
 * are ignored. CLA/signature requests are surfaced as a decision, never acted
 * on.
 *
 * SAFETY: read-only. Never comments, never edits, never opens anything.
 */
import { appendFileSync, existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const GH = 'https://api.github.com';
const here = dirname(fileURLToPath(import.meta.url));
const OUR_LOGIN = (process.env.FACTORIUM_GITHUB_LOGIN || 'Colbster143').toLowerCase();
const CHANGED_WINDOW_DAYS = Number(process.env.FOLLOWUP_WINDOW_DAYS || 8);
const QUIET_AFTER_DAYS = Number(process.env.FOLLOWUP_QUIET_DAYS || 21);
const SEV_ORDER = ['critical', 'major', 'minor', 'info', 'trivial'];

function loadJson(file, fallback) {
  try {
    const p = join(here, file);
    return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback;
  } catch { return fallback; }
}

async function gh(path) {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'factorium-follow-up' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`${GH}${path}`, { headers });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status} ${text.slice(0, 120)}`);
  return JSON.parse(text);
}

const ageDays = (iso) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : null);
const ageLabel = (iso) => {
  const d = ageDays(iso);
  return d === null ? 'unknown' : d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d}d ago`;
};

function latestDate(list) {
  const ts = list.filter(Boolean).map((d) => new Date(d).getTime()).filter((n) => Number.isFinite(n));
  return ts.length ? new Date(Math.max(...ts)).toISOString() : null;
}

/** Highest severity label found in a review/review-comment body, if any. */
function severityOf(text) {
  const raw = String(text || '');
  // CodeRabbit renders severity three ways: an image alt attribute, a bold
  // word inside markup, or "Word** · **Category". Normalising to plain text
  // catches all three without matching severity words used in prose.
  const plain = raw.replace(/<[^>]+>/g, ' ');
  const hits = [];
  for (const src of [raw, plain]) {
    for (const m of src.matchAll(/alt="(Critical|Major|Minor|Trivial|Info)"/gi)) hits.push(m[1].toLowerCase());
    for (const m of src.matchAll(/\*\*\s*(Critical|Major|Minor|Trivial|Info)\s*\*\*/gi)) hits.push(m[1].toLowerCase());
    for (const m of src.matchAll(/\b(Critical|Major|Minor|Trivial|Info)\s*\*\*\s*·/gi)) hits.push(m[1].toLowerCase());
  }
  if (!hits.length) return null;
  return [...new Set(hits)].sort((a, b) => SEV_ORDER.indexOf(a) - SEV_ORDER.indexOf(b))[0];
}

/** Flatten a comment body to one readable line, skipping CodeRabbit's banner line. */
function oneLine(body, max = 220) {
  const rawLines = String(body || '').replace(/<!--[\s\S]*?-->/g, ' ').split(/\r?\n/);
  const start = rawLines.findIndex((l) => l.trim() && !l.includes('·'));
  let t = (start >= 0 ? rawLines.slice(start) : rawLines)
    .join(' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[`*_|>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) t = '(no text)';
  return t.length > max ? `${t.slice(0, max - 1)}...` : t;
}

const isBot = (login) => /\[bot\]$/i.test(login || '') || /bot$/i.test(login || '');
const isOurs = (login) => (login || '').toLowerCase() === OUR_LOGIN;

function isClaRequest(text) {
  return /contributor license agreement|sign the cla|cla document|cla assistant/i.test(text || '');
}

async function inspect(swing) {
  const rec = {
    repo: swing.repo, number: swing.number, kind: swing.kind, url: swing.url, filedAt: swing.filedAt,
    state: 'unknown', merged: false, title: '', items: [], lastCommit: null, lastOurComment: null,
    lastActivity: null, error: null,
  };
  try {
    const issue = await gh(`/repos/${swing.repo}/issues/${swing.number}`);
    rec.state = issue.state;
    rec.title = issue.title || '';
    rec.lastActivity = issue.updated_at;

    if (swing.kind === 'pr') {
      const pr = await gh(`/repos/${swing.repo}/pulls/${swing.number}`);
      rec.merged = Boolean(pr.merged);
      if (rec.merged) rec.state = 'merged';
      const commits = await gh(`/repos/${swing.repo}/pulls/${swing.number}/commits?per_page=100`).catch(() => []);
      rec.lastCommit = latestDate(commits.map((c) => c.commit?.author?.date || c.commit?.committer?.date));
    }

    const comments = await gh(`/repos/${swing.repo}/issues/${swing.number}/comments?per_page=100`).catch(() => []);
    const reviews = swing.kind === 'pr'
      ? await gh(`/repos/${swing.repo}/pulls/${swing.number}/reviews?per_page=100`).catch(() => [])
      : [];
    const inline = swing.kind === 'pr'
      ? await gh(`/repos/${swing.repo}/pulls/${swing.number}/comments?per_page=100`).catch(() => [])
      : [];

    rec.lastOurComment = latestDate(comments.filter((c) => isOurs(c.user?.login)).map((c) => c.created_at));

    for (const c of comments) {
      const login = c.user?.login || 'unknown';
      if (isOurs(login)) continue;
      const human = !isBot(login);
      const cla = isClaRequest(c.body);
      // A bot summary with no findings is noise; a human comment never is.
      if (!human && !cla && !severityOf(c.body)) continue;
      rec.items.push({
        surface: 'comment', author: login, human, createdAt: c.created_at,
        severity: severityOf(c.body), cla, summary: oneLine(c.body),
        state: 'open',
      });
    }

    for (const r of reviews) {
      const login = r.user?.login || 'unknown';
      if (isOurs(login)) continue;
      const human = !isBot(login);
      const changesRequested = r.state === 'CHANGES_REQUESTED';
      const approved = r.state === 'APPROVED';
      const severity = severityOf(r.body || '');
      if (!human && !changesRequested && !approved && !severity) continue;
      rec.items.push({
        surface: approved ? 'review (approved)' : changesRequested ? 'review (changes requested)' : 'review',
        author: login, human, createdAt: r.submitted_at || r.created_at,
        severity, cla: isClaRequest(r.body), summary: oneLine(r.body),
        state: 'open',
      });
    }

    for (const c of inline) {
      const login = c.user?.login || 'unknown';
      if (isOurs(login)) continue;
      const severity = severityOf(c.body || '');
      if (!severity) continue;
      rec.items.push({
        surface: `inline on ${c.path || 'a file'}`, author: login, human: !isBot(login),
        createdAt: c.created_at, severity, cla: isClaRequest(c.body), summary: oneLine(c.body),
        state: 'open',
      });
    }

    // Decide reply status per item, using our newest comment and commit.
    for (const item of rec.items) {
      const commentAfter = rec.lastOurComment && new Date(rec.lastOurComment) > new Date(item.createdAt);
      const commitAfter = rec.lastCommit && new Date(rec.lastCommit) > new Date(item.createdAt);
      if (commentAfter) item.state = 'replied';
      else if (commitAfter && item.surface !== 'comment') item.state = 'addressed';
      else item.state = 'open';
    }
    rec.items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  } catch (e) {
    rec.error = e.message;
  }
  return rec;
}

function needsAttention(rec, item) {
  if (item.state === 'replied') return false;
  // An approval asks for nothing, even when the reviewer wrote no text.
  if (/review \(approved\)/.test(item.surface)) return false;
  // An owner can record that a closed proposal needs no reply (policy close, etc.).
  if (rec.noReply) return false;
  // A CLA we have already decided not to sign is recorded, not re-raised weekly.
  if (item.cla) return !rec.declinedCla;
  if (item.human) return true;
  if (item.severity && ['critical', 'major'].includes(item.severity)) return true;
  return /changes requested/.test(item.surface);
}

function label(item) {
  if (item.cla) return 'CLA/signature request';
  if (/review \(approved\)/.test(item.surface)) return item.human ? 'human review: approved' : 'bot review: approved';
  if (/changes requested/.test(item.surface)) {
    // A maintainer can mark changes requested only to hold a merge while a
    // required check fails. Say what the text actually says.
    if (/\b(lgtm|looks good|good to go|approved?)\b/i.test(item.summary || '')) {
      return item.human ? 'human review: marked changes requested, wording is positive' : 'bot review: marked changes requested';
    }
    return item.human ? 'human review requesting changes' : 'bot review requesting changes';
  }
  if (item.severity) return `${item.severity} finding`;
  return item.human ? 'human comment' : 'bot review';
}

function statusText(item) {
  if (item.state === 'addressed') return 'fixed on the branch, not acknowledged in a comment';
  if (item.state === 'replied') return 'replied';
  return 'no reply or change yet';
}

async function main() {
  const swings = loadJson('swings.json', []);
  const notes = loadJson('swing-notes.json', {});
  const now = new Date().toISOString();
  const lines = [`## Follow-ups — proposals, reviews, replies (${now})`, ''];

  const records = await Promise.all(swings.map(inspect));
  const attention = [];
  for (const rec of records) {
    const entry = notes[`${rec.repo}#${rec.number}`];
    rec.note = typeof entry === 'string' ? entry : entry?.note || null;
    rec.declinedCla = (typeof entry === 'object' && entry?.cla === 'declined');
    rec.noReply = (typeof entry === 'object' && entry?.noReply === true);
    rec.flags = rec.items.filter((item) => needsAttention(rec, item));
    if (rec.flags.length) attention.push(rec);
  }
  attention.sort((a, b) => {
    const sev = (r) => Math.min(...r.flags.map((f) => SEV_ORDER.indexOf(f.severity || 'minor')));
    return sev(a) - sev(b);
  });

  const changed = records.filter((r) => {
    if (r.state !== 'open') return false;
    // Our own commit is not news. Only someone else's words count as a change.
    return r.items.some((i) => (Date.now() - new Date(i.createdAt).getTime()) / 86400000 <= CHANGED_WINDOW_DAYS);
  });
  const quiet = records.filter((r) => r.state === 'open' && !attention.includes(r) && !changed.includes(r));
  const closed = records.filter((r) => r.state === 'closed' || r.state === 'merged');
  const newFilings = records.filter((r) => r.filedAt && (Date.now() - new Date(r.filedAt).getTime()) / 86400000 <= 7);

  const totalFlags = attention.reduce((n, r) => n + r.flags.length, 0);
  lines.push(totalFlags
    ? `Bottom line: **${totalFlags} item(s) on ${attention.length} proposal(s) still need a reply or a decision.** Everything else is quiet, which is normal for drive-by contributions. Read the first list only if you read nothing else.`
    : 'Bottom line: **nothing needs a reply or a decision this week.** Every finding on every filed proposal has been answered, and no maintainer has asked anything new.');
  if (newFilings.length) {
    const names = newFilings.length <= 4 ? ` (${newFilings.map((r) => `${r.repo} #${r.number}`).join(', ')})` : ' — all listed below';
    lines.push(`Proposals filed in the last 7 days: ${newFilings.length}${names}.`);
  }

  // The agreed validation window. Printed every week, and promoted to a
  // decision notice on the due date, so the deadline cannot be forgotten.
  const review = loadJson('review-date.json', null);
  if (review?.reviewDue) {
    const dueMs = new Date(`${review.reviewDue}T00:00:00Z`).getTime();
    const daysLeft = Math.ceil((dueMs - Date.now()) / 86400000);
    if (daysLeft > 0) {
      lines.push(`Eight week review: due ${review.reviewDue} (${daysLeft} day${daysLeft === 1 ? '' : 's'} away). The question then: ${review.question}`);
    } else {
      lines.push(`**Eight week review is due now (${review.reviewDue}).** Write the assessment to docs/outreach/eight-week-review.md before doing anything else this week.`);
      for (const s of review.signalsThatCount || []) lines.push(`- counts as a signal: ${s}`);
      lines.push(`- does not count: ${(review.signalsThatDoNotCount || []).join('; ')}.`);
      if (review.stopRule) lines.push(`- agreed rule: ${review.stopRule}`);
    }
  }
  lines.push('');

  lines.push('### Needs a reply or a decision');
  if (!attention.length) lines.push('- None. This is the expected steady state while proposals wait.');
  for (const rec of attention) {
    const stateLabel = rec.merged ? 'merged' : rec.state;
    lines.push(`- **${rec.repo} #${rec.number}** (${stateLabel}, filed ${ageLabel(rec.filedAt)}) <${rec.url}>`);
    if (rec.error) lines.push(`  - could not read this proposal: ${rec.error}`);
    for (const item of rec.flags) {
      const by = item.human ? `@${item.author}` : `${item.author} (bot)`;
      const head = label(item);
      const via = head.includes('review') ? '' : ` via ${item.surface}`;
      lines.push(`  - [${head}] ${by} ${ageLabel(item.createdAt)}${via}: "${item.summary}"`);
      lines.push(`    - status: ${statusText(item)}`);
    }
    const note = rec.note;
    if (note) lines.push(`  - owner context: ${note}`);
    if (rec.declinedCla) lines.push('  - CLA: decided not to sign (a legal commitment for a configuration file is disproportionate). This is recorded here and will not be re-raised.');
  }
  lines.push('');

  const changedOnly = changed.filter((r) => !attention.includes(r));
  lines.push('### Changed this week, no action needed');
  if (!changedOnly.length) lines.push('- Nothing moved on the other proposals.');
  for (const rec of changedOnly) {
    // Prefer a specific finding over a long bot summary when both exist, and
    // list the severest first.
    const specific = rec.items.filter((i) => i.surface.startsWith('inline') || i.surface === 'comment');
    const recent = (specific.length ? specific : rec.items)
      .slice()
      .sort((a, b) => SEV_ORDER.indexOf(a.severity || 'minor') - SEV_ORDER.indexOf(b.severity || 'minor'))
      .slice(0, 2)
      .map((i) => `${label(i)} from ${i.human ? '@' : ''}${i.author} (${ageLabel(i.createdAt)})${i.state === 'replied' ? ', answered' : i.state === 'addressed' ? ', fixed on the branch' : ''}: "${i.summary}"`);
    lines.push(`- **${rec.repo} #${rec.number}** (${rec.merged ? 'merged' : rec.state}) <${rec.url}>`);
    for (const r of recent) lines.push(`  - ${r}`);
    if (!recent.length) lines.push(`  - no comments from anyone`);
  }
  lines.push('');

  lines.push('### Quiet, still open');
  if (!quiet.length) lines.push('- None.');
  else {
    const list = quiet.map((r) => `${r.repo} #${r.number} (${ageLabel(r.lastActivity)})`);
    lines.push(`- ${list.join('; ')}.`);
    const stale = quiet.filter((r) => (ageDays(r.lastActivity) ?? 0) > QUIET_AFTER_DAYS);
    if (stale.length) lines.push(`- ${stale.length} of these have been open past ${QUIET_AFTER_DAYS} days with no answer, which usually means the maintainers are busy, not that the proposal is wrong.`);
  }
  lines.push('');

  lines.push('### Closed or merged');
  if (!closed.length) lines.push('- None.');
  else for (const rec of closed) {
    lines.push(`- **${rec.repo} #${rec.number}** — ${rec.merged ? 'merged' : 'closed'} <${rec.url}>`);
    if (rec.note) lines.push(`  - owner context: ${rec.note}`);
  }
  lines.push('');
  lines.push('Rule this follows: a proposal is never called handled until a person or bot has been answered on the proposal itself, in writing. Unanswered findings are re-listed every week until then.');
  lines.push('');

  const md = lines.join('\n');
  if (process.env.REPORT_FILE) appendFileSync(process.env.REPORT_FILE, md);
  console.log(md);
}

main().catch((e) => { console.error(`[follow-up] ERROR: ${e.message}`); process.exitCode = 1; });
