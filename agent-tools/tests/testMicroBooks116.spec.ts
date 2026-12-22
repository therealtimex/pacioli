/**
 * #116 round 116-2 (lead core2-task r126): a micro-enterprise's books
 * under Circular 58/2026 (TT58), as views over the ledger of the TT133
 * chart it keeps underneath. Synthetic companies only (rule 9).
 *
 * - S2d-DNSN, Sổ chi tiết tiền (kind e): cash (111) and non-term deposits
 *   (112) in two parts, each section's opening and closing in column 1,
 *   the money in and out on rows of their own; each section ties to the
 *   trial balance.
 * - S3b-DNSN, Sổ theo dõi nghĩa vụ thuế GTGT (kind b): input (133) against
 *   output (33311); the deduction in no column; payments and refunds on
 *   their rows; the opening and closing (carried or payable) tie to the
 *   trial balance.
 * - The group: a book is read over the days its group keeps it; it
 *   switches on the group's day mid-period, opening at the balance carried
 *   in; a period it is kept on no day is refused; a TT132 fiscal year's
 *   span carries Q-116-2's note.
 * - Coverage (#116's "done when"): per span, the group's books and the
 *   entries none of them takes.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { pinClock } from 'tests/pinClock';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { AgentToolError } from 'agent-tools/errors';
import { invokeAgentTool } from 'agent-tools/invoke';
import { microBooksCoverage } from 'agent-tools/books/microSpans';
import { bookIssues, evaluateBook } from 'agent-tools/books/engine';
import { findBook } from 'regional/books';
import { MICRO_GROUPS, MICRO_REGIMES } from 'regional/vnMicro';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

// Written around 2027: groups, books and returns are dated in it (task ck1, #152).
pinClock('2027-06-15T12:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-microbooks116-0123456';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

const M = (n: number) => `${n * 1000}.00`;

/** Closed in the last test, whatever fails before it (else tape hangs). */
const opened: Fyo[] = [];

async function company(organizationType = 'micro'): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'DN Siêu Nhỏ Mẫu (synthetic)',
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    organizationType,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const setGroup = (fyo: Fyo, vat: string, cit: string, effectiveFrom: string) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        microTaxGroup: { vat, cit, effectiveFrom },
        approverId: 'Chủ DN Mẫu',
        approverKind: 'human',
        reason: `group ${vat}/${cit} from ${effectiveFrom}`,
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

/** The posting account for a code: itself, or its first leaf. */
async function leaf(fyo: Fyo, code: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'isGroup'],
    filters: { accountNumber: code },
  })) as { name: string; isGroup: unknown }[];
  let name = rows[0].name;
  for (;;) {
    const isGroup = (await fyo.getValue(
      ModelNameEnum.Account,
      name,
      'isGroup'
    )) as unknown;
    if (!isGroup) return name;
    const kids = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { parentAccount: name },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    name = kids[0].name;
  }
}

