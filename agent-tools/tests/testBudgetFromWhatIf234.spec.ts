/**
 * Issue 234 round 3 (plan team/task/fp3/plan.md Q4; lead's extra control
 * 2): a promoted draft budget's `fromWhatIf`, stored as canonical JSON and
 * signed in the budget's confirm content only when set.
 *
 * The golden hash below was computed with master 04a69b8a's own
 * budgetContent (agent-tools/budgets/budgetApproval.ts at that commit) on
 * this exact sample, in UTC, Asia/Ho_Chi_Minh and America/Los_Angeles:
 * a budget without fromWhatIf must sign byte-identically to master. It is a
 * hard gate: never update the literal to make this pass.
 *
 * Every name and figure is made up (rule 9).
 */
import test from 'tape';
import { approvalContentOf, contentHashOf } from '../approvals';
import { budgetContent } from '../budgets/budgetApproval';
import {
  FromWhatIf,
  fromWhatIfJson,
  readFromWhatIf,
} from '../budgets/budgets';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** master 04a69b8a's contentHashOf(approvalContentOf(budgetContent(sample), 'confirm')). */
const MASTER_GOLDEN =
  'bbc7444df4e2c01fbe6fbf8db37cbff64265030984d8f8e49facd36f4dba4ccd';

/** master 04a69b8a's budgetContent(sample), verbatim. */
const MASTER_CONTENT = {
  schemaName: 'Budget',
  name: 'Plan 2027',
  fromDate: '2027-01-01',
  toDate: '2027-12-31',
  description: 'Golden sample',
  revises: 'Plan 2027 original',
  lines: [
    {
      account: 'Rent',
      costCenter: 'Main',
      project: 'Fair 2027',
      period: '2027-01',
      amount: '-300.00',
    },
    {
      account: 'Sales',
      costCenter: null,
      project: null,
      period: '2027-02',
      amount: '1200.50',
    },
  ],
};

const sample = (extra: Record<string, unknown> = {}): Any => ({
  fyo: { singles: { SystemSettings: { currency: 'USD' } } },
  schemaName: 'Budget',
  name: 'Plan 2027',
  fromDate: '2027-01-01',
  toDate: '2027-12-31',
  description: 'Golden sample',
  revises: 'Plan 2027 original',
  lines: [
    {
      account: 'Sales',
      costCenter: null,
      project: null,
      period: '2027-02',
      amount: '1200.50',
    },
    {
      account: 'Rent',
      costCenter: 'Main',
      project: 'Fair 2027',
      period: '2027-01',
      amount: '-300.00',
    },
  ],
  ...extra,
});

const hashOf = (doc: Any) =>
  contentHashOf(approvalContentOf(budgetContent(doc), 'confirm'));

const PROVENANCE: FromWhatIf = {
  copyId: 'hire-two-a1b2c3',
  sourceSha256: 'a'.repeat(64),
  copySha256: 'b'.repeat(64),
  runAt: '2027-03-04T05:06:07.000Z',
};

test('a budget without fromWhatIf signs byte-identically to master (golden)', (t) => {
  for (const [label, extra] of [
    ['field absent', {}],
    ['null', { fromWhatIf: null }],
    ['undefined', { fromWhatIf: undefined }],
    ['empty text', { fromWhatIf: '' }],
  ] as const) {
    t.deepEqual(
      budgetContent(sample(extra)),
      MASTER_CONTENT,
      `${label}: the content is master's, with no fromWhatIf key`
    );
    t.equal(
      hashOf(sample(extra)),
      MASTER_GOLDEN,
      `${label}: the hash is master's`
    );
  }
  t.end();
});

test('a promoted draft signs its fromWhatIf, and the hash depends on every key', (t) => {
  const doc = sample({ fromWhatIf: fromWhatIfJson(PROVENANCE) });
  const content = budgetContent(doc);
  t.deepEqual(
    content,
    { ...MASTER_CONTENT, fromWhatIf: PROVENANCE },
    'the content is master’s plus fromWhatIf, parsed'
  );
  t.deepEqual(
    Object.keys(content.fromWhatIf as object),
    ['copyId', 'sourceSha256', 'copySha256', 'runAt'],
    'in the fixed key order'
  );
  const signed = hashOf(doc);
  t.notEqual(signed, MASTER_GOLDEN, 'its hash differs from the same budget unpromoted');
  for (const key of Object.keys(PROVENANCE) as (keyof FromWhatIf)[]) {
    const changed = { ...PROVENANCE, [key]: `${PROVENANCE[key]}x` };
    t.notEqual(
      hashOf(sample({ fromWhatIf: fromWhatIfJson(changed) })),
      signed,
      `a different ${key} is a different hash (a request goes stale)`
    );
  }
  t.end();
});

test('fromWhatIf is stored as JSON with exactly four keys in a fixed order', (t) => {
  const scrambled = {
    runAt: PROVENANCE.runAt,
    copySha256: PROVENANCE.copySha256,
    copyId: PROVENANCE.copyId,
    sourceSha256: PROVENANCE.sourceSha256,
  };
  const json = fromWhatIfJson(scrambled);
  t.equal(
    json,
    `{"copyId":"hire-two-a1b2c3","sourceSha256":"${'a'.repeat(
      64
    )}","copySha256":"${'b'.repeat(64)}","runAt":"2027-03-04T05:06:07.000Z"}`,
    'the exact stored text, whatever order it was given in'
  );
  t.deepEqual(readFromWhatIf(json), PROVENANCE, 'read back as it was');
  t.equal(
    fromWhatIfJson(readFromWhatIf(json) as FromWhatIf),
    json,
    'and written again byte for byte'
  );
  const extra = fromWhatIfJson(PROVENANCE as Any) as string;
  t.equal(
    fromWhatIfJson({ ...PROVENANCE, more: 'x' } as Any),
    extra,
    'a key that is not one of the four is never stored'
  );
  t.end();
});

test('readFromWhatIf: unset is null; anything but the exact shape is kept as text', (t) => {
  for (const v of [null, undefined, ''])
    t.equal(readFromWhatIf(v), null, `${String(v)} is unset`);
  const cases: [string, string][] = [
    ['not JSON', 'from a what-if'],
    ['an array', '[]'],
    ['a key missing', JSON.stringify({ ...PROVENANCE, runAt: undefined })],
    ['a key too many', JSON.stringify({ ...PROVENANCE, extra: 'x' })],
    ['a number for a string', JSON.stringify({ ...PROVENANCE, runAt: 7 })],
    ['JSON null', 'null'],
  ];
  for (const [label, text] of cases)
    t.equal(readFromWhatIf(text), text, `${label}: kept as the text stored`);
  const odd = sample({ fromWhatIf: 'edited by hand' });
  t.equal(
    budgetContent(odd).fromWhatIf,
    'edited by hand',
    'a value changed outside Pacioli is signed as it is, never dropped'
  );
  t.notEqual(hashOf(odd), MASTER_GOLDEN, 'so it never signs as an unpromoted budget');
  t.end();
});
