/**
 * #104 P3b (agent-dev): models/hoa/assessmentPlan.ts, what drafting the due
 * assessments does, as a pure plan (words team/agent-dev/words-104-p3b.md
 * with Product/UX's answer). No company is set up.
 *
 * - A skip is recorded but isn't a run (Product/UX's S2): the next drafting
 *   retries a skipped unit or a skipped period; a drafted unit is never
 *   drafted again; a period with runs and no skip is done.
 * - A whole-period skip counts only while it is the period's last run.
 * - NO_ACTIVE_UNITS, SHARE_MISSING and SHARES_DONT_ADD_UP skip the whole
 *   period; UNIT_NO_OWNER skips the unit and the others go ahead.
 * - A retried unit is billed its part of the split over every active unit.
 */
import { getMoneyMaker } from 'pesa';
import test from 'tape';
import {
  ActiveUnit,
  AssessmentRunRow,
  draftedUnits,
  noOwnerMessage,
  noUnitsMessage,
  periodWork,
  planPeriod,
} from '../assessmentPlan';
import { unscaled } from '../split';

const pesa = getMoneyMaker({ currency: 'USD', precision: 11, display: 2 });
const money = { decimals: 2, pesa };
const APR = '2026-04-01';
const MAY = '2026-05-01';
const JUN = '2026-06-01';
const equal = { basis: 'equal', perUnit: '250' } as const;
const byShare = { basis: 'share', periodTotal: '100' } as const;

const drafted = (period: string, unit: string): AssessmentRunRow => ({
  period,
  unit,
  outcome: 'drafted',
  code: null,
});
const skipped = (
  period: string,
  unit: string | null,
  code: string
): AssessmentRunRow => ({ period, unit, outcome: 'skipped', code });

const unit = (
  name: string,
  owner: string | null,
  share: string | null = null
): ActiveUnit => ({ name, owner, share });

const owned40 = Array.from({ length: 40 }, (_, i) =>
  unit(`Unit ${101 + i}`, `Owner ${101 + i}`)
);

const amounts = (plan: { drafts: { unit: string; minor: bigint }[] }) =>
  Object.fromEntries(plan.drafts.map((d) => [d.unit, unscaled(d.minor, 2)]));

test('periodWork: a period with no runs is new, oldest first', (t) => {
  t.deepEqual(periodWork([APR, MAY], []), [
    { period: APR, kind: 'new' },
    { period: MAY, kind: 'new' },
  ]);
  t.end();
});

test('periodWork: a period with runs and no skip is done and left out', (t) => {
  const runs = [drafted(APR, 'Unit 101'), drafted(APR, 'Unit 102')];
  t.deepEqual(periodWork([APR, MAY], runs), [{ period: MAY, kind: 'new' }]);
  t.end();
});

test('periodWork: a whole-period skip is retried (a skip is not a run)', (t) => {
  const runs = [skipped(APR, null, 'SHARES_DONT_ADD_UP')];
  t.deepEqual(periodWork([APR], runs), [{ period: APR, kind: 'retryPeriod' }]);
  t.end();
});

test('periodWork: skipped units are retried, named in code-unit order', (t) => {
  const runs = [
    drafted(APR, 'Unit 101'),
    skipped(APR, 'unit 9', 'UNIT_NO_OWNER'),
    skipped(APR, 'Unit 12', 'UNIT_NO_OWNER'),
  ];
  t.deepEqual(periodWork([APR], runs), [
    { period: APR, kind: 'retryUnits', units: ['Unit 12', 'unit 9'] },
  ]);
  t.end();
});

test('periodWork: a unit skipped then drafted is done; its last run counts', (t) => {
  const runs = [
    drafted(APR, 'Unit 101'),
    skipped(APR, 'Unit 12', 'UNIT_NO_OWNER'),
    drafted(APR, 'Unit 12'),
  ];
  t.deepEqual(periodWork([APR], runs), []);
  t.end();
});

test('periodWork: a whole-period skip settled by a later retry stays settled', (t) => {
  // April skipped for the shares, then retried once they were fixed.
  const runs = [
    skipped(APR, null, 'SHARES_DONT_ADD_UP'),
    drafted(APR, 'Unit 101'),
    drafted(APR, 'Unit 102'),
  ];
  t.deepEqual(periodWork([APR], runs), [], 'not retried for ever');
  t.end();
});

