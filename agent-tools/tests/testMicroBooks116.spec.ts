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
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { AgentToolError } from 'agent-tools/errors';
import { invokeAgentTool } from 'agent-tools/invoke';
import { microBooksCoverage } from 'agent-tools/books/microSpans';
import { bookIssues } from 'agent-tools/books/engine';
import { findBook } from 'regional/books';
import { MICRO_REGIMES } from 'regional/vnMicro';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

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
  lines: [string, number][]
): Promise<string> {
  const accounts = [];
  for (const [code, v] of lines)
    accounts.push({
      account: await leaf(fyo, code),
      debit: fyo.pesa(v > 0 ? v * 1000 : 0),
      credit: fyo.pesa(v < 0 ? -v * 1000 : 0),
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
  const g = await setGroup(A, 'deduction', 'taxableIncome', '2026-06-01');
  t.equal(
    g.status,
    200,
    `group 4 set: ${JSON.stringify(g.payload).slice(0, 200)}`
  );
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
  for (const id of ['VN-S2d-DNSN', 'VN-S3b-DNSN'])
    t.deepEqual(bookIssues(findBook(id)!), [], `${id}: no issues`);
  const listed = (await invokeAgentTool(A, 'list_accounting_books', {}))
    .result as Any;
  const of = (id: string) => listed.books.find((b: Any) => b.id === id);
  t.deepEqual(
    [of('VN-S2d-DNSN')?.applies, of('VN-S3b-DNSN')?.applies],
    [true, true],
    'micro: both apply'
  );
  const tt133 = await company('tt133');
  const other = (await invokeAgentTool(tt133, 'list_accounting_books', {}))
    .result as Any;
  t.deepEqual(
    other.books
      .filter((b: Any) => b.id.endsWith('-DNSN'))
      .map((b: Any) => [b.id, b.applies]),
    [
      ['VN-S2d-DNSN', false],
      ['VN-S3b-DNSN', false],
    ],
    'tt133: neither applies'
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

test('2026: kept from 2026-06-01 only, on Circular 132 (Q-116-2); before it, refused', async (t) => {
  const b = await book(A, 'VN-S2d-DNSN', '2026-01-01', '2026-12-31');
  const tt132 = MICRO_REGIMES.find((r) => r.regime === 'TT132')!;
  t.deepEqual(
    [
      b.micro.spans.map((s: Any) => [s.fromDate, s.toDate, s.groups, s.regime]),
      b.micro.spans[0].regimeNote,
      b.sections.map((s: Any) => s.heading.split(';')[0]),
    ],
    [
      [['2026-06-01', '2026-12-31', [4], 'TT132']],
      tt132.note,
      [
        'Từ ngày 2026-06-01 đến ngày 2026-12-31',
        'Từ ngày 2026-06-01 đến ngày 2026-12-31',
      ],
    ],
    'the span, its TT132 note, dated headings'
  );
  t.ok(
    b.micro.note?.local.includes('2026-06-01 – 2026-12-31'),
    'the note names the days'
  );
  let err: Any = null;
  try {
    await book(A, 'VN-S3b-DNSN', '2026-01-01', '2026-05-31');
  } catch (e) {
    err = e;
  }
  t.ok(err instanceof AgentToolError, 'refused');
  t.deepEqual(
    [err?.code, err?.details?.reason, err?.details?.groups],
    ['BUSINESS_RULE_VIOLATION', 'BOOK_NOT_KEPT', [3, 4]],
    'not kept before group 4: groups 3 and 4 keep S3b'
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
          ['VN-S2b-DNSN', false],
          ['VN-S2c-DNSN', false],
          ['VN-S2d-DNSN', true],
          ['VN-S3b-DNSN', true],
        ],
        [
          [docs.gold, '2027-03-04'],
          [docs.accrual, '2027-03-05'],
        ],
      ],
    ],
    'the monetary gold (not money in S2d) and the accrual (6422 against 331) are in no book; S2b and S2c are not built yet'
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

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
