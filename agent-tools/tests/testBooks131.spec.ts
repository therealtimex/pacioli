/**
 * core2 r131 (lead, Refs #112 #110): a household's other books under
 * Circular 152/2025, and Circular 99/2025's accounting books. Synthetic
 * companies only (rule 9).
 *
 * - #112: S2b-HKD (revenue by business line, VAT rows only), S2c-HKD
 *   (revenue, six cost kinds, the difference and the PIT, whose rate is
 *   Decree 68's), S2d-HKD (stock at the period's weighted average), S2e-HKD
 *   (cash and non-term deposits) and S3a-HKD (other taxes); the taxable
 *   income status's books, and the household page reading S2b-HKD.
 * - #110: Circular 99's S03a-DN, S03b-DN, S07-DN, S07a-DN, S08-DN, S21-DN
 *   and S31-DN, each Circular 133's reading under Circular 99's form; a
 *   tt99 company lists them and not Circular 133's, a tt133 company the
 *   other way round.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { handleViewRequest } from 'agent-tools/viewHttp';
import { invokeAgentTool } from 'agent-tools/invoke';
import { bookIssues, evaluateBook } from 'agent-tools/books/engine';
import { HOUSEHOLD_TAX_STATUS_WORDS } from 'agent-tools/household';
import { remarksOf } from 'agent-tools/ledgerAccounts';
import { ACCOUNTING_BOOKS, findBook } from 'regional/books';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-books131-0123456789';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

const M = (n: number) => `${n * 1000}.00`;
/** #134 (task hh2): S2b-HKD's VAT rows with no sector group chosen. */
const NO_GROUP = 'Chưa chọn nhóm ngành nghề';

/** Closed in the last test, whatever fails before it (else tape hangs). */
const opened: Fyo[] = [];

async function company(organizationType: string, name: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: name,
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    currency: 'VND',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

/** The posting account for a code: itself, or its first leaf. */
async function leaf(fyo: Fyo, code: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountNumber: code },
  })) as { name: string }[];
  if (!rows.length) throw new Error(`no account ${code}`);
  let name = rows[0].name;
  for (;;) {
    if (!(await fyo.getValue(ModelNameEnum.Account, name, 'isGroup')))
      return name;
    const kids = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { parentAccount: name },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    name = kids[0].name;
  }
}

/** A posted journal entry; lines are [code, + debit / − credit, thousands, party?]. */
async function journal(
  fyo: Fyo,
  date: string,
  remark: string,
  lines: [string, number, string?][]
): Promise<string> {
  const accounts = [];
  for (const [code, v, party] of lines)
    accounts.push({
      account: await leaf(fyo, code),
      debit: fyo.pesa(v > 0 ? v * 1000 : 0),
      credit: fyo.pesa(v < 0 ? -v * 1000 : 0),
      ...(party ? { party } : {}),
    });
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    userRemark: remark,
    accounts,
  });
  await je.sync();
  await je.submit();
  return je.name!;
}

const book = async (
  fyo: Fyo,
  id: string,
  fromDate: string,
  toDate: string
): Promise<Any> =>
  (
    await invokeAgentTool(fyo, 'get_accounting_book', {
      book: id,
      fromDate,
      toDate,
    })
  ).result;

const refusal = async (fyo: Fyo, input: Record<string, unknown>) => {
  try {
    await invokeAgentTool(fyo, 'get_accounting_book', input);
  } catch (e) {
    return String((e as Any).message);
  }
  return '(not refused)';
};

/** Each section: its heading, then each row as [kind, description, …cells]. */
const brief = (b: Any, keys: string[]) =>
  b.sections.map((s: Any) => [
    s.heading,
    s.rows.map((r: Any) => [r.kind, ...keys.map((k) => r.cells[k] ?? '')]),
  ]);
const ties = (b: Any) => b.checks.map((c: Any) => [c.id, c.ties]);
const applying = async (fyo: Fyo) =>
  (
    (await invokeAgentTool(fyo, 'list_accounting_books', {})).result as Any
  ).books
    .filter((b: Any) => b.applies)
    .map((b: Any) => b.id);

