/**
 * Issue 235 round 4 (task vn12): the owner saves how often VAT is filed
 * (POST /api/approvals/settings `taxFilingFrequency`, the VAT return page).
 *
 * - the owner only: an agent token is refused, and nothing is saved;
 * - one approver action and one TaxFilingChoice row per change; a save that
 *   changes nothing records nothing;
 * - each stretch is checked: a period length Vietnam files by, a month in
 *   range, quarters on calendar quarters, each stretch after the one before,
 *   a new length each time, and starting where a period of the one before
 *   ends (Product/UX r4 S3-2);
 * - the whole answer each time: a correction replaces it, [] clears it.
 *
 * The calendar's reading is pinned in testTaxCalendar235Vn (check 10) and
 * testTaxCalendar235Sg. Synthetic company only (rule 9).
 */
import test from 'tape';
import { savedFiling, TAX_FILING_CHOICE } from 'models/taxFilingChoices';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { approvalsPostingGate } from '../postingGate';
import { APPROVER_ACTION } from '../selfApproval';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-tax-filing-235-012345';
const AGENT = 'test-agent-token-tax-filing-235-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

type Stretch = { from: string; months: number };
async function save(stretches: Stretch[], token = TOKEN) {
  try {
    const r = (await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          taxFilingFrequency: { stretches },
          approverId: 'Owner (synthetic)',
          approverKind: 'human',
          reason: 'how the company files VAT',
        },
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
    return r.payload.success === false
      ? {
          code: r.payload.code,
          field: r.payload.details?.field,
          message: String(r.payload.message ?? r.payload.error ?? ''),
        }
      : r.payload.taxFilingFrequencyRequest;
  } catch (e) {
    const err = e as Any;
    return {
      code: err.code,
      field: err.details?.field,
      message: String(err.message),
    };
  }
}
const count = async (schema: string) =>
  ((await fyo.db.getAllRaw(schema, { fields: ['name'] })) as Any[]).length;

test('setup', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  t.end();
});

test('the owner saves: one action, one row; the same again records nothing', async (t) => {
  const [rows, actions] = [
    await count(TAX_FILING_CHOICE),
    await count(APPROVER_ACTION),
  ];
  const r = await save([
    { from: '2026-07', months: 3 },
    { from: '2027-01', months: 1 },
  ]);
  t.deepEqual(
    [r.changed, r.words.replace(/Recorded as .*$/, '')],
    [
      true,
      'Saved: VAT is filed quarterly from 2026-07, then monthly from 2027-01 (it was not saved). ',
    ],
    'saved, in words'
  );
  t.deepEqual(
    [await count(TAX_FILING_CHOICE), await count(APPROVER_ACTION)],
    [rows + 1, actions + 1],
    'one row and one approver action'
  );
  t.deepEqual(
    (await savedFiling(fyo)).stretches,
    [
      { from: '2026-07', months: 3 },
      { from: '2027-01', months: 1 },
    ],
    'read back'
  );
  const again = await save([
    { from: '2026-07', months: 3 },
    { from: '2027-01', months: 1 },
  ]);
  t.deepEqual(
    [again.changed, again.actionId, await count(TAX_FILING_CHOICE)],
    [false, null, rows + 1],
    'the same answer: nothing recorded'
  );
  t.end();
});

test('refused: what Vietnam can’t file by, and anyone but the owner', async (t) => {
  const rows = await count(TAX_FILING_CHOICE);
  const at = (i: number, f: string) => ({
    code: 'VALIDATION_ERROR',
    field: `taxFilingFrequency.stretches[${i}].${f}`,
  });
  const fieldOf = async (s: Stretch[]) => {
    const r = await save(s);
    return { code: r.code, field: r.field };
  };
  t.deepEqual(
    await fieldOf([{ from: '2026-07', months: 6 }]),
    at(0, 'months'),
    'six months: Singapore’s, not Vietnam’s'
  );
  t.deepEqual(await fieldOf([{ from: '2026-13', months: 1 }]), at(0, 'from'));
  t.deepEqual(
    await fieldOf([{ from: '2062-07', months: 1 }]),
    at(0, 'from'),
    'a typing slip'
  );
  const q = await save([{ from: '2026-08', months: 3 }]);
  t.deepEqual(
    { code: q.code, field: q.field },
    at(0, 'from'),
    'quarterly from August'
  );
  t.match(
    String(q.message),
    /starts on a quarter .*: 2026-07 or 2026-10/,
    'names the quarters either side'
  );
  t.deepEqual(
    await fieldOf([
      { from: '2026-07', months: 1 },
      { from: '2026-07', months: 3 },
    ]),
    at(1, 'from'),
    'not after the one before'
  );
  t.deepEqual(
    await fieldOf([
      { from: '2026-07', months: 1 },
      { from: '2026-10', months: 1 },
    ]),
    at(1, 'months'),
    'the same length twice'
  );
  t.deepEqual(
    await fieldOf([
      { from: '2026-07', months: 3 },
      { from: '2026-08', months: 1 },
    ]),
    at(1, 'from'),
    'inside a quarter of the stretch before'
  );
  t.equal(
    (await save([{ from: '2026-07', months: 1 }], AGENT)).code,
    'FORBIDDEN',
    'an agent token'
  );
  t.equal(await count(TAX_FILING_CHOICE), rows, 'nothing was saved');
  t.end();
});

test('a correction replaces the answer; [] clears it', async (t) => {
  const r = await save([{ from: '2026-10', months: 1 }]);
  t.ok(r.changed, r.words);
  t.deepEqual((await savedFiling(fyo)).stretches, [
    { from: '2026-10', months: 1 },
  ]);
  const cleared = await save([]);
  t.match(
    cleared.words,
    /VAT is filed not saved \(it was monthly from 2026-10\)/
  );
  t.deepEqual((await savedFiling(fyo)).stretches, [], 'cleared');
  t.end();
});

test('teardown', async () => {
  await closeTestFyo(fyo, __filename);
});
