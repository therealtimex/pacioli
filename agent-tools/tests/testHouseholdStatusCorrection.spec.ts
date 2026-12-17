/**
 * Pacioli (task hh6, hh4 follow-up 11, the lead's decision, Refs #136):
 * correcting a household's tax status row entered by mistake.
 *
 * - The owner only, on the settings route (`householdTaxStatus` with
 *   `correction: true`), owner check as is.
 * - Only the latest row, with the same effective date, and only on the
 *   calendar day it was recorded in the company's zone (the lead's Q-1 A).
 * - Its own approver action (`correct_household_tax_status`) with a
 *   reason; the old row is kept (append-only), the new one names it
 *   (`corrects`), and the newest row on a day is in force.
 * - Never a way out of a real 2-year lock: a corrected row doesn't lock,
 *   any other run of the income method still does.
 *
 * Synthetic companies, all names made up (shared rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import {
  HOUSEHOLD_TAX_STATUS,
  householdTaxStatusHistory,
  householdTaxStatusOn,
} from 'agent-tools/household';
import { OWNER_ONLY_ACTIONS } from 'agent-tools/registry';
import { listApproverActions } from 'agent-tools/selfApproval';
import { DatabaseManager } from 'backend/database/manager';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

// The company's day is 14/12/2026 in Ho Chi Minh (07:00 ahead of UTC).
pinClock('2026-12-14T10:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-household-correction-0123456789';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
const opened: Fyo[] = [];

async function company(name: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: name,
    bankName: 'NH Thử',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'household',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const approve = (fyo: Fyo, body: Record<string, unknown>, reason: string) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Chủ Hộ Thử',
        approverKind: 'human',
        reason,
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const status = (fyo: Fyo, s: string, effectiveFrom: string) =>
  approve(fyo, { householdTaxStatus: { status: s, effectiveFrom } }, 'chọn');
const correct = (fyo: Fyo, s: string, effectiveFrom: string) =>
  approve(
    fyo,
    { householdTaxStatus: { status: s, effectiveFrom, correction: true } },
    'nhập nhầm phương pháp (thử)'
  );
const settings = (fyo: Fyo) =>
  handleApprovalsRequest(
    {
      method: 'GET',
      action: 'settings',
      query: {},
      body: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

/** This company's knex (as testDiscardDraft): `created` is the database's. */
async function knexOf(fyo: Fyo): Promise<Any> {
  const proto = DatabaseManager.prototype;
  const call = proto.call;
  let manager: Any;
  proto.call = function (this: Any, ...args: Any[]) {
    manager = this;
    return (call as Any).apply(this, args);
  };
  try {
    await fyo.db.exists(HOUSEHOLD_TAX_STATUS, 'none');
  } finally {
    proto.call = call;
  }
  return manager.db.knex;
}

/** Test-only: a row as if recorded at another instant. */
async function recordedAt(fyo: Fyo, seq: number, iso: string) {
  const knex = await knexOf(fyo);
  await knex(HOUSEHOLD_TAX_STATUS)
    // Autoincrement names are zero-padded ("000000002").
    .where('name', String(seq).padStart(9, '0'))
    .update({ created: new Date(iso).toISOString() });
}

test('a mistake corrected the same day: the lock it made goes, the old row stays', async (t) => {
  const H = await company('Hộ Sửa Nhầm');
  t.equal((await status(H, 'taxableIncome', '2026-01-01')).status, 200);
  const plain = await status(H, 'revenuePercent', '2026-01-01');
  t.equal(
    plain.payload.details?.reason,
    'INCOME_METHOD_LOCKED',
    'without correction: the mistaken row locks, as before'
  );
  const s0 = (await settings(H)).payload.settings.householdTaxStatus;
  t.deepEqual(
    s0.correctable,
    {
      seq: 1,
      status: 'taxableIncome',
      effectiveFrom: '2026-01-01',
      until: null,
      to: ['notSubject', 'revenuePercent'],
    },
    'settings: the row the owner may correct today'
  );
  const fixed = await correct(H, 'revenuePercent', '2026-01-01');
  t.equal(fixed.status, 200, `corrected (${fixed.payload.error ?? 'ok'})`);
  const history = await householdTaxStatusHistory(H);
  t.deepEqual(
    history.map((h) => [h.seq, h.status, h.effectiveFrom, h.corrects]),
    [
      [1, 'taxableIncome', '2026-01-01', null],
      [2, 'revenuePercent', '2026-01-01', 1],
    ],
    'append-only: the old row kept, the new one names it'
  );
  t.equal(
    (await householdTaxStatusOn(H, '2026-06-30')).inForce?.status,
    'revenuePercent',
    'the newest row on the day is in force'
  );
  const acts = await listApproverActions(H);
  const act = acts.find((a) => a.action === 'correct_household_tax_status');
  t.deepEqual(
    [act?.reason, (act?.detail as Any)?.corrects, (act?.detail as Any)?.status],
    [
      'nhập nhầm phương pháp (thử)',
      { seq: 1, status: 'taxableIncome', effectiveFrom: '2026-01-01' },
      'revenuePercent',
    ],
    'its own approver action, with the reason and the row it corrects'
  );
  t.equal(
    (await status(H, 'revenuePercent', '2026-07-01')).status,
    200,
    'the corrected row no longer locks a later change'
  );
  t.ok(
    OWNER_ONLY_ACTIONS.correct_household_tax_status,
    "the owner's action, not an agent's"
  );
  t.end();
});