const HKD_BOOKS = [
  'VN-S1a-HKD',
  'VN-S2a-HKD',
  'VN-S2b-HKD',
  'VN-S2c-HKD',
  'VN-S2d-HKD',
  'VN-S2e-HKD',
  'VN-S3a-HKD',
];
const TT133_BOOKS = [
  'VN-S03a-DNN',
  'VN-S03b-DNN',
  'VN-S04a-DNN',
  'VN-S04b-DNN',
  'VN-S05-DNN',
  'VN-S09-DNN',
  'VN-S12-DNN',
  // Issue 204 (task vn10).
  'VN-S13-DNN',
  'VN-S14-DNN',
];
const TT99_BOOKS = [
  'VN-S03a-DN',
  'VN-S03b-DN',
  'VN-S07-DN',
  'VN-S07a-DN',
  'VN-S08-DN',
  'VN-S21-DN',
  'VN-S31-DN',
  // Issue 204 (task vn10).
  'VN-S32-DN',
  'VN-S33-DN',
];
const Y = ['2026-01-01', '2026-12-31'] as const;

/* ------------------------------------------------------------------ */
/* #112: the household                                                  */
/* ------------------------------------------------------------------ */

let H: Fyo;
const n: Record<string, string> = {};

test('setup: household H, PIT on taxable income from 2026-01-01', async (t) => {
  H = await company('household', 'Hộ Mẫu 131 (synthetic)');
  const r = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        householdTaxStatus: {
          status: 'taxableIncome',
          effectiveFrom: '2026-01-01',
        },
        approverId: 'Chủ Hộ Mẫu',
        approverKind: 'human',
        reason: 'thuế TNCN trên thu nhập tính thuế',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => H }
  )) as { status: number };
  t.equal(r.status, 200, 'status set');
  await H.singles.AccountingSettings!.setAndSync('enableInventory', true);
  await H.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Khách Mẫu',
      role: 'Customer',
      defaultAccount: await leaf(H, '131'),
    })
    .sync();
  await H.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Trà Mẫu',
      rate: H.pesa(10000),
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: await leaf(H, '5111'),
      businessLine: 'Đồ uống',
    })
    .sync();
  await H.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Gạo Mẫu',
      rate: H.pesa(20000),
      trackItem: true,
      unit: 'Unit',
      incomeAccount: await leaf(H, '5111'),
      expenseAccount: await leaf(H, '632'),
    })
    .sync();

  n.VON = await journal(H, '2026-01-02', 'Góp vốn', [
    ['1111', 500],
    ['4111', -500],
  ]);
  n.GUI = await journal(H, '2026-01-03', 'Gửi tiền vào ngân hàng', [
    ['1121', 200],
    ['1111', -200],
  ]);
  // Sales: an invoice on the line "Đồ uống", and takings with no item.
  const inv = H.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Khách Mẫu',
    date: new Date('2026-02-05T10:00:00'),
  });
  await inv.append('items', {
    item: 'Trà Mẫu',
    quantity: 3,
    rate: H.pesa(10000),
  });
  await inv.sync();
  await inv.submit();
  n.HD = inv.name!;
  n.BAN = await journal(H, '2026-02-10', 'Bán lẻ', [
    ['1111', 40],
    ['5111', -40],
  ]);
  // Costs, one of each kind by the other side.
  n.DV = await journal(H, '2026-02-12', 'Tiền điện', [
    ['6422', 6],
    ['1121', -6],
  ]);
  n.LUONG = await journal(H, '2026-02-28', 'Lương', [
    ['6421', 8],
    ['334', -8],
  ]);
  n.LAI = await journal(H, '2026-03-05', 'Lãi vay', [
    ['635', 1],
    ['1121', -1],
  ]);
  // Bank interest received: financial income (515), not line 1's sales.
  n.LAI_NH = await journal(H, '2026-03-07', 'Lãi tiền gửi', [
    ['1121', 1],
    ['515', -1],
  ]);
  n.PHAT = await journal(H, '2026-03-06', 'Tiền phạt', [
    ['811', 2],
    ['1111', -2],
  ]);
  // Other taxes (Art. 7): excise owed and paid; environmental tax owed.
  n.TTDB = await journal(H, '2026-03-10', 'Thuế TTĐB', [
    ['6422', 3],
    ['3332', -3],
  ]);
  n.NOP_TTDB = await journal(H, '2026-03-20', 'Nộp thuế TTĐB', [
    ['3332', 3],
    ['1111', -3],
  ]);
  n.BVMT = await journal(H, '2026-03-25', 'Thuế BVMT', [
    ['6422', 4],
    ['33381', -4],
  ]);
  // Stock: 10 in at 20, 4 out.
  for (const [type, date, quantity, rate] of [
    ['MaterialReceipt', '2026-04-01', 10, 20000],
    ['MaterialIssue', '2026-04-15', 4, 0],
  ] as const) {
    const d = H.doc.getNewDoc(ModelNameEnum.StockMovement, {
      movementType: type,
      date: new Date(`${date}T10:00:00`),
    });
    await d.append(
      'items',
      type === 'MaterialIssue'
        ? {
            item: 'Gạo Mẫu',
            fromLocation: 'Stores',
            quantity,
            rate,
            // The cost of what was used: 632, cost kind a.
            account: await leaf(H, '632'),
          }
        : { item: 'Gạo Mẫu', toLocation: 'Stores', quantity, rate }
    );
    await d.sync();
    await d.submit();
    n[type] = d.name!;
  }
  t.pass('vouchers posted');
  t.end();
});

