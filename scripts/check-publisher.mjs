// Offline checks for the publisher CLI helpers (no network, no database).
import { mkdtempSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { parseNpmSpec, buildAudit, collectSpecsFromProject, hashSubject } from '../dist/src/publisher/publish.js';
import { hashSubject as serverHashSubject } from '../dist/src/registry/attestations.js';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'ok' : 'FAIL'}: ${name}${cond ? '' : ' ' + extra}`);
  if (!cond) failures++;
};

// --- spec parsing ---
let s = parseNpmSpec('npm:lodash@4.17.21');
check('npm: prefix + exact version', s.pkg === 'lodash' && s.version === '4.17.21' && s.exact && s.subject === 'npm:lodash@4.17.21');
s = parseNpmSpec('@scope/pkg@1.2.3');
check('scoped package', s.pkg === '@scope/pkg' && s.version === '1.2.3' && s.exact);
s = parseNpmSpec('express');
check('bare name resolves as latest (not exact)', s.pkg === 'express' && s.version === 'latest' && !s.exact);
s = parseNpmSpec('react@beta');
check('dist-tag is not exact', s.pkg === 'react' && s.version === 'beta' && !s.exact);

// --- hash parity with the server (signed payloads must match byte-for-byte) ---
check('publisher hashSubject equals server hashSubject', hashSubject('npm:lodash@4.17.21') === serverHashSubject('npm:lodash@4.17.21'));

// --- audit summary building ---
const meta = { dist: { integrity: 'sha512-abcdef0123456789abcdef0123456789', tarball: 'https://example.com/x.tgz' }, license: 'MIT' };
const vuln = buildAudit(
  { pkg: 'debug', version: '2.6.9', subject: 'npm:debug@2.6.9', exact: true }, meta,
  [{ id: 1, cves: ['CVE-2017-20165'], severity: 'low', title: 'ReDoS' }, { id: 2, cves: [], severity: 'high', title: 'Other' }],
);
check('vulnerable audit flagged', vuln.vulnerable === true && vuln.advisoryCount === 2);
check('vulnerable summary mentions severities', /low: 1/.test(vuln.resultSummary) && /high: 1/.test(vuln.resultSummary), vuln.resultSummary);
check('summary within 500 chars', vuln.resultSummary.length <= 500);
const clean = buildAudit({ pkg: 'lodash', version: '4.17.21', subject: 'npm:lodash@4.17.21', exact: true }, meta, []);
check('clean audit flagged clean', clean.vulnerable === false && /No known advisories/.test(clean.resultSummary));
check('integrity carried into result', JSON.parse(clean.result).integrity === meta.dist.integrity);

// --- project dependency collection (lockfile-pinned versions win) ---
const dir = mkdtempSync(join(tmpdir(), 'factorium-publisher-'));
writeFileSync(join(dir, 'package.json'), JSON.stringify({
  dependencies: { lodash: '^4.17.21', express: '^4.18.0' },
  devDependencies: { tsx: '^4.0.0' },
}));
writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({
  lockfileVersion: 3,
  packages: {
    '': {},
    'node_modules/lodash': { version: '4.17.21' },
    'node_modules/express': { version: '4.19.2' },
    'node_modules/tsx': { version: '4.19.0' },
  },
}));
const specs = collectSpecsFromProject(dir, false);
check('lockfile versions used for dependencies', specs.includes('npm:lodash@4.17.21') && specs.includes('npm:express@4.19.2'), specs.join(','));
check('devDependencies excluded by default', !specs.some((x) => x.includes('tsx')));
const withDev = collectSpecsFromProject(dir, true);
check('devDependencies included on request', withDev.some((x) => x.includes('npm:tsx@4.19.0')));

if (failures) { console.error(`check-publisher: ${failures} failure(s)`); process.exit(1); }
console.log('check-publisher: all checks passed');
