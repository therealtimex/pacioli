/**
 * #110 round 1 (tools r137): the Circular 99/2025 pack.
 *
 * - **Setup**: organizationType tt99 (Vietnam) is no longer refused. The
 *   company gets the chart of Appendix II (fixtures/verified/vn-tt99.json):
 *   its 71 level-1 accounts, their level 2 and 3, and the customary detail
 *   accounts the TT133 pack also ships (Q-110-1), under TT133's five roots.
 *   Its settings and VAT templates are TT133's: the accounts they name are
 *   in both charts.
 * - **Posting and closing**: a sale and a purchase with VAT balance; the
 *   year end closes 511, 515, 521, 711 and 632, 635, 641, 642, 811, 821 to
 *   911, and 911 to 4212, as TT133 does with its own accounts. 621, 622,
 *   623 and 627 go to 154 first.
 * - **The r95 refusals hold for tt99**: posted entries, accounts in use.
 * - **core-verify r58 S3-1**: setup's own VAT templates are not "in use":
 *   a fresh TT133 company becomes tt99 (and back), and gets what setup
 *   makes. An edited template, or one a record names, still counts.
 * - **TT133's closing is byte-identical to before** (the plan as captured
 *   on e892bb52, before this round).
 *
 * All names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import {
  ClosingError,
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { accountUsers, setupOwnVatTemplates } from 'setup/replaceChart';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { invokeAgentTool } from 'agent-tools/invoke';
import {
  closeCore,
  NewCompanyOptions,
  resolveSetupWizardOptions,
} from 'server/core';
import { offeredCountries } from 'server/companySetup';
import pack from 'fixtures/verified/vn-tt99.json';
import { parseCalendarDate } from 'utils/dates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const APPROVER_TOKEN = 'test-approver-token-tt99-0123456789ab';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

const TT99_CHART = 'Vietnam - Hệ thống tài khoản TT99';
const TT133_CHART = 'Vietnam - Hệ thống tài khoản TT133';

/**
 * Appendix II, section A: the 71 level-1 accounts, typed here from the
 * circular (not from the pack file).
 */
const APPENDIX_II_LEVEL_1 = [
  '111 112 113 121 128 131 133 136 138 141 151 152 153 154 155 156 157 158 171',
  '211 212 213 214 215 217 221 222 228 229 241 242 243 244',
  '331 332 333 334 335 336 337 338 341 343 344 347 352 353 356 357',
  '411 412 413 414 418 419 421',
  '511 515 521 621 622 623 627 632 635 641 642 711 811 821 911',
]
  .join(' ')
  .split(' ');

const ROOTS = [
  ['Chi phí', 'Expense'],
  ['Doanh thu và thu nhập', 'Income'],
  ['Nợ phải trả', 'Liability'],
  ['Tài sản', 'Asset'],
  ['Vốn chủ sở hữu', 'Equity'],
];

const opened: Fyo[] = [];

async function company(input: Record<string, unknown>): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty TNHH Mẫu TT99',
    bankName: 'Ngân hàng Mẫu',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
    ...input,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function stored(fyo: Fyo): Promise<unknown> {
  const rows = await fyo.db.getSingleValues({
    fieldname: 'organizationType',
    parent: ModelNameEnum.AccountingSettings,
  });
  return rows[0]?.value ?? null;
}

type PackNode = Record<string, unknown>;
function packAccounts(): { code: string; name: string; type: string }[] {
  const out: { code: string; name: string; type: string }[] = [];
  const walk = (node: PackNode) => {
    for (const [key, value] of Object.entries(node)) {
      if (!value || typeof value !== 'object') continue;
      const child = value as PackNode;
      if (child.accountNumber) {
        out.push({
          code: child.accountNumber as string,
          name: key,
          type: (child.accountType as string | undefined) ?? '',
        });
      }
      walk(child);
    }
  };
  walk(pack.tree as unknown as PackNode);
  return out;
}

async function accounts(fyo: Fyo) {
  return (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: [
      'name',
      'parentAccount',
      'rootType',
      'accountType',
      'isGroup',
      'accountNumber',
    ],
  })) as Record<string, unknown>[];
}

