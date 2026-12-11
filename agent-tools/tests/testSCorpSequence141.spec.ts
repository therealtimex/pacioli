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
import { aaaFor, returnYearOf } from '../tools/usForm1120S';
import {
  ORGANIZATION_TYPE_CHANGE,
  organizationTypeHistory,
} from 'models/organizationType';
import { form1120SYear, FORM_1120S_YEARS } from 'regional/forms/usForm1120S';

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
  return je.name as string;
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
async function company(
  t: test.Test,
  name: string,
  opts: { july?: boolean } = {}
) {
  // tools r171 (verifier-2 r168 S4-1): a fiscal year from July 1.
  const start = opts.july ? '2025-07-01' : '2025-01-01';
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  fyo = getTestFyo();
  opened.push(fyo);
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: name,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType: 's-corp',
    fiscalYearStart: start,
    fiscalYearEnd: opts.july ? '2026-06-30' : '2025-12-31',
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
          shareholding: { kind: 'issued', date: start, party, shares },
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
  await post(opts.july ? '2025-07-02' : '2025-01-02', [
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
  t.equal(
    overOf(r),
    undefined,
    'not flagged: it settled an unnamed declaration (Product/UX r161 finding 2)'
  );
  t.equal(nobodyOf(r), undefined, 'nor beyond every declaration');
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

async function own(name: string, parentAccount: string) {
  const parent = await fyo.doc.getDoc('Account', parentAccount);
  await fyo.doc
    .getNewDoc('Account', {
      name,
      parentAccount,
      rootType: parent.rootType as string,
      isGroup: false,
    })
    .sync();
}
const overOf = (r: Any) =>
  r.forThePreparer.find(
    (x: Any) => x.item === 'distributions-paid-over-declared'
  );
const AFTER =
  "It counts as Shareholder A (synthetic)'s distribution here. If a payment was meant for another shareholder, its row's name is corrected and this changes.";

test('tools r161 (Product/UX r142 S4; verifier-2 r158 S4-1): the M-1 tie note says more or less, grouped, never a signed amount', async (t) => {
  await company(t, 'S Corp Tie Words Inc (synthetic)');
  await own('Quixotic Outlays', 'Indirect Expenses');
  await post('2025-05-01', [
    ['Quixotic Outlays', 18000, 0],
    ['Cash', 0, 18000],
  ]);
  const less = (await summary()).scheduleM1.tie;
  await own('Quixotic Receipts', 'Indirect Income');
  await post('2025-06-01', [
    ['Cash', 30000, 0],
    ['Quixotic Receipts', 0, 30000],
  ]);
  const more = (await summary()).scheduleM1.tie;
  t.deepEqual(
    [less.difference, less.note, more.difference, more.note],
    [
      '-18000.00',
      'Line 8 is 18,000.00 less than Schedule K line 18: accounts on no line (Quixotic Outlays) are in the books’ income but not on Schedule K. Set their Form 1120-S lines.',
      '12000.00',
      'Line 8 is 12,000.00 more than Schedule K line 18: accounts on no line (Quixotic Receipts; Quixotic Outlays) are in the books’ income but not on Schedule K. Set their Form 1120-S lines.',
    ],
    'the JSON difference stays signed and plain; the words carry the direction'
  );
  t.end();
});

test('tools r161 (Product/UX ruling on verifier-2 r160 S4-2, case a): B declared 1,000, a 1,000 payment names A: A’s distribution, B’s open, A paid over', async (t) => {
  await company(t, 'S Corp Paid Over Inc (synthetic)');
  await post('2025-07-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
  ]);
  await post('2025-12-20', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  const r = await summary();
  const over = overOf(r);
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
      openOf(r)?.amount,
      over?.amount,
    ],
    [
      '1000.00',
      [
        [A, '1000.00'],
        [B, '0.00'],
      ],
      '1000.00',
      '1000.00',
    ],
    'A’s box 16 D 1,000 (the payment’s name); B’s 1,000 open; A paid over 1,000'
  );
  t.ok(
    new RegExp(
      `^Shareholder A \\(synthetic\\) was paid 1,000\\.00 more than was declared to them \\(Distributions Payable, [A-Z]+-\\d+ on 2025-12-20\\)\\. ${AFTER.replace(
        /[().]/g,
        '\\$&'
      )}$`
    ).test(String(over?.note)),
    String(over?.note)
  );
  t.ok(
    /: Shareholder B \(synthetic\) 1,000\.00 declared 2025-07-01\. Not/.test(
      String(openOf(r)?.note)
    ),
    'and B’s declaration still reads open'
  );
  t.equal(nobodyOf(r), undefined, 'nothing paid beyond every declaration');
  t.end();
});

test('tools r161 case b: paid exactly what was declared, or less: not flagged', async (t) => {
  await company(t, 'S Corp Paid Exactly Inc (synthetic)');
  await post('2025-03-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, A],
    [DIST, 800, 0],
    [PAYABLE, 0, 800, B],
  ]);
  await post('2025-04-01', [
    [PAYABLE, 1000, 0, A],
    [PAYABLE, 500, 0, B],
    ['Cash', 0, 1500],
  ]);
  t.equal(overOf(await summary()), undefined, 'no item');
  t.end();
});

test('tools r161 case c: owed at the year’s start and paid this year: not flagged', async (t) => {
  await company(t, 'S Corp Owed At Start Inc (synthetic)');
  await post('2024-12-15', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, A],
  ]);
  await post('2025-02-01', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  t.equal(overOf(await summary()), undefined, 'no item');
  t.end();
});

test('tools r161 case d (Product/UX), as core2 r147 counts it: 400 paid in March with nothing declared, 400 declared in April, 700 paid on 12-20: both payments cited, each with what it paid beyond (400 by its day, 300)', async (t) => {
  await company(t, 'S Corp Debit Twice Inc (synthetic)');
  await post('2025-03-01', [
    [PAYABLE, 400, 0, A],
    ['Cash', 0, 400],
  ]);
  await post('2025-04-01', [
    [DIST, 400, 0],
    [PAYABLE, 0, 400, A],
  ]);
  await post('2025-12-20', [
    [PAYABLE, 700, 0, A],
    ['Cash', 0, 700],
  ]);
  const r = await summary();
  const over = overOf(r);
  t.equal(over?.amount, '700.00', 'the year-end debit');
  t.ok(
    /^Shareholder A \(synthetic\) was paid 700\.00 more than was declared to them \(Distributions Payable\): 400\.00 of [A-Z]+-\d+ on 2025-03-01 and 300\.00 of [A-Z]+-\d+ on 2025-12-20\. It counts/.test(
      String(over?.note)
    ),
    String(over?.note)
  );
  t.equal(nobodyOf(r), undefined, 'not also listed as paid to no one');
  t.end();
});

test('tools r161 case e (Product/UX): in debit at the year’s start and unchanged: flagged, at the year’s start', async (t) => {
  await company(t, 'S Corp Debit At Start Inc (synthetic)');
  await post('2024-12-10', [
    [DIST, 500, 0],
    [PAYABLE, 0, 500, A],
  ]);
  await post('2024-12-20', [
    [PAYABLE, 1500, 0, A],
    ['Cash', 0, 1500],
  ]);
  const over = overOf(await summary());
  t.deepEqual(
    [over?.amount, over?.note],
    [
      '1000.00',
      "Shareholder A (synthetic) was paid 1,000.00 more than was declared to them at the year's start (Distributions Payable): before this year, so not in this year's line 16d. If a payment was meant for another shareholder, its row's name is corrected and this changes.",
    ],
    'no payment this year caused it'
  );
  t.end();
});

test('tools r161, Product/UX r161 finding 2: an unnamed 600 declared, B paid 1,000: B flagged for the 400 the unnamed one doesn’t cover', async (t) => {
  await company(t, 'S Corp Unnamed Short Inc (synthetic)');
  await post('2025-07-01', [
    [DIST, 600, 0],
    [PAYABLE, 0, 600],
  ]);
  await post('2025-08-01', [
    [PAYABLE, 1000, 0, B],
    ['Cash', 0, 1000],
  ]);
  const r = await summary();
  const over = overOf(r);
  t.equal(over?.amount, '400.00', 'B over by 400');
  t.ok(
    /^Shareholder B \(synthetic\) was paid 400\.00 more than was declared to them \(Distributions Payable\): 400\.00 of [A-Z]+-\d+ on 2025-08-01\. It counts as Shareholder B \(synthetic\)'s distribution here\./.test(
      String(over?.note)
    ),
    String(over?.note)
  );
  t.equal(nobodyOf(r), undefined, 'not also listed as paid to no one');
  t.end();
});