test('r131: every new definition is sound; S2b-HKD needs no PIT row; a costs book tax row needs its words', (t) => {
  for (const id of [...HKD_BOOKS, ...TT99_BOOKS])
    t.deepEqual(bookIssues(findBook(id)!), [], `${id} is sound`);
  const s2c = findBook('VN-S2c-HKD')!;
  t.deepEqual(
    bookIssues({
      ...s2c,
      costRows: { ...s2c.costRows!, taxNotConfirmed: undefined },
    }),
    ["a costs book's tax row needs its not-confirmed words"],
    'a tax row without its words is refused'
  );
  const s2a = findBook('VN-S2a-HKD')!;
  t.deepEqual(
    bookIssues({
      ...s2a,
      revenueGroups: { ...s2a.revenueGroups!, payableVat: undefined },
    }),
    ['a revenue book by business line needs its payable rows, or the tax due'],
    'the VAT payable row is still needed'
  );
  t.deepEqual(
    ACCOUNTING_BOOKS.map((b) => b.id).filter((id) => /-(HKD|DN)$/.test(id)),
    [...TT99_BOOKS, ...HKD_BOOKS],
    'registered in their circulars’ order'
  );
  t.end();
});

test('r131: the taxable income status keeps S2b–S2e-HKD; S3a-HKD on top for other taxes; the household lists its seven', async (t) => {
  t.deepEqual(
    HOUSEHOLD_TAX_STATUS_WORDS.taxableIncome.books,
    ['VN-S2b-HKD', 'VN-S2c-HKD', 'VN-S2d-HKD', 'VN-S2e-HKD'],
    "Art. 6's four"
  );
  const s = (await invokeAgentTool(H, 'get_household_tax_status', {
    asOf: '2026-06-30',
  })) as Any;
  t.deepEqual(
    s.result.words.books,
    ['VN-S2b-HKD', 'VN-S2c-HKD', 'VN-S2d-HKD', 'VN-S2e-HKD'],
    'the tool names them'
  );
  t.deepEqual(
    await applying(H),
    HKD_BOOKS,
    'a household lists its books, no DNN, DN or DNSN'
  );
  t.end();
});