/** Every account, setting naming one, and VAT template with its lines. */
async function chartState(fyo: Fyo) {
  const rows = (await accounts(fyo))
    .map((r) =>
      [
        r.name,
        r.parentAccount ?? '',
        r.rootType,
        r.accountType ?? '',
        r.isGroup ? 1 : 0,
        r.accountNumber ?? '',
      ].join(' | ')
    )
    .sort();
  const named: string[] = [];
  for (const schema of Object.values(fyo.schemaMap)) {
    if (!schema?.isSingle) continue;
    for (const f of schema.fields) {
      if (
        f.fieldtype !== 'Link' ||
        (f as { target?: string }).target !== 'Account'
      )
        continue;
      const v = (
        await fyo.db.getSingleValues({
          fieldname: f.fieldname,
          parent: schema.name,
        })
      )[0]?.value;
      named.push(`${schema.name}.${f.fieldname}=${String(v ?? '')}`);
    }
  }
  const taxes = (
    (await fyo.db.getAllRaw(ModelNameEnum.Tax, { fields: ['name'] })) as {
      name: string;
    }[]
  )
    .map((r) => r.name)
    .sort();
  const taxLines = (
    (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
      fields: ['parent', 'account', 'payment_account', 'rate'],
    })) as Record<string, unknown>[]
  )
    .map((r) =>
      [r.parent, r.account ?? '', r.payment_account ?? '', String(r.rate)].join(
        ' | '
      )
    )
    .sort();
  return { accounts: rows, named: named.sort(), taxes, taxLines };
}

const change = (fyo: Fyo, organizationType: string) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        organizationType,
        approverId: 'Jo Park',
        approverKind: 'human',
        reason: `the company is ${organizationType}`,
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Json }>;

async function acc(fyo: Fyo, code: string): Promise<string> {
  const row = await getAccountByCode(fyo, code);
  if (!row) throw new Error(`no account ${code}`);
  return row.name;
}

async function journal(
  fyo: Fyo,
  date: string,
  lines: [string, number, number][],
  post = true
): Promise<string> {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    userRemark: `synthetic ${date}`,
    accounts: await Promise.all(
      lines.map(async ([code, debit, credit]) => ({
        account: await acc(fyo, code),
        debit: fyo.pesa(debit),
        credit: fyo.pesa(credit),
      }))
    ),
  });
  await je.sync();
  if (post) await je.submit();
  return je.name as string;
}

/** Ledger rows of one document, "<code> <debit − credit>", sorted. */
async function ledger(fyo: Fyo, referenceName?: string): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: referenceName
      ? { referenceName, reverted: false }
      : { reverted: false },
  })) as Record<string, string>[];
  return rows
    .map(
      (r) =>
        `${r.account.split(' - ')[0]} ${fyo
          .pesa(r.debit)
          .sub(r.credit)
          .round(0)}`
    )
    .sort();
}

const total = (fyo: Fyo, rows: string[]) =>
  rows
    .reduce((s, r) => s.add(r.split(' ')[1]), fyo.pesa(0))
    .round(0)
    .toString();

/** Year balance of one account (debit − credit), as a string. */
async function balance(fyo: Fyo, code: string): Promise<string> {
  const name = await acc(fyo, code);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account: name, reverted: false },
  })) as Record<string, string>[];
  return rows
    .reduce((s, r) => s.add(r.debit).sub(r.credit), fyo.pesa(0))
    .round(0)
    .toString();
}

/** The closing plan with every amount as text, for byte comparison. */
function planText(plan: unknown): string {
  return JSON.stringify(plan, (_k, v: unknown) =>
    v && typeof v === 'object' && typeof (v as Json).isZero === 'function'
      ? (v as Json).round(2)
      : v
  );
}

/* ------------------------------------------------------------------ */
/* 1. Setup                                                            */
/* ------------------------------------------------------------------ */

let tt99: Fyo;
let freshTT99: Awaited<ReturnType<typeof chartState>>;
let freshTT133: Awaited<ReturnType<typeof chartState>>;

test('1a. setup: tt99 is offered and set up, with the TT99 chart', async (t) => {
  const vn = (offeredCountries() as Json[]).find((c) => c.name === 'Vietnam');
  const offered = (vn.organizationTypes as Json[]).find(
    (x) => x.value === 'tt99'
  );
  t.deepEqual(
    [offered?.available, offered?.issue ?? null, offered?.chartOfAccounts],
    [true, null, TT99_CHART],
    'GET /api/setup/company: tt99 available, its chart, no issue'
  );
  t.equal(
    vn.defaultOrganizationType,
    'tt133',
    'Vietnam still defaults to tt133'
  );
  t.equal(
    (
      await resolveSetupWizardOptions(getTestFyo(), {
        companyName: 'X',
        country: 'Vietnam',
      } as NewCompanyOptions)
    ).chartOfAccounts,
    TT133_CHART,
    'without a type, Vietnam still gets the TT133 chart'
  );

  tt99 = await company({ country: 'Vietnam', organizationType: 'tt99' });
  t.equal(await stored(tt99), 'tt99', 'stored tt99');
  const ctx = (await invokeAgentTool(tt99, 'get_company_context', {}))
    .result as Json;
  t.equal(ctx.organizationType, 'tt99', 'get_company_context says tt99');
  t.equal(
    (
      await resolveSetupWizardOptions(getTestFyo(), {
        companyName: 'X',
        country: 'Vietnam',
        organizationType: 'tt99',
      } as NewCompanyOptions)
    ).chartOfAccounts,
    TT99_CHART,
    'the chart is the TT99 chart'
  );
});