test('tools r161: trade payables are never a distributions payable: A advanced 500 on Creditors, which a declaring entry also credits: not flagged', async (t) => {
  await company(t, 'S Corp Trade Advance Inc (synthetic)');
  await post('2025-07-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
    ['Salary', 200, 0],
    ['Creditors', 0, 200, SUPPLIER],
  ]);
  await post('2025-09-01', [
    ['Creditors', 500, 0, A],
    ['Cash', 0, 500],
  ]);
  const r = await summary();
  t.equal(overOf(r), undefined, 'no item');
  t.deepEqual(
    [loansOf(r)?.amount, debitOf(r), taxOf(r)],
    ['500.00', undefined, undefined],
    'A, a recorded shareholder and no supplier or customer, in debit on a Payable-typed row: the loan line (tools r164, Product/UX r162 follow-ups; was none in r162)'
  );
  t.end();
});

const nobodyOf = (r: Any) =>
  r.forThePreparer.find(
    (x: Any) => x.item === 'distributions-paid-over-declared-unnamed'
  );

test('tools r161, Product/UX on core2 r146: B declared 1,000; an unnamed 1,700 paid: B’s 1,000 counts, the 700 beyond every declaration is listed, in no line', async (t) => {
  await company(t, 'S Corp Paid Beyond Inc (synthetic)');
  await post('2025-07-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
  ]);
  await post('2025-12-31', [
    [PAYABLE, 1700, 0],
    ['Cash', 0, 1700],
  ]);
  const r = await summary();
  const nobody = nobodyOf(r);
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
      openOf(r)?.amount ?? null,
      overOf(r)?.amount ?? null,
      nobody?.amount,
    ],
    [
      '1000.00',
      [
        [A, '0.00'],
        [B, '1000.00'],
      ],
      null,
      null,
      '700.00',
    ],
    '16d 1,000 (B’s); nothing open; no shareholder flagged; 700 listed'
  );
  t.ok(
    /^Distributions Payable was paid 700\.00 more than was declared on it, with no shareholder named \([A-Z]+-\d+, 2025-12-31\)\. It's in no line here\. If it was a distribution, the row names the shareholder and it counts for them; if it wasn't, the entry is moved to the right account\.$/.test(
      String(nobody?.note)
    ),
    String(nobody?.note)
  );
  t.end();
});

test('verifier-2 core2-verify-r146 S1-1 (supplier later): paying a supplier’s bills on Creditors, which a declaring entry also credits, is never a distribution', async (t) => {
  await company(t, 'S Corp Supplier Later Inc (synthetic)');
  await post('2025-03-01', [
    ['Salary', 5000, 0],
    ['Creditors', 0, 5000, SUPPLIER],
  ]);
  await post('2025-08-01', [
    [DIST, 1000, 0],
    ['Salary', 200, 0],
    [PAYABLE, 0, 1000, B],
    ['Creditors', 0, 200, SUPPLIER],
  ]);
  await post('2025-09-01', [
    [PAYABLE, 1000, 0, B],
    ['Cash', 0, 1000],
  ]);
  await post('2025-10-01', [
    ['Creditors', 5200, 0, SUPPLIER],
    ['Cash', 0, 5200],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
      r.forThePreparer
        .filter((x: Any) =>
          [
            'distributions-not-named',
            'distributions-declared-not-paid',
            'distributions-paid-over-declared',
            'distributions-paid-over-declared-unnamed',
          ].includes(x.item)
        )
        .map((x: Any) => [x.item, x.amount]),
    ],
    [
      '1000.00',
      [
        [A, '0.00'],
        [B, '1000.00'],
      ],
      [],
    ],
    '16d 1,000 (B’s); the supplier’s 5,200 counts nowhere and is no item'
  );
  t.end();
});

test('tools r161b, Product/UX r161 pair S2-1 (pay-other): A paid 1,000 on 10-20 with nothing declared, then declared 3,000 on 12-15 and paid exactly that on 12-20: the item cites the 10-20 payment', async (t) => {
  await company(t, 'S Corp Paid Early Inc (synthetic)');
  const early = await post('2025-10-20', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  await post('2025-12-15', [
    [DIST, 3000, 0],
    [PAYABLE, 0, 3000, A],
  ]);
  await post('2025-12-20', [
    [PAYABLE, 3000, 0, A],
    ['Cash', 0, 3000],
  ]);
  const r = await summary();
  const over = overOf(r);
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
      openOf(r)?.amount ?? null,
      over?.amount,
    ],
    [
      '4000.00',
      [
        [A, '4000.00'],
        [B, '0.00'],
      ],
      null,
      '1000.00',
    ],
    '16d and A’s D 4,000; nothing open; A over 1,000'
  );
  t.equal(
    over?.note,
    `Shareholder A (synthetic) was paid 1,000.00 more than was declared to them (Distributions Payable, ${String(
      early
    )} on 2025-10-20). It counts as Shareholder A (synthetic)'s distribution here. If a payment was meant for another shareholder, its row's name is corrected and this changes.`,
    'the 10-20 payment, the one 16d counts beyond what was declared, not 12-20’s (which pays the 12-15 declaration exactly)'
  );
  t.equal(
    loansOf(r),
    undefined,
    'a debit on Distributions Payable is no loan (tools r162)'
  );
  t.end();
});

test('tools r161b, Product/UX ruling on verifier-2 r146b S3-1 (shared-advance): B advanced 2,000 on Due to Shareholders, then a 1,000 distribution set off against it: the 1,000 left is a loan, never flagged as a distribution', async (t) => {
  await company(t, 'S Corp Shared Advance Inc (synthetic)');
  await own('Due to Shareholders', 'Current Liabilities');
  await post('2025-06-01', [
    ['Due to Shareholders', 2000, 0, B],
    ['Cash', 0, 2000],
  ]);
  await post('2025-09-01', [
    [DIST, 1000, 0],
    ['Due to Shareholders', 0, 1000, B],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
      overOf(r)?.amount ?? null,
      nobodyOf(r)?.amount ?? null,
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
    '16d and B’s D 1,000 (the set-off); the 1,000 still owed by B is no distribution item'
  );
  t.equal(
    loansOf(r)?.note,
    "Shareholder B (synthetic) owes 1,000.00 on Due to Shareholders at the year's end (advanced 2025-06-01). It's read as a loan to the shareholder, not a distribution. Schedule L nets it in line 19 (Loans from shareholders): the preparer moves it to line 7. If it was a distribution, the entry is moved to Shareholder Distributions, naming Shareholder B (synthetic).",
    'the loan line, with where Schedule L shows it (tools r162, Product/UX words-r162)'
  );
  t.deepEqual([loansOf(r)?.line, loansOf(r)?.amount], ['L 7', '1000.00']);
  t.end();
});

test('tools r161b, verifier-2 r161 S3-1: a payable named for distributions but typed Payable is still read: A declared 1,000, paid 1,300: flagged 300', async (t) => {
  await company(t, 'S Corp Typed Payable Inc (synthetic)');
  const typed = 'Distributions Payable Typed';
  await fyo.doc
    .getNewDoc('Account', {
      name: typed,
      parentAccount: 'Current Liabilities',
      rootType: 'Liability',
      accountType: 'Payable',
      isGroup: false,
    })
    .sync();
  await post('2025-06-01', [
    [DIST, 1000, 0],
    [typed, 0, 1000, A],
  ]);
  await post('2025-09-01', [
    [typed, 1300, 0, A],
    ['Cash', 0, 1300],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      overOf(r)?.amount ?? null,
    ],
    ['1300.00', '300.00'],
    '16d counts the 300 beyond (core2 r146b); the item lists it'
  );
  t.end();
});

test('tools r161b, Product/UX r146c cases pay-returned and pay-over-returned: a payment beyond what was declared, given back in the year: no one flagged', async (t) => {
  await company(t, 'S Corp Paid Back Over Inc (synthetic)');
  await post('2025-05-01', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  await post('2025-06-01', [
    ['Cash', 1000, 0],
    [PAYABLE, 0, 1000, A],
  ]);
  await post('2025-07-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
  ]);
  await post('2025-08-01', [
    [PAYABLE, 1200, 0, B],
    ['Cash', 0, 1200],
  ]);
  await post('2025-09-01', [
    ['Cash', 200, 0],
    [PAYABLE, 0, 200, B],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
      openOf(r)?.amount ?? null,
      overOf(r)?.amount ?? null,
      nobodyOf(r)?.amount ?? null,
    ],
    [
      '1000.00',
      [
        [A, '0.00'],
        [B, '1000.00'],
      ],
      null,
      null,
      null,
    ],
    'A’s 1,000 given back counts for no one; B’s 200 back leaves B 1,000; nothing flagged or open'
  );
  t.end();
});

const loansOf = (r: Any) =>
  r.forThePreparer.find((x: Any) => x.item === 'shareholder-loans');
const SIMPLE = (who: string, amount: string, ref: string, date: string) =>
  `${who} was paid ${amount} more than was declared to them (Distributions Payable, ${ref} on ${date}). It counts as ${who}'s distribution here. If a payment was meant for another shareholder, its row's name is corrected and this changes.`;

test('tools r162, Product/UX installments-extra: B declared 1,000, paid 500 + 500, then 1,000 again on 11-15: the 11-15 payment cited, simply', async (t) => {
  await company(t, 'S Corp Installments Inc (synthetic)');
  await post('2025-10-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, B],
  ]);
  for (const d of ['2025-10-10', '2025-10-20'])
    await post(d, [
      [PAYABLE, 500, 0, B],
      ['Cash', 0, 500],
    ]);
  const extra = await post('2025-11-15', [
    [PAYABLE, 1000, 0, B],
    ['Cash', 0, 1000],
  ]);
  const r = await summary();
  t.deepEqual(
    [r.scheduleK.find((l: Any) => l.line === '16d').amount, overOf(r)?.note],
    ['2000.00', SIMPLE(B, '1,000.00', extra, '2025-11-15')]
  );
  t.end();
});