test('refused: not the latest row, the same status, another day', async (t) => {
  const H = await company('Hộ Sửa Muộn');
  t.equal((await status(H, 'taxableIncome', '2026-01-01')).status, 200);
  t.equal((await status(H, 'notSubject', '2026-06-01')).status, 200);
  const old = await correct(H, 'revenuePercent', '2026-01-01');
  t.deepEqual(
    [old.status >= 400, old.payload.details?.reason],
    [true, 'CORRECTION_NOT_LATEST'],
    'an earlier row, with a later one after it: refused'
  );
  t.ok(
    /01\/06\/2026/.test(old.payload.details?.words?.vi ?? ''),
    `the latest row's day, in words: ${old.payload.details?.words?.en}`
  );
  const same = await correct(H, 'notSubject', '2026-06-01');
  t.equal(
    same.payload.details?.reason,
    'CORRECTION_SAME_STATUS',
    'the same status: nothing to correct'
  );
  // Recorded yesterday in the company's zone (23:30 on 13/12 in HCMC).
  await recordedAt(H, 2, '2026-12-13T23:30:00+07:00');
  const late = await correct(H, 'taxableIncome', '2026-06-01');
  t.deepEqual(
    [late.payload.details?.reason, late.payload.details?.words?.vi],
    [
      'CORRECTION_TOO_LATE',
      'Dòng từ ngày 01/06/2026 được ghi ngày 13/12/2026; chỉ sửa được trong chính ngày đã nhập. Hãy ghi một lần đổi phương pháp theo quy định thông thường. Chưa thay đổi gì.',
    ],
    'recorded on 13/12 (the company’s day): too late on 14/12'
  );
  t.equal(
    (await settings(H)).payload.settings.householdTaxStatus.correctable,
    null,
    'settings: nothing to correct today'
  );
  // 00:30 on 14/12 in HCMC is still 13/12 in UTC: the company's day counts.
  await recordedAt(H, 2, '2026-12-14T00:30:00+07:00');
  t.equal(
    (await correct(H, 'taxableIncome', '2026-06-01')).status,
    200,
    "recorded at 00:30 on the company's day (13/12 in UTC): allowed"
  );
  t.equal(
    (await householdTaxStatusHistory(H)).length,
    3,
    'nothing written by the refusals'
  );
  const none = await company('Hộ Chưa Có');
  t.equal(
    (await correct(none, 'notSubject', '2026-01-01')).payload.details?.reason,
    'CORRECTION_NOT_LATEST',
    'no row at all: nothing to correct'
  );
  t.end();
});

test('never a way out of a real lock', async (t) => {
  const H = await company('Hộ Khóa Thật');
  // A real choice: the income method from 2026, recorded in January.
  t.equal((await status(H, 'taxableIncome', '2026-01-01')).status, 200);
  await recordedAt(H, 1, '2026-01-05T09:00:00+07:00');
  t.equal(
    (await correct(H, 'revenuePercent', '2026-01-01')).payload.details?.reason,
    'CORRECTION_TOO_LATE',
    'the January choice, in December: no correction'
  );
  // Today: a row from 2027, then a "correction" of it to PIT on revenue.
  t.equal((await status(H, 'taxableIncome', '2027-01-01')).status, 200);
  const hop = await correct(H, 'revenuePercent', '2027-01-01');
  t.deepEqual(
    [hop.payload.details?.reason, hop.payload.details?.freeFrom],
    ['INCOME_METHOD_LOCKED', '2028-01-01'],
    "today's row corrected, but the 2026 run still locks until 2028"
  );
  t.equal((await householdTaxStatusHistory(H)).length, 2, 'nothing written');
  t.end();
});