test('1b. the chart: every pack account, its count, its roots, Appendix II level 1', async (t) => {
  const rows = await accounts(tt99);
  const numbered = rows.filter((r) => r.accountNumber);
  const expected = packAccounts();
  t.equal(expected.length, 201, 'the pack: 201 accounts (184 + 17 customary)');
  t.deepEqual(
    numbered
      .map((r) => r.accountNumber as string)
      .filter((c) => !expected.some((a) => a.code === c)),
    ['3389'],
    "the company: the pack's 201, and 3389 (setup's goods received not invoiced, as on TT133)"
  );
  t.equal(rows.length, 207, 'and the five roots, nothing else');
  t.deepEqual(
    rows
      .filter((r) => !r.parentAccount)
      .map((r) => `${String(r.name)} ${String(r.rootType)}`)
      .sort(),
    ROOTS.map(([n, rt]) => `${n} ${rt}`),
    "TT133's five roots"
  );
  const byCode = new Map(numbered.map((r) => [r.accountNumber as string, r]));
  const wrong = expected.filter((a) => {
    const r = byCode.get(a.code);
    return (
      !r ||
      r.name !== `${a.code} - ${a.name}` ||
      (r.accountType ?? '') !== a.type
    );
  });
  t.deepEqual(wrong, [], 'each named <code> - <name>, with its type');
  t.deepEqual(
    numbered
      .map((r) => r.accountNumber as string)
      .filter((c) => c.length === 3)
      .sort(),
    [...APPENDIX_II_LEVEL_1].sort(),
    "level 1: Appendix II's 71, no more"
  );
  t.equal(APPENDIX_II_LEVEL_1.length, 71, '(71)');
  t.deepEqual(
    ['611', '631', '1386', '2111', '3385', '161', '461'].filter((c) =>
      byCode.has(c)
    ),
    [],
    'no TT133 or TT200 account Circular 99 dropped'
  );
  const rootOf = async (code: string) => {
    let name = byCode.get(code)!.name as string;
    for (;;) {
      const row = rows.find((r) => r.name === name)!;
      if (!row.parentAccount) return name;
      name = row.parentAccount as string;
    }
  };
  t.deepEqual(
    await Promise.all(['911', '521', '332', '215', '641', '154'].map(rootOf)),
    [
      'Vốn chủ sở hữu',
      'Doanh thu và thu nhập',
      'Nợ phải trả',
      'Tài sản',
      'Chi phí',
      'Tài sản',
    ],
    '911 under equity (as TT133); 521 income; 332 liability; 215 asset; 641 expense'
  );
  t.deepEqual(
    ['1121', '131', '331', '33311', '1331', '1561', '632', '4212', '521'].map(
      (c) => byCode.get(c)?.accountType ?? ''
    ),
    [
      'Bank',
      'Receivable',
      'Payable',
      'Tax',
      'Tax',
      'Stock',
      'Cost of Goods Sold',
      'Equity',
      'Income Account',
    ],
    'the types setup and posting rely on'
  );
  t.deepEqual(
    (pack as Json).customary,
    [
      '1111',
      '1112',
      '1113',
      '1121',
      '1122',
      '1123',
      '1561',
      '1562',
      '1567',
      '3341',
      '3348',
      '4131',
      '4132',
      '5111',
      '5112',
      '5113',
      '5118',
    ],
    'the customary accounts, listed; Q-110-1 marked'
  );
  t.ok((pack as Json).questions?.['Q-110-1'], 'Q-110-1 in the file');
});

test("1c. settings and VAT templates: a fresh TT133 company's", async (t) => {
  freshTT99 = await chartState(tt99);
  freshTT133 = await chartState(await company({ country: 'Vietnam' }));
  t.deepEqual(freshTT99.named, freshTT133.named, 'every account setting');
  t.deepEqual(freshTT99.taxes, freshTT133.taxes, 'the 12 VAT templates');
  t.equal(freshTT99.taxes.length, 12, '(12)');
  t.deepEqual(freshTT99.taxLines, freshTT133.taxLines, 'their lines');
});

/* ------------------------------------------------------------------ */
/* 2. Posting and the year end                                         */
/* ------------------------------------------------------------------ */

