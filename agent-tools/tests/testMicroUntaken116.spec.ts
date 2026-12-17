/**
 * Task vn12 (#116 pieces 3 and 6): what a micro-enterprise's required books
 * leave out, said to the owner and the agent, and its size against Decree
 * 80/2021's limits. Synthetic companies and figures (shared rule 9).
 *
 * 1. get_micro_untaken_entries: each entry no required book takes, with the
 *    optional book that would hold it; closing entries aren't listed.
 * 2. get_vat_return gives no 01/GTGT for a period wholly in group 1 or 2,
 *    and still gives one when part of the period is by deduction.
 * 3. The size: over both limits is over, at a limit is within, one over is
 *    within; which sector; the year the regime may change from.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { pinClock } from 'tests/pinClock';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { handleViewRequest } from 'agent-tools/viewHttp';
import { invokeAgentTool } from 'agent-tools/invoke';
import { microSize } from 'agent-tools/microSize';
import { microSectorsOver } from 'regional/vnMicro';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

pinClock('2028-03-15T12:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-micro-untaken116-0123456';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

const headers = { authorization: `Bearer ${APPROVER_TOKEN}` };
/** Closed in the last test, whatever fails before it (else tape hangs). */
const opened: Fyo[] = [];

async function company(organizationType = 'micro'): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'DN Siêu Nhỏ Ngoài Sổ Mẫu (synthetic)',
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    organizationType,
    fiscalYearStart: '2027-01-01',
    fiscalYearEnd: '2027-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function setGroup(fyo: Fyo, vat: string, cit: string, from: string) {
  const out = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        microTaxGroup: { vat, cit, effectiveFrom: from },
        approverId: 'Chủ DN Mẫu',
        approverKind: 'human',
        reason: `group ${vat}/${cit} from ${from}`,
      },
      headers,
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
}

async function leaf(fyo: Fyo, code: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountNumber: code },
  })) as { name: string }[];
  let name = rows[0].name;
  while (await fyo.getValue(ModelNameEnum.Account, name, 'isGroup'))
    name = (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { parentAccount: name },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    )[0].name;
  return name;
}

/** A posted journal entry; lines are [code, + debit / − credit, đồng]. */
async function journal(
  fyo: Fyo,
  date: string,
  lines: [string, number][],
  entryType = 'Journal Entry',
  /** The asset its 211 and 214 lines name. */
  fixedAsset?: string
) {
  const accounts = [];
  for (const [code, v] of lines)
    accounts.push({
      account: await leaf(fyo, code),
      debit: fyo.pesa(v > 0 ? v : 0),
      credit: fyo.pesa(v < 0 ? -v : 0),
      ...(fixedAsset && /^21/.test(code) ? { fixedAsset } : {}),
    });
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date,
    userRemark: `synthetic ${date}`,
    accounts,
  });
  await je.sync();
  await je.submit();
  return je.name!;
}

