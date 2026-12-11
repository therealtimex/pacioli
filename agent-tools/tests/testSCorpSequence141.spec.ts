/**
 * #101 (tools r159): core2 r141's sequence on Form 1120-S. A payment in an
 * entry that also declares pays the party's oldest open declarations, as
 * any payment does, so line 16d, box 16 code D and the "declared, not
 * paid" list follow the payments. Synthetic only (rule 9).
 *
 * A 60 / B 40 all 2025, the AAA stated 0:
 * - 03-01 B 500 declared; 03-05 A 700 declared;
 * - 06-01 B declares 1,000 and pays 1,500 (03-01's 500 and its own 1,000);
 * - 07-01 B declares 1,000 and pays A 700 (03-05's).
 * Open at the year's end: only 07-01's 1,000 (B). 16d 2,200: A 700, B 1,500.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { ensureSCorpAccounts } from 'models/sCorp/accounts';
import { parseCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-scorp-seq141-0123456789abcdef';
const A = 'Shareholder A (synthetic)';
const B = 'Shareholder B (synthetic)';
const DIST = 'Shareholder Distributions';
const PAYABLE = 'Distributions Payable';
let fyo: Fyo;

/** A submitted journal entry: [account, debit, credit, party?]. */
async function post(date: string, rows: [string, number, number, string?][]) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    userRemark: `synthetic ${date}`,
  });
  for (const [account, debit, credit, party] of rows)
    await je.append('accounts', {
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
      ...(party ? { party } : {}),
    } as Any);
  await je.sync();
  await je.submit();
}

const settings = async (body: Any) =>
  (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'r141 sequence (synthetic)',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };

const opened: Fyo[] = [];
const SUPPLIER = 'Supplier (synthetic)';

/**
 * A fresh S corporation (A 60 / B 40, the AAA at 0, 20,000 of sales); it
 * becomes the one the helpers post to.
 */
async function company(t: test.Test, name: string) {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  fyo = getTestFyo();
  opened.push(fyo);
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: name,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType: 's-corp',
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const p of [A, B, SUPPLIER])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, { name: p, role: 'Both' })
      .sync();
  await ensureSCorpAccounts(fyo);
  await fyo.doc
    .getNewDoc('Account', {
      name: PAYABLE,
      parentAccount: 'Current Liabilities',
      rootType: 'Liability',
      isGroup: false,
    })
    .sync();
  for (const [party, shares] of [
    [A, 60],
    [B, 40],
  ] as [string, number][])
    t.equal(
      (
        await settings({
          shareholding: { kind: 'issued', date: '2025-01-01', party, shares },
        })
      ).status,
      200,
      `${shares} shares to ${party}`
    );
  t.equal(
    (await settings({ sCorpOpeningAAA: { fiscalYear: '2025', amount: '0' } }))
      .status,
    200,
    'the AAA opens at 0'
  );
  await post('2025-01-02', [
    ['Cash', 20000, 0],
    ['Sales', 0, 20000],
  ]);
}

const summary = async () =>
  (await invokeAgentTool(fyo, 'get_form_1120s_summary', { taxYear: '2025' }))
    .result as Any;
const openOf = (r: Any) =>
  r.forThePreparer.find(
    (x: Any) => x.item === 'distributions-declared-not-paid'
  );

test('setup: an S corporation, A 60 / B 40, the AAA at 0, 20,000 of sales', async (t) => {
  await company(t, 'S Corp Sequence Inc (synthetic)');
  t.end();
});

test('core2 r141 (tools r159): a payment in a declaring entry pays the oldest open declaration: 16d 2,200, A 700 / B 1,500, only 07-01’s 1,000 open', async (t) => {
  await post('2025-03-01', [
    [DIST, 500, 0],
    [PAYABLE, 0, 500, B],
  ]);
  await post('2025-03-05', [
    [DIST, 700, 0],
    [PAYABLE, 0, 700, A],
  ]);
  await post('2025-06-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
    [PAYABLE, 1500, 0, B],
    ['Cash', 0, 1500],
  ]);
  await post('2025-07-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
    [PAYABLE, 700, 0, A],
    ['Cash', 0, 700],
  ]);
  const r = (
    await invokeAgentTool(fyo, 'get_form_1120s_summary', { taxYear: '2025' })
  ).result as Any;
  const item = (id: string) => r.forThePreparer.find((x: Any) => x.item === id);
  const open = item('distributions-declared-not-paid');
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
      open?.amount,
    ],
    [
      '2200.00',
      [
        [A, '700.00'],
        [B, '1500.00'],
      ],
      '1000.00',
    ],
    '16d is what was paid; each K-1 D its own; 1,000 open'
  );
  t.ok(
    /: Shareholder B \(synthetic\) 1,?000\.00 declared 2025-07-01\. Not/.test(
      String(open?.note)
    ),
    `only B’s 07-01 declaration is open: ${String(open?.note).slice(0, 220)}`
  );
  t.notOk(
    /declared 2025-0(3-01|3-05|6-01)/.test(String(open?.note)),
    'none of the paid declarations is listed'
  );
  t.end();
});