let profit = '';
test('2a. a sale and a purchase with VAT balance, on the TT99 accounts', async (t) => {
  const fyo = tt99;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Khách hàng 99', role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Nhà cung cấp 99',
      role: 'Supplier',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Dịch vụ 99',
      rate: fyo.pesa(1000),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: await acc(fyo, '5113'),
      expenseAccount: await acc(fyo, '6427'),
    })
    .sync();
  const invoice = async (sales: boolean, rate: number, tax: string) => {
    const doc = fyo.doc.getNewDoc(
      sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
      {
        party: sales ? 'Khách hàng 99' : 'Nhà cung cấp 99',
        account: await acc(fyo, sales ? '131' : '331'),
        date: parseCalendarDate('2026-03-10'),
        items: [{ item: 'Dịch vụ 99', rate: fyo.pesa(rate), quantity: 1, tax }],
      } as DocValueMap
    );
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc.name as string;
  };
  const sale = await invoice(true, 10000000, 'VAT-10-OUT');
  t.deepEqual(
    await ledger(fyo, sale),
    ['131 11000000', '33311 -1000000', '5113 -10000000'],
    'the sale: 131, 5113 and 33311'
  );
  const purchase = await invoice(false, 4000000, 'VAT-10-IN');
  t.deepEqual(
    await ledger(fyo, purchase),
    ['1331 400000', '331 -4400000', '6427 4000000'],
    'the purchase: 6427, 1331 and 331'
  );
  t.equal(total(fyo, await ledger(fyo)), '0', 'the ledger balances');
});

test('2b. the year end: production costs go to 154 first; then three drafts to 911 and 4212', async (t) => {
  const fyo = tt99;
  await journal(fyo, '2026-04-01', [
    ['1121', 50000000, 0],
    ['41111', 0, 50000000],
  ]);
  await journal(fyo, '2026-05-01', [
    ['521', 500000, 0],
    ['131', 0, 500000],
  ]);
  await journal(fyo, '2026-06-01', [
    ['6418', 300000, 0],
    ['1111', 0, 300000],
  ]);
  await journal(fyo, '2026-07-01', [
    ['1121', 120000, 0],
    ['515', 0, 120000],
  ]);
  await journal(fyo, '2026-08-01', [
    ['6271', 700000, 0],
    ['1111', 0, 700000],
  ]);
  await journal(fyo, '2026-12-31', [
    ['82111', 1000000, 0],
    ['3334', 0, 1000000],
  ]);

  let refusal: ClosingError | null = null;
  try {
    await planYearEndClosing(fyo, { toDate: '2026-12-31' });
  } catch (e) {
    refusal = e as ClosingError;
  }
  t.equal(
    refusal?.code,
    'CLOSING_ACCOUNT_NOT_MAPPED',
    '6271 moved: CLOSING_ACCOUNT_NOT_MAPPED'
  );
  t.ok(
    /Circular 99/.test(String(refusal?.message)) &&
      /6271/.test(String(refusal?.message)) &&
      /154/.test(String(refusal?.message)),
    `says Circular 99, names 6271 and 154 (${String(refusal?.message)})`
  );
  await journal(fyo, '2026-12-31', [
    ['154', 700000, 0],
    ['6271', 0, 700000],
  ]);

  const plan = await planYearEndClosing(fyo, { toDate: '2026-12-31' });
  t.deepEqual(
    [plan.pack, plan.summaryAccount, plan.retainedEarningsAccount],
    ['TT99', await acc(fyo, '911'), await acc(fyo, '4212')],
    'pack TT99, through 911 to 4212'
  );
  const code = (a: string) => a.split(' ')[0];
  const lines = (i: number) =>
    plan.drafts[i].lines.map(
      (l) =>
        `${code(l.account)} ${
          l.debit.isZero()
            ? `Cr ${l.credit.round(0)}`
            : `Dr ${l.debit.round(0)}`
        }`
    );
  t.deepEqual(
    plan.drafts.map((d) => d.purpose),
    ['income', 'expense', 'result', 'yearStart'],
    'three drafts, and the year start (core r100)'
  );
  t.deepEqual(
    lines(0),
    ['5113 Dr 10000000', '515 Dr 120000', '521 Cr 500000', '911 Cr 9620000'],
    'income, with 521 netted, to 911'
  );
  t.deepEqual(
    lines(1),
    ['6418 Cr 300000', '6427 Cr 4000000', '82111 Cr 1000000', '911 Dr 5300000'],
    'expenses, with 641, to 911'
  );
  t.deepEqual(
    lines(2),
    ['911 Dr 4320000', '4212 Cr 4320000'],
    '911 to 4212: the profit'
  );
  profit = plan.profit.round(0);
  t.equal(profit, '4320000', 'profit 9,620,000 − 5,300,000');
  t.ok(
    plan.drafts.map((d) => d.remark).join(' / ') ===
      'Kết chuyển doanh thu và thu nhập 2026-01-01..2026-12-31 sang 911 / Kết chuyển chi phí 2026-01-01..2026-12-31 sang 911 / Kết chuyển lãi 2026-01-01..2026-12-31 từ 911 sang 4212 / Kết chuyển lãi chưa phân phối từ 4212 sang 4211, đầu năm tài chính 2027-01-01',
    `TT133's words, with the codes (${plan.drafts[2].remark})`
  );

  for (const name of await draftClosingEntries(fyo, plan)) {
    const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name);
    await doc.submit();
  }
  const pl = ['5113', '515', '521', '6418', '6427', '6271', '82111', '911'];
  t.deepEqual(
    await Promise.all(pl.map((c) => balance(fyo, c))),
    pl.map(() => '0'),
    'after posting: income, expense and 911 at zero'
  );
  // core r100: the year start (2027-01-01) moved it on to 4211.
  t.deepEqual(
    [await balance(fyo, '4212'), await balance(fyo, '4211')],
    ['0', `-${profit}`],
    '4212: the profit, credit, moved to 4211 at the next year’s start'
  );
  t.equal(total(fyo, await ledger(fyo)), '0', 'the ledger balances');
});