test('periodWork: a whole-period skip after some units were drafted is retried', (t) => {
  // Unit 12 retried after the shares changed: the period is skipped again.
  const runs = [
    drafted(APR, 'Unit 101'),
    skipped(APR, 'Unit 12', 'UNIT_NO_OWNER'),
    skipped(APR, null, 'SHARES_DONT_ADD_UP'),
  ];
  t.deepEqual(periodWork([APR], runs), [{ period: APR, kind: 'retryPeriod' }]);
  t.end();
});

test('periodWork: each period is read on its own runs', (t) => {
  const runs = [
    drafted(APR, 'Unit 101'),
    skipped(MAY, null, 'NO_ACTIVE_UNITS'),
    skipped(MAY, 'Unit 101', 'UNIT_NO_OWNER'), // a later unit row in May
  ];
  t.deepEqual(periodWork([APR, MAY, JUN], runs), [
    { period: MAY, kind: 'retryUnits', units: ['Unit 101'] },
    { period: JUN, kind: 'new' },
  ]);
  t.end();
});

test('draftedUnits: the units whose last run in the period is drafted', (t) => {
  const runs = [
    drafted(APR, 'Unit 101'),
    skipped(APR, 'Unit 12', 'UNIT_NO_OWNER'),
    drafted(MAY, 'Unit 12'),
    skipped(APR, null, 'SHARES_DONT_ADD_UP'),
  ];
  t.deepEqual([...draftedUnits(runs, APR)], ['Unit 101']);
  t.deepEqual([...draftedUnits(runs, MAY)], ['Unit 12']);
  t.end();
});

test('planPeriod: the issue example, 40 units at 250.00 a month', (t) => {
  const plan = planPeriod(
    { period: APR, kind: 'new' },
    owned40,
    new Set(),
    equal,
    money
  );
  t.equal(plan.period, APR);
  t.equal(plan.kind, 'new');
  t.equal(plan.drafts.length, 40);
  t.deepEqual(plan.skips, []);
  t.equal(
    unscaled(
      plan.drafts.reduce((s, d) => s + d.minor, 0n),
      2
    ),
    '10000.00'
  );
  t.deepEqual(plan.drafts[0], {
    unit: 'Unit 101',
    owner: 'Owner 101',
    amount: plan.drafts[0].amount,
    minor: 25000n,
  });
  t.equal(
    plan.drafts[0].amount.float,
    250,
    'amount is a Money of the same value'
  );
  t.end();
});

test('planPeriod: UNIT_NO_OWNER skips that unit, the other 39 go ahead', (t) => {
  const units = owned40.map((u) =>
    u.name === 'Unit 112' ? { ...u, owner: null } : u
  );
  const plan = planPeriod(
    { period: APR, kind: 'new' },
    units,
    new Set(),
    equal,
    money
  );
  t.equal(plan.drafts.length, 39);
  t.notOk(plan.drafts.some((d) => d.unit === 'Unit 112'));
  t.equal(
    unscaled(
      plan.drafts.reduce((s, d) => s + d.minor, 0n),
      2
    ),
    '9750.00'
  );
  t.deepEqual(plan.skips, [
    {
      unit: 'Unit 112',
      code: 'UNIT_NO_OWNER',
      message:
        'Unit 112 has no unit owner on 2026-04-01, so no assessment was drafted for it. Record its unit owner; the next drafting of due assessments bills it.',
    },
  ]);
  t.equal(plan.skips[0].message, noOwnerMessage('Unit 112', APR));
  t.end();
});

test('planPeriod: NO_ACTIVE_UNITS skips the whole period', (t) => {
  const plan = planPeriod(
    { period: APR, kind: 'new' },
    [],
    new Set(),
    equal,
    money
  );
  t.deepEqual(plan.drafts, []);
  t.deepEqual(plan.skips, [
    {
      unit: null,
      code: 'NO_ACTIVE_UNITS',
      message:
        'There are no active units on 2026-04-01, so nothing was drafted. Enable or add the units; the next drafting of due assessments bills the period.',
    },
  ]);
  t.equal(plan.skips[0].message, noUnitsMessage(APR));
  t.end();
});

test('planPeriod: SHARES_DONT_ADD_UP skips the whole period, no unit billed', (t) => {
  const units = [unit('Unit 101', 'A', '50'), unit('Unit 102', 'B', '49.5')];
  const plan = planPeriod(
    { period: APR, kind: 'new' },
    units,
    new Set(),
    byShare,
    money
  );
  t.deepEqual(plan.drafts, [], 'no unit billed when every bill would be wrong');
  t.deepEqual(plan.skips, [
    {
      unit: null,
      code: 'SHARES_DONT_ADD_UP',
      message:
        "The units' shares add up to 99.5%, not 100%, on 2026-04-01. Correct the shares so they add up to 100%; the next drafting of due assessments bills the period.",
    },
  ]);
  t.end();
});