const call = async (fyo: Fyo, tool: string, args: Any): Promise<Any> => {
  try {
    return (await invokeAgentTool(fyo, tool, args)).result;
  } catch (err) {
    return { error: err };
  }
};
const view = (
  fyo: Fyo,
  action: 'micro-untaken' | 'micro-size' | 'vat-return',
  query: Record<string, string> = {}
) =>
  handleViewRequest(
    { method: 'GET', route: action, query, headers },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const Y27 = { fromDate: '2027-01-01', toDate: '2027-12-31' };
let G1: Fyo;
const docs: Record<string, string> = {};

test('group 1: the entries S1-DNSN leaves out, each with its optional book', async (t) => {
  G1 = await company();
  await setGroup(G1, 'revenuePercent', 'revenuePercent', '2027-01-01');
  docs.capital = await journal(G1, '2027-01-04', [
    ['1111', 900],
    ['4111', -900],
  ]);
  docs.sale = await journal(G1, '2027-02-05', [
    ['1111', 300],
    ['5111', -300],
  ]);
  docs.wages = await journal(G1, '2027-03-31', [
    ['6422', 70],
    ['334', -70],
  ]);
  docs.bank = await journal(G1, '2027-04-02', [
    ['1121', 40],
    ['1111', -40],
  ]);
  docs.close = await journal(
    G1,
    '2027-12-31',
    [
      ['5111', 300],
      ['6422', -70],
      ['4212', -230],
    ],
    'Closing Entry'
  );
  const r = await call(G1, 'get_micro_untaken_entries', Y27);
  t.deepEqual(
    r.entries.map((e: Any) => [
      e.referenceName,
      e.date,
      Number(e.amount),
      e.optional,
    ]),
    [
      [docs.capital, '2027-01-04', 900, ['VN-S4d-DNSN']],
      [docs.wages, '2027-03-31', 70, ['VN-S4a-DNSN']],
      [docs.bank, '2027-04-02', 40, []],
    ],
    'capital in S4d, wages owed in S4a, cash to the bank in none; the sale is in S1, the closing entry not listed'
  );
  t.deepEqual(
    [r.total, r.byOptionalBook, r.inNoBook, r.count, r.nextOffset],
    [
      3,
      [
        { book: 'VN-S4a-DNSN', count: 1 },
        { book: 'VN-S4d-DNSN', count: 1 },
      ],
      1,
      3,
      null,
    ],
    'the counts'
  );
  t.end();
});

test('narrowed to one book or to none, and paged', async (t) => {
  const names = (r: Any) => r.entries.map((e: Any) => e.referenceName);
  t.deepEqual(
    names(
      await call(G1, 'get_micro_untaken_entries', { ...Y27, book: 'none' })
    ),
    [docs.bank],
    'none: no DNSN book takes it'
  );
  t.deepEqual(
    names(
      await call(G1, 'get_micro_untaken_entries', {
        ...Y27,
        book: 'VN-S4d-DNSN',
      })
    ),
    [docs.capital],
    'S4d alone'
  );
  const first = await call(G1, 'get_micro_untaken_entries', {
    ...Y27,
    limit: 2,
  });
  const rest = await call(G1, 'get_micro_untaken_entries', {
    ...Y27,
    limit: 2,
    offset: first.nextOffset,
  });
  t.deepEqual(
    [names(first), first.nextOffset, names(rest), rest.nextOffset],
    [[docs.capital, docs.wages], 2, [docs.bank], null],
    'two pages'
  );
  t.end();
});

test("the owner's view: the entries in no DNSN book, with the counts", async (t) => {
  const v = await view(G1, 'micro-untaken', {
    from: '2027-01-01',
    to: '2027-12-31',
  });
  t.equal(v.status, 200, 'read');
  t.deepEqual(
    [
      v.payload.microUntaken.total,
      v.payload.microUntaken.inNoBook,
      v.payload.microUntaken.entries.map((e: Any) => e.referenceName),
    ],
    [3, 1, [docs.bank]],
    'one to look through'
  );
  t.end();
});

test('01/GTGT: not given in group 1 or 2, given when part of the period is by deduction', async (t) => {
  const no = await call(G1, 'get_vat_return', { period: '2027-02' });
  t.deepEqual(
    [no.error?.code, no.error?.details?.reason, no.error?.details?.group],
    ['BUSINESS_RULE_VIOLATION', 'VAT_RETURN_NOT_BY_DEDUCTION', 1],
    'group 1: refused'
  );
  t.ok(/04\/GTGT/.test(no.error?.message), 'names its own form');
  const v = await view(G1, 'vat-return', { period: '2027-02' });
  t.notEqual(v.status, 200, 'the view refuses it too');
  const G = await company();
  await setGroup(G, 'revenuePercent', 'taxableIncome', '2027-01-01');
  await setGroup(G, 'deduction', 'taxableIncome', '2027-02-16');
  await journal(G, '2027-01-04', [
    ['1111', 900],
    ['4111', -900],
  ]);
  const at = async (period: string) =>
    (await call(G, 'get_vat_return', { period })).error?.details?.reason ??
    null;
  t.deepEqual(
    [await at('2027-01'), await at('2027-02'), await at('2027-03')],
    ['VAT_RETURN_NOT_BY_DEDUCTION', null, null],
    'group 2 in January refused; February (from the 16th) and March given'
  );
  t.end();
});

test('a mixed VAT period names the days paid as a % of revenue', async (t) => {
  const G = opened[opened.length - 1];
  const days = async (period: string) =>
    (await call(G, 'get_vat_return', { period })).percentOfRevenueDays;
  t.deepEqual(
    await days('2027-02'),
    [{ fromDate: '2027-02-01', toDate: '2027-02-15', group: 2 }],
    'February: 1 to 15, which the figures include'
  );
  t.equal(await days('2027-03'), undefined, 'March: none');
  t.end();
});

test('a registered asset: S4b holds its purchase, depreciation and disposal; one not registered is in none', async (t) => {
  const F = await company();
  await setGroup(F, 'revenuePercent', 'revenuePercent', '2027-01-01');
  const write = async (tool: string, input: Any) =>
    (
      await invokeAgentTool(F, tool, {
        idempotencyKey: `micro-asset-${tool}`,
        agentId: 'agent',
        reason: 'thử',
        ...input,
      })
    ).result as Any;
  const post = async (name: string) => {
    const je = await F.doc.getDoc('JournalEntry', name);
    await je.submit();
    return name;
  };
  const buy = await journal(F, '2027-02-01', [
    ['2111', 240_000_000],
    ['1121', -240_000_000],
  ]);
  const loose = await journal(F, '2027-02-03', [
    ['2111', 90_000_000],
    ['1121', -90_000_000],
  ]);
  await write('create_fixed_asset', {
    code: 'M1',
    name: 'Máy thử',
    inServiceDate: '2027-02-01',
    cost: '240000000',
    usefulLifeMonths: 60,
    assetAccount: await leaf(F, '2111'),
    accumulatedDepreciationAccount: await leaf(F, '2141'),
    depreciationExpenseAccount: await leaf(F, '6422'),
  });
  const d = await write('create_draft_depreciation', { month: '2027-02' });
  const depreciation = await post(d.journalEntry?.name ?? d.name);
  const at = async (args: Any) =>
    (await call(F, 'get_micro_untaken_entries', args)).entries.map((e: Any) => [
      e.referenceName,
      e.optional,
    ]);
  t.deepEqual(
    Object.fromEntries(await at(Y27)),
    {
      [buy]: ['VN-S4b-DNSN'],
      [loose]: [],
      [depreciation]: ['VN-S4b-DNSN'],
    },
    'the registered one is in S4b; the other in no book'
  );
  const off = await journal(
    F,
    '2027-06-30',
    [
      ['2141', 4_000_000],
      ['811', 236_000_000],
      ['2111', -240_000_000],
    ],
    'Journal Entry',
    'M1'
  );
  t.deepEqual(
    Object.fromEntries(await at({ ...Y27, fromDate: '2027-06-01' })),
    { [off]: ['VN-S4b-DNSN'] },
    'its disposal too'
  );
  // verdict-v17 pin: the book names only the entries inside its period.
  const reads = async (fromDate: string, toDate: string) =>
    (
      await call(F, 'get_accounting_book', {
        book: 'VN-S4b-DNSN',
        fromDate,
        toDate,
      })
    ).sections
      .flatMap((x: Any) => x.alsoReads ?? [])
      .map((x: Any) => x.referenceName)
      .sort();
  t.deepEqual(
    [
      await reads('2027-02-01', '2027-02-28'),
      await reads('2027-03-01', '2027-05-31'),
      await reads('2027-06-01', '2027-06-30'),
    ],
    [[buy, depreciation].sort(), [], [off]],
    'S4b names an entry only in the period it is dated in'
  );
  t.end();
});

test('not micro: refused, nothing read', async (t) => {
  const N = await company('tt133');
  const r = await call(N, 'get_micro_untaken_entries', Y27);
  t.equal(r.error?.details?.reason, 'NOT_MICRO', 'refused in words');
  await journal(N, '2027-02-01', [
    ['1121', 20_000_000_000],
    ['5111', -20_000_000_000],
  ]);
  t.equal(
    await microSize(N),
    null,
    'no size warning either, however large it is'
  );
  t.end();
});

test('the limits: both over is over, at a limit is within', (t) => {
  const B = 1_000_000_000;
  const industry = 'agricultureIndustryConstruction';
  const cases: [number | null, number, string[]][] = [
    [3 * B, 3 * B + 1, []],
    [3 * B + 1, 3 * B, []],
    [3 * B + 1, 3 * B + 1, [industry]],
    [10 * B, 4 * B, [industry]],
    [10 * B + 1, 3 * B + 1, [industry, 'tradeServices']],
    [null, 3 * B, []],
    [null, 3 * B + 1, [industry, 'tradeServices']],
  ];
  for (const [revenue, capital, want] of cases)
    t.deepEqual(
      microSectorsOver(revenue, capital),
      want,
      `revenue ${String(revenue)}, capital ${capital}`
    );
  t.end();
});

// verdict-v17 pin: a first year shorter than twelve months has no full
// year's revenue, so capital alone is judged (Điều 9(2)), not the revenue
// of its months.
test('books begun in September: last year judged by capital alone', async (t) => {
  const M = 1_000_000;
  const S = await company();
  await journal(S, '2027-09-01', [
    ['1121', 4_000 * M],
    ['4111', -4_000 * M],
  ]);
  await journal(S, '2027-10-10', [
    ['1121', 100 * M],
    ['5111', -100 * M],
  ]);
  const size = await microSize(S, '2028-03-15');
  t.deepEqual(
    [size?.lastYear?.revenue, size?.lastYear?.anySector],
    [null, true],
    'no revenue named, over for every line of business'
  );
  t.end();
});

test('the size by the books: last year, this year, and when the regime changes', async (t) => {
  const B = 1_000_000_000;
  const S = await company();
  await setGroup(S, 'deduction', 'taxableIncome', '2027-01-01');
  await journal(S, '2027-01-01', [
    ['1121', 2 * B],
    ['4111', -2 * B],
  ]);
  await journal(S, '2027-06-30', [
    ['1121', 4 * B],
    ['5111', -4 * B],
  ]);
  const size = await microSize(S);
  t.deepEqual(
    [
      size?.lastYear?.toDate,
      Number(size?.lastYear?.revenue),
      Number(size?.lastYear?.capital),
      size?.lastYear?.anySector,
      size?.thisYear,
      size?.keepsUntil,
      size?.changeFrom,
    ],
    ['2027-12-31', 4 * B, 6 * B, false, null, '2028-12-31', '2029-01-01'],
    '2027: 4 billion of revenue, 6 of capital: over for industry only; the regime stays to the end of 2028'
  );
  await journal(S, '2028-02-01', [
    ['1121', 11 * B],
    ['5111', -11 * B],
  ]);
  const now = await microSize(S);
  t.deepEqual(
    [now?.thisYear?.anySector, Number(now?.thisYear?.revenue)],
    [true, 11 * B],
    '2028 so far: over for every sector'
  );
  const v = await view(S, 'micro-size');
  t.deepEqual(
    [v.status, v.payload.microSize?.changeFrom],
    [200, '2029-01-01'],
    'the view gives it'
  );
  const s = await call(S, 'get_micro_status', { asOf: '2028-03-15' });
  t.equal(s.size?.thisYear?.anySector, true, 'get_micro_status gives it too');
  t.equal(await microSize(G1), null, 'a company within the limits: no warning');
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