test('tools r162, Product/UX debit-back-returned (core2 r149): A paid 400 with nothing declared, gave it back, then 300 more on 12-20: the 12-20 payment cited', async (t) => {
  await company(t, 'S Corp Debit Back Returned Inc (synthetic)');
  // As Product/UX's recipe: the payable has a declaration through it (a
  // year with none is a known gap, reported: core2 counts nothing then).
  await post('2025-01-15', [
    [DIST, 100, 0],
    [PAYABLE, 0, 100, B],
  ]);
  await post('2025-01-20', [
    [PAYABLE, 100, 0, B],
    ['Cash', 0, 100],
  ]);
  await post('2025-03-01', [
    [PAYABLE, 400, 0, A],
    ['Cash', 0, 400],
  ]);
  await post('2025-04-01', [
    ['Cash', 400, 0],
    [PAYABLE, 0, 400, A],
  ]);
  const last = await post('2025-12-20', [
    [PAYABLE, 300, 0, A],
    ['Cash', 0, 300],
  ]);
  const r = await summary();
  t.deepEqual(
    [r.scheduleK.find((l: Any) => l.line === '16d').amount, overOf(r)?.note],
    ['400.00', SIMPLE(A, '300.00', last, '2025-12-20')]
  );
  t.end();
});

test('tools r162, Product/UX debit-back-declared (r146c kept, their ruling B): A paid 400 with nothing declared, 400 declared on 04-01, 300 more on 12-20: 300.00 of the 03-01 payment', async (t) => {
  await company(t, 'S Corp Debit Back Declared Inc (synthetic)');
  const first = await post('2025-03-01', [
    [PAYABLE, 400, 0, A],
    ['Cash', 0, 400],
  ]);
  await post('2025-04-01', [
    [DIST, 400, 0],
    [PAYABLE, 0, 400, A],
  ]);
  await post('2025-12-20', [
    [PAYABLE, 300, 0, A],
    ['Cash', 0, 300],
  ]);
  const r = await summary();
  t.deepEqual(
    [r.scheduleK.find((l: Any) => l.line === '16d').amount, overOf(r)?.note],
    [
      '700.00',
      `Shareholder A (synthetic) was paid 300.00 more than was declared to them (Distributions Payable): 300.00 of ${first} on 2025-03-01. It counts as Shareholder A (synthetic)'s distribution here. If a payment was meant for another shareholder, its row's name is corrected and this changes.`,
    ],
    'the parts add up to what’s flagged (Product/UX words-r162 S3-1)'
  );
  t.end();
});

test('tools r162 loans: an advance repaid in the year is no loan; one carried from before the year is owed since before it', async (t) => {
  await company(t, 'S Corp Loans Inc (synthetic)');
  await own('Due to Shareholders', 'Current Liabilities');
  await post('2024-12-01', [
    ['Due to Shareholders', 800, 0, A],
    ['Cash', 0, 800],
  ]);
  await post('2025-03-01', [
    ['Due to Shareholders', 500, 0, B],
    ['Cash', 0, 500],
  ]);
  await post('2025-05-01', [
    ['Cash', 500, 0],
    ['Due to Shareholders', 0, 500, B],
  ]);
  const loans = loansOf(await summary());
  t.deepEqual(
    [loans?.amount, loans?.note],
    [
      '800.00',
      "Shareholder A (synthetic) owes 800.00 on Due to Shareholders at the year's end (owed since before the year). It's read as a loan to the shareholder, not a distribution. Schedule L nets it in line 19 (Loans from shareholders): the preparer moves it to line 7. If it was a distribution, the entry is moved to Shareholder Distributions, naming Shareholder A (synthetic).",
    ],
    'B repaid: none; A carried in (Product/UX S4)'
  );
  t.end();
});

test('tools r162, verifier-2 r161 S4-1: an unnamed 500 declared; A paid 1,000 (08-01), then B 1,000 (09-01): the unnamed pool offsets the earliest into debit, A', async (t) => {
  await company(t, 'S Corp Two Over Inc (synthetic)');
  await post('2025-07-01', [
    [DIST, 500, 0],
    [PAYABLE, 0, 500],
  ]);
  await post('2025-08-01', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  await post('2025-09-01', [
    [PAYABLE, 1000, 0, B],
    ['Cash', 0, 1000],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      overOf(r)?.amount,
      /^Shareholder A \(synthetic\) was paid 500\.00 more/.test(
        String(overOf(r)?.note)
      ),
      /Shareholder B \(synthetic\) was paid 1,000\.00 more/.test(
        String(overOf(r)?.note)
      ),
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
    ],
    [
      '1500.00',
      true,
      true,
      [
        [A, '1000.00'],
        [B, '1000.00'],
      ],
    ]
  );
  t.end();
});

test('tools r162, verifier-2 r161 S4-2: paid with no shareholder named, beyond every declaration on 03-01, then deeper on 05-01: dated at the crossing, 03-01', async (t) => {
  await company(t, 'S Corp Deeper Inc (synthetic)');
  const first = await post('2025-03-01', [
    [PAYABLE, 300, 0],
    ['Cash', 0, 300],
  ]);
  await post('2025-05-01', [
    [PAYABLE, 200, 0],
    ['Cash', 0, 200],
  ]);
  const nobody = nobodyOf(await summary());
  t.deepEqual(
    [nobody?.amount, String(nobody?.note).slice(0, 160)],
    [
      '500.00',
      `Distributions Payable was paid 500.00 more than was declared on it, with no shareholder named (${first}, 2025-03-01). It's in no line here. If it was a distribut`,
    ]
  );
  t.end();
});

test('tools r162, verifier-2 r161 S4-3: a non-shareholder named on the payable is never flagged as a shareholder', async (t) => {
  await company(t, 'S Corp Stranger Inc (synthetic)');
  await post('2025-06-01', [
    [PAYABLE, 500, 0, SUPPLIER],
    ['Cash', 0, 500],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      overOf(r)?.amount ?? null,
      r.k1.map((x: Any) => [x.shareholder, x.distributions]),
    ],
    [
      null,
      [
        [A, '0.00'],
        [B, '0.00'],
      ],
    ]
  );
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      nobodyOf(r)?.amount,
    ],
    ['0.00', '500.00'],
    'counted nowhere; listed beside, as paid with no shareholder named'
  );
  t.end();
});

test('tools r162b, Product/UX on verifier-2 r161b S4-1 (core2 r150): nothing ever declared through the payable, 1,000 paid naming A: counted, cited simply', async (t) => {
  await company(t, 'S Corp Never Declared Inc (synthetic)');
  const paid = await post('2025-05-01', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.find((x: Any) => x.shareholder === A).distributions,
      overOf(r)?.note,
    ],
    ['1000.00', '1000.00', SIMPLE(A, '1,000.00', paid, '2025-05-01')]
  );
  t.end();
});