/* ------------------------------------------------------------------ */
/* 3. The r95 refusals hold for tt99                                   */
/* ------------------------------------------------------------------ */

test('3a. tt99 with posted entries: changing the type is refused (POSTED_ENTRIES)', async (t) => {
  const before = await chartState(tt99);
  const out = await change(tt99, 'tt133');
  t.equal(out.status, 422, `refused: ${out.status}`);
  t.equal(out.payload.details?.reason, 'POSTED_ENTRIES', 'POSTED_ENTRIES');
  t.ok(String(out.payload.error).includes(TT99_CHART), 'names the TT99 chart');
  t.equal(await stored(tt99), 'tt99', 'still tt99');
  t.deepEqual(await chartState(tt99), before, 'the chart untouched');
});

test('3b. tt99 with a draft: refused while anything uses the accounts (ACCOUNTS_IN_USE)', async (t) => {
  const fyo = await company({ country: 'Vietnam', organizationType: 'tt99' });
  await journal(
    fyo,
    '2026-03-02',
    [
      ['6427', 100, 0],
      ['1111', 0, 100],
    ],
    false
  );
  const out = await change(fyo, 'tt133');
  t.equal(out.status, 422, `refused: ${out.status}`);
  t.equal(out.payload.details?.reason, 'ACCOUNTS_IN_USE', 'ACCOUNTS_IN_USE');
  t.ok(/Journal Entr/i.test(String(out.payload.error)), 'names the draft');
  t.deepEqual(await chartState(fyo), freshTT99, 'the chart untouched');
});

/* ------------------------------------------------------------------ */
/* 4. S3-1: setup's VAT templates are not "in use"                     */
/* ------------------------------------------------------------------ */

test("4a. a fresh TT133 company becomes tt99 and back: setup's chart, settings and templates each time", async (t) => {
  const fyo = await company({ country: 'Vietnam' });
  t.deepEqual(await accountUsers(fyo), [], 'nothing uses the accounts');
  t.equal((await setupOwnVatTemplates(fyo)).length, 12, "setup's 12 templates");
  const out = await change(fyo, 'tt99');
  t.equal(
    out.status,
    200,
    `tt133 → tt99: changed (${JSON.stringify(out.payload.error ?? '')})`
  );
  t.equal(await stored(fyo), 'tt99', 'stored tt99');
  t.deepEqual(await chartState(fyo), freshTT99, "a fresh tt99 setup's");
  const back = await change(fyo, 'tt133');
  t.equal(back.status, 200, 'and back to tt133');
  t.deepEqual(await chartState(fyo), freshTT133, "a fresh tt133 setup's");
});