test('planPeriod: SHARE_MISSING skips the whole period, with no "equal schedule" way out', (t) => {
  const units = [unit('Unit 101', 'A', '100'), unit('Unit 7', 'B', null)];
  const plan = planPeriod(
    { period: APR, kind: 'new' },
    units,
    new Set(),
    byShare,
    money
  );
  t.deepEqual(plan.drafts, []);
  t.deepEqual(plan.skips, [
    {
      unit: null,
      code: 'SHARE_MISSING',
      message:
        "Unit 7 has no share on 2026-04-01, so a split by share can't bill it. Give it a share; the next drafting of due assessments bills the period.",
    },
  ]);
  t.notOk(/equal schedule/.test(plan.skips[0].message));
  t.end();
});

test('planPeriod: a share skip is checked before the owners', (t) => {
  const units = [unit('Unit 101', null, '60'), unit('Unit 102', 'B', '30')];
  const plan = planPeriod(
    { period: APR, kind: 'new' },
    units,
    new Set(),
    byShare,
    money
  );
  t.deepEqual(
    plan.skips.map((s) => [s.unit, s.code]),
    [[null, 'SHARES_DONT_ADD_UP']],
    'one whole-period skip, no unit skip'
  );
  t.end();
});

test('planPeriod: a retried unit is billed its part of the split over every active unit', (t) => {
  // 100.00 by 33.3333 / 33.3333 / 33.3334: A 33.33, B 33.34, C 33.33.
  const units = [
    unit('A', 'Owner A', '33.3333'),
    unit('B', 'Owner B', '33.3334'),
    unit('C', 'Owner C', '33.3333'),
  ];
  const plan = planPeriod(
    { period: APR, kind: 'retryUnits', units: ['B'] },
    units,
    new Set(['A', 'C']),
    byShare,
    money
  );
  t.equal(plan.kind, 'retryUnits');
  t.deepEqual(amounts(plan), { B: '33.34' }, 'not 100.00, not a re-split');
  t.deepEqual(plan.skips, []);
  t.end();
});

test('planPeriod: retryUnits bills only the units named, never a drafted one', (t) => {
  const units = [
    unit('Unit 101', 'A'),
    unit('Unit 102', 'B'),
    unit('Unit 103', 'C'), // added after April was drafted: not billed for it
  ];
  const plan = planPeriod(
    { period: APR, kind: 'retryUnits', units: ['Unit 102'] },
    units,
    new Set(['Unit 101']),
    equal,
    money
  );
  t.deepEqual(amounts(plan), { 'Unit 102': '250.00' });
  t.end();
});

test('planPeriod: a retried unit still with no owner is skipped again', (t) => {
  const plan = planPeriod(
    { period: APR, kind: 'retryUnits', units: ['Unit 12'] },
    [unit('Unit 101', 'A'), unit('Unit 12', null)],
    new Set(['Unit 101']),
    equal,
    money
  );
  t.deepEqual(plan.drafts, []);
  t.deepEqual(
    plan.skips.map((s) => [s.unit, s.code]),
    [['Unit 12', 'UNIT_NO_OWNER']]
  );
  t.end();
});

test('planPeriod: a retried unit no longer active is neither drafted nor skipped', (t) => {
  const plan = planPeriod(
    { period: APR, kind: 'retryUnits', units: ['Unit 12'] },
    [unit('Unit 101', 'A')],
    new Set(['Unit 101']),
    equal,
    money
  );
  t.deepEqual(plan.drafts, []);
  t.deepEqual(plan.skips, []);
  t.end();
});

test('planPeriod: retryPeriod bills every active unit not yet drafted', (t) => {
  const units = [
    unit('Unit 101', 'A', '50'),
    unit('Unit 102', 'B', '25'),
    unit('Unit 103', 'C', '25'),
  ];
  const plan = planPeriod(
    { period: APR, kind: 'retryPeriod' },
    units,
    new Set(['Unit 101']),
    byShare,
    money
  );
  t.equal(plan.kind, 'retryPeriod');
  t.deepEqual(amounts(plan), { 'Unit 102': '25.00', 'Unit 103': '25.00' });
  t.end();
});

test('planPeriod: a draft goes to the unit owner on the period date as given', (t) => {
  const plan = planPeriod(
    { period: MAY, kind: 'new' },
    [unit('Unit 101', 'New owner')],
    new Set(),
    equal,
    money
  );
  t.deepEqual(
    plan.drafts.map((d) => [d.unit, d.owner]),
    [['Unit 101', 'New owner']]
  );
  t.end();
});
