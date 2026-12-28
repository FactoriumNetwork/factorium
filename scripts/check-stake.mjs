// Offline checks for wallet-backed stake accounting. No network or database.
import { planStakeFunding, planStakeRelease } from '../dist/src/registry/verifiers.js';

let failures = 0;
const check = (name, fn) => {
  try {
    fn();
    console.log(`ok: ${name}`);
  } catch (err) {
    failures++;
    console.error(`FAIL: ${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
};
const equal = (actual, expected) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
};
const throws = (fn, text) => {
  let message = '';
  try { fn(); } catch (err) { message = err instanceof Error ? err.message : String(err); }
  if (!message.includes(text)) throw new Error(`expected error containing ${text}, got ${message || 'no error'}`);
};

check('credits fund stake before cash', () => {
  equal(planStakeFunding(1000, 50, 100), { credits: 100, cash: 0 });
  equal(planStakeFunding(40, 100, 100), { credits: 40, cash: 60 });
});

check('cash funds stake when no credits remain', () => {
  equal(planStakeFunding(0, 100, 100), { credits: 0, cash: 100 });
});

check('zero stake is free', () => {
  equal(planStakeFunding(0, 0, 0), { credits: 0, cash: 0 });
});

check('an empty wallet cannot invent stake', () => {
  throws(() => planStakeFunding(0, 0, 100000000), 'Insufficient wallet balance');
  throws(() => planStakeFunding(20, 30, 100), 'Insufficient wallet balance');
});

check('unstake and slash release cash before credits', () => {
  equal(planStakeRelease(40, 60, 60), { credits: 0, cash: 60 });
  equal(planStakeRelease(40, 60, 100), { credits: 40, cash: 60 });
});

check('release cannot exceed tracked collateral', () => {
  throws(() => planStakeRelease(10, 20, 50), 'Stake accounting mismatch');
});

if (failures) process.exit(1);
console.log('All stake accounting checks passed.');