test('4b. an edited template, or one a record names, still counts', async (t) => {
  const fyo = await company({ country: 'Vietnam' });
  const tax = await fyo.doc.getDoc(ModelNameEnum.Tax, 'VAT-8-OUT');
  (tax.details as Json[])[0].rate = 7;
  await tax.sync();
  t.deepEqual(
    (await accountUsers(fyo)).map((u) => [u.schema, u.count]),
    [['Tax', 1]],
    'VAT-8-OUT at 7%: one Tax uses the accounts'
  );
  const out = await change(fyo, 'tt99');
  t.equal(out.payload.details?.reason, 'ACCOUNTS_IN_USE', 'refused');
  t.ok(
    /Tax/.test(String(out.payload.error)),
    `names it (${String(out.payload.error)})`
  );

  const named = await company({ country: 'Vietnam' });
  await named.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Hàng 5%',
      itemType: 'Service',
      incomeAccount: await acc(named, '5113'),
      expenseAccount: await acc(named, '6422'),
      tax: 'VAT-5-OUT',
    })
    .sync();
  t.notOk(
    (await setupOwnVatTemplates(named)).includes('VAT-5-OUT'),
    'VAT-5-OUT named by an item: not setup-own'
  );
  t.equal(
    (await setupOwnVatTemplates(named)).length,
    11,
    'the other 11 still are'
  );
});

// verifier-2 r98 S3 1: the other three shapes of an edited template.
test('4c. a template with a second line, a payment account, or another account counts too', async (t) => {
  const edits: [string, (fyo: Fyo, tax: Json) => Promise<void>][] = [
    [
      'a second line',
      async (fyo, tax) => {
        tax.append('details', {
          account: await acc(fyo, '33311'),
          rate: 1,
        });
      },
    ],
    [
      'a payment account',
      async (fyo, tax) => {
        (tax.details as Json[])[0].payment_account = await acc(fyo, '1111');
      },
    ],
    [
      'another account',
      async (fyo, tax) => {
        (tax.details as Json[])[0].account = await acc(fyo, '33312');
      },
    ],
  ];
  for (const [what, edit] of edits) {
    const fyo = await company({ country: 'Vietnam' });
    const tax = await fyo.doc.getDoc(ModelNameEnum.Tax, 'VAT-10-OUT');
    await edit(fyo, tax);
    await tax.sync();
    t.notOk(
      (await setupOwnVatTemplates(fyo)).includes('VAT-10-OUT'),
      `${what}: VAT-10-OUT is not setup's own`
    );
    t.deepEqual(
      (await accountUsers(fyo)).map((u) => [u.schema, u.count]),
      [['Tax', 1]],
      `${what}: one Tax uses the accounts`
    );
    const out = await change(fyo, 'tt99');
    t.equal(
      out.payload.details?.reason,
      'ACCOUNTS_IN_USE',
      `${what}: the change is refused`
    );
    t.equal(await stored(fyo), 'tt133', `${what}: still tt133`);
  }
});

/* ------------------------------------------------------------------ */
/* 6. verifier-2 r98 S2: Circular 133's forms are not a tt99 company's */
/* ------------------------------------------------------------------ */

async function refusal(fyo: Fyo, tool: string, input: Json) {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (e) {
    const err = e as { code?: string; message?: string; details?: Json };
    return {
      code: err.code,
      reason: err.details?.reason,
      message: String(err.message),
    };
  }
  return { code: 'accepted', reason: null, message: '' };
}