test('a second status on a recorded day: refused on the normal path (task hh7)', async (t) => {
  const H = await company('Hộ Cùng Ngày');
  // A real choice: the income method from 2026, recorded in January.
  t.equal((await status(H, 'taxableIncome', '2026-01-01')).status, 200);
  await recordedAt(H, 1, '2026-01-05T09:00:00+07:00');
  const second = await status(H, 'notSubject', '2026-01-01');
  t.deepEqual(
    [second.status, second.payload.details?.reason],
    [422, 'STATUS_DATE_TAKEN'],
    'not subject on the same day, not a correction: refused'
  );
  t.deepEqual(
    [second.payload.details?.existing, second.payload.details?.correctable],
    [{ seq: 1, status: 'taxableIncome', effectiveFrom: '2026-01-01' }, false],
    'the row already on that day, and no correction possible today'
  );
  t.equal(
    second.payload.details?.words?.vi,
    'Đã có dòng từ ngày 01/01/2026: Thuế GTGT theo tỷ lệ % trên doanh thu, thuế TNCN trên thu nhập tính thuế. Tình trạng đã ghi được giữ nguyên, nên không thêm dòng thứ hai cho cùng ngày. Muốn đổi tình trạng, hãy ghi tình trạng mới từ một ngày sau đó; khi đó áp dụng các quy định thông thường. Chưa thay đổi gì.',
    'the way out in words: a later day'
  );
  const hop = await status(H, 'revenuePercent', '2026-07-01');
  t.deepEqual(
    [hop.status, hop.payload.details?.reason, hop.payload.details?.freeFrom],
    [422, 'INCOME_METHOD_LOCKED', '2028-01-01'],
    'the lock holds: PIT on revenue from July is refused'
  );
  t.equal(
    (await status(H, 'taxableIncome', '2026-01-01')).payload.changed,
    false,
    'the same status again: nothing to add, as before'
  );
  t.equal(
    (await status(H, 'notSubject', '2026-03-01')).status,
    200,
    'a later day: recorded, the lock still judges PIT on revenue'
  );
  t.equal(
    (await status(H, 'revenuePercent', '2026-07-01')).payload.details?.reason,
    'INCOME_METHOD_LOCKED',
    'not subject in between does not end the lock'
  );
  t.equal((await householdTaxStatusHistory(H)).length, 2, 'one row added');

  // Recorded today: the refusal names the correction.
  const T = await company('Hộ Cùng Ngày Hôm Nay');
  t.equal((await status(T, 'taxableIncome', '2026-01-01')).status, 200);
  const today = await status(T, 'notSubject', '2026-01-01');
  t.deepEqual(
    [
      today.payload.details?.reason,
      today.payload.details?.correctable,
      today.payload.details?.words?.en,
    ],
    [
      'STATUS_DATE_TAKEN',
      true,
      'An entry from 01/01/2026 is already recorded today: VAT as a % of revenue, PIT on taxable income. A second one for the same day isn’t added. If that entry was a mistake, correct it today; otherwise record the new status from a later day. Nothing was changed.',
    ],
    'recorded today: the correction is the way out'
  );
  t.equal(
    (await correct(T, 'notSubject', '2026-01-01')).status,
    200,
    'the correction itself still goes through'
  );
  t.end();
});

test('a pair stored before hh7: the lock still reads the income method', async (t) => {
  const H = await company('Hộ Cặp Cũ');
  // Rows as an earlier build could leave them: one day, two statuses, no
  // correction between them.
  for (const s of ['taxableIncome', 'notSubject'])
    await H.doc
      .getNewDoc(HOUSEHOLD_TAX_STATUS, {
        status: s,
        effectiveFrom: '2026-01-01',
        approverId: 'Chủ Hộ Thử',
        reason: 'bản cũ',
      })
      .sync();
  t.equal(
    (await householdTaxStatusOn(H, '2026-06-30')).inForce?.status,
    'notSubject',
    'the newest row on the day is still the one in force'
  );
  const hop = await status(H, 'revenuePercent', '2026-07-01');
  t.deepEqual(
    [hop.payload.details?.reason, hop.payload.details?.since],
    ['INCOME_METHOD_LOCKED', '2026-01-01'],
    'the income-method row counts as a run from its day'
  );
  t.equal(
    (await status(H, 'revenuePercent', '2028-01-01')).status,
    200,
    'free from 1 January of the third year'
  );

  // The reverse order (the lead's OK): not subject, then the income method.
  const R = await company('Hộ Cặp Cũ Ngược');
  for (const s of ['notSubject', 'taxableIncome'])
    await R.doc
      .getNewDoc(HOUSEHOLD_TAX_STATUS, {
        status: s,
        effectiveFrom: '2026-01-01',
        approverId: 'Chủ Hộ Thử',
        reason: 'bản cũ',
      })
      .sync();
  const rev = await status(R, 'revenuePercent', '2026-07-01');
  t.deepEqual(
    [rev.payload.details?.reason, rev.payload.details?.since],
    ['INCOME_METHOD_LOCKED', '2026-01-01'],
    'reversed: the income method from its day locks too'
  );
  t.equal(
    (await status(R, 'revenuePercent', '2028-01-01')).status,
    200,
    'reversed: free from 1 January of the third year'
  );
  t.end();
});

test('cleanup', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