test('Product/UX words-r159 case 1: a supplier on the declaring entry’s credit side is neither named nor ambiguous: B is named', async (t) => {
  await company(t, 'S Corp Supplier Inc (synthetic)');
  await post('2025-07-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
    ['Salary', 200, 0],
    ['Creditors', 0, 200, SUPPLIER],
  ]);
  const r = await summary();
  const open = openOf(r);
  t.deepEqual(
    [open?.amount, r.scheduleK.find((l: Any) => l.line === '16d').amount],
    ['1000.00', '0.00'],
    '1,000 open, nothing paid'
  );
  t.ok(
    /: Shareholder B \(synthetic\) 1,?000\.00 declared 2025-07-01\. Not/.test(
      String(open?.note)
    ),
    `B named, the supplier not: ${String(open?.note).slice(0, 200)}`
  );
  t.end();
});

test('Product/UX words-r159 case 2, as their r159 S2-1 settles it: B declares 1,000 while A pays 300 back in one entry: B’s payable line names B; 16d and box 16 D as the payments say', async (t) => {
  await company(t, 'S Corp Payback Inc (synthetic)');
  await post('2025-03-01', [
    [DIST, 700, 0, A],
    ['Cash', 0, 700],
  ]);
  await post('2025-07-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
    ['Cash', 300, 0],
    [DIST, 0, 300, A],
  ]);
  const r = await summary();
  const open = openOf(r);
  t.deepEqual(
    [
      open?.amount,
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
    ],
    [
      '1000.00',
      '400.00',
      [
        [A, '400.00'],
        [B, '0.00'],
      ],
    ],
    'the 1,000 still listed; 16d 700 less A’s 300 back; box 16 D unmoved by the open 1,000'
  );
  t.ok(
    /: Shareholder B \(synthetic\) 1,?000\.00 declared 2025-07-01\. Not/.test(
      String(open?.note)
    ),
    `A’s paid-back row (an equity credit) doesn’t make it ambiguous: ${String(
      open?.note
    ).slice(0, 220)}`
  );
  t.end();
});

test('Product/UX words-r159 S3: an unnamed declaration whose other credits name two shareholders gives the entry and why', async (t) => {
  await company(t, 'S Corp Two Names Inc (synthetic)');
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Due to Shareholders',
      parentAccount: 'Current Liabilities',
      rootType: 'Liability',
      isGroup: false,
    })
    .sync();
  await post('2025-07-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000],
    ['Cash', 500, 0],
    ['Due to Shareholders', 0, 300, A],
    ['Due to Shareholders', 0, 200, B],
  ]);
  const open = openOf(await summary());
  t.equal(open?.amount, '1000.00', 'the 1,000 open');
  t.ok(
    /: 1,?000\.00 declared 2025-07-01 \([A-Z]+-\d+\): the entry names more than one shareholder, so the preparer assigns it\. Not/.test(
      String(open?.note)
    ),
    `where and why: ${String(open?.note).slice(0, 260)}`
  );
  t.end();
});

test('Product/UX r159 S2-1: B declares 500, then 1,000 while A pays 300 back; B’s later 1,000 pays oldest first: both B’s, box 16 D counts it for B, B’s 500 of 07-01 open', async (t) => {
  await company(t, 'S Corp Payback Paid Inc (synthetic)');
  await post('2025-03-01', [
    [DIST, 700, 0, A],
    ['Cash', 0, 700],
  ]);
  await post('2025-06-01', [
    [DIST, 500, 0],
    [PAYABLE, 0, 500, B],
  ]);
  await post('2025-07-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
    ['Cash', 300, 0],
    [DIST, 0, 300, A],
  ]);
  await post('2025-08-01', [
    [PAYABLE, 1000, 0, B],
    ['Cash', 0, 1000],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
      openOf(r)?.amount ?? null,
      r.forThePreparer.find((x: Any) => x.item === 'distributions-not-named')
        ?.amount ?? null,
    ],
    [
      '1400.00',
      [
        [A, '400.00'],
        [B, '1000.00'],
      ],
      '500.00',
      null,
    ],
    '16d 700 − 300 + 1,000; B’s D 1,000 (the payable line names B); 500 open; nothing unnamed'
  );
  t.ok(
    /: Shareholder B \(synthetic\) 500\.00 declared 2025-07-01\. Not/.test(
      String(openOf(r)?.note)
    ),
    `the open 500 is B’s 07-01 one: ${String(openOf(r)?.note).slice(0, 220)}`
  );
  t.end();
});