test("6. a tt99 company with 521 and 641: TT133's forms don't apply, and they and 03/TNDN refuse", async (t) => {
  // tt99 (from 1a and 2): 521 4… and 6418 moved in 2026.
  t.equal(
    await balance(tt99, '4211'),
    `-${profit}`,
    '(the tt99 company of 2b; on 4211 since its year start, core r100)'
  );
  const listed = (
    (await invokeAgentTool(tt99, 'list_statutory_forms', {})).result as Json
  ).forms as Json[];
  const vn = listed.filter((f) => f.country === 'Vietnam');
  t.ok(vn.length >= 5, `Vietnam's forms listed (${vn.length})`);
  // #110 part 2 (core2 r123): Circular 99's own forms apply; none of
  // Circular 133's. core2 r125: with B09-DN's outline and tables.
  t.deepEqual(
    vn.filter((f) => f.applies).map((f) => f.id),
    [
      'VN-B01-DN',
      'VN-B02-DN',
      'VN-B03-DN',
      'VN-B09-DN',
      'VN-B09-DN-V01',
      'VN-B09-DN-V02',
      'VN-B09-DN-V03',
      'VN-B09-DN-V04',
      'VN-B09-DN-V07',
      'VN-B09-DN-V09',
      'VN-B09-DN-V12',
      'VN-B09-DN-V12B',
      'VN-B09-DN-V14',
      'VN-B09-DN-V16',
      'VN-B09-DN-V17',
      'VN-B09-DN-V18',
      'VN-B09-DN-V19',
      'VN-B09-DN-V23',
      'VN-B09-DN-V25',
      'VN-B09-DN-V27',
      'VN-B09-DN-V29',
      'VN-B09-DN-VII',
      // core2 r135 (#110): Circular 99's interim statements.
      'VN-B01a-DN',
      'VN-B02a-DN',
      'VN-B03a-DN',
      'VN-B01b-DN',
      'VN-B02b-DN',
      'VN-B03b-DN',
      'VN-B09a-DN',
    ],
    "only Circular 99's own forms apply to the tt99 company"
  );
  for (const [tool, input] of [
    [
      'get_statutory_form',
      { form: 'VN-B02-DNN', fromDate: '2026-01-01', toDate: '2026-12-31' },
    ],
    ['get_statutory_form', { form: 'VN-B01a-DNN', asOf: '2026-12-31' }],
    [
      'get_statutory_form',
      { form: 'VN-F01-DNN', fromDate: '2026-01-01', toDate: '2026-12-31' },
    ],
    [
      'print_statutory_form',
      { form: 'VN-B02-DNN', fromDate: '2026-01-01', toDate: '2026-12-31' },
    ],
  ] as [string, Json][]) {
    const out = await refusal(tt99, tool, input);
    t.deepEqual(
      [out.code, out.reason],
      ['BUSINESS_RULE_VIOLATION', 'FORM_NOT_FOR_ORGANIZATION_TYPE'],
      `${tool} ${String(input.form ?? input.year)}: refused`
    );
    t.ok(
      /Circular 99/.test(out.message) && /#110/.test(out.message),
      `${tool}: names Circular 99 and #110 (${out.message})`
    );
  }

  // agent r187: 03/TNDN answers a tt99 company, A1 from its own B02-DN
  // (server/tests/testTt99TaxPreviews.spec.ts pins it).
  const cit = (await invokeAgentTool(tt99, 'get_cit_return', { year: 2026 }))
    .result as Json;
  t.equal(
    (cit.indicators as Json[]).find((i) => i.id === 'A1')?.from,
    'B02-DN line 50',
    'get_cit_return 2026: answered, A1 from B02-DN'
  );

  const tt133 = await company({ country: 'Vietnam' });
  const own = (
    (await invokeAgentTool(tt133, 'list_statutory_forms', {})).result as Json
  ).forms as Json[];
  t.deepEqual(
    own.filter((f) => f.country === 'Vietnam' && !f.applies).map((f) => f.id),
    [
      'VN-B01-DN',
      'VN-B02-DN',
      'VN-B03-DN',
      'VN-B09-DN',
      'VN-B09-DN-V01',
      'VN-B09-DN-V02',
      'VN-B09-DN-V03',
      'VN-B09-DN-V04',
      'VN-B09-DN-V07',
      'VN-B09-DN-V09',
      'VN-B09-DN-V12',
      'VN-B09-DN-V12B',
      'VN-B09-DN-V14',
      'VN-B09-DN-V16',
      'VN-B09-DN-V17',
      'VN-B09-DN-V18',
      'VN-B09-DN-V19',
      'VN-B09-DN-V23',
      'VN-B09-DN-V25',
      'VN-B09-DN-V27',
      'VN-B09-DN-V29',
      'VN-B09-DN-VII',
      // core2 r135 (#110): Circular 99's interim statements.
      'VN-B01a-DN',
      'VN-B02a-DN',
      'VN-B03a-DN',
      'VN-B01b-DN',
      'VN-B02b-DN',
      'VN-B03b-DN',
      'VN-B09a-DN',
      // #116 (116-4): Circular 58's, for a micro company only.
      'VN-B01-DNSN',
      'VN-B02-DNSN',
    ],
    "a tt133 company: every Circular 133 form still applies, Circular 99's and 58's don't"
  );
  const b02 = (
    await invokeAgentTool(tt133, 'get_statutory_form', {
      form: 'VN-B02-DNN',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    })
  ).result as Json;
  t.equal(b02.form?.id, 'VN-B02-DNN', 'and B02-DNN is read');
  t.equal(
    (await refusal(tt133, 'get_cit_return', { year: 2026 })).code,
    'accepted',
    'and 03/TNDN'
  );
});

/* ------------------------------------------------------------------ */
/* 5. TT133's closing: byte-identical to before                        */
/* ------------------------------------------------------------------ */

