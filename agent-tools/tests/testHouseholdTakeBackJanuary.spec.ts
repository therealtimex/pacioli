/**
 * Pacioli (task vn12, Refs #112 #189; Product/UX ask 1b S3-4): Settings in
 * January 2027, when most owners read the notice. A made-up household moved
 * to PIT on income from 01/01/2027; by then that status is in force, and it
 * can still be taken back. Every read and write goes through the settings
 * route, on the company's own day.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { setHouseholdTaxStatus } from 'agent-tools/household';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

pinClock('2027-01-05T10:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-household-january-0123456789';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

let fyo: Fyo;

const settings = (body?: Record<string, unknown>) =>
  handleApprovalsRequest(
    {
      method: body ? 'POST' : 'GET',
      action: 'settings',
      query: {},
      body: body && {
        ...body,
        approverId: 'Chủ Hộ Thử',
        approverKind: 'human',
        reason: 'đổi lại (thử)',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const shown = async () => {
  const x = (await settings()).payload.settings.householdTaxStatus;
  return [
    x.asOf,
    x.status,
    x.effectiveFrom,
    x.correctable?.status,
    x.correctable?.effectiveFrom,
    x.correctable?.until,
  ];
};

test('January 2027: the status in force can be taken back in Settings (issue 189)', async (t) => {
  fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Hộ Tháng Giêng',
    bankName: 'NH Thử',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'household',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const [today, status, effectiveFrom] of [
    ['2026-01-05', 'revenuePercent', '2026-01-01'],
    ['2026-12-16', 'taxableIncome', '2027-01-01'],
  ])
    await setHouseholdTaxStatus(fyo, {
      status,
      effectiveFrom,
      approverId: 'Chủ Hộ Thử',
      approverKind: 'human',
      reason: 'chủ hộ chọn (thử)',
      today,
    });
  t.deepEqual(
    await shown(),
    [
      '2027-01-05',
      'taxableIncome',
      '2027-01-01',
      'taxableIncome',
      '2027-01-01',
      '2027-04-30',
    ],
    'in force, and offered: the status, its day and the last day'
  );
  const back = {
    status: 'revenuePercent',
    effectiveFrom: '2027-01-01',
  };
  const plain = await settings({ householdTaxStatus: back });
  t.equal(
    plain.payload.details?.reason,
    'INCOME_METHOD_LOCKED',
    'without the tick: the lock'
  );
  const ticked = await settings({
    householdTaxStatus: { ...back, correction: true },
  });
  t.equal(ticked.status, 200, 'with it: taken back');
  t.deepEqual(
    (await shown()).slice(0, 3),
    ['2027-01-05', 'revenuePercent', '2027-01-01'],
    'and in force at once'
  );
  await fyo.close();
  t.end();
});
