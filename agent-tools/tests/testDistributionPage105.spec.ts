/**
 * Pacioli (#105 piece 105-7, task f105; Product/UX PRODUCTUX-2 data note):
 * the fields the Foundation page composes its own words from, added to
 * get_form_990pf_distribution without changing any other field:
 * - `expiring` {year, amount}: the carryover that ages out this year, the
 *   same amount as Part XII line 8, when the expiring warning is given;
 * - `otherAssetAccounts`, `debtAccounts`: the accounts that make line 1c
 *   or line 2 the preparer's;
 * - `stated`: the preparer's figures the owner recorded (amount, excess
 *   years, source, recordedBy), and `openingRecordable` (a foundation's
 *   first year in Pacioli only).
 * The Form 990-PF summary doesn't carry them. Synthetic data only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { handleApprovalsRequest } from '../approverHttp';
import { distributionOf } from '../tools/us990pfDistribution';
import { form990pfSummaryOf } from '../tools/us990pfSummary';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-distribution-page-0123456789';
const opened: Fyo[] = [];

async function company(from = '2026'): Promise<Fyo> {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Distribution Page Sample (synthetic)',
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType: 'private-foundation',
    fiscalYearStart: `${from}-01-01`,
    fiscalYearEnd: `${from}-12-31`,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function post(fyo: Fyo, date: string, rows: [string, number, number][]) {
  const m = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) m.set(String(r.accountNumber), String(r.name));
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
  });
  for (const [n, debit, credit] of rows)
    await je.append('accounts', {
      account: m.get(n),
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    } as Any);
  await je.sync();
  await je.submit();
}

const settings = async (fyo: Fyo, body: Record<string, unknown>) => {
  const r = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'synthetic',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
};

test('the page fields: expiring, the accounts, the stated figures; the summary unchanged', async (t) => {
  const fyo = await company();
  await post(fyo, '2026-01-05', [
    ['1410', 400000, 0],
    ['1010', 0, 400000],
  ]);
  const ctx = { fyo, store: undefined } as Any;
  const before = await distributionOf(ctx, '2026', { today: '2026-07-10' });
  t.deepEqual(
    [
      before.stated,
      before.expiring,
      before.otherAssetAccounts,
      before.debtAccounts,
    ],
    [
      {
        openingRecordable: true,
        opening: null,
        otherAssets: null,
        acquisitionDebt: null,
      },
      null,
      [],
      [],
    ],
    'nothing recorded yet: an opening can be recorded (the first year)'
  );

  for (const asOf of [
    '2026-01-31',
    '2026-02-28',
    '2026-03-31',
    '2026-04-30',
    '2026-05-31',
    '2026-06-30',
  ])
    await settings(fyo, {
      investmentValuation: {
        account: '1410',
        asOf,
        fairValue: '400000',
        source: `Custodian statement ${asOf} (synthetic)`,
      },
    });
  await settings(fyo, {
    form990pfFigure: {
      fiscalYear: '2026',
      kind: 'opening',
      amount: '0',
      excess: [{ fromYear: '2021', amount: '50000' }],
      source: "Preparer's worksheet (synthetic)",
    },
  });
  await settings(fyo, {
    form990pfFigure: {
      fiscalYear: '2026',
      kind: 'otherAssets',
      amount: '0',
      source: "Preparer's worksheet (synthetic)",
    },
  });
  const d = await distributionOf(ctx, '2026', { today: '2026-07-10' });
  t.deepEqual(
    d.stated,
    {
      openingRecordable: true,
      opening: {
        amount: '0.00',
        excess: [{ year: '2021', amount: '50000.00' }],
        source: "Preparer's worksheet (synthetic)",
        recordedBy: 'Owner (synthetic)',
      },
      otherAssets: {
        amount: '0.00',
        excess: [],
        source: "Preparer's worksheet (synthetic)",
        recordedBy: 'Owner (synthetic)',
      },
      acquisitionDebt: null,
    },
    'the stated figures, as recorded'
  );
  t.ok(
    d.warnings.some((w) => w.kind === 'expiring'),
    `the expiring warning is given (${JSON.stringify(d.warnings)})`
  );
  t.deepEqual(
    d.expiring,
    { year: '2021', amount: d.partXII.line8 },
    "expiring: 2021, Part XII line 8's amount"
  );
  t.ok(Number(d.partXII.line8) > 0, 'line 8 above 0');

  const summary = (await form990pfSummaryOf(ctx, '2026', {
    today: '2026-07-10',
  })) as Any;
  const keys = JSON.stringify(summary);
  t.ok(
    !/"(stated|expiring|otherAssetAccounts|debtAccounts)":/.test(keys),
    "the summary doesn't carry the page's fields"
  );
  t.end();
});

test("a second year in Pacioli: the opening comes from the books, so it can't be recorded", async (t) => {
  const fyo = await company('2025');
  const d = await distributionOf({ fyo, store: undefined } as Any, '2026', {
    today: '2026-07-10',
  });
  t.deepEqual(
    [d.previousYear?.year, d.stated.openingRecordable, d.stated.opening],
    ['2025', false, null],
    '2025 in the books: openingRecordable false'
  );
  t.end();
});

test('cleanup', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