test('Product/UX r159 S2-1 rule 2 (core2 r145): a payment that names B settles an unnamed declaration: it counts for B', async (t) => {
  await company(t, 'S Corp Named Payment Inc (synthetic)');
  await post('2025-07-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000],
  ]);
  await post('2025-08-01', [
    [PAYABLE, 1000, 0, B],
    ['Cash', 0, 1000],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
      openOf(r)?.amount ?? null,
      r.forThePreparer.find((x: Any) => x.item === 'distributions-not-named')
        ?.amount ?? null,
    ],
    [
      '1000.00',
      [
        [A, '0.00'],
        [B, '1000.00'],
      ],
      null,
      null,
    ],
    'the payment names B, so B’s box 16 D 1,000; nothing open or unnamed'
  );
  t.end();
});

const payableBalance = async () => {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account: PAYABLE, reverted: false },
  })) as { debit: unknown; credit: unknown }[];
  return rows
    .reduce((n, r) => n + Number(r.credit ?? 0) - Number(r.debit ?? 0), 0)
    .toFixed(2);
};

test('Product/UX r159 S2-2 (core2 r145): a supplier credit in the declaring entry doesn’t split it: B’s later 1,000 is all B’s, nothing open', async (t) => {
  await company(t, 'S Corp Supplier Paid Inc (synthetic)');
  await post('2025-07-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
    ['Salary', 200, 0],
    ['Creditors', 0, 200, SUPPLIER],
  ]);
  await post('2025-08-01', [
    [PAYABLE, 1000, 0, B],
    ['Cash', 0, 1000],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
      openOf(r)?.amount ?? null,
      r.forThePreparer.find((x: Any) => x.item === 'distributions-not-named')
        ?.amount ?? null,
    ],
    [
      '1000.00',
      [
        [A, '0.00'],
        [B, '1000.00'],
      ],
      null,
      null,
    ],
    '16d and B’s box 16 D 1,000 (not 833.33); no 166.67 anywhere'
  );
  t.end();
});

test('Product/UX r159 mixed (core2 r145): sequence, supplier, payback and unnamed in one year: the open list adds up to Distributions Payable', async (t) => {
  await company(t, 'S Corp Mixed Inc (synthetic)');
  await post('2025-03-05', [
    [DIST, 700, 0],
    [PAYABLE, 0, 700, A],
  ]);
  await post('2025-07-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
    [PAYABLE, 700, 0, A],
    ['Cash', 0, 700],
  ]);
  await post('2025-08-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
    ['Salary', 200, 0],
    ['Creditors', 0, 200, SUPPLIER],
  ]);
  await post('2025-09-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
    ['Cash', 300, 0],
    [DIST, 0, 300, A],
  ]);
  await post('2025-10-01', [
    [DIST, 500, 0],
    [PAYABLE, 0, 500],
  ]);
  await post('2025-12-20', [
    [PAYABLE, 1000, 0, B],
    ['Cash', 0, 1000],
  ]);
  const r = await summary();
  const open = openOf(r);
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
      open?.amount,
      await payableBalance(),
    ],
    [
      '1400.00',
      [
        [A, '400.00'],
        [B, '1000.00'],
      ],
      '2500.00',
      '2500.00',
    ],
    '16d: A 700 − 300, B 1,000; open B 2,000 + the unnamed 500 = the payable’s 2,500'
  );
  t.ok(
    /: Shareholder B \(synthetic\) 1,000\.00 declared 2025-08-01; Shareholder B \(synthetic\) 1,000\.00 declared 2025-09-01; 500\.00 declared 2025-10-01 \([A-Z]+-\d+\): the entry names no shareholder, so the preparer assigns it\. Not/.test(
      String(open?.note)
    ),
    `B’s 07-01 paid oldest first; 08-01 and 09-01 open, then the unnamed one: ${String(
      open?.note
    ).slice(0, 400)}`
  );
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