test('tools r162b: my repro, nothing declared through the payable: 400 paid and returned, 300 on 12-20: 300.00 counted, the 12-20 payment cited', async (t) => {
  await company(t, 'S Corp Never Declared Returned Inc (synthetic)');
  await post('2025-03-01', [
    [PAYABLE, 400, 0, A],
    ['Cash', 0, 400],
  ]);
  await post('2025-04-01', [
    ['Cash', 400, 0],
    [PAYABLE, 0, 400, A],
  ]);
  const last = await post('2025-12-20', [
    [PAYABLE, 300, 0, A],
    ['Cash', 0, 300],
  ]);
  const r = await summary();
  t.deepEqual(
    [r.scheduleK.find((l: Any) => l.line === '16d').amount, overOf(r)?.note],
    ['300.00', SIMPLE(A, '300.00', last, '2025-12-20')]
  );
  t.end();
});

test('tools r162b, Product/UX: no distributions account at all: nothing counts, and the item says so', async (t) => {
  await company(t, 'S Corp No Distributions Account Inc (synthetic)');
  const named = (
    (await fyo.db.getAllRaw('Account', { fields: ['name'] })) as {
      name: string;
    }[]
  )
    .map((a) => a.name)
    .filter(
      (n) => /\b(dividends?|distributions?)\b/i.test(n) && !/payable/i.test(n)
    );
  for (const n of named)
    await fyo.db.rename('Account', n, `Owner Equity ${named.indexOf(n) + 1}`);
  const paid = await post('2025-05-01', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  const r = await summary();
  t.deepEqual(
    [r.scheduleK.find((l: Any) => l.line === '16d').amount, overOf(r)?.note],
    [
      '0.00',
      `Shareholder A (synthetic) was paid 1,000.00 from Distributions Payable (${paid}, 2025-05-01), and nothing was declared on it. It's in no line here, because the books have no distributions account. If it was a distribution, your preparer counts it in line 16d for Shareholder A (synthetic); if it wasn't, the entry is moved to the right account.`,
    ],
    `renamed: ${named.join(', ')}`
  );
  t.end();
});

const debitOf = (r: Any) =>
  r.forThePreparer.find((x: Any) => x.item === 'shareholder-payable-debit');
const taxOf = (r: Any) =>
  r.forThePreparer.find((x: Any) => x.item === 'shareholder-tax-paid');

async function typed(name: string, accountType: string) {
  await fyo.doc
    .getNewDoc('Account', {
      name,
      parentAccount: 'Current Liabilities',
      rootType: 'Liability',
      accountType,
      isGroup: false,
    })
    .sync();
}

async function invoice(schema: string, party: string, date: string) {
  if (!(await fyo.db.exists('Item', 'Services (synthetic)')))
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Services (synthetic)',
        rate: fyo.pesa(100),
        itemType: 'Service',
      })
      .sync();
  const doc = fyo.doc.getNewDoc(schema, {
    party,
    account: schema === ModelNameEnum.SalesInvoice ? 'Debtors' : 'Creditors',
    date: parseCalendarDate(date),
  });
  await doc.append('items', {
    item: 'Services (synthetic)',
    quantity: 1,
    rate: fyo.pesa(100),
  });
  await doc.sync();
  await doc.submit();
  return doc.name as string;
}

/**
 * tools r168 (core2 r158): a JE line naming the invoice settles it (WP10);
 * a line naming only the party settles no invoice.
 */
async function settle(
  schema: string,
  name: string,
  party: string,
  date: string,
  amount: number
) {
  const sales = schema === ModelNameEnum.SalesInvoice;
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    userRemark: `synthetic settlement ${date}`,
  });
  await je.append('accounts', {
    account: sales ? 'Debtors' : 'Creditors',
    debit: fyo.pesa(sales ? 0 : amount),
    credit: fyo.pesa(sales ? amount : 0),
    party,
    referenceType: schema,
    referenceName: name,
  } as Any);
  await je.append('accounts', {
    account: 'Cash',
    debit: fyo.pesa(sales ? amount : 0),
    credit: fyo.pesa(sales ? 0 : amount),
  } as Any);
  await je.sync();
  await je.submit();
}

test('tools r164, verifier-2 r162 S3-1 (their LN3): Due to Shareholders typed Payable, A 2,000 in debit: the loan line', async (t) => {
  await company(t, 'S Corp Typed Shared Inc (synthetic)');
  await typed('Due to Shareholders', 'Payable');
  await post('2025-06-01', [
    ['Due to Shareholders', 2000, 0, A],
    ['Cash', 0, 2000],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      loansOf(r)?.line,
      loansOf(r)?.amount,
      /^Shareholder A \(synthetic\) owes 2,000\.00 on Due to Shareholders at the year's end \(advanced 2025-06-01\)\. It's read as a loan to the shareholder, not a distribution\./.test(
        String(loansOf(r)?.note)
      ),
      debitOf(r),
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
    ],
    ['L 7', '2000.00', true, undefined, '0.00'],
    `the loan line, no 16d: ${String(loansOf(r)?.note)}`
  );
  t.end();
});

test('tools r164, Product/UX r162 follow-ups refinement 1: a shareholder who is also a supplier (role) or a customer (an invoice in the year), in debit on Creditors: a sentence, no move', async (t) => {
  await company(t, 'S Corp Shareholder Supplier Inc (synthetic)');
  const b = await fyo.doc.getDoc(ModelNameEnum.Party, B);
  await b.setAndSync({ role: 'Supplier' });
  await post('2025-06-01', [
    ['Creditors', 2000, 0, B],
    ['Cash', 0, 2000],
  ]);
  const one = await summary();
  t.deepEqual(
    [
      debitOf(one)?.line,
      debitOf(one)?.amount,
      debitOf(one)?.note,
      loansOf(one),
    ],
    [
      'L 7',
      '2000.00',
      "Shareholder B (synthetic), also a supplier in these books, is 2,000.00 in debit on Creditors (a payable) at the year's end (since 2025-06-01). If it's an advance for what they supply, it stays where it is; if it's a loan to them, it belongs on Schedule L line 7. Schedule L nets it in line 16 (Accounts payable) now. The preparer decides.",
      undefined,
    ],
    'B by role: Product/UX’s sentence, then where Schedule L shows it (their r164 S4); no loan line'
  );
  // A's role stays Both (the default, which says nothing). tools r167,
  // Product/UX's S4-2 ruling (core2 r157's tradeRoles): an invoice dated in
  // the year, or one of any date still open at the year's end, makes A a
  // customer; an old one settled doesn't.
  await post('2025-08-01', [
    ['Creditors', 300, 0, A],
    ['Cash', 0, 300],
  ]);
  // core2 r158 (Product/UX's refined rule, PRODUCTUX-r167-r168.md S3-1):
  // an invoice is settled by entries against it, so the receipt names it
  // (WP10); the party's other entries settle nothing for this test.
  const old = await invoice(ModelNameEnum.SalesInvoice, A, '2024-12-01');
  const receipt = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2024-12-15'),
    userRemark: 'synthetic 2024-12-15',
  });
  await receipt.append('accounts', {
    account: 'Cash',
    debit: fyo.pesa(100),
    credit: fyo.pesa(0),
  } as Any);
  await receipt.append('accounts', {
    account: 'Debtors',
    debit: fyo.pesa(0),
    credit: fyo.pesa(100),
    party: A,
    referenceType: ModelNameEnum.SalesInvoice,
    referenceName: old,
  } as Any);
  await receipt.sync();
  await receipt.submit();
  const settled = await summary();
  await invoice(ModelNameEnum.SalesInvoice, A, '2024-12-20');
  const open = await summary();
  t.deepEqual(
    [
      loansOf(settled)?.amount,
      debitOf(settled)?.amount,
      loansOf(open),
      debitOf(open)?.amount,
    ],
    ['300.00', '2000.00', undefined, '2300.00'],
    'an old invoice settled before the year’s end: the loan line; an old one still open: a customer'
  );
  t.ok(
    String(debitOf(open)?.note).includes(
      "Shareholder A (synthetic), also a customer in these books, is 300.00 in debit on Creditors (a payable) at the year's end (since 2025-08-01). If it's an advance for what they buy, it stays where it is;"
    ),
    String(debitOf(open)?.note)
  );
  t.end();
});

test('tools r167 (Product/UX S4-2 ruling): an invoice dated in the year makes a shareholder a customer', async (t) => {
  await company(t, 'S Corp In Year Customer Inc (synthetic)');
  await invoice(ModelNameEnum.SalesInvoice, A, '2025-05-01');
  await post('2025-08-01', [
    ['Creditors', 300, 0, A],
    ['Cash', 0, 300],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      loansOf(r),
      debitOf(r)?.amount,
      String(debitOf(r)?.note).includes('also a customer in these books'),
    ],
    [undefined, '300.00', true],
    'the sentence, no loan line'
  );
  t.end();
});