test('r131 S2b-HKD: revenue by business line, each group’s VAT; the VAT payable only; ties', async (t) => {
  const b = await book(H, 'VN-S2b-HKD', ...Y);
  t.deepEqual(
    brief(b, ['voucherNo', 'description', 'amount']),
    [
      [
        '1. Ngành nghề: Đồ uống',
        [
          ['entry', n.HD, 'Bán hàng – Khách Mẫu', M(30)],
          ['groupTotal', '', 'Tổng cộng (1)', M(30)],
          ['groupVat', '', 'Thuế GTGT', NO_GROUP],
        ],
      ],
      [
        '2. Ngành nghề: (chưa phân ngành nghề)',
        [
          ['entry', n.BAN, 'Bán lẻ', M(40)],
          ['groupTotal', '', 'Tổng cộng (2)', M(40)],
          ['groupVat', '', 'Thuế GTGT', NO_GROUP],
        ],
      ],
      [
        'Tổng số thuế GTGT phải nộp',
        [['payableVat', '', 'Tổng số thuế GTGT phải nộp', NO_GROUP]],
      ],
    ],
    "two groups, numbered totals, VAT only (the PIT is S2c-HKD's)"
  );
  t.ok(
    b.checks.every((c: Any) => c.ties),
    'ties to the ledger and the till'
  );
  t.end();
});

test('r131 S2c-HKD: revenue; six kinds of costs; (3) = (1) − (2); the PIT 0 on a loss (#136); ties', async (t) => {
  const b = await book(H, 'VN-S2c-HKD', ...Y);
  t.deepEqual(
    b.sections.map((s: Any) => [
      s.heading.slice(0, 8),
      s.rows.map((r: Any) => [r.kind, r.cells.amount]),
    ]),
    [
      [
        '1. Doanh',
        [
          ['entry', M(30)],
          ['entry', M(40)],
          ['groupTotal', M(70)],
        ],
      ],
      ['2. Chi p', [['groupTotal', M(104)]]],
      [
        'a) Chi p',
        [
          ['entry', M(80)],
          ['groupTotal', M(80)],
        ],
      ],
      [
        'b) Chi p',
        [
          ['entry', M(8)],
          ['groupTotal', M(8)],
        ],
      ],
      ['c) Chi p', [['groupTotal', '0.00']]],
      [
        'd) Chi p',
        [
          ['entry', M(6)],
          ['groupTotal', M(6)],
        ],
      ],
      [
        'đ) Chi p',
        [
          ['entry', M(1)],
          ['groupTotal', M(1)],
        ],
      ],
      [
        'e) Các k',
        [
          ['entry', M(2)],
          ['entry', M(3)],
          ['entry', M(4)],
          ['groupTotal', M(9)],
        ],
      ],
      ['3. Chênh', [['groupTotal', M(-34)]]],
      // #136 (task hh4): the rate is read; a loss pays none.
      ['4. Tổng ', [['payablePit', M(0)]]],
    ],
    'the rice used 80 (a), wages 8 (b), power 6 (d), interest 1 (đ); the fine 2 and the two taxes 3 + 4 in e; 70 − 104 = −34, a loss; the bank interest (515) is not line 1’s sales'
  );
  t.deepEqual(
    ties(b),
    [
      ['revenue-equals-ledger', true],
      ['costs-equal-ledger', true],
    ],
    'ties'
  );
  t.end();
});

test('r131 S2d-HKD: per item, out at the period’s weighted average; ties', async (t) => {
  const b = await book(H, 'VN-S2d-HKD', ...Y);
  t.deepEqual(
    brief(b, [
      'voucherNo',
      'unitPrice',
      'inQuantity',
      'inValue',
      'outQuantity',
      'outValue',
      'balanceQuantity',
      'balanceValue',
    ]),
    [
      [
        'Tên vật liệu, dụng cụ, sản phẩm, hàng hóa: Gạo Mẫu; Kho: Stores',
        [
          ['opening', '', '', '', '', '', '', '0', '0.00'],
          [
            'entry',
            n.MaterialReceipt,
            '20000.00',
            '10',
            M(200),
            '',
            '',
            '10',
            M(200),
          ],
          [
            'entry',
            n.MaterialIssue,
            '20000.00',
            '',
            '',
            '4',
            M(80),
            '6',
            M(120),
          ],
          ['total', '', '', '10', M(200), '4', M(80), '', ''],
          ['priceDifference', '', '', '', '', '', '0.00', '', ''],
          ['closing', '', '', '', '', '', '', '6', M(120)],
        ],
      ],
    ],
    'in 10 at 20; out 4 at the average 20'
  );
  t.deepEqual(ties(b), [['stock-value-equals-trial-balance', true]], 'ties');
  t.end();
});