/** A posted journal entry; lines are [code, + debit / − credit, in thousands]. */
async function journal(
  fyo: Fyo,
  date: string,
  remark: string,
  lines: [string, number][],
  entryType = 'Journal Entry'
): Promise<string> {
  const accounts = [];
  for (const [code, v] of lines)
    accounts.push({
      account: await leaf(fyo, code),
      debit: fyo.pesa(v > 0 ? v * 1000 : 0),
      credit: fyo.pesa(v < 0 ? -v * 1000 : 0),
    });
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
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

const cells = (b: Any, keys: string[]) =>
  b.sections.map((s: Any) => [
    s.heading,
    s.rows.map((r: Any) => [r.kind, ...keys.map((k) => r.cells[k])]),
  ]);
const ties = (b: Any) => b.checks.map((c: Any) => [c.id, c.ties]);

/* ------------------------------------------------------------------ */
/* Company A: group 4 (VAT by deduction, CIT on taxable income) from   */
/* 2026-06-01, a TT132 fiscal year; 2027 is on TT58.                    */
/* ------------------------------------------------------------------ */

let A: Fyo;
const docs: Record<string, string> = {};

test('setup: company A, group 4 from 2026-06-01', async (t) => {
  A = await company();
  // tools r147: the owner can no longer set a group in a Circular 132
  // year (it's refused, TT132_YEAR). A's row is one recorded before that
  // rule, as a company may already hold: written as the setter wrote it,
  // so the reads below still pin how such a row reads.
  const g = await setGroup(A, 'deduction', 'taxableIncome', '2026-06-01');
  t.equal(
    g.payload.details?.reason,
    'TT132_YEAR',
    'the setter now refuses it (tools r147)'
  );
  await A.doc
    .getNewDoc('MicroTaxGroup', {
      vat: 'deduction',
      cit: 'taxableIncome',
      effectiveFrom: '2026-06-01',
      approverId: 'Chủ DN Mẫu',
      reason: 'group deduction/taxableIncome from 2026-06-01 (before r147)',
    })
    .sync();
  docs.capital = await journal(A, '2026-06-10', 'Góp vốn (synthetic)', [
    ['1111', 50],
    ['1121', 200],
    ['1331', 5],
    ['4111', -255],
  ]);
  docs.buy = await journal(A, '2027-01-05', 'Mua hàng NCC Mẫu', [
    ['156', 100],
    ['1331', 10],
    ['1121', -110],
  ]);
  docs.sell = await journal(A, '2027-01-10', 'Bán lẻ thu tiền mặt', [
    ['1111', 330],
    ['5111', -300],
    ['33311', -30],
  ]);
  docs.back = await journal(A, '2027-01-15', 'Hàng bán bị trả lại', [
    ['5111', 50],
    ['33311', 5],
    ['1111', -55],
  ]);
  docs.deduct = await journal(A, '2027-01-31', 'Khấu trừ thuế GTGT', [
    ['33311', 15],
    ['1331', -15],
  ]);
  docs.pay = await journal(A, '2027-02-10', 'Nộp thuế GTGT', [
    ['33311', 10],
    ['1121', -10],
  ]);
  docs.credit = await journal(A, '2027-03-01', 'Dịch vụ mua chịu', [
    ['6422', 80],
    ['1331', 8],
    ['331', -88],
  ]);
  docs.refund = await journal(A, '2027-03-02', 'Hoàn thuế GTGT', [
    ['1121', 3],
    ['1331', -3],
  ]);
  docs.gold = await journal(A, '2027-03-04', 'Mua vàng tiền tệ', [
    ['1123', 20],
    ['4118', -20],
  ]);
  docs.accrual = await journal(A, '2027-03-05', 'Chi phí phải trả', [
    ['6422', 7],
    ['331', -7],
  ]);
  t.end();
});

test('the definitions are valid; list_accounting_books says they apply to a micro company only', async (t) => {
  for (const id of [
    'VN-S1-DNSN',
    'VN-S2a-DNSN',
    'VN-S2b-DNSN',
    'VN-S2c-DNSN',
    'VN-S2d-DNSN',
    'VN-S3a-DNSN',
    'VN-S3b-DNSN',
    'VN-S4a-DNSN',
    'VN-S4b-DNSN',
    'VN-S4c-DNSN',
    'VN-S4d-DNSN',
  ])
    t.deepEqual(bookIssues(findBook(id)!), [], `${id}: no issues`);
  // tools r147c: A's group 4 (recorded from 2026-06-01) applies from
  // 2027-01-01, its first Circular 58 year: read on a day it applies.
  const listed = (
    await invokeAgentTool(A, 'list_accounting_books', { asOf: '2027-03-31' })
  ).result as Any;
  const of = (id: string) => listed.books.find((b: Any) => b.id === id);
  t.deepEqual(
    [of('VN-S2d-DNSN')?.applies, of('VN-S3b-DNSN')?.applies],
    [true, true],
    'micro: both apply'
  );
  // tools r144b (Product/UX S4): the group in words beside its number, for
  // the pages' "Tax group 4 (…)".
  t.deepEqual(
    [listed.micro.group, listed.micro.groupWords],
    [4, MICRO_GROUPS.find((g) => g.group === 4)!.words],
    'the micro block: group 4 (VAT by deduction, CIT on taxable income), in words'
  );
  const tt133 = await company('tt133');
  const other = (await invokeAgentTool(tt133, 'list_accounting_books', {}))
    .result as Any;
  t.deepEqual(
    other.books
      .filter((b: Any) => b.id.endsWith('-DNSN'))
      .map((b: Any) => [b.id, b.applies]),
    [
      ['VN-S1-DNSN', false],
      ['VN-S2a-DNSN', false],
      ['VN-S2b-DNSN', false],
      ['VN-S2c-DNSN', false],
      ['VN-S2d-DNSN', false],
      ['VN-S3a-DNSN', false],
      ['VN-S3b-DNSN', false],
      // core2 116-4: the optional books.
      ['VN-S4a-DNSN', false],
      ['VN-S4b-DNSN', false],
      ['VN-S4c-DNSN', false],
      ['VN-S4d-DNSN', false],
    ],
    'tt133: none applies'
  );
  t.end();
});

test('S2d-DNSN: cash and non-term deposits in two parts; each ties', async (t) => {
  const b = await book(A, 'VN-S2d-DNSN', '2027-01-01', '2027-03-31');
  t.deepEqual(
    [b.book.status, b.columns.map((c: Any) => [c.key, c.code])],
    [
      'preview',
      [
        ['voucherNo', 'A'],
        ['voucherDate', 'B'],
        ['description', 'C'],
        ['inflow', '1'],
        ['outflow', '2'],
      ],
    ],
    'preview; columns A, B, C, 1, 2'
  );
  const got = cells(b, ['voucherNo', 'description', 'inflow', 'outflow']);
  t.equal(got.length, 2, 'two sections: the cash fund, the bank account');
  t.deepEqual(
    [got[0][0], got[1][0]],
    [
      'Tiền mặt: 1111 – Tiền Việt Nam',
      'Tiền gửi không kỳ hạn: 1121 – Tiền Việt Nam',
    ],
    'the parts and their accounts'
  );
  t.deepEqual(
    got[0][1],
    [
      ['opening', '', 'Tiền mặt tồn đầu kỳ', M(50), ''],
      ['entry', docs.sell, 'Bán lẻ thu tiền mặt', M(330), ''],
      ['entry', docs.back, 'Hàng bán bị trả lại', '', M(55)],
      ['totalIn', '', 'Tổng tiền thu vào trong kỳ', M(330), ''],
      ['totalOut', '', 'Tổng tiền chi ra trong kỳ', '', M(55)],
      ['closing', '', 'Tiền mặt tồn cuối kỳ', M(325), ''],
    ],
    'cash: 50 + 330 − 55 = 325'
  );
  t.deepEqual(
    got[1][1],
    [
      ['opening', '', 'Tiền gửi tồn đầu kỳ', M(200), ''],
      ['entry', docs.buy, 'Mua hàng NCC Mẫu', '', M(110)],
      ['entry', docs.pay, 'Nộp thuế GTGT', '', M(10)],
      ['entry', docs.refund, 'Hoàn thuế GTGT', M(3), ''],
      ['totalIn', '', 'Tổng tiền gửi vào trong kỳ', M(3), ''],
      ['totalOut', '', 'Tổng tiền rút ra trong kỳ', '', M(120)],
      ['closing', '', 'Tiền gửi tồn cuối kỳ', M(83), ''],
    ],
    'deposits: 200 + 3 − 120 = 83'
  );
  t.deepEqual(ties(b), [['sections-equal-trial-balance', true]], 'ties');
  t.deepEqual(
    [
      b.micro.spans.map((s: Any) => [
        s.fromDate,
        s.toDate,
        s.groups,
        s.regime,
        s.regimeNote,
      ]),
      b.micro.note,
    ],
    [[['2027-01-01', '2027-03-31', [4], 'TT58', null]], null],
    'kept the whole period, group 4, TT58'
  );
  t.end();
});

test('S3b-DNSN: input against output; the deduction in no column; paid and refunded; ties', async (t) => {
  const b = await book(A, 'VN-S3b-DNSN', '2027-01-01', '2027-03-31');
  t.deepEqual(
    b.columns.map((c: Any) => [c.key, c.code]),
    [
      ['voucherNo', 'A'],
      ['voucherDate', 'B'],
      ['description', 'C'],
      ['vatInput', '1'],
      ['vatOutput', '2'],
    ],
    'columns A, B, C, 1, 2'
  );
  t.deepEqual(
    cells(b, ['voucherNo', 'description', 'vatInput', 'vatOutput']),
    [
      [
        '',
        [
          ['opening', '', 'Số dư đầu kỳ', '', ''],
          [
            'openingCarried',
            '',
            'Số thuế GTGT còn được khấu trừ hoặc được hoàn đầu kỳ',
            M(5),
            '',
          ],
          ['openingPayable', '', 'Số thuế GTGT còn phải nộp đầu kỳ', '', M(0)],
          ['movements', '', 'Số phát sinh trong kỳ', '', ''],
          ['entry', docs.buy, 'Mua hàng NCC Mẫu', M(10), ''],
          ['entry', docs.sell, 'Bán lẻ thu tiền mặt', '', M(30)],
          ['entry', docs.back, 'Hàng bán bị trả lại', '', M(-5)],
          ['entry', docs.credit, 'Dịch vụ mua chịu', M(8), ''],
          ['total', '', 'Cộng số phát sinh trong kỳ', M(18), M(25)],
          ['payable', '', 'Tổng số thuế GTGT phải nộp trong kỳ (2)', '', M(7)],
          ['paid', '', 'Số thuế GTGT đã nộp trong kỳ (3)', '', M(10)],
          ['entry', docs.pay, 'Nộp thuế GTGT', '', M(10)],
          ['refunded', '', 'Số thuế GTGT đã được hoàn trong kỳ (4)', M(3), ''],
          ['entry', docs.refund, 'Hoàn thuế GTGT', M(3), ''],
          ['closing', '', 'Số dư cuối kỳ', '', ''],
          [
            'closingCarried',
            '',
            'Số thuế GTGT còn được khấu trừ hoặc được hoàn cuối kỳ',
            M(5),
            '',
          ],
          ['closingPayable', '', 'Số thuế GTGT còn phải nộp cuối kỳ', '', M(0)],
        ],
      ],
    ],
    '5 carried + 18 in − 25 out + 10 paid − 3 refunded = 5 carried; the deduction is in no row'
  );
  t.deepEqual(
    [b.sections[0].alsoReads, ties(b)],
    [
      [{ referenceType: 'JournalEntry', referenceName: docs.deduct }],
      [['vat-position-equals-trial-balance', true]],
    ],
    'the deduction is read, not shown; the position ties'
  );
  // January alone: payable at the end of the month.
  const jan = await book(A, 'VN-S3b-DNSN', '2027-01-01', '2027-01-31');
  const row = (k: string) =>
    jan.sections[0].rows.find((r: Any) => r.kind === k).cells;
  t.deepEqual(
    [
      row('payable').vatOutput,
      row('closingCarried').vatInput,
      row('closingPayable').vatOutput,
      ties(jan),
    ],
    [M(15), M(0), M(10), [['vat-position-equals-trial-balance', true]]],
    'January: 25 − 10 = 15 due; 5 + 10 − 25 = 10 payable at the end'
  );
  // Input above output: the difference in column 1.
  const mar = await book(A, 'VN-S3b-DNSN', '2027-03-01', '2027-03-31');
  const m = (k: string) =>
    mar.sections[0].rows.find((r: Any) => r.kind === k).cells;
  t.deepEqual(
    [
      m('payable').vatInput,
      m('payable').vatOutput,
      m('openingPayable').vatOutput,
    ],
    [M(8), '', M(0)],
    'March: input 8, output 0: 8 in column 1; opened at 0'
  );
  t.end();
});

test('2026 (tools r147c, the lead’s call): the group recorded from 2026-06-01 applies from 2027-01-01, A’s first Circular 58 year', async (t) => {
  let err: Any = null;
  try {
    await book(A, 'VN-S2d-DNSN', '2026-01-01', '2026-12-31');
  } catch (e) {
    err = e;
  }
  t.ok(err instanceof AgentToolError, '2026: refused');
  t.deepEqual(
    [err?.code, err?.details?.reason, err?.details?.groups],
    ['BUSINESS_RULE_VIOLATION', 'BOOK_NOT_KEPT', [2, 4]],
    'not kept in 2026: no group applies in a Circular 132 year'
  );
  const across = await book(A, 'VN-S2d-DNSN', '2026-06-01', '2027-03-31');
  t.deepEqual(
    across.micro.spans.map((s: Any) => [
      s.fromDate,
      s.toDate,
      s.groups,
      s.regime,
    ]),
    [['2027-01-01', '2027-03-31', [4], 'TT58']],
    'a period from the recorded day: read from 2027-01-01 only'
  );
  t.end();
});

test("coverage: the entries none of group 4's books takes", async (t) => {
  const cov = await microBooksCoverage(
    { fyo: A, store: undefined as Any },
    { fromDate: '2027-01-01', toDate: '2027-03-31' }
  );
  t.deepEqual(
    cov.spans.map((s) => [
      s.fromDate,
      s.toDate,
      s.group,
      s.books.map((b) => [b.id, b.built]),
      s.untaken.map((u) => [u.referenceName, u.date]),
    ]),
    [
      [
        '2027-01-01',
        '2027-03-31',
        4,
        [
          ['VN-S2b-DNSN', true],
          ['VN-S2c-DNSN', true],
          ['VN-S2d-DNSN', true],
          ['VN-S3b-DNSN', true],
        ],
        [[docs.gold, '2027-03-04']],
      ],
    ],
    'the monetary gold (not money in S2d) is in no book; 116-3: the accrual (6422 against 331) is now in S2b (d)'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Company B: group 1 from 2027-01-01, group 2 from 2027-02-01.        */
/* ------------------------------------------------------------------ */

test('the group switches mid-period: S2d from its day, opening at the balance carried in', async (t) => {
  const B = await company();
  await setGroup(B, 'revenuePercent', 'revenuePercent', '2027-01-01');
  const two = await setGroup(
    B,
    'revenuePercent',
    'taxableIncome',
    '2027-02-01'
  );
  t.equal(two.status, 200, 'group 2 from 2027-02-01');
  await journal(B, '2027-01-03', 'Góp vốn', [
    ['1111', 40],
    ['4111', -40],
  ]);
  await journal(B, '2027-01-20', 'Bán lẻ tháng 1', [
    ['1111', 12],
    ['5111', -12],
  ]);
  const feb = await journal(B, '2027-02-05', 'Chi tiền điện', [
    ['6422', 2],
    ['1111', -2],
  ]);
  const b = await book(B, 'VN-S2d-DNSN', '2027-01-01', '2027-03-31');
  t.deepEqual(
    [
      b.micro.spans.map((s: Any) => [s.fromDate, s.toDate, s.groups]),
      cells(b, ['voucherNo', 'inflow', 'outflow']),
      ties(b),
    ],
    [
      [['2027-02-01', '2027-03-31', [2]]],
      [
        [
          `Từ ngày 2027-02-01 đến ngày 2027-03-31; ${
            b.sections[0].heading.split('; ')[1]
          }`,
          [
            ['opening', '', M(52), ''],
            ['entry', feb, '', M(2)],
            ['totalIn', '', M(0), ''],
            ['totalOut', '', '', M(2)],
            ['closing', '', M(50), ''],
          ],
        ],
      ],
      [['sections-equal-trial-balance', true]],
    ],
    "kept from group 2's day: opens at 40 + 12 = 52, January's rows are not in it"
  );
  t.ok(b.micro.note?.en.includes('2027-02-01 – 2027-03-31'), 'the note');
  let err: Any = null;
  try {
    await book(B, 'VN-S3b-DNSN', '2027-01-01', '2027-03-31');
  } catch (e) {
    err = e;
  }
  t.deepEqual(
    [err?.details?.reason, err?.details?.spans?.map((s: Any) => s.group)],
    ['BOOK_NOT_KEPT', [1, 2]],
    'S3b: groups 1 and 2 do not keep it'
  );
  // Group 3 then 4: both keep S3b, one span, no note.
  await setGroup(B, 'deduction', 'revenuePercent', '2027-04-01');
  await setGroup(B, 'deduction', 'taxableIncome', '2027-05-01');
  const s3b = await book(B, 'VN-S3b-DNSN', '2027-04-01', '2027-06-30');
  t.deepEqual(
    [
      s3b.micro.spans.map((s: Any) => [s.fromDate, s.toDate, s.groups]),
      s3b.micro.note,
    ],
    [[['2027-04-01', '2027-06-30', [3, 4]]], null],
    'groups 3 then 4: one span'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Kind (a): the revenue books with the tax due (S1, S2a, S3a)          */
/* ------------------------------------------------------------------ */

const RATE = 'Chưa xác định tỷ lệ % của ngành nghề này';
const rowsOf = (b: Any) =>
  b.sections.map((s: Any) => [
    s.heading,
    s.rows.map((r: Any) => [
      r.kind,
      r.cells.voucherNo,
      r.cells.description,
      r.cells.amount,
    ]),
  ]);

test('S1-DNSN (group 1): revenue by business line, each group with its total and tax rows; the tax payable from the ledger', async (t) => {
  const C = await company();
  await setGroup(C, 'revenuePercent', 'revenuePercent', '2027-01-01');
  for (const [name, rate, line, code] of [
    ['Cà Phê Mẫu', 10000, 'Đồ uống', '5111'],
    ['Sửa Chữa Mẫu', 50000, 'Dịch vụ', '5113'],
  ] as const)
    await C.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: C.pesa(rate),
        for: 'Sales',
        itemType: code === '5113' ? 'Service' : 'Product',
        incomeAccount: await leaf(C, code),
        businessLine: line,
      })
      .sync();
  await C.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'KH Mẫu (synthetic)',
      role: 'Customer',
      defaultAccount: await leaf(C, '131'),
    })
    .sync();
  const inv = C.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'KH Mẫu (synthetic)',
    account: await leaf(C, '131'),
    date: '2027-01-08',
    items: [
      { item: 'Cà Phê Mẫu', quantity: 3, rate: C.pesa(10000) },
      { item: 'Sửa Chữa Mẫu', quantity: 1, rate: C.pesa(50000) },
    ],
  });
  await inv.sync();
  await inv.submit();
  const cash = await journal(C, '2027-01-20', 'Bán lẻ không hóa đơn', [
    ['1111', 20],
    ['5118', -20],
  ]);
  await journal(C, '2027-01-31', 'Thuế GTGT tháng 1', [
    ['6422', 2],
    ['33311', -2],
  ]);
  await journal(C, '2027-01-31', 'Thuế TNDN tháng 1', [
    ['821', 1],
    ['3334', -1],
  ]);
  await journal(C, '2027-02-10', 'Nộp thuế GTGT', [
    ['33311', 2],
    ['1121', -2],
  ]);
  const b = await book(C, 'VN-S1-DNSN', '2027-01-01', '2027-03-31');
  const heading = 'Nhóm hàng hóa, dịch vụ, ngành nghề';
  t.deepEqual(
    rowsOf(b),
    [
      [
        `1. ${heading}: Dịch vụ`,
        [
          ['entry', inv.name, 'Bán hàng – KH Mẫu (synthetic)', M(50)],
          ['groupTotal', '', 'Tổng cộng (1)', M(50)],
          ['groupVat', '', 'Thuế GTGT', RATE],
          ['groupCit', '', 'Thuế TNDN', RATE],
        ],
      ],
      [
        `2. ${heading}: Đồ uống`,
        [
          ['entry', inv.name, 'Bán hàng – KH Mẫu (synthetic)', M(30)],
          ['groupTotal', '', 'Tổng cộng (2)', M(30)],
          ['groupVat', '', 'Thuế GTGT', RATE],
          ['groupCit', '', 'Thuế TNDN', RATE],
        ],
      ],
      [
        `3. ${heading}: (chưa phân ngành nghề)`,
        [
          ['entry', cash, 'Bán lẻ không hóa đơn', M(20)],
          ['groupTotal', '', 'Tổng cộng (3)', M(20)],
          ['groupVat', '', 'Thuế GTGT', RATE],
          ['groupCit', '', 'Thuế TNDN', RATE],
        ],
      ],
      [
        '',
        [
          ['payable', '', 'Tổng số thuế GTGT phải nộp', M(2)],
          ['payable', '', 'Tổng số thuế TNDN phải nộp', M(1)],
        ],
      ],
    ],
    'three groups (the item\'s line; no item last), "Tổng cộng (n)"; the tax payable is what was posted, the payment left out'
  );
  t.deepEqual(
    ties(b),
    [
      ['revenue-equals-ledger', true],
      ['revenue-equals-till-plus-other', true],
      ['tax-due-equals-trial-balance', true],
    ],
    'revenue = 511; the tax due = 33311 and 3334'
  );
  t.deepEqual(
    (
      await microBooksCoverage(
        { fyo: C, store: undefined as Any },
        { fromDate: '2027-01-01', toDate: '2027-03-31' }
      )
    ).spans.map((s) => [
      s.group,
      s.books,
      s.untaken.map((u) => u.referenceName),
    ]),
    [[1, [{ id: 'VN-S1-DNSN', built: true }], []]],
    'group 1: S1 takes every entry, the tax and its payment included'
  );
  t.end();
});

test('S2a-DNSN (group 2) and S3a-DNSN (group 3): (1) + (2) − (3) = (4), tied to 33311 and 3334', async (t) => {
  const D = await company();
  await setGroup(D, 'revenuePercent', 'taxableIncome', '2027-01-01');
  await setGroup(D, 'deduction', 'revenuePercent', '2027-04-01');
  await journal(D, '2027-01-10', 'Dịch vụ tháng 1', [
    ['1111', 100],
    ['5113', -100],
  ]);
  await journal(D, '2027-01-31', 'Thuế GTGT tháng 1', [
    ['6422', 5],
    ['33311', -5],
  ]);
  const feb = await journal(D, '2027-02-15', 'Dịch vụ tháng 2', [
    ['1111', 40],
    ['5113', -40],
  ]);
  await journal(D, '2027-02-28', 'Thuế GTGT tháng 2', [
    ['6422', 2],
    ['33311', -2],
  ]);
  await journal(D, '2027-03-10', 'Nộp thuế GTGT tháng 1', [
    ['33311', 5],
    ['1121', -5],
  ]);
  const apr = await journal(D, '2027-04-20', 'Dịch vụ tháng 4', [
    ['1111', 60],
    ['5113', -60],
  ]);
  await journal(D, '2027-04-30', 'Thuế TNDN tạm tính', [
    ['821', 1],
    ['3334', -1],
  ]);
  await journal(D, '2027-05-05', 'Nộp thuế TNDN', [
    ['3334', 1],
    ['1111', -1],
  ]);
  const group = 'A. Nhóm hàng hóa, dịch vụ, ngành nghề: (chưa phân ngành nghề)';
  const s2a = await book(D, 'VN-S2a-DNSN', '2027-02-01', '2027-03-31');
  t.deepEqual(
    [rowsOf(s2a), ties(s2a)],
    [
      [
        [
          '',
          [
            [
              'openingPayable',
              '',
              'Số thuế GTGT còn phải nộp đầu kỳ (1)',
              M(5),
            ],
            ['movements', '', 'Số phát sinh trong kỳ', ''],
          ],
        ],
        [
          group,
          [
            ['entry', feb, 'Dịch vụ tháng 2', M(40)],
            ['groupTotal', '', 'Tổng cộng (1)', M(40)],
            ['groupVat', '', 'Thuế GTGT', RATE],
          ],
        ],
        [
          '',
          [
            ['payable', '', 'Tổng số thuế GTGT phải nộp trong kỳ (2)', M(2)],
            ['paid', '', 'Số thuế GTGT đã nộp trong kỳ (3)', M(5)],
            [
              'closingPayable',
              '',
              'Số thuế GTGT còn phải nộp cuối kỳ {(4) = (1) + (2) – (3)}',
              M(2),
            ],
          ],
        ],
      ],
      [
        ['revenue-equals-ledger', true],
        ['revenue-equals-till-plus-other', true],
        ['tax-due-equals-trial-balance', true],
      ],
    ],
    'S2a: 5 + 2 − 5 = 2; lettered groups'
  );
  const s3a = await book(D, 'VN-S3a-DNSN', '2027-04-01', '2027-06-30');
  t.deepEqual(
    [rowsOf(s3a), ties(s3a).pop()],
    [
      [
        [
          '',
          [
            [
              'openingPayable',
              '',
              'Số thuế TNDN còn phải nộp đầu kỳ (1)',
              M(0),
            ],
            ['movements', '', 'Số phát sinh trong kỳ', ''],
          ],
        ],
        [
          group,
          [
            ['entry', apr, 'Dịch vụ tháng 4', M(60)],
            ['groupTotal', '', 'Tổng cộng (1)', M(60)],
            ['groupCit', '', 'Thuế TNDN', RATE],
          ],
        ],
        [
          '',
          [
            ['payable', '', 'Tổng số thuế TNDN phải nộp trong kỳ (2)', M(1)],
            ['paid', '', 'Số thuế TNDN đã nộp trong kỳ (3)', M(1)],
            [
              'closingPayable',
              '',
              'Số thuế TNDN còn phải nộp cuối kỳ {(4) = (1) + (2) – (3)}',
              M(0),
            ],
          ],
        ],
      ],
      ['tax-due-equals-trial-balance', true],
    ],
    'S3a: 0 + 1 − 1 = 0'
  );
  // Over the half year, S2a is kept to the group change only.
  const half = await book(D, 'VN-S2a-DNSN', '2027-01-01', '2027-06-30');
  t.deepEqual(
    [
      half.micro.spans.map((x: Any) => [x.fromDate, x.toDate, x.groups]),
      half.sections.map((x: Any) => x.heading.split('; ')[0]),
      half.tie,
    ],
    [
      [['2027-01-01', '2027-03-31', [2]]],
      Array(3).fill('Từ ngày 2027-01-01 đến ngày 2027-03-31'),
      { till: M(0), other: M(140), total: M(140) },
    ],
    'S2a over the half year: January to March only, the revenue tie carried'
  );
  const cov = await microBooksCoverage(
    { fyo: D, store: undefined as Any },
    { fromDate: '2027-01-01', toDate: '2027-06-30' }
  );
  t.deepEqual(
    cov.spans.map((x) => [
      x.fromDate,
      x.toDate,
      x.group,
      x.books.filter((b) => b.built).map((b) => b.id),
      x.untaken.map((u) => u.referenceName),
    ]),
    [
      [
        '2027-01-01',
        '2027-03-31',
        2,
        ['VN-S2a-DNSN', 'VN-S2b-DNSN', 'VN-S2c-DNSN', 'VN-S2d-DNSN'],
        [],
      ],
      ['2027-04-01', '2027-06-30', 3, ['VN-S3a-DNSN', 'VN-S3b-DNSN'], []],
    ],
    'both spans: every entry is in a built book (the tax and its payment included)'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* core2 r126b (verifier-2 r126 S2 1, S3 1)                             */
/* ------------------------------------------------------------------ */

const cell = (b: Any, kind: string, key: string) =>
  b.sections
    .flatMap((x: Any) => x.rows)
    .filter((r: Any) => r.kind === kind)
    .map((r: Any) => r.cells[key]);

test('S3b: one voucher that deducts and pays; a cash purchase return; VAT paid with its late-payment fine', async (t) => {
  const P = await company();
  await setGroup(P, 'deduction', 'taxableIncome', '2027-01-01');
  const buy = await journal(P, '2027-01-05', 'Mua hàng', [
    ['156', 100],
    ['1331', 10],
    ['1121', -110],
  ]);
  const sell = await journal(P, '2027-01-10', 'Bán hàng', [
    ['1111', 330],
    ['5111', -300],
    ['33311', -30],
  ]);
  const back = await journal(
    P,
    '2027-01-20',
    'Trả lại hàng mua, nhận tiền mặt',
    [
      ['1111', 11],
      ['156', -10],
      ['1331', -1],
    ]
  );
  const both = await journal(
    P,
    '2027-01-31',
    'Khấu trừ và nộp thuế GTGT tháng 1',
    [
      ['33311', 30],
      ['1331', -9],
      ['1121', -21],
    ]
  );
  const jan = await book(P, 'VN-S3b-DNSN', '2027-01-01', '2027-01-31');
  t.deepEqual(
    [
      jan.sections[0].rows
        .filter((r: Any) => r.kind === 'entry')
        .map((r: Any) => [
          r.cells.voucherNo,
          r.cells.vatInput,
          r.cells.vatOutput,
        ]),
      cell(jan, 'total', 'vatInput'),
      cell(jan, 'total', 'vatOutput'),
      cell(jan, 'payable', 'vatOutput'),
      cell(jan, 'paid', 'vatOutput'),
      cell(jan, 'closingCarried', 'vatInput'),
      cell(jan, 'closingPayable', 'vatOutput'),
      ties(jan),
    ],
    [
      [
        [buy, M(10), ''],
        [sell, '', M(30)],
        [back, M(-1), ''],
        [both, '', M(21)],
      ],
      [M(9)],
      [M(30)],
      [M(21)],
      [M(21)],
      [M(0)],
      [M(0)],
      [['vat-position-equals-trial-balance', true]],
    ],
    'the cash purchase return lowers input (not a refund); the voucher deducts 9 and pays 21: (2) 21, (3) 21, nothing left'
  );
  await journal(P, '2027-02-05', 'Bán hàng tháng 2', [
    ['1111', 110],
    ['5111', -100],
    ['33311', -10],
  ]);
  const fine = await journal(
    P,
    '2027-02-20',
    'Nộp thuế GTGT và tiền chậm nộp',
    [
      ['33311', 10],
      ['811', 2],
      ['1121', -12],
    ]
  );
  const feb = await book(P, 'VN-S3b-DNSN', '2027-02-01', '2027-02-28');
  t.deepEqual(
    [
      cell(feb, 'total', 'vatOutput'),
      cell(feb, 'payable', 'vatOutput'),
      cell(feb, 'paid', 'vatOutput'),
      feb.sections[0].rows
        .filter((r: Any) => r.kind === 'entry' && r.cells.voucherNo === fine)
        .map((r: Any) => [r.cells.vatInput, r.cells.vatOutput]),
      cell(feb, 'closingPayable', 'vatOutput'),
    ],
    [[M(10)], [M(10)], [M(10)], [['', M(10)]], [M(0)]],
    'the VAT paid with its fine (811) is paid 10, its row under (3) only'
  );
  t.end();
});

test('S2a: VAT paid with its fine is paid; a cash sales return lowers the tax payable', async (t) => {
  const R = await company();
  await setGroup(R, 'revenuePercent', 'taxableIncome', '2027-01-01');
  await journal(R, '2027-01-10', 'Dịch vụ', [
    ['1111', 100],
    ['5113', -100],
  ]);
  await journal(R, '2027-01-31', 'Thuế GTGT tháng 1', [
    ['6422', 5],
    ['33311', -5],
  ]);
  await journal(R, '2027-02-10', 'Nộp thuế GTGT và tiền chậm nộp', [
    ['33311', 5],
    ['811', 1],
    ['1121', -6],
  ]);
  await journal(R, '2027-02-15', 'Khách trả lại dịch vụ, hoàn tiền mặt', [
    ['5113', 20],
    ['33311', 1],
    ['1111', -21],
  ]);
  const b = await book(R, 'VN-S2a-DNSN', '2027-01-01', '2027-03-31');
  t.deepEqual(
    [
      cell(b, 'openingPayable', 'amount'),
      cell(b, 'groupTotal', 'amount'),
      cell(b, 'payable', 'amount'),
      cell(b, 'paid', 'amount'),
      cell(b, 'closingPayable', 'amount'),
      ties(b),
    ],
    [
      [M(0)],
      [M(80)],
      [M(4)],
      [M(5)],
      [M(-1)],
      [
        ['revenue-equals-ledger', true],
        ['revenue-equals-till-plus-other', true],
        ['tax-due-equals-trial-balance', true],
      ],
    ],
    '(2) = 5 − 1 (the return), (3) = 5 (the fine is not tax), (4) = −1'
  );
  t.end();
});

test("S3a and S3b read from the books' first day: the Opening Entry on 33311, 3334 and 1331 is the opening, not a movement", async (t) => {
  const Y = await company();
  await setGroup(Y, 'deduction', 'revenuePercent', '2027-01-01');
  await journal(
    Y,
    '2027-01-01',
    'Số dư đầu kỳ',
    [
      ['1111', 50],
      ['1331', 6],
      ['33311', -2],
      ['3334', -3],
      ['4111', -51],
    ],
    'Opening Entry'
  );
  await journal(Y, '2027-01-15', 'Dịch vụ', [
    ['1111', 100],
    ['5113', -100],
  ]);
  const s3a = await book(Y, 'VN-S3a-DNSN', '2027-01-01', '2027-03-31');
  const s3b = await book(Y, 'VN-S3b-DNSN', '2027-01-01', '2027-03-31');
  t.deepEqual(
    [
      cell(s3a, 'openingPayable', 'amount'),
      cell(s3a, 'payable', 'amount'),
      cell(s3a, 'closingPayable', 'amount'),
      ties(s3a).pop(),
      cell(s3b, 'openingCarried', 'vatInput'),
      s3b.sections[0].rows.filter((r: Any) => r.kind === 'entry').length,
      cell(s3b, 'closingCarried', 'vatInput'),
      ties(s3b),
    ],
    [
      [M(3)],
      [M(0)],
      [M(3)],
      ['tax-due-equals-trial-balance', true],
      [M(4)],
      0,
      [M(4)],
      [['vat-position-equals-trial-balance', true]],
    ],
    'S3a opens at 3 (CIT), S3b at 6 − 2 = 4 carried; the opening is no row'
  );
  t.end();
});

test('r127 (verifier-2 r126b S3 1, S3 2): a refund received with interest is refunded; a VAT reduction against 711 is not paid', async (t) => {
  const Q = await company();
  await setGroup(Q, 'deduction', 'taxableIncome', '2027-01-01');
  await journal(Q, '2027-01-05', 'Mua hàng', [
    ['156', 200],
    ['1331', 20],
    ['1121', -220],
  ]);
  const refund = await journal(Q, '2027-01-25', 'Nhận hoàn thuế GTGT kèm lãi', [
    ['1121', 11],
    ['1331', -10],
    ['515', -1],
  ]);
  await journal(Q, '2027-02-10', 'Bán hàng', [
    ['1111', 330],
    ['5111', -300],
    ['33311', -30],
  ]);
  const cut = await journal(Q, '2027-02-28', 'Giảm thuế GTGT phải nộp', [
    ['33311', 3],
    ['711', -3],
  ]);
  const b = await book(Q, 'VN-S3b-DNSN', '2027-01-01', '2027-02-28');
  const entry = (no: string) =>
    b.sections[0].rows
      .filter((r: Any) => r.kind === 'entry' && r.cells.voucherNo === no)
      .map((r: Any) => [r.cells.vatInput, r.cells.vatOutput]);
  t.deepEqual(
    [
      entry(refund),
      cell(b, 'refunded', 'vatInput'),
      entry(cut),
      cell(b, 'paid', 'vatOutput'),
      cell(b, 'total', 'vatInput'),
      cell(b, 'total', 'vatOutput'),
      ties(b),
    ],
    [
      [[M(10), '']],
      [M(10)],
      [['', M(-3)]],
      [M(0)],
      [M(20)],
      [M(27)],
      [['vat-position-equals-trial-balance', true]],
    ],
    'the refund with its interest (515) is refunded 10, not a purchase return; the reduction (711) lowers output by 3 and is not paid'
  );
  t.end();
});

test('116-3 (verifier-2 r127 S4 1): a refund with a gain (711) beside it is refunded too', async (t) => {
  const R = await company();
  await setGroup(R, 'deduction', 'taxableIncome', '2027-01-01');
  await journal(R, '2027-01-05', 'Mua hàng', [
    ['156', 200],
    ['1331', 20],
    ['1121', -220],
  ]);
  const refund = await journal(
    R,
    '2027-01-25',
    'Nhận hoàn thuế GTGT, chênh lệch thu thêm',
    [
      ['1121', 21],
      ['1331', -20],
      ['711', -1],
    ]
  );
  const b = await book(R, 'VN-S3b-DNSN', '2027-01-01', '2027-01-31');
  t.deepEqual(
    [
      b.sections[0].rows
        .filter((r: Any) => r.kind === 'entry' && r.cells.voucherNo === refund)
        .map((r: Any) => [r.cells.vatInput, r.cells.vatOutput]),
      cell(b, 'refunded', 'vatInput'),
      ties(b),
    ],
    [[[M(20), '']], [M(20)], [['vat-position-equals-trial-balance', true]]],
    'the 711 beside it does not make it a purchase return (mutant N1a: isIncome 5xx only)'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 116-3 (core2): S2b-DNSN (kind c, costs in six kinds) and S2c-DNSN   */
/* (kind d, stock per item at the period's weighted average). Company  */
/* E: group 4 from 2027-01-01, rice (Gạo) in stock, FIFO underneath.    */
/* ------------------------------------------------------------------ */

let E: Fyo;
const e: Record<string, string> = {};

async function stockMove(
  fyo: Fyo,
  type: 'MaterialReceipt' | 'MaterialIssue',
  date: string,
  quantity: number,
  rate: number
): Promise<string> {
  const d = fyo.doc.getNewDoc(ModelNameEnum.StockMovement, {
    movementType: type,
    date: new Date(`${date}T10:00:00`),
  });
  await d.append(
    'items',
    type === 'MaterialIssue'
      ? { item: 'Gạo', fromLocation: 'Stores', quantity, rate }
      : { item: 'Gạo', toLocation: 'Stores', quantity, rate }
  );
  await d.sync();
  await d.submit();
  return d.name!;
}

async function stockTransfer(
  fyo: Fyo,
  schema: ModelNameEnum.PurchaseReceipt | ModelNameEnum.Shipment,
  party: string,
  date: string,
  quantity: number,
  rate: number
): Promise<string> {
  const d = fyo.doc.getNewDoc(schema, {
    party,
    date: new Date(`${date}T10:00:00`),
  });
  await d.append('items', { item: 'Gạo', location: 'Stores', quantity, rate });
  await d.sync();
  await d.submit();
  return d.name!;
}

test('setup: company E, group 4 from 2027-01-01, rice in stock (116-3)', async (t) => {
  E = await company();
  const g = await setGroup(E, 'deduction', 'taxableIncome', '2027-01-01');
  t.equal(g.status, 200, 'group 4 set');
  await E.singles.AccountingSettings!.setAndSync('enableInventory', true);
  await E.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Gạo',
      rate: 150000,
      trackItem: true,
      unit: 'Unit',
      incomeAccount: await leaf(E, '5111'),
      expenseAccount: await leaf(E, '632'),
    })
    .sync();
  await E.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Khách Mẫu', role: 'Customer' })
    .sync();
  await E.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'NCC Mẫu', role: 'Supplier' })
    .sync();
  e.capital = await journal(E, '2027-01-02', 'Góp vốn', [
    ['1121', 200],
    ['4111', -200],
  ]);
  // Stock: 10 at 100 and 10 at 130 in; 5 shipped and 3 issued, which
  // FIFO costs at 100 (800 in all); the period's average is 115 (920).
  e.receipt = await stockMove(E, 'MaterialReceipt', '2027-01-05', 10, 100000);
  e.bought = await stockTransfer(
    E,
    ModelNameEnum.PurchaseReceipt,
    'NCC Mẫu',
    '2027-01-10',
    10,
    130000
  );
  e.shipped = await stockTransfer(
    E,
    ModelNameEnum.Shipment,
    'Khách Mẫu',
    '2027-01-15',
    5,
    150000
  );
  e.issued = await stockMove(E, 'MaterialIssue', '2027-01-20', 3, 0);
  e.sale = await journal(E, '2027-01-15', 'Bán gạo', [
    ['1111', 330],
    ['5111', -300],
    ['33311', -30],
  ]);
  e.interest = await journal(E, '2027-01-16', 'Lãi tiền gửi', [
    ['1121', 1],
    ['515', -1],
  ]);
  e.wages = await journal(E, '2027-01-25', 'Lương tháng 1', [
    ['6421', 50],
    ['334', -50],
  ]);
  e.depreciation = await journal(E, '2027-01-31', 'Khấu hao tháng 1', [
    ['6422', 10],
    ['2141', -10],
  ]);
  e.power = await journal(E, '2027-01-20', 'Tiền điện', [
    ['6422', 20],
    ['1331', 2],
    ['331', -22],
  ]);
  e.mixed = await journal(E, '2027-01-26', 'Thuê người bốc vác và xe', [
    ['6422', 30],
    ['334', -20],
    ['331', -10],
  ]);
  e.back = await journal(E, '2027-01-27', 'Nhận lại tiền điện thu thừa', [
    ['1111', 4],
    ['6422', -4],
  ]);
  e.loan = await journal(E, '2027-01-28', 'Trả lãi vay', [
    ['635', 5],
    ['1121', -5],
  ]);
  e.fine = await journal(E, '2027-01-29', 'Tiền phạt', [
    ['811', 3],
    ['1111', -3],
  ]);
  e.cit = await journal(E, '2027-01-31', 'Thuế TNDN tạm tính', [
    ['821', 8],
    ['3334', -8],
  ]);
  e.citPaid = await journal(E, '2027-01-31', 'Nộp thuế TNDN', [
    ['3334', 6],
    ['1121', -6],
  ]);
  t.end();
});

const brief = (b: Any) =>
  b.sections.map((s: Any) => [
    s.heading,
    s.rows.map((r: Any) =>
      r.kind === 'entry'
        ? [r.kind, r.cells.voucherNo, r.cells.amount]
        : [r.kind, r.cells.description, r.cells.amount]
    ),
  ]);
const KIND = (k: string) =>
  ({
    a: 'a) Chi phí nguyên liệu, vật liệu, nhiên liệu, năng lượng, hàng hóa sử dụng vào sản xuất, kinh doanh',
    b: 'b) Chi phí tiền lương, tiền công, các khoản phụ cấp, bảo hiểm bắt buộc và các khoản chi trả cho người lao động',
    c: 'c) Chi phí khấu hao tài sản cố định phục vụ cho hoạt động sản xuất, kinh doanh',
    d: 'd) Chi phí dịch vụ mua ngoài như điện, nước, điện thoại, internet, vận chuyển, thuê tài sản, sửa chữa, …',
    đ: 'đ) Chi phí trả lãi tiền vay vốn sản xuất, kinh doanh',
    e: 'e) Các khoản chi khác phục vụ trực tiếp hoạt động sản xuất, kinh doanh',
  }[k]!);

test("116-3 S2b-DNSN: revenue and income; costs in six kinds by the posting's other side; CIT due; each ties", async (t) => {
  const b = await book(E, 'VN-S2b-DNSN', '2027-01-01', '2027-01-31');
  t.deepEqual(
    [b.book.status, b.columns.map((c: Any) => [c.key, c.code])],
    [
      'preview',
      [
        ['voucherNo', 'A'],
        ['voucherDate', 'B'],
        ['description', 'C'],
        ['amount', '1'],
      ],
    ],
    'S2b: A, B, C and 1'
  );
  t.deepEqual(
    [brief(b), ties(b)],
    [
      [
        [
          '',
          [
            ['openingPayable', 'Số thuế TNDN còn phải nộp đầu kỳ (1)', M(0)],
            ['movements', 'Số phát sinh trong kỳ', ''],
          ],
        ],
        [
          '1. Doanh thu và thu nhập',
          [
            ['entry', e.sale, M(300)],
            ['entry', e.interest, M(1)],
            ['groupTotal', 'Cộng', M(301)],
          ],
        ],
        [
          '2. Chi phí',
          [['groupTotal', 'Cộng (a + b + c + d + đ + e)', M(614)]],
        ],
        [
          KIND('a'),
          [
            ['entry', e.shipped, M(500)],
            ['groupTotal', 'Cộng', M(500)],
          ],
        ],
        [
          KIND('b'),
          [
            ['entry', e.wages, M(50)],
            ['entry', e.mixed, M(20)],
            ['groupTotal', 'Cộng', M(70)],
          ],
        ],
        [
          KIND('c'),
          [
            ['entry', e.depreciation, M(10)],
            ['groupTotal', 'Cộng', M(10)],
          ],
        ],
        [
          KIND('d'),
          [
            ['entry', e.power, M(20)],
            ['entry', e.mixed, M(10)],
            ['entry', e.back, M(-4)],
            ['groupTotal', 'Cộng', M(26)],
          ],
        ],
        [
          KIND('đ'),
          [
            ['entry', e.loan, M(5)],
            ['groupTotal', 'Cộng', M(5)],
          ],
        ],
        [
          KIND('e'),
          [
            ['entry', e.fine, M(3)],
            ['groupTotal', 'Cộng', M(3)],
          ],
        ],
        [
          '',
          [
            ['payable', 'Tổng số thuế TNDN phải nộp trong kỳ (2)', M(8)],
            ['paid', 'Số thuế TNDN đã nộp trong kỳ (3)', M(6)],
            [
              'closingPayable',
              'Số thuế TNDN còn phải nộp cuối kỳ {(4) = (1) + (2) – (3)}',
              M(2),
            ],
          ],
        ],
      ],
      [
        ['revenue-equals-ledger', true],
        ['costs-equal-ledger', true],
        ['tax-due-equals-trial-balance', true],
      ],
    ],
    'S2b: 301 of revenue and income; 614 of costs (the mixed voucher split 20 b / 10 d; a refund lowers d); CIT 0 + 8 − 6 = 2'
  );
  t.end();
});

const S2C_KEYS = [
  'voucherNo',
  'unit',
  'unitPrice',
  'inQuantity',
  'inValue',
  'outQuantity',
  'outValue',
  'balanceQuantity',
  'balanceValue',
];
const stockRows = (b: Any) =>
  b.sections.map((s: Any) => [
    s.heading,
    s.rows.map((r: Any) => [r.kind, ...S2C_KEYS.map((k) => r.cells[k] ?? '')]),
  ]);
const HEADING_E = 'Tên vật liệu, dụng cụ, sản phẩm, hàng hóa: Gạo; Kho: Stores';

test("116-3 S2c-DNSN: per item, issues at the period's weighted average; the difference from the ledger on its own line; ties", async (t) => {
  const jan = await book(E, 'VN-S2c-DNSN', '2027-01-01', '2027-01-31');
  t.deepEqual(
    jan.columns.map((c: Any) => [c.key, c.code]),
    [
      ['voucherNo', 'A'],
      ['voucherDate', 'B'],
      ['description', 'C'],
      ['unit', 'D'],
      ['unitPrice', '1'],
      ['inQuantity', '2'],
      ['inValue', '3'],
      ['outQuantity', '4'],
      ['outValue', '5'],
      ['balanceQuantity', '6'],
      ['balanceValue', '7'],
      ['note', 'E'],
    ],
    'S2c: A–D, 1–7 as its instructions number them, and the note'
  );
  const V = (n: number) => `${n}.00`;
  t.deepEqual(
    [stockRows(jan), ties(jan)],
    [
      [
        [
          HEADING_E,
          [
            ['opening', '', '', '', '', '', '', '', '0', V(0)],
            [
              'entry',
              e.receipt,
              'Unit',
              V(100000),
              '10',
              V(1000000),
              '',
              '',
              '10',
              V(1000000),
            ],
            [
              'entry',
              e.bought,
              'Unit',
              V(130000),
              '10',
              V(1300000),
              '',
              '',
              '20',
              V(2300000),
            ],
            [
              'entry',
              e.shipped,
              'Unit',
              V(115000),
              '',
              '',
              '5',
              V(575000),
              '15',
              V(1725000),
            ],
            [
              'entry',
              e.issued,
              'Unit',
              V(115000),
              '',
              '',
              '3',
              V(345000),
              '12',
              V(1380000),
            ],
            ['total', '', '', '', '20', V(2300000), '8', V(920000), '', ''],
            ['priceDifference', '', '', '', '', '', '', V(120000), '', ''],
            ['closing', '', '', '', '', '', '', '', '12', V(1380000)],
          ],
        ],
      ],
      [['stock-value-equals-trial-balance', true]],
    ],
    "Jan: (0 + 2,300,000) / (0 + 20) = 115,000 a unit; 8 out at 920,000 against the ledger's 800,000 (FIFO): 120,000 on its own line; 1,380,000 + 120,000 = the ledger's 1,500,000"
  );
  const feb = await book(E, 'VN-S2c-DNSN', '2027-02-01', '2027-02-28');
  t.deepEqual(
    [stockRows(feb), ties(feb)],
    [
      [
        [
          HEADING_E,
          [
            ['opening', '', '', '', '', '', '', '', '12', V(1500000)],
            ['total', '', '', '', '0', V(0), '0', V(0), '', ''],
            ['priceDifference', '', '', '', '', '', '', V(0), '', ''],
            ['closing', '', '', '', '', '', '', '', '12', V(1500000)],
          ],
        ],
      ],
      [['stock-value-equals-trial-balance', true]],
    ],
    "Feb: opens at the ledger's value (1,500,000), not January's book closing"
  );
  // March: 8 in at 140, then 10 out. The average takes the opening:
  // (1,500,000 + 1,120,000) / (12 + 8) = 131,000; FIFO costs the 10 at
  // 2 × 100 + 8 × 130 = 1,240,000.
  e.marIn = await stockMove(E, 'MaterialReceipt', '2027-03-05', 8, 140000);
  e.marOut = await stockMove(E, 'MaterialIssue', '2027-03-10', 10, 0);
  const mar = await book(E, 'VN-S2c-DNSN', '2027-03-01', '2027-03-31');
  t.deepEqual(
    [stockRows(mar), ties(mar)],
    [
      [
        [
          HEADING_E,
          [
            ['opening', '', '', '', '', '', '', '', '12', V(1500000)],
            [
              'entry',
              e.marIn,
              'Unit',
              V(140000),
              '8',
              V(1120000),
              '',
              '',
              '20',
              V(2620000),
            ],
            [
              'entry',
              e.marOut,
              'Unit',
              V(131000),
              '',
              '',
              '10',
              V(1310000),
              '10',
              V(1310000),
            ],
            ['total', '', '', '', '8', V(1120000), '10', V(1310000), '', ''],
            ['priceDifference', '', '', '', '', '', '', V(70000), '', ''],
            ['closing', '', '', '', '', '', '', '', '10', V(1310000)],
          ],
        ],
      ],
      [['stock-value-equals-trial-balance', true]],
    ],
    'Mar: the average takes the opening (131,000); 1,310,000 out against FIFO 1,240,000: 70,000 on its own line'
  );
  // April: stock bought by journal entry alone is not in the stock
  // ledger, so the book can't hold it; the tie says so.
  const direct = await journal(E, '2027-04-02', 'Mua hàng ghi thẳng 1561', [
    ['1561', 7],
    ['1111', -7],
  ]);
  const apr = await book(E, 'VN-S2c-DNSN', '2027-04-01', '2027-04-30');
  t.deepEqual(
    [
      apr.checks.map((c: Any) => [c.id, c.ties]),
      /book 1380000\.00, stock accounts 1387000\.00/.test(
        apr.checks[0].differences[0] ?? ''
      ),
    ],
    [[['stock-value-equals-trial-balance', false]], true],
    'Apr: 1561 holds 7,000 more than the stock ledger; the tie says so'
  );
  // Cancelled, so the books end sound (the harness's R5).
  await (await E.doc.getDoc(ModelNameEnum.JournalEntry, direct)).cancel();
  t.end();
});

test("116-3: S2b over the books' first span leaves out the opening entry that starts them (core2 r127's one book-start rule)", async (t) => {
  const F = await company();
  await setGroup(F, 'deduction', 'taxableIncome', '2027-07-01');
  // The books start mid-year with an opening that carries the first
  // half's revenue and wages; then a sale in August.
  await journal(
    F,
    '2027-07-01',
    'Số dư đầu kỳ',
    [
      ['1111', 100],
      ['6421', 50],
      ['5111', -150],
    ],
    'Opening Entry'
  );
  const sale = await journal(F, '2027-08-10', 'Bán hàng', [
    ['1111', 30],
    ['5111', -30],
  ]);
  const b = await book(F, 'VN-S2b-DNSN', '2027-07-01', '2027-12-31');
  t.deepEqual(
    [
      brief(b).find((x: Any) => x[0] === '1. Doanh thu và thu nhập')[1],
      brief(b).find((x: Any) => x[0] === '2. Chi phí')[1],
      ties(b),
    ],
    [
      [
        ['entry', sale, M(30)],
        ['groupTotal', 'Cộng', M(30)],
      ],
      [['groupTotal', 'Cộng (a + b + c + d + đ + e)', M(0)]],
      [
        ['revenue-equals-ledger', true],
        ['costs-equal-ledger', true],
        ['tax-due-equals-trial-balance', true],
      ],
    ],
    "the opening's 150 of revenue and 50 of wages are no revenue or cost of July to December"
  );
  t.end();
});

test('116-3: the costs and stock kinds read a household layout too (#112: S2c-HKD five kinds, S2d-HKD)', async (t) => {
  const s2b = findBook('VN-S2b-DNSN')!;
  const s2c = findBook('VN-S2c-DNSN')!;
  const ctx = { fyo: E, store: undefined } as Any;
  const args = { fromDate: '2027-01-01', toDate: '2027-01-31' };
  const hkdCosts = await evaluateBook(
    ctx,
    {
      ...s2b,
      id: 'TEST-S2c-HKD',
      costKinds: s2b.costKinds!.filter((k) => k.key !== 'e'),
      taxDue: undefined,
      appliesTo: { country: 'Vietnam', organizationTypes: ['household'] },
    },
    args
  );
  t.deepEqual(
    [
      hkdCosts.sections.map((x: Any) => [
        x.heading.slice(0, 2),
        x.rows.find((r: Any) => r.kind === 'groupTotal')?.cells.amount,
      ]),
      ties(hkdCosts),
    ],
    [
      [
        ['1.', M(301)],
        ['2.', M(611)],
        ['a)', M(500)],
        ['b)', M(70)],
        ['c)', M(10)],
        ['d)', M(26)],
        ['đ)', M(5)],
        ['Ch', M(3)],
      ],
      [
        ['revenue-equals-ledger', true],
        ['costs-equal-ledger', true],
      ],
    ],
    'five kinds: the fine (811) is outside them, listed on its own, not lost; no tax rows'
  );
  const hkdStock = await evaluateBook(
    ctx,
    {
      ...s2c,
      id: 'TEST-S2d-HKD',
      columns: s2c.columns.filter((c) => c.key !== 'note'),
      appliesTo: { country: 'Vietnam', organizationTypes: ['household'] },
    },
    args
  );
  t.deepEqual(
    [stockRows(hkdStock), ties(hkdStock)],
    [
      stockRows(await book(E, 'VN-S2c-DNSN', '2027-01-01', '2027-01-31')),
      [['stock-value-equals-trial-balance', true]],
    ],
    'S2d-HKD (the same weighted average) reads the same figures'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 116-4 (core2): verifier-2 r128's S3s, folded in by the lead          */
/* ------------------------------------------------------------------ */

test('116-4 (verifier-2 r145 S3 1): a micro period with no tax group says so, not "not a micro-enterprise"', async (t) => {
  // A is micro from its setup, with group 4 only from 2026-06-01.
  let err: Any = null;
  try {
    await book(A, 'VN-S3b-DNSN', '2026-01-01', '2026-05-31');
  } catch (e) {
    err = e;
  }
  const span = err?.details?.spans?.[0];
  t.deepEqual(
    [
      err?.details?.reason,
      span?.group,
      /No tax group is set for this micro-enterprise period/.test(
        span?.missing?.en ?? ''
      ),
      /^Chưa chọn nhóm/.test(span?.missing?.vi ?? ''),
      /a micro-enterprise with no tax group set/.test(err?.message ?? ''),
      /not a micro-enterprise/.test(err?.message ?? ''),
    ],
    ['BOOK_NOT_KEPT', null, true, true, true, false],
    "the span carries tools-dev's missing words (micro.ts), and the message says why"
  );
  t.end();
});

test('116-4 (verifier-2 r128 S3 1): the issue that empties the stock takes what is left, so it closes at 0, not −1 đồng', async (t) => {
  const G = await company();
  await setGroup(G, 'deduction', 'taxableIncome', '2027-01-01');
  await G.singles.AccountingSettings!.setAndSync('enableInventory', true);
  await G.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Muối',
      rate: 200000,
      trackItem: true,
      unit: 'Unit',
      incomeAccount: await leaf(G, '5111'),
      expenseAccount: await leaf(G, '632'),
    })
    .sync();
  const move = async (
    type: 'MaterialReceipt' | 'MaterialIssue',
    date: string,
    quantity: number,
    rate: number
  ) => {
    const d = G.doc.getNewDoc(ModelNameEnum.StockMovement, {
      movementType: type,
      date: new Date(`${date}T10:00:00`),
    });
    await d.append(
      'items',
      type === 'MaterialIssue'
        ? { item: 'Muối', fromLocation: 'Stores', quantity, rate }
        : { item: 'Muối', toLocation: 'Stores', quantity, rate }
    );
    await d.sync();
    await d.submit();
    return d.name!;
  };
  // verifier-2's April: 5 on hand at 160,000; then out 5, in 3 at
  // 100,001, in 4 at 100,002, out 2, out 5 (all of it). The pool is
  // 1,500,011 for 12: 125,000.9167 a unit; 625,005 + 250,002 + 625,005
  // would be 1,500,012.
  await move('MaterialReceipt', '2027-03-20', 5, 160000);
  await move('MaterialIssue', '2027-04-02', 5, 0);
  await move('MaterialReceipt', '2027-04-05', 3, 100001);
  await move('MaterialReceipt', '2027-04-06', 4, 100002);
  await move('MaterialIssue', '2027-04-10', 2, 0);
  const last = await move('MaterialIssue', '2027-04-20', 5, 0);
  const b = await book(G, 'VN-S2c-DNSN', '2027-04-01', '2027-04-30');
  const rows = b.sections[0].rows;
  const of = (kind: string) => rows.find((r: Any) => r.kind === kind).cells;
  t.deepEqual(
    [
      rows.find((r: Any) => r.cells.voucherNo === last).cells.outValue,
      of('total').outValue,
      of('priceDifference').outValue,
      [of('closing').balanceQuantity, of('closing').balanceValue],
      ties(b),
    ],
    [
      '625004.00',
      '1500011.00',
      '0.00',
      ['0', '0.00'],
      [['stock-value-equals-trial-balance', true]],
    ],
    'the last issue takes 1,500,011 − 875,007 = 625,004; the book closes at 0 / 0.00'
  );
  t.end();
});

test('116-4 (verifier-2 r128 S3 2): S2b over a closed year still reads its revenue and costs', async (t) => {
  const H = await company();
  await setGroup(H, 'deduction', 'taxableIncome', '2027-01-01');
  const sale = await journal(H, '2027-03-10', 'Bán hàng', [
    ['1111', 30],
    ['5111', -30],
  ]);
  const wages = await journal(H, '2027-03-25', 'Lương', [
    ['6421', 20],
    ['334', -20],
  ]);
  await journal(
    H,
    '2027-12-31',
    'Kết chuyển doanh thu',
    [
      ['5111', 30],
      ['911', -30],
    ],
    'Closing Entry'
  );
  await journal(
    H,
    '2027-12-31',
    'Kết chuyển chi phí',
    [
      ['911', 20],
      ['6421', -20],
    ],
    'Closing Entry'
  );
  await journal(
    H,
    '2027-12-31',
    'Kết chuyển lãi',
    [
      ['911', 10],
      ['4212', -10],
    ],
    'Closing Entry'
  );
  const b = await book(H, 'VN-S2b-DNSN', '2027-01-01', '2027-12-31');
  t.deepEqual(
    [
      brief(b).find((x: Any) => x[0] === '1. Doanh thu và thu nhập')[1],
      brief(b).find((x: Any) => x[0] === KIND('b'))[1],
      ties(b),
    ],
    [
      [
        ['entry', sale, M(30)],
        ['groupTotal', 'Cộng', M(30)],
      ],
      [
        ['entry', wages, M(20)],
        ['groupTotal', 'Cộng', M(20)],
      ],
      [
        ['revenue-equals-ledger', true],
        ['costs-equal-ledger', true],
        ['tax-due-equals-trial-balance', true],
      ],
    ],
    'the closing entries (911) are no revenue or cost: 30 and 20, not 0'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* r131 (lead): verifier-2 r128's S4 pins                               */
/* ------------------------------------------------------------------ */

test('r131 (verifier-2 r128 S4 1, Q3): a cost shared over three credits, the shares rounding; the last takes the rest', async (t) => {
  const Q = await company();
  await setGroup(Q, 'deduction', 'taxableIncome', '2027-01-01');
  // 100,000 of cost and 10,000 of input VAT against three credits of
  // 37,000, 37,000 and 36,000: the cost's share of each is 100/110 of it,
  // 33,636.36…, 33,636.36… and 32,727.27…; whole đồng, the last the rest.
  const v = await journal(Q, '2027-02-10', 'Chi phí chia ba', [
    ['6422', 100],
    ['1331', 10],
    ['334', -37],
    ['2141', -37],
    ['331', -36],
  ]);
  const b = await book(Q, 'VN-S2b-DNSN', '2027-01-01', '2027-12-31');
  const kind = (k: string) =>
    b.sections
      .find((x: Any) => x.key === `cost|${k}`)
      .rows.filter((r: Any) => r.kind === 'entry')
      .map((r: Any) => [r.cells.voucherNo, r.cells.amount]);
  t.deepEqual(
    [kind('b'), kind('c'), kind('d'), ties(b)],
    [
      [[v, '33636.00']],
      [[v, '33636.00']],
      [[v, '32728.00']],
      [
        ['revenue-equals-ledger', true],
        ['costs-equal-ledger', true],
        ['tax-due-equals-trial-balance', true],
      ],
    ],
    'wages 33,636 (b), depreciation 33,636 (c), the supplier the rest, 32,728 (d): 100,000 in all'
  );
  t.end();
});

test('r131 (verifier-2 r128 S4 2): a stock row with a value and no quantity is in what came in', async (t) => {
  const P = await company();
  await setGroup(P, 'deduction', 'taxableIncome', '2027-01-01');
  await P.singles.AccountingSettings!.setAndSync('enableInventory', true);
  await P.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Đường',
      rate: 30000,
      trackItem: true,
      unit: 'Unit',
      incomeAccount: await leaf(P, '5111'),
      expenseAccount: await leaf(P, '632'),
    })
    .sync();
  const d = P.doc.getNewDoc(ModelNameEnum.StockMovement, {
    movementType: 'MaterialReceipt',
    date: new Date('2027-03-01T10:00:00'),
  });
  await d.append('items', {
    item: 'Đường',
    toLocation: 'Stores',
    quantity: 10,
    rate: 30000,
  });
  await d.sync();
  await d.submit();
  // As a bill writes one (issues 221, 287: its discount, or VAT that can't be
  // deducted), and as a landed cost would. Written by hand: a stock ledger
  // row of 5,000 with no quantity, and its journal entry.
  const je = await journal(P, '2027-03-05', 'Chi phí vận chuyển nhập kho', [
    ['1561', 5],
    ['331', -5],
  ]);
  await P.db.insert(ModelNameEnum.StockLedgerEntry, {
    name: 'SLE-VALUE-ONLY-131',
    date: new Date('2027-03-05T10:00:00'),
    item: 'Đường',
    location: 'Stores',
    quantity: 0,
    rate: 0,
    value: 5000,
    referenceType: 'JournalEntry',
    referenceName: je,
    created: new Date('2027-03-05T10:00:00'),
    createdBy: 'Administrator',
    modified: new Date('2027-03-05T10:00:00'),
    modifiedBy: 'Administrator',
  });
  const b = await book(P, 'VN-S2c-DNSN', '2027-03-01', '2027-03-31');
  t.deepEqual(
    [
      b.sections[0].rows.map((r: Any) => [
        r.kind,
        r.cells.voucherNo,
        r.cells.inQuantity,
        r.cells.inValue,
        r.cells.outQuantity,
        r.cells.outValue,
        r.cells.balanceQuantity,
        r.cells.balanceValue,
      ]),
      ties(b),
    ],
    [
      [
        ['opening', '', '', '', '', '', '0', '0.00'],
        ['entry', d.name, '10', '300000.00', '', '', '10', '300000.00'],
        ['entry', je, '', '5000.00', '', '', '10', '305000.00'],
        ['total', '', '10', '305000.00', '0', '0.00', '', ''],
        ['priceDifference', '', '', '', '', '0.00', '', ''],
        ['closing', '', '', '', '', '', '10', '305000.00'],
      ],
      [['stock-value-equals-trial-balance', true]],
    ],
    'its 5,000 came in, so what goes out is priced with it (issue 287; until then it was only in the difference row)'
  );
  t.end();
});

test('vn12 (#116): S4b-DNSN with assets never registered: the register isn’t the ledger, and each account is named', async (t) => {
  const F = await company();
  await setGroup(F, 'deduction', 'taxableIncome', '2027-01-01');
  await journal(F, '2027-01-05', 'Góp vốn (synthetic)', [
    ['1121', 500],
    ['4111', -500],
  ]);
  await journal(F, '2027-03-01', 'Mua máy, chưa ghi sổ tài sản', [
    ['2111', 120],
    ['1121', -120],
  ]);
  await journal(F, '2027-04-30', 'Khấu hao ghi tay', [
    ['4111', 2],
    ['2141', -2],
  ]);
  // Investment property isn't in this book: not a difference.
  await journal(F, '2027-04-30', 'Bất động sản đầu tư', [
    ['217', 50],
    ['2147', -5],
    ['1121', -45],
  ]);
  const read = async (toDate: string) => {
    const b = await book(F, 'VN-S4b-DNSN', '2027-01-01', toDate);
    return [b.sections.length, b.checks[0].ties, b.checks[0].differences];
  };
  t.deepEqual(
    await read('2027-02-28'),
    [0, true, []],
    'no asset anywhere: nothing to differ'
  );
  t.deepEqual(
    await read('2027-12-31'),
    [
      0,
      false,
      [
        `${await leaf(F, '2111')}: register 0.00, ledger 120000.00`,
        `${await leaf(F, '2141')}: register 0.00, ledger 2000.00`,
      ],
    ],
    'an empty register doesn’t tie to a ledger that holds an asset'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