test('tools r165, verifier-2 r164 S4-1 (Y2): a shareholder who is both a supplier (role) and a customer (an invoice in the year): both, and what they supply or buy', async (t) => {
  await company(t, 'S Corp Supplier Customer Inc (synthetic)');
  const b = await fyo.doc.getDoc(ModelNameEnum.Party, B);
  await b.setAndSync({ role: 'Supplier' });
  await invoice(ModelNameEnum.SalesInvoice, B, '2025-04-01');
  await post('2025-06-01', [
    ['Creditors', 2000, 0, B],
    ['Cash', 0, 2000],
  ]);
  const r = await summary();
  t.deepEqual(
    [debitOf(r)?.note, loansOf(r)],
    [
      "Shareholder B (synthetic), also a supplier and a customer in these books, is 2,000.00 in debit on Creditors (a payable) at the year's end (since 2025-06-01). If it's an advance for what they supply or buy, it stays where it is; if it's a loan to them, it belongs on Schedule L line 7. Schedule L nets it in line 16 (Accounts payable) now. The preparer decides.",
      undefined,
    ],
    'both roles named; no loan line'
  );
  t.end();
});

test('tools r164, Product/UX r162 follow-ups pins 3 and 4: a non-shareholder supplier in debit on Creditors, and a Payable-typed row naming no one: nothing', async (t) => {
  await company(t, 'S Corp Supplier Debit Inc (synthetic)');
  await post('2025-06-01', [
    ['Creditors', 700, 0, SUPPLIER],
    ['Cash', 0, 700],
  ]);
  await typed('Sundry Payables', 'Payable');
  await post('2025-07-01', [
    ['Sundry Payables', 400, 0],
    ['Cash', 0, 400],
  ]);
  const r = await summary();
  t.deepEqual(
    [loansOf(r), debitOf(r), taxOf(r)],
    [undefined, undefined, undefined],
    'no loan line, no sentence, no tax item'
  );
  t.end();
});

test('tools r164, verifier-2 r162 S4-1 + Product/UX refinement 2: A 800 in debit on State Withholding Payable (typed Tax): the item, no loan line, no 16d', async (t) => {
  await company(t, 'S Corp Shareholder Tax Inc (synthetic)');
  // The journal refuses a party on a Tax-typed row, so such a debit comes
  // from an account typed later: the owner's choice (Product/UX).
  await typed('State Withholding Payable', 'Tax');
  let refused = '';
  try {
    await post('2025-04-15', [
      ['State Withholding Payable', 800, 0, A],
      ['Cash', 0, 800],
    ]);
  } catch (e) {
    refused = (e as Error).name;
  }
  t.equal(
    refused,
    'JournalPartyError',
    'the journal names no party on a Tax row'
  );
  const acc = await fyo.doc.getDoc('Account', 'State Withholding Payable');
  await acc.setAndSync({ accountType: '' });
  await post('2025-04-15', [
    ['State Withholding Payable', 800, 0, A],
    ['Cash', 0, 800],
  ]);
  await acc.setAndSync({ accountType: 'Tax' });
  const r = await summary();
  t.deepEqual(
    [
      taxOf(r)?.line,
      taxOf(r)?.amount,
      taxOf(r)?.note,
      loansOf(r),
      debitOf(r),
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => x.distributions),
    ],
    [
      'K 16d or L 7',
      '800.00',
      "Shareholder A (synthetic) is 800.00 in debit on State Withholding Payable (a tax account) at the year's end. Tax paid for a shareholder isn't the company's own tax: it's in no line of page 1 or Schedule K, and the preparer decides whether it's a distribution or a loan to them. Schedule L nets it in line 18 (Other current liabilities) now.",
      undefined,
      undefined,
      '0.00',
      ['0.00', '0.00'],
    ],
    'Product/UX’s words; nothing moved'
  );
  t.end();
});