test('r131 S2e-HKD: cash, then non-term deposits; in and out; ties', async (t) => {
  const b = await book(H, 'VN-S2e-HKD', ...Y);
  t.deepEqual(
    b.sections.map((s: Any) => [
      s.heading.split(':')[0],
      s.rows
        .filter((r: Any) => r.kind !== 'entry')
        .map((r: Any) => [r.cells.description, r.cells.inflow]),
    ]),
    [
      [
        'Tiền mặt',
        [
          ['Tiền mặt đầu kỳ', '0.00'],
          ['Tổng tiền thu vào trong kỳ', M(500 + 40)],
          ['Tổng tiền chi ra trong kỳ', ''],
          ['Tiền mặt tồn cuối kỳ', M(500 + 40 - 200 - 2 - 3)],
        ],
      ],
      [
        'Tiền gửi không kỳ hạn',
        [
          ['Tiền gửi đầu kỳ', '0.00'],
          ['Tổng gửi vào trong kỳ', M(200 + 1)],
          ['Tổng tiền rút ra trong kỳ', ''],
          ['Tiền gửi cuối kỳ', M(200 - 6 - 1 + 1)],
        ],
      ],
    ],
    "the form's rows, the balances in column 1"
  );
  t.ok(
    b.checks.every((c: Any) => c.ties),
    'ties'
  );
  t.end();
});

test('r131 S3a-HKD: one section per other tax; owed, paid, still owed; ties', async (t) => {
  const b = await book(H, 'VN-S3a-HKD', ...Y);
  t.deepEqual(
    b.sections.map((s: Any) => [
      s.account.code,
      s.rows.map((r: Any) => [
        r.kind,
        r.cells.description,
        r.cells.credit,
        r.cells.debit,
        r.cells.creditBalance,
      ]),
    ]),
    [
      [
        '3332',
        [
          ['opening', 'Số dư đầu kỳ', '', '', '0.00'],
          ['entry', 'Thuế TTĐB', M(3), '', M(3)],
          ['entry', 'Nộp thuế TTĐB', '', M(3), '0.00'],
          ['total', 'Tổng cộng', M(3), M(3), ''],
          ['closing', 'Số dư cuối kỳ', '', '', '0.00'],
        ],
      ],
      [
        '33381',
        [
          ['opening', 'Số dư đầu kỳ', '', '', '0.00'],
          ['entry', 'Thuế BVMT', M(4), '', M(4)],
          ['total', 'Tổng cộng', M(4), '0.00', ''],
          ['closing', 'Số dư cuối kỳ', '', '', M(4)],
        ],
      ],
    ],
    'excise owed and paid; environmental tax still owed'
  );
  t.ok(
    b.checks.every((c: Any) => c.ties),
    'ties'
  );
  t.end();
});