/** Captured on e892bb52 (before r137), the same entries, the same plan. */
const TT133_PLAN_BEFORE =
  '{"fromDate":"2026-01-01","toDate":"2026-12-31","pack":"TT133","summaryAccount":"911 - Xác định kết quả kinh doanh","retainedEarningsAccount":"4212 - Lợi nhuận sau thuế chưa phân phối năm nay","profit":"4370000","drafts":[{"purpose":"income","remark":"Kết chuyển doanh thu và thu nhập 2026-01-01..2026-12-31 sang 911","lines":[{"account":"5113 - Doanh thu cung cấp dịch vụ","debit":"10000000","credit":"0"},{"account":"515 - Doanh thu hoạt động tài chính","debit":"120000","credit":"0"},{"account":"711 - Thu nhập khác","debit":"50000","credit":"0"},{"account":"911 - Xác định kết quả kinh doanh","debit":"0","credit":"10170000"}]},{"purpose":"expense","remark":"Kết chuyển chi phí 2026-01-01..2026-12-31 sang 911","lines":[{"account":"6422 - Chi phí quản lý doanh nghiệp","debit":"0","credit":"4000000"},{"account":"811 - Chi phí khác","debit":"0","credit":"800000"},{"account":"821 - Chi phí thuế thu nhập doanh nghiệp","debit":"0","credit":"1000000"},{"account":"911 - Xác định kết quả kinh doanh","debit":"5800000","credit":"0"}]},{"purpose":"result","remark":"Kết chuyển lãi 2026-01-01..2026-12-31 từ 911 sang 4212","lines":[{"account":"911 - Xác định kết quả kinh doanh","debit":"4370000","credit":"0"},{"account":"4212 - Lợi nhuận sau thuế chưa phân phối năm nay","debit":"0","credit":"4370000"}]}],"unclosedBefore":[],"alreadyPosted":[]}';
// core r100: the same plan, with Vietnam's year start last (4212 → 4211 on
// the next fiscal year's first day). Everything before it is as above.
const TT133_PLAN_WITH_YEAR_START = TT133_PLAN_BEFORE.replace(
  '}]}],"unclosedBefore":[],"alreadyPosted":[]}',
  '}]},{"purpose":"yearStart","date":"2027-01-01","remark":"Kết chuyển lãi chưa phân phối từ 4212 sang 4211, đầu năm tài chính 2027-01-01","lines":[{"account":"4212 - Lợi nhuận sau thuế chưa phân phối năm nay","debit":"4370000","credit":"0"},{"account":"4211 - Lợi nhuận sau thuế chưa phân phối năm trước","debit":"0","credit":"4370000"}]}],"unclosedBefore":[],"alreadyPosted":[],"yearStart":{"date":"2027-01-01","amount":"4370000","direction":"profit","from":"4212 - Lợi nhuận sau thuế chưa phân phối năm nay","to":"4211 - Lợi nhuận sau thuế chưa phân phối năm trước"}}'
);
const TT133_REFUSAL_BEFORE =
  'TT133 closes 511, 515 and 711, and 632, 635, 642, 811 and 821 to 911. 611 - Mua hàng also moved in the year; transfer it (e.g. 611 or 631 to inventory or 632) before closing.';

test("5. TT133's year-end closing: the plan, its words and its refusal, as before", async (t) => {
  const fyo = await company({ country: 'Vietnam' });
  await journal(fyo, '2026-03-10', [
    ['1111', 10000000, 0],
    ['5113', 0, 10000000],
  ]);
  await journal(fyo, '2026-04-10', [
    ['1121', 120000, 0],
    ['515', 0, 120000],
  ]);
  await journal(fyo, '2026-05-10', [
    ['1111', 50000, 0],
    ['711', 0, 50000],
  ]);
  await journal(fyo, '2026-06-10', [
    ['6422', 4000000, 0],
    ['1111', 0, 4000000],
  ]);
  await journal(fyo, '2026-07-10', [
    ['811', 800000, 0],
    ['1111', 0, 800000],
  ]);
  await journal(fyo, '2026-12-31', [
    ['821', 1000000, 0],
    ['3334', 0, 1000000],
  ]);
  await journal(fyo, '2026-08-10', [
    ['611', 300000, 0],
    ['331', 0, 300000],
  ]);
  let message = '';
  try {
    await planYearEndClosing(fyo, { toDate: '2026-12-31' });
  } catch (e) {
    message = (e as Error).message;
  }
  t.equal(
    message,
    TT133_REFUSAL_BEFORE,
    '611 moved: the refusal, word for word'
  );
  await journal(fyo, '2026-12-31', [
    ['1561', 300000, 0],
    ['611', 0, 300000],
  ]);
  const plan = await planYearEndClosing(fyo, { toDate: '2026-12-31' });
  t.equal(
    planText(plan),
    TT133_PLAN_WITH_YEAR_START,
    'the plan, byte for byte (with core r100’s year start)'
  );
});

test('cleanup', async (t) => {
  for (const fyo of opened) await fyo.close().catch(() => undefined);
  await closeCore();
  t.end();
});