test('tools r165 (core-dev-2 on core2 r155): A paid 1,000 beyond on 2025-12-20, declared on 2026-03-01: 2025 counts it, 2026 rolls from 2025 line 8 and doesn’t count it again', async (t) => {
  await company(t, 'S Corp Carried Beyond Inc (synthetic)');
  await post('2025-12-20', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  await post('2026-03-01', [
    [DIST, 1000, 0],
    [PAYABLE, 0, 1000, A],
  ]);
  const tables = [...FORM_1120S_YEARS, { ...form1120SYear(2025)!, year: 2026 }];
  const y25 = await aaaFor(fyo, 2025);
  const y26 = await aaaFor(fyo, 2026, tables);
  t.deepEqual(
    [
      y25.lines['7'],
      y25.lines['8'],
      y26.opening.by,
      y26.opening.amount,
      y26.lines['7'],
      y26.lines['8'],
    ],
    [100000n, 1900000n, 'rolled', 1900000n, 0n, 1900000n],
    '2025: 20,000 − 1,000 = 19,000; 2026 opens at 19,000 and its declaration of the paid 1,000 is no second distribution'
  );
  t.end();
});

const returnedOf = (r: Any) =>
  r.forThePreparer.filter((x: Any) => x.item === 'distribution-returned');
const m2Line3 = (r: Any) =>
  r.scheduleM2.lines.find((l: Any) => l.line === '3').aaa;
const TAIL =
  "How the repayment is treated, for the AAA and for the shareholder, is the preparer's.";

/** A paid 1,000 beyond on 2024-12-20 (2024's 16d), then `back` returned. */
async function carriedThenReturned(t: test.Test, name: string, back: number) {
  await company(t, name);
  const paid = await post('2024-12-20', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  const returned = await post('2025-03-01', [
    ['Cash', back, 0],
    [PAYABLE, 0, back, A],
  ]);
  return { paid, returned, r: await summary() };
}

test('tools r168 (words-r168): 400 of a 1,000 payment beyond, carried from 2024, returned in 2025: M-2 (a) line 3, named', async (t) => {
  const { paid, returned, r } = await carriedThenReturned(
    t,
    'S Corp Part Return Inc (synthetic)',
    400
  );
  t.deepEqual(
    returnedOf(r),
    [
      {
        item: 'distribution-returned',
        line: 'M-2 (a) 3',
        amount: '400.00',
        note: `400.00 of the 1,000.00 paid to ${A} in 2024 beyond what was declared (${paid}) was returned on 2025-03-01 (${returned}). 2024's line 16d counted it as a distribution, so it's added back here, on Schedule M-2 line 3 (other additions). ${TAIL}`,
      },
    ],
    'the item'
  );
  t.deepEqual(
    [m2Line3(r), r.scheduleK.find((l: Any) => l.line === '16d').amount],
    ['400.00', '0.00'],
    'line 3 takes it; 16d and the K-1s are untouched'
  );
  t.end();
});

test('tools r168 (Product/UX S4 on words-r168): all of it back: "The 1,000.00 paid …"', async (t) => {
  const { paid, returned, r } = await carriedThenReturned(
    t,
    'S Corp Whole Return Inc (synthetic)',
    1000
  );
  t.deepEqual(
    [returnedOf(r).map((x: Any) => [x.amount, x.note]), m2Line3(r)],
    [
      [
        [
          '1000.00',
          `The 1,000.00 paid to ${A} in 2024 beyond what was declared (${paid}) was returned on 2025-03-01 (${returned}). 2024's line 16d counted it as a distribution, so it's added back here, on Schedule M-2 line 3 (other additions). ${TAIL}`,
        ],
      ],
      '1000.00',
    ]
  );
  t.end();
});

test('tools r168 (Product/UX r158 S3-1): 1,200 back of 1,000 carried: line 3 1,000; the other 200 owed back, said before the preparer’s sentence', async (t) => {
  const { paid, returned, r } = await carriedThenReturned(
    t,
    'S Corp Over Return Inc (synthetic)',
    1200
  );
  t.deepEqual(
    [returnedOf(r).map((x: Any) => [x.amount, x.note]), m2Line3(r)],
    [
      [
        [
          '1000.00',
          `The 1,000.00 paid to ${A} in 2024 beyond what was declared (${paid}) was returned on 2025-03-01 (${returned}), with 200.00 more. 2024's line 16d counted the 1,000.00 as a distribution, so it's added back here, on Schedule M-2 line 3 (other additions). The other 200.00 is owed back to them (a credit on ${PAYABLE}), not on line 3. ${TAIL}`,
        ],
      ],
      '1000.00',
    ]
  );
  t.end();
});

test('tools r168 (Product/UX words-r168 pin): a return in the same year nets in 16d (r150), no line 3; a refund with nothing carried: nothing', async (t) => {
  await company(t, 'S Corp Same Year Return Inc (synthetic)');
  await post('2025-02-01', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  await post('2025-03-01', [
    ['Cash', 400, 0],
    [PAYABLE, 0, 400, A],
  ]);
  // B: a credit on the payable with cash in and nothing carried for them.
  await post('2025-04-01', [
    ['Cash', 50, 0],
    [PAYABLE, 0, 50, B],
  ]);
  const r = await summary();
  t.deepEqual(
    [returnedOf(r), m2Line3(r)],
    [[], '0.00'],
    'no item, nothing on line 3'
  );
  t.end();
});

test('tools r168: the 2026 AAA rolls with the return: A paid 1,000 beyond on 2025-12-20, 400 back on 2026-02-01', async (t) => {
  await company(t, 'S Corp Return Roll Inc (synthetic)');
  await post('2025-12-20', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  await post('2026-02-01', [
    ['Cash', 400, 0],
    [PAYABLE, 0, 400, A],
  ]);
  const tables = [...FORM_1120S_YEARS, { ...form1120SYear(2025)!, year: 2026 }];
  const y25 = await aaaFor(fyo, 2025);
  const y26 = await aaaFor(fyo, 2026, tables);
  t.deepEqual(
    [
      y25.lines['7'],
      y25.lines['8'],
      y26.lines['3'],
      y26.lines['7'],
      y26.lines['8'],
    ],
    [100000n, 1900000n, 40000n, 0n, 1940000n],
    '2025 counts the 1,000; 2026 adds the 400 back on line 3'
  );
  t.end();
});

test('tools r168 (core2 r158, Product/UX’s refined rule): an advance on Creditors no longer hides an old purchase invoice unpaid at the year’s start', async (t) => {
  await company(t, 'S Corp Advance Edge Inc (synthetic)');
  // B: a 2024 purchase invoice (100), unpaid, and 2,000 paid ahead in 2025.
  await invoice(ModelNameEnum.PurchaseInvoice, B, '2024-11-01');
  await post('2025-06-01', [
    ['Creditors', 2000, 0, B],
    ['Cash', 0, 2000],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      loansOf(r),
      debitOf(r)?.amount,
      String(debitOf(r)?.note).includes('also a supplier in these books'),
    ],
    [undefined, '1900.00', true],
    'a supplier: the sentence, no loan line'
  );
  t.end();
});

test('tools r168 (Product/UX’s refined rule): an old invoice unpaid at the year’s start and paid in it: trade', async (t) => {
  await company(t, 'S Corp Paid In Year Inc (synthetic)');
  const old = await invoice(ModelNameEnum.SalesInvoice, A, '2024-12-01');
  await settle(ModelNameEnum.SalesInvoice, old, A, '2025-02-01', 100);
  await post('2025-08-01', [
    ['Creditors', 300, 0, A],
    ['Cash', 0, 300],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      loansOf(r),
      debitOf(r)?.amount,
      String(debitOf(r)?.note).includes('also a customer in these books'),
    ],
    [undefined, '300.00', true],
    'a customer: the sentence, no loan line'
  );
  t.end();
});

test('tools r171 (verifier-2 r168 S4-1): a July fiscal year: paid beyond on 2025-03-01 (tax year 2024), returned on 2025-09-01: "2024’s line 16d"', async (t) => {
  await company(t, 'S Corp July Year Inc (synthetic)', { july: true });
  const paid = await post('2025-03-01', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  const returned = await post('2025-09-01', [
    ['Cash', 1000, 0],
    [PAYABLE, 0, 1000, A],
  ]);
  const r = await summary();
  t.deepEqual(
    [r.fromDate, r.toDate, returnedOf(r).map((x: Any) => x.note), m2Line3(r)],
    [
      '2025-07-01',
      '2026-06-30',
      [
        `The 1,000.00 paid to ${A} in 2024 beyond what was declared (${paid}) was returned on 2025-09-01 (${returned}). 2024's line 16d counted it as a distribution, so it's added back here, on Schedule M-2 line 3 (other additions). ${TAIL}`,
      ],
      '1000.00',
    ],
    'the tax year of a day before July 1 is the year before'
  );
  t.end();
});

test('tools r171 (verifier-2 r168 S4-2): paid beyond in a C corporation year, returned in the first S year: no AAA line 3 (the AAA never counted it)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  fyo = getTestFyo();
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'C To S Carry Inc (synthetic)',
      bankName: 'Synthetic Bank',
      country: 'United States',
      organizationType: 'c-corp',
      fiscalYearStart: '2025-01-01',
      fiscalYearEnd: '2025-12-31',
    } as NewCompanyOptions),
    fyo
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: A, role: 'Both' })
    .sync();
  await fyo.doc
    .getNewDoc('Account', {
      name: PAYABLE,
      parentAccount: 'Current Liabilities',
      rootType: 'Liability',
      isGroup: false,
    })
    .sync();
  const elect = await settings({
    organizationType: 's-corp',
    organizationTypeFrom: 'thisFiscalYear',
  });
  t.equal(elect.status, 200, 'elects S from this fiscal year');
  // The election is dated by the clock: read the day, never a year.
  const sFrom = (await organizationTypeHistory(fyo)).find(
    (h) => h.toType === 's-corp'
  )!.effectiveFrom;
  const sYear = Number(sFrom.slice(0, 4));
  await post(`${sYear - 1}-12-20`, [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  await post(`${sYear}-02-01`, [
    ['Cash', 400, 0],
    [PAYABLE, 0, 400, A],
  ]);
  const tables = [
    ...FORM_1120S_YEARS,
    { ...form1120SYear(2025)!, year: sYear },
  ];
  const y = await aaaFor(fyo, sYear, tables);
  t.deepEqual(
    [y.opening.by, y.opening.amount, y.lines['3']],
    ['firstSYear', 0n, 0n],
    'the first S year opens at 0 and adds nothing back'
  );
  t.end();
});

/** A paid 1,000 beyond on 2024-12-20; 400 declared 2025-02-01; `back` returned 2025-03-01. */
async function declaredThenReturned(t: test.Test, name: string, back: number) {
  await company(t, name);
  const paid = await post('2024-12-20', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  const declared = await post('2025-02-01', [
    [DIST, 400, 0],
    [PAYABLE, 0, 400, A],
  ]);
  const returned = await post('2025-03-01', [
    ['Cash', back, 0],
    [PAYABLE, 0, back, A],
  ]);
  return { paid, declared, returned, r: await summary() };
}

test('tools r171b (Product/UX words-r171b; core2 r160b returnEvents): declared 400, then 500 of the other 600 returned: one sentence in date order; 16d and 16D leave out the 400', async (t) => {
  const { paid, declared, returned, r } = await declaredThenReturned(
    t,
    'S Corp Date Order Inc (synthetic)',
    500
  );
  t.deepEqual(
    [
      returnedOf(r).map((x: Any) => [x.amount, x.note]),
      m2Line3(r),
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => x.distributions),
    ],
    [
      [
        [
          '500.00',
          `Of the 1,000.00 paid to ${A} in 2024 beyond what was declared (${paid}), 400.00 was declared on 2025-02-01 (${declared}), and 500.00 of the other 600.00 was returned on 2025-03-01 (${returned}). 2024's line 16d counted the 500.00 as a distribution, so it's added back here, on Schedule M-2 line 3 (other additions). ${TAIL}`,
        ],
      ],
      '500.00',
      '0.00',
      ['0.00', '0.00'],
    ],
    'the item; line 3 500.00; the 400 declared isn’t counted again (Product/UX’s pin)'
  );
  t.end();
});

test('tools r171b: the whole rest returned: "the other 600.00"; 800 back: ", with 200.00 more" and the owed-back sentence', async (t) => {
  const rest = await declaredThenReturned(
    t,
    'S Corp Rest Inc (synthetic)',
    600
  );
  const over = await declaredThenReturned(
    t,
    'S Corp Rest Over Inc (synthetic)',
    800
  );
  t.deepEqual(
    [
      returnedOf(rest.r).map((x: Any) => x.note),
      m2Line3(rest.r),
      returnedOf(over.r).map((x: Any) => x.note),
      m2Line3(over.r),
    ],
    [
      [
        `Of the 1,000.00 paid to ${A} in 2024 beyond what was declared (${rest.paid}), 400.00 was declared on 2025-02-01 (${rest.declared}), and the other 600.00 was returned on 2025-03-01 (${rest.returned}). 2024's line 16d counted the 600.00 as a distribution, so it's added back here, on Schedule M-2 line 3 (other additions). ${TAIL}`,
      ],
      '600.00',
      [
        `Of the 1,000.00 paid to ${A} in 2024 beyond what was declared (${over.paid}), 400.00 was declared on 2025-02-01 (${over.declared}), and the other 600.00 was returned on 2025-03-01 (${over.returned}), with 200.00 more. 2024's line 16d counted the 600.00 as a distribution, so it's added back here, on Schedule M-2 line 3 (other additions). The other 200.00 is owed back to them (a credit on ${PAYABLE}), not on line 3. ${TAIL}`,
      ],
      '600.00',
    ]
  );
  t.end();
});

/** S from 2025-01-01, a C corporation before (as older books hold it); A paid 1,000 beyond on 2024-12-20, `back` returned 2025-02-01. */
async function cYearReturned(
  t: test.Test,
  name: string,
  back: number,
  on: { electFrom?: string; paidOn?: string } = {}
) {
  await company(t, name);
  await fyo.doc
    .getNewDoc(ORGANIZATION_TYPE_CHANGE, {
      effectiveFrom: on.electFrom ?? '2025-01-01',
      fromType: 'c-corp',
      toType: 's-corp',
      approverId: 'Owner (synthetic)',
      reason: 'elected S (synthetic)',
      actionId: null,
    })
    .sync();
  const paid = await post(on.paidOn ?? '2024-12-20', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  const returned = await post('2025-02-01', [
    ['Cash', back, 0],
    [PAYABLE, 0, back, A],
  ]);
  return { paid, returned, r: await summary() };
}
const cItemOf = (r: Any) =>
  r.forThePreparer.filter((x: Any) => x.item === 'c-year-dividend-returned');
const C_TAIL =
  "That year's Form 1120 counted it as a dividend (Schedule M-2 line 5a). It never entered the AAA, so it isn't on line 3.";
const C_END =
  "Its effect on accumulated earnings and profits (column (c)) and for the shareholder is the preparer's.";

test('tools r171b (Product/UX answer-r171, S3): a C-year dividend returned in an S year: whole, part and over: an item on no AAA line; line 3 0.00', async (t) => {
  const whole = await cYearReturned(
    t,
    'S Corp C Year Whole Inc (synthetic)',
    1000
  );
  const part = await cYearReturned(
    t,
    'S Corp C Year Part Inc (synthetic)',
    400
  );
  const over = await cYearReturned(
    t,
    'S Corp C Year Over Inc (synthetic)',
    1200
  );
  const view = (x: Any) => [
    cItemOf(x.r).map((i: Any) => [i.line, i.amount, i.note]),
    returnedOf(x.r),
    m2Line3(x.r),
  ];
  t.deepEqual(
    [view(whole), view(part), view(over)],
    [
      [
        [
          [
            'M-2 (c)',
            '1000.00',
            `${A} returned 1,000.00 on 2025-02-01 (${whole.returned}) of a payment made on 2024-12-20 (${whole.paid}) beyond what was declared, while the company was a C corporation. ${C_TAIL} ${C_END}`,
          ],
        ],
        [],
        '0.00',
      ],
      [
        [
          [
            'M-2 (c)',
            '400.00',
            `${A} returned 400.00 on 2025-02-01 (${part.returned}) of a 1,000.00 payment made on 2024-12-20 (${part.paid}) beyond what was declared, while the company was a C corporation. ${C_TAIL} ${C_END}`,
          ],
        ],
        [],
        '0.00',
      ],
      [
        [
          [
            'M-2 (c)',
            '1000.00',
            `${A} returned 1,000.00 on 2025-02-01 (${over.returned}) of a payment made on 2024-12-20 (${over.paid}) beyond what was declared, while the company was a C corporation. ${C_TAIL} The other 200.00 is owed back to them (a credit on ${PAYABLE}). ${C_END}`,
          ],
        ],
        [],
        '0.00',
      ],
    ],
    'Product/UX’s words; no line 3 item; line 3 0.00'
  );
  t.end();
});

test('tools r171b (verifier-2 r171 S4-1): paid beyond on the election’s first day is an S-year payment: its return is on line 3, no C-year item', async (t) => {
  const x = await cYearReturned(
    t,
    'S Corp Election Day Inc (synthetic)',
    1000,
    {
      electFrom: '2024-01-01',
      paidOn: '2024-01-01',
    }
  );
  t.deepEqual(
    [returnedOf(x.r).map((i: Any) => i.note), cItemOf(x.r), m2Line3(x.r)],
    [
      [
        `The 1,000.00 paid to ${A} in 2024 beyond what was declared (${x.paid}) was returned on 2025-02-01 (${x.returned}). 2024's line 16d counted it as a distribution, so it's added back here, on Schedule M-2 line 3 (other additions). ${TAIL}`,
      ],
      [],
      '1000.00',
    ]
  );
  t.end();
});

test('tools r171c (Product/UX answer-r161; core2 r161 settlement by date): all 1,000.00 returned 08-01, then 600.00 declared 09-01: line 3 1,000.00, the whole item; the 600 a new declaration, not netted (still owed: listed, out of 16d until paid)', async (t) => {
  await company(t, 'S Corp By Date Inc (synthetic)');
  const paid = await post('2024-12-20', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  const returned = await post('2025-08-01', [
    ['Cash', 1000, 0],
    [PAYABLE, 0, 1000, A],
  ]);
  await post('2025-09-01', [
    [DIST, 600, 0],
    [PAYABLE, 0, 600, A],
  ]);
  const r = await summary();
  t.deepEqual(
    [
      returnedOf(r).map((x: Any) => x.note),
      m2Line3(r),
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => x.distributions),
      r.forThePreparer
        .filter((x: Any) => x.item.startsWith('distributions-declared'))
        .map((x: Any) => [x.item, x.line, x.amount, x.note]),
    ],
    [
      [
        `The 1,000.00 paid to ${A} in 2024 beyond what was declared (${paid}) was returned on 2025-08-01 (${returned}). 2024's line 16d counted it as a distribution, so it's added back here, on Schedule M-2 line 3 (other additions). ${TAIL}`,
      ],
      '1000.00',
      '0.00',
      ['0.00', '0.00'],
      [
        [
          'distributions-declared-not-paid',
          'K 16d',
          '600.00',
          `Distributions declared to a payable and not paid, in cash or property, by the year's end (paid oldest first for each shareholder): ${A} 600.00 declared 2025-09-01. Not in this year's line 16d, on no K-1 and out of the AAA. Line 16d takes the distributions made in the year (Instructions for Form 1120-S (2025), https://www.irs.gov/instructions/i1120s, Line 16d; IRC §1368(a)), so they count in the year they're paid: the preparer's.`,
        ],
      ],
    ],
    'by date: the return takes the carry; the declaration is a new one, still owed'
  );
  t.end();
});

test('tools r171c (verifier-2 r171b S4-1; Product/UX words-r171b S4): three events read "A, B and C", as the 1120 (core2 r161)', async (t) => {
  await company(t, 'S Corp Three Events Inc (synthetic)');
  const paid = await post('2024-12-20', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  const declared = await post('2025-02-01', [
    [DIST, 300, 0],
    [PAYABLE, 0, 300, A],
  ]);
  const first = await post('2025-03-01', [
    ['Cash', 300, 0],
    [PAYABLE, 0, 300, A],
  ]);
  const second = await post('2025-04-01', [
    ['Cash', 400, 0],
    [PAYABLE, 0, 400, A],
  ]);
  const r = await summary();
  t.deepEqual(
    [returnedOf(r).map((x: Any) => [x.amount, x.note]), m2Line3(r)],
    [
      [
        [
          '300.00',
          `Of the 1,000.00 paid to ${A} in 2024 beyond what was declared (${paid}), 300.00 was declared on 2025-02-01 (${declared}), and 300.00 of the other 700.00 was returned on 2025-03-01 (${first}). 2024's line 16d counted the 300.00 as a distribution, so it's added back here, on Schedule M-2 line 3 (other additions). ${TAIL}`,
        ],
        [
          '400.00',
          `Of the 1,000.00 paid to ${A} in 2024 beyond what was declared (${paid}), 300.00 was declared on 2025-02-01 (${declared}), 300.00 of the other 700.00 was returned on 2025-03-01 (${first}) and the other 400.00 was returned on 2025-04-01 (${second}). 2024's line 16d counted the 400.00 as a distribution, so it's added back here, on Schedule M-2 line 3 (other additions). ${TAIL}`,
        ],
      ],
      '700.00',
    ],
    'two events: "A, and B"; three: "A, B and C"'
  );
  t.end();
});

/** Declared `dA` to A and `dB` to B on 2025-06-01; paid `pA` and `pB` on 06-05. */
async function declareAndPay(pA: number, dA = 3000, dB = 2000, pB = dB) {
  const declared = await post('2025-06-01', [
    [DIST, dA + dB, 0],
    [PAYABLE, 0, dA, A],
    [PAYABLE, 0, dB, B],
  ]);
  await post('2025-06-05', [
    [PAYABLE, pA, 0, A],
    ['Cash', 0, pA],
  ]);
  await post('2025-06-05', [
    [PAYABLE, pB, 0, B],
    ['Cash', 0, pB],
  ]);
  return declared;
}
const earlierOf = (r: Any) =>
  r.forThePreparer
    .filter((x: Any) => x.item === 'distribution-counted-earlier')
    .map((x: Any) => [x.line, x.amount, x.note]);
const proportionOf = (r: Any) =>
  r.checks
    .filter((c: Any) => c.check === 'out-of-proportion')
    .map((c: Any) => [c.shareholder, c.note]);
const FLAG = (who: string, got: string, holds: string) =>
  `${who} received ${got}% of the year's distributions to named shareholders and holds ${holds}% of its share-days: more than 1 percentage point apart. An S corporation has one class of stock, so distributions follow shares (IRC §1361(b)(1)(D)); the preparer checks.`;
const NOT_IN = (what: string, withIt: string) =>
  ` Not in these figures: ${what} declarations, settled by a payment counted in an earlier year; with it, ${withIt}.`;

test('tools r175 (milestone-verify v0.4.14 fork B S3; Product/UX words-r175): part of a declaration settled by a C-year payment beyond: the item (no amount), and both flags say why', async (t) => {
  const { paid } = await cYearReturned(
    t,
    'S Corp Settled C Year Inc (synthetic)',
    400
  );
  const declared = await declareAndPay(2400);
  const r = await summary();
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => x.distributions),
      earlierOf(r),
      proportionOf(r),
    ],
    [
      '4400.00',
      ['2400.00', '2000.00'],
      [
        [
          'K 16d',
          null,
          `${A}: 600.00 of what was declared on 2025-06-01 (${declared}) was settled by a payment made on 2024-12-20 (${paid}), beyond what had been declared then, while the company was a C corporation. That year's Form 1120 counted it as a dividend (Schedule M-2, line 5a), so it isn't in this year's line 16d or on their K-1 (box 16, code D), and it never entered the AAA. Its effect on accumulated earnings and profits (column (c)) and for the shareholder is the preparer's.`,
        ],
      ],
      [
        [
          A,
          FLAG(A, '54.5455', '60.0000') +
            NOT_IN(`600.00 of ${A}'s`, `${A} received 60.0000%`),
        ],
        [
          B,
          FLAG(B, '45.4545', '40.0000') +
            NOT_IN(`600.00 of ${A}'s`, `${B} received 40.0000%`),
        ],
      ],
    ],
    'figures unchanged; the 600 said on the item and on every flag'
  );
  t.end();
});

test('tools r175 (words-r175 (b)): part of a declaration settled by a payment beyond in an earlier S year: "counted in the 2024 return’s line 16d: not counted again"', async (t) => {
  await company(t, 'S Corp Settled Earlier S Year Inc (synthetic)');
  const paid = await post('2024-12-20', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  const declared = await declareAndPay(2000);
  const r = await summary();
  t.deepEqual(
    [
      r.scheduleK.find((l: Any) => l.line === '16d').amount,
      r.k1.map((x: Any) => x.distributions),
      earlierOf(r),
      proportionOf(r),
    ],
    [
      '4000.00',
      ['2000.00', '2000.00'],
      [
        [
          'K 16d',
          null,
          `${A}: 1,000.00 of what was declared on 2025-06-01 (${declared}) was paid on 2024-12-20 (${paid}) and counted in the 2024 return's line 16d: not counted again.`,
        ],
      ],
      [
        [
          A,
          FLAG(A, '50.0000', '60.0000') +
            NOT_IN(`1,000.00 of ${A}'s`, `${A} received 60.0000%`),
        ],
        [
          B,
          FLAG(B, '50.0000', '40.0000') +
            NOT_IN(`1,000.00 of ${A}'s`, `${B} received 40.0000%`),
        ],
      ],
    ]
  );
  t.end();
});

test('tools r175 (words-r175 Q2): still out of proportion with it: declared 4,000 to A and 1,000 to B, 500 of A’s settled earlier', async (t) => {
  await company(t, 'S Corp Still Out Inc (synthetic)');
  await post('2024-12-20', [
    [PAYABLE, 500, 0, A],
    ['Cash', 0, 500],
  ]);
  await declareAndPay(3500, 4000, 1000);
  const r = await summary();
  t.deepEqual(proportionOf(r), [
    [
      A,
      FLAG(A, '77.7778', '60.0000') +
        NOT_IN(`500.00 of ${A}'s`, `${A} received 80.0000%`),
    ],
    [
      B,
      FLAG(B, '22.2222', '40.0000') +
        NOT_IN(`500.00 of ${A}'s`, `${B} received 20.0000%`),
    ],
  ]);
  t.end();
});

test('tools r175 (words-r175 Q2): A’s and B’s declarations both settled earlier: "600.00 of A’s and 200.00 of B’s declarations, settled by payments …; with them"', async (t) => {
  await company(t, 'S Corp Both Settled Inc (synthetic)');
  await post('2024-12-20', [
    [PAYABLE, 600, 0, A],
    ['Cash', 0, 600],
  ]);
  await post('2024-12-21', [
    [PAYABLE, 200, 0, B],
    ['Cash', 0, 200],
  ]);
  await declareAndPay(2400, 3000, 2000, 1800);
  const r = await summary();
  const SEVERAL = (withThem: string) =>
    ` Not in these figures: 600.00 of ${A}'s and 200.00 of ${B}'s declarations, settled by payments counted in an earlier year; with them, ${withThem}.`;
  t.deepEqual(proportionOf(r), [
    [A, FLAG(A, '57.1429', '60.0000') + SEVERAL(`${A} received 60.0000%`)],
    [B, FLAG(B, '42.8571', '40.0000') + SEVERAL(`${B} received 40.0000%`)],
  ]);
  t.end();
});

test('tools r176 (verifier-2 r175 S4-1): a declaration settled by a payment beyond made on the S election day itself: an S year’s, item (b)', async (t) => {
  await company(t, 'S Corp Election Day Settles Inc (synthetic)');
  await fyo.doc
    .getNewDoc(ORGANIZATION_TYPE_CHANGE, {
      effectiveFrom: '2024-01-01',
      fromType: 'c-corp',
      toType: 's-corp',
      approverId: 'Owner (synthetic)',
      reason: 'elected S (synthetic)',
      actionId: null,
    })
    .sync();
  const paid = await post('2024-01-01', [
    [PAYABLE, 1000, 0, A],
    ['Cash', 0, 1000],
  ]);
  const declared = await declareAndPay(2000);
  t.deepEqual(earlierOf(await summary()), [
    [
      'K 16d',
      null,
      `${A}: 1,000.00 of what was declared on 2025-06-01 (${declared}) was paid on 2024-01-01 (${paid}) and counted in the 2024 return's line 16d: not counted again.`,
    ],
  ]);
  t.end();
});

test('tools r176 (verifier-2 r175 S4-2): the return a day is in, by core2 r165’s year model: the tax year; a year that isn’t 12 months by both dates', (t) => {
  const july = { start: '2025-07-01', end: '2026-06-30', months: 12 };
  const long = {
    start: '2024-10-01',
    end: '2025-12-31',
    months: 15,
    otherLength: true as const,
  };
  t.deepEqual(
    [
      returnYearOf(null, '2025-03-01'),
      returnYearOf(july, '2025-03-01'),
      returnYearOf(july, '2025-09-01'),
      returnYearOf(long, '2025-06-01'),
      returnYearOf(long, '2026-03-01'),
      returnYearOf(long, '2024-03-01'),
    ],
    ['2025', '2024', '2025', '2024-10-01 – 2025-12-31', '2026', '2023']
  );
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