test('r131: the household page reads S2b-HKD for taxable income (it said "later" before)', async (t) => {
  const r = (await handleViewRequest(
    {
      method: 'GET',
      route: 'household',
      params: {},
      query: { from: '2026-01-01', to: '2026-12-31' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => H }
  )) as { status: number; payload: Any };
  const h = r.payload.household;
  t.deepEqual(
    [
      r.status,
      h.bookFor.book,
      h.book.book.id,
      h.parts.map((p: Any) => [p.status, p.book]),
    ],
    [200, 'VN-S2b-HKD', 'VN-S2b-HKD', [['taxableIncome', 'VN-S2b-HKD']]],
    'the status’s first book'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* #110: Circular 99's books                                            */
/* ------------------------------------------------------------------ */

let C: Fyo;
let D: Fyo;

test('setup: company C on Circular 99, company D on Circular 133', async (t) => {
  C = await company('tt99', 'Công ty Mẫu TT99 (synthetic)');
  D = await company('tt133', 'Công ty Mẫu TT133 (synthetic)');
  for (const f of [C, D]) {
    await f.doc
      .getNewDoc(ModelNameEnum.Party, { name: 'Khách Mẫu', role: 'Customer' })
      .sync();
    await journal(f, '2026-01-05', 'Góp vốn', [
      ['1111', 300],
      ['4111', -300],
    ]);
    await journal(f, '2026-01-06', 'Gửi tiền', [
      ['1121', 100],
      ['1111', -100],
    ]);
    await journal(f, '2026-02-01', 'Bán chịu', [
      ['131', 55, 'Khách Mẫu'],
      ['5111', -50],
      ['33311', -5],
    ]);
    await journal(f, '2026-02-20', 'Thu nợ', [
      ['1121', 55],
      ['131', -55, 'Khách Mẫu'],
    ]);
  }
  t.pass('posted');
  t.end();
});

test('r131: a tt99 company lists Circular 99’s seven, not Circular 133’s; a tt133 company the other way round', async (t) => {
  t.deepEqual(await applying(C), TT99_BOOKS, 'tt99');
  t.deepEqual(await applying(D), TT133_BOOKS, 'tt133');
  t.match(
    await refusal(C, { book: 'VN-S03a-DNN', fromDate: Y[0], toDate: Y[1] }),
    /VN-S03a-DNN is not for organization type tt99/,
    "Circular 133's journal is refused to a tt99 company"
  );
  t.end();
});

test('r131: each Circular 99 book has its form’s code, name, basis and columns, and reads as Circular 133’s', async (t) => {
  const pairs: [string, string, string, string[]][] = [
    [
      'VN-S03a-DN',
      'VN-S03a-DNN',
      'Sổ Nhật ký chung',
      ['A', 'B', 'C', 'D', 'E', 'G', 'H', '1', '2'],
    ],
    [
      'VN-S03b-DN',
      'VN-S03b-DNN',
      'Sổ Cái (dùng cho hình thức Nhật ký chung)',
      ['A', 'B', 'C', 'D', 'E', 'G', 'H', '1', '2'],
    ],
    [
      'VN-S07-DN',
      'VN-S04a-DNN',
      'Sổ quỹ tiền mặt',
      ['A', 'B', 'C', 'D', 'E', '1', '2', '3', 'G'],
    ],
    [
      'VN-S07a-DN',
      'VN-S04b-DNN',
      'Sổ kế toán chi tiết quỹ tiền mặt',
      ['A', 'B', 'C', 'D', 'E', 'F', '1', '2', '3', 'G'],
    ],
    [
      'VN-S08-DN',
      'VN-S05-DNN',
      'Sổ tiền gửi không kỳ hạn',
      ['A', 'B', 'C', 'D', 'E', '1', '2', '3', 'F'],
    ],
    [
      'VN-S21-DN',
      'VN-S09-DNN',
      'Sổ tài sản cố định',
      ['A', 'B', 'C', 'D', 'E', 'G', 'H', '1', '2', '3', '4', 'I', 'K', 'L'],
    ],
    [
      'VN-S31-DN',
      'VN-S12-DNN',
      'Sổ chi tiết thanh toán với người mua (người bán)',
      ['A', 'B', 'C', 'D', 'E', '1', '2', '3', '4', '5'],
    ],
  ];
  const ctx = { fyo: C, store: undefined } as Any;
  const args = { fromDate: Y[0], toDate: Y[1] };
  for (const [id, from, name, codes] of pairs) {
    const def = findBook(id)!;
    const form = id.replace(/^VN-/, '');
    t.deepEqual(
      [
        def.name.local,
        def.columns.map((c) => c.code),
        def.basis,
        def.source.url.includes('phu-luc-iii-thong-tu-99-2025'),
        /DNN|VCCI/.test(def.statusNote),
        def.appliesTo.organizationTypes,
      ],
      [
        name,
        codes,
        `Thông tư 99/2025/TT-BTC, Điều 12 khoản 2, Phụ lục III (Mẫu số ${form})`,
        true,
        false,
        ['tt99'],
      ],
      `${id}: the form's name, columns and basis; its note names no DNN form`
    );
    const mine = await evaluateBook(ctx, def, args);
    const theirs = await evaluateBook(ctx, findBook(from)!, args);
    t.deepEqual(
      [mine.sections, mine.checks],
      [theirs.sections, theirs.checks],
      `${id} reads as ${from}`
    );
  }
  const j = await book(C, 'VN-S03a-DN', ...Y);
  t.deepEqual(
    [
      j.sections[0].rows.filter((r: Any) => r.kind === 'entry').length,
      ties(j).every(([, x]: [string, boolean]) => x),
    ],
    [9, true],
    'the journal: nine rows, tied'
  );
  const s31 = await book(C, 'VN-S31-DN', ...Y);
  t.deepEqual(
    [s31.sections.length, s31.sections[0].heading, ties(s31)],
    [
      1,
      'Tài khoản: 131 – Phải thu của khách hàng; Đối tượng: Khách Mẫu',
      [['sections-equal-trial-balance', true]],
    ],
    'S31-DN: by account and party, tied'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* r131b (Product/UX r131 S2-1, S3): a status change mid-year            */
/* ------------------------------------------------------------------ */

let G: Fyo;

async function setStatus(fyo: Fyo, status: string, effectiveFrom: string) {
  return (
    (await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          householdTaxStatus: { status, effectiveFrom },
          approverId: 'Chủ Hộ Mẫu',
          approverKind: 'human',
          reason: 'đổi tình trạng thuế',
        },
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as { status: number }
  ).status;
}

test('setup r131b: household G, % of revenue from 01-01, PIT on taxable income from 07-01', async (t) => {
  G = await company('household', 'Hộ Mẫu 131b (synthetic)');
  t.deepEqual(
    [
      await setStatus(G, 'revenuePercent', '2026-01-01'),
      await setStatus(G, 'taxableIncome', '2026-07-01'),
    ],
    [200, 200],
    'both statuses set'
  );
  await journal(G, '2026-01-02', 'Góp vốn', [
    ['1111', 500],
    ['4111', -500],
  ]);
  await journal(G, '2026-03-01', 'Bán lẻ tháng 3', [
    ['1111', 100],
    ['5111', -100],
  ]);
  await journal(G, '2026-08-01', 'Bán lẻ tháng 8', [
    ['1111', 30],
    ['5111', -30],
  ]);
  await journal(G, '2026-08-02', 'Tiền điện', [
    ['6422', 5],
    ['1111', -5],
  ]);
  // Two till closings' entries moving cash to the bank: one with
  // Pacioli's own English remark, one the company wrote over.
  const close1 = await journal(
    G,
    '2026-08-03',
    'Till session TILL-G1 closing; cash out ₫ 20.000,00 to 1121 - Tiền Việt Nam',
    [
      ['1121', 20],
      ['1111', -20],
    ]
  );
  const close2 = await journal(G, '2026-08-04', 'Nộp tiền quầy vào ngân hàng', [
    ['1121', 10],
    ['1111', -10],
  ]);
  // The sessions themselves (the entry links one), written as rows.
  for (const name of ['TILL-G1', 'TILL-G2'])
    await G.db.insert('TillSession', {
      name,
      cashier: 'Thu Ngân Mẫu',
      status: 'closed',
      cashAccount: await leaf(G, '1111'),
      openedAt: new Date('2026-08-03T08:00:00'),
      created: new Date(),
      createdBy: 'test',
      modified: new Date(),
      modifiedBy: 'test',
    });
  await G.db.update(ModelNameEnum.JournalEntry, {
    name: close1,
    tillSession: 'TILL-G1',
  });
  await G.db.update(ModelNameEnum.JournalEntry, {
    name: close2,
    tillSession: 'TILL-G2',
  });
  n.G_CLOSE1 = close1;
  t.end();
});

test('r131b: the list says which HKD books a status of the year keeps, and the days each is kept on', async (t) => {
  const list = (
    (await invokeAgentTool(G, 'list_accounting_books', { asOf: '2026-12-31' }))
      .result as Any
  ).books;
  const first = { from: '2026-01-01', to: '2026-06-30' };
  const second = { from: '2026-07-01', to: '2026-12-31' };
  t.deepEqual(
    list
      .filter((b: Any) => b.id.endsWith('-HKD'))
      .map((b: Any) => [b.id, b.applies, b.kept, b.days]),
    [
      ['VN-S1a-HKD', true, false, null],
      ['VN-S2a-HKD', true, true, first],
      ['VN-S2b-HKD', true, true, second],
      ['VN-S2c-HKD', true, true, second],
      ['VN-S2d-HKD', true, true, second],
      ['VN-S2e-HKD', true, true, second],
      // Art. 7: on top of any status, all year (HOUSEHOLD_OTHER_TAXES_BOOKS).
      ['VN-S3a-HKD', true, true, null],
    ],
    'S1a not kept; S2a on the first half; S2b–S2e on the second; S3a all year'
  );
  t.deepEqual(
    list
      .filter((b: Any) => !b.id.endsWith('-HKD'))
      .filter((b: Any) => 'days' in b)
      .map((b: Any) => b.id),
    [],
    'no other book has days'
  );
  const d = (
    (await invokeAgentTool(D, 'list_accounting_books', { asOf: '2026-12-31' }))
      .result as Any
  ).books;
  t.deepEqual(
    d
      .filter((b: Any) => b.id.endsWith('-HKD'))
      .map((b: Any) => [b.id, 'kept' in b, 'days' in b]),
    HKD_BOOKS.map((id) => [id, false, false]),
    'a company that is not a household: no kept or days on the HKD books'
  );
  t.end();
});

test('r131b: S2c-HKD over its status days is the PIT base of those days, not the year’s', async (t) => {
  const line = async (from: string, to: string) =>
    (await book(G, 'VN-S2c-HKD', from, to)).sections
      .filter((s: Any) => /^[123]\. /.test(s.heading))
      .map((s: Any) => [
        s.heading.slice(0, 2),
        s.rows.find((r: Any) => r.kind === 'groupTotal').cells.amount,
      ]);
  t.deepEqual(
    await line('2026-07-01', '2026-12-31'),
    [
      ['1.', M(30)],
      ['2.', M(5)],
      ['3.', M(25)],
    ],
    'the taxable-income days: (3) = 30 − 5'
  );
  t.deepEqual(
    (await line(...Y))[0],
    ['1.', M(130)],
    'the year would take the % of revenue half’s 100 in'
  );
  t.end();
});

test('r131b: the household page lists the status’s other books under S2b-HKD, by part', async (t) => {
  const r = (await handleViewRequest(
    {
      method: 'GET',
      route: 'household',
      params: {},
      query: { from: '2026-01-01', to: '2026-12-31' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => G }
  )) as { status: number; payload: Any };
  t.deepEqual(
    r.payload.household.parts.map((p: Any) => [
      p.from,
      p.to,
      p.book,
      p.otherBooks.map((b: Any) => [b.id, b.name.local]),
    ]),
    [
      ['2026-01-01', '2026-06-30', 'VN-S2a-HKD', []],
      [
        '2026-07-01',
        '2026-12-31',
        'VN-S2b-HKD',
        ['VN-S2c-HKD', 'VN-S2d-HKD', 'VN-S2e-HKD'].map((id) => [
          id,
          findBook(id)!.name.local,
        ]),
      ],
    ],
    'S2c, S2d and S2e-HKD under S2b-HKD, on its part’s days'
  );
  t.end();
});

test('r131b: a till closing’s English remark is said in the book’s own words; the company’s own kept', async (t) => {
  const b = await book(G, 'VN-S2e-HKD', '2026-08-01', '2026-08-31');
  const words = b.sections.flatMap((s: Any) =>
    s.rows
      .filter((r: Any) => r.kind === 'entry')
      .map((r: Any) => r.cells.description)
  );
  t.ok(
    words.includes('Kết thúc phiên bán hàng tại quầy TILL-G1'),
    'Pacioli’s remark: the book’s words'
  );
  t.ok(
    words.includes('Nộp tiền quầy vào ngân hàng'),
    'the company’s remark: kept'
  );
  t.notOk(
    words.some((w: string) => /Till session/.test(w)),
    'no English remark in the book'
  );
  const plain = await remarksOf(G, [
    { referenceType: ModelNameEnum.JournalEntry, referenceName: n.G_CLOSE1 },
  ]);
  t.ok(
    /^Till session TILL-G1 closing/.test(
      plain.get(`${ModelNameEnum.JournalEntry}:${n.G_CLOSE1}`) ?? ''
    ),
    'outside the books (the ledger), the remark as written'
  );
  t.end();
});

test('close', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
