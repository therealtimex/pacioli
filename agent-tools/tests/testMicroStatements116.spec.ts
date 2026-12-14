/**
 * #116 round 116-4 (core-dev-2, plan-116-micro.md §3): a micro-enterprise's
 * optional books S4a–S4d (TT58 Art. 9) and its financial statements
 * B01-DNSN and B02-DNSN (Art. 10), over the TT133 chart it keeps
 * underneath. Synthetic companies only (rule 9).
 *
 * - S4a-DNSN: 131 and 331 by party; a receivable's section fills columns
 *   1–3, a payable's 4–6 (an advance to a supplier: a negative balance).
 * - S4b-DNSN: the register, with the period's depreciation (3) and the
 *   accumulated depreciation (4).
 * - S4c-DNSN: 333 without 33311 and 3334, one section per tax.
 * - S4d-DNSN: capital, profit, funds, in the form's order, the balance on
 *   the opening and closing rows only.
 * - B01-DNSN: 200 = 500; each line names its books; 110 is S2d's closing.
 *   B02-DNSN: 01 and 02 are S2b's revenue and costs, closing entries out.
 * - Due: the fiscal year's end + 90 days for groups 2 and 4; none for
 *   groups 1 and 3; unknown with no group.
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
import { STATUTORY_FORMS } from 'regional/forms';
import { validateDefinition } from 'agent-tools/forms/validate';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

// Written around 2027: groups, books and returns are dated in it (task ck1, #152).
pinClock('2027-06-15T12:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-microstmt116-0123456';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

/** Thousands of đồng, as the ledger's string. */
const M = (n: number) => `${(n * 1000).toFixed(2)}`;

/** Closed in the last test, whatever fails before it (else tape hangs). */
const opened: Fyo[] = [];

async function company(organizationType = 'micro'): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'DN Siêu Nhỏ Báo Cáo (synthetic)',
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
    fields: ['name'],
    filters: { accountNumber: code },
  })) as { name: string }[];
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

/** A posted journal entry; lines are [code, + debit / − credit in thousands, party?]. */
async function journal(
  fyo: Fyo,
  date: string,
  remark: string,
  lines: [string, number, string?][],
  entryType = 'Journal Entry'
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
    entryType,
    date,
    userRemark: remark,
    accounts,
  });
  await je.sync();
  await je.submit();
  return je.name!;
}

let seq = 0;
const tool = async (fyo: Fyo, name: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, name, input)).result as Any;
const write = (fyo: Fyo, name: string, input: Record<string, unknown>) =>
  tool(fyo, name, {
    idempotencyKey: `microstmt-${name}-${++seq}`,
    agentId: 'books-agent',
    reason: 'micro statements test',
    ...input,
  });
const book = (fyo: Fyo, id: string, fromDate: string, toDate: string) =>
  tool(fyo, 'get_accounting_book', { book: id, fromDate, toDate });
const form = (fyo: Fyo, id: string, args: Record<string, string>) =>
  tool(fyo, 'get_statutory_form', { form: id, ...args });

const rowsOf = (section: Any, keys: string[]) =>
  section.rows.map((r: Any) => [r.kind, ...keys.map((k) => r.cells[k])]);
const ties = (b: Any) => b.checks.map((c: Any) => [c.id, c.ties]);
const amounts = (f: Any) =>
  f.lines.map((l: Any) => [l.code, l.amounts.current]);

/* ------------------------------------------------------------------ */
/* Company S: group 4 from 2027-01-01; a year of trade, closed.        */
/* ------------------------------------------------------------------ */

let S: Fyo;
const names: Record<string, string> = {};
/** The depreciation posted for June 2027, in thousands. */
let D = 0;
const Y27 = ['2027-01-01', '2027-12-31'] as const;

test('setup: company S, group 4 from 2027-01-01, a year closed through 911', async (t) => {
  S = await company();
  t.equal(
    (await setGroup(S, 'deduction', 'taxableIncome', '2027-01-01')).status,
    200,
    'group 4'
  );
  for (const [name, role] of [
    ['Khách Mẫu', 'Customer'],
    ['NCC Mẫu', 'Supplier'],
    ['NCC Hai', 'Supplier'],
  ])
    await S.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();

  names.VON = await journal(S, '2027-01-05', 'Góp vốn', [
    ['1121', 500],
    ['4111', -500],
  ]);
  names.MUA_TS = await journal(S, '2027-01-10', 'Mua máy', [
    ['2111', 120],
    ['1121', -120],
  ]);
  // Monetary gold: not cash (110) but another asset (150).
  names.VANG = await journal(S, '2027-01-20', 'Mua vàng', [
    ['1113', 5],
    ['1121', -5],
  ]);
  // 116-4b: a loan and an advance (S4a's other debts).
  names.VAY = await journal(S, '2027-01-25', 'Vay ngắn hạn', [
    ['3411', -80],
    ['1121', 80],
  ]);
  names.TAM_UNG = await journal(S, '2027-01-26', 'Tạm ứng', [
    ['141', 5],
    ['1121', -5],
  ]);
  names.BH = await journal(S, '2027-02-10', 'Bán hàng', [
    ['131', 110, 'Khách Mẫu'],
    ['5111', -100],
    ['33311', -10],
  ]);
  names.MUA_DV = await journal(S, '2027-02-20', 'Mua dịch vụ', [
    ['6422', 60],
    ['1331', 6],
    ['331', -66, 'NCC Mẫu'],
  ]);
  names.THU = await journal(S, '2027-03-01', 'Thu tiền', [
    ['1121', 70],
    ['131', -70, 'Khách Mẫu'],
  ]);
  names.TRA = await journal(S, '2027-03-05', 'Trả tiền', [
    ['331', 30, 'NCC Mẫu'],
    ['1121', -30],
  ]);
  names.UNG = await journal(S, '2027-03-15', 'Ứng trước', [
    ['331', 20, 'NCC Hai'],
    ['1121', -20],
  ]);
  names.MON_BAI = await journal(S, '2027-03-31', 'Lệ phí môn bài', [
    ['6422', 3],
    ['3339', -3],
  ]);
  names.NOP_MB = await journal(S, '2027-04-10', 'Nộp lệ phí môn bài', [
    ['3339', 3],
    ['1121', -3],
  ]);
  names.LUONG = await journal(S, '2027-04-30', 'Lương', [
    ['6421', 20],
    ['334', -20],
  ]);
  names.TNCN = await journal(S, '2027-04-30', 'Thuế TNCN khấu trừ', [
    ['334', 2],
    ['3335', -2],
  ]);
  await write(S, 'create_fixed_asset', {
    code: 'TS-01',
    name: 'Máy mẫu',
    inServiceDate: '2027-01-10',
    cost: '120000',
    usefulLifeMonths: 60,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
  });
  const dep = await write(S, 'create_draft_depreciation', { month: '2027-06' });
  const depName =
    typeof dep.journalEntry === 'string'
      ? dep.journalEntry
      : dep.journalEntry.name;
  const depDoc = await S.doc.getDoc(ModelNameEnum.JournalEntry, depName);
  await depDoc.submit();
  names.KH = depDoc.name!;
  const dr = (await S.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit'],
    filters: { referenceName: depDoc.name!, account: await leaf(S, '6422') },
  })) as { debit: unknown }[];
  D = Number(dr[0].debit) / 1000;
  names.TNDN = await journal(S, '2027-12-31', 'Thuế TNDN', [
    ['821', 4],
    ['3334', -4],
  ]);
  // The year's close: 100 − (63 + 20 + D) − 4 = 13 − D to 4212.
  await journal(
    S,
    '2027-12-31',
    'Kết chuyển doanh thu',
    [
      ['5111', 100],
      ['911', -100],
    ],
    'Closing Entry'
  );
  await journal(
    S,
    '2027-12-31',
    'Kết chuyển chi phí',
    [
      ['911', 87 + D],
      ['6421', -20],
      ['6422', -(63 + D)],
      ['821', -4],
    ],
    'Closing Entry'
  );
  names.KC_LAI = await journal(
    S,
    '2027-12-31',
    'Kết chuyển lãi',
    [
      ['911', 13 - D],
      ['4212', -(13 - D)],
    ],
    'Closing Entry'
  );
  // A fund set aside from the profit (S4d's part 3).
  names.QUY = await journal(S, '2027-12-31', 'Trích quỹ', [
    ['4212', 1],
    ['418', -1],
  ]);
  t.ok(D > 0 && D < 13, `June's depreciation posted: ${D} thousand`);
  t.end();
});

test('116-4 S4a-DNSN: receivables (131, 141, 1386, 1388) in columns 1–3, payables (331, 334, 3335, 338, 341) in 4–6; an advance to a supplier is negative', async (t) => {
  const b = await book(S, 'VN-S4a-DNSN', ...Y27);
  const keys = [
    'description',
    'voucherNo',
    'receivableIn',
    'receivableOut',
    'receivableBalance',
    'payableIn',
    'payableOut',
    'payableBalance',
  ];
  t.deepEqual(
    b.sections.map((s: Any) => [s.heading, rowsOf(s, keys)]),
    [
      [
        'Tài khoản: 131 – Phải thu của khách hàng; Đối tượng: Khách Mẫu',
        [
          ['opening', '– Số dư đầu kỳ', '', '', '', '0.00', '', '', ''],
          ['movements', '– Số phát sinh trong kỳ', '', '', '', '', '', '', ''],
          ['entry', 'Bán hàng', names.BH, M(110), '', M(110), '', '', ''],
          ['entry', 'Thu tiền', names.THU, '', M(70), M(40), '', '', ''],
          [
            'total',
            '– Cộng số phát sinh trong kỳ',
            '',
            M(110),
            M(70),
            '',
            '',
            '',
            '',
          ],
          ['closing', '– Số dư cuối kỳ', '', '', '', M(40), '', '', ''],
        ],
      ],
      [
        'Tài khoản: 141 – Tạm ứng; Đối tượng: (không có đối tượng)',
        [
          ['opening', '– Số dư đầu kỳ', '', '', '', '0.00', '', '', ''],
          ['movements', '– Số phát sinh trong kỳ', '', '', '', '', '', '', ''],
          ['entry', 'Tạm ứng', names.TAM_UNG, M(5), '', M(5), '', '', ''],
          [
            'total',
            '– Cộng số phát sinh trong kỳ',
            '',
            M(5),
            '0.00',
            '',
            '',
            '',
            '',
          ],
          ['closing', '– Số dư cuối kỳ', '', '', '', M(5), '', '', ''],
        ],
      ],
      [
        'Tài khoản: 331 – Phải trả cho người bán; Đối tượng: NCC Hai',
        [
          ['opening', '– Số dư đầu kỳ', '', '', '', '', '', '', '0.00'],
          ['movements', '– Số phát sinh trong kỳ', '', '', '', '', '', '', ''],
          ['entry', 'Ứng trước', names.UNG, '', '', '', '', M(20), M(-20)],
          [
            'total',
            '– Cộng số phát sinh trong kỳ',
            '',
            '',
            '',
            '',
            '0.00',
            M(20),
            '',
          ],
          ['closing', '– Số dư cuối kỳ', '', '', '', '', '', '', M(-20)],
        ],
      ],
      [
        'Tài khoản: 331 – Phải trả cho người bán; Đối tượng: NCC Mẫu',
        [
          ['opening', '– Số dư đầu kỳ', '', '', '', '', '', '', '0.00'],
          ['movements', '– Số phát sinh trong kỳ', '', '', '', '', '', '', ''],
          ['entry', 'Mua dịch vụ', names.MUA_DV, '', '', '', M(66), '', M(66)],
          ['entry', 'Trả tiền', names.TRA, '', '', '', '', M(30), M(36)],
          [
            'total',
            '– Cộng số phát sinh trong kỳ',
            '',
            '',
            '',
            '',
            M(66),
            M(30),
            '',
          ],
          ['closing', '– Số dư cuối kỳ', '', '', '', '', '', '', M(36)],
        ],
      ],
      [
        'Tài khoản: 3335 – Thuế thu nhập cá nhân; Đối tượng: (không có đối tượng)',
        [
          ['opening', '– Số dư đầu kỳ', '', '', '', '', '', '', '0.00'],
          ['movements', '– Số phát sinh trong kỳ', '', '', '', '', '', '', ''],
          [
            'entry',
            'Thuế TNCN khấu trừ',
            names.TNCN,
            '',
            '',
            '',
            M(2),
            '',
            M(2),
          ],
          [
            'total',
            '– Cộng số phát sinh trong kỳ',
            '',
            '',
            '',
            '',
            M(2),
            '0.00',
            '',
          ],
          ['closing', '– Số dư cuối kỳ', '', '', '', '', '', '', M(2)],
        ],
      ],
      [
        'Tài khoản: 334 – Phải trả người lao động; Đối tượng: (không có đối tượng)',
        [
          ['opening', '– Số dư đầu kỳ', '', '', '', '', '', '', '0.00'],
          ['movements', '– Số phát sinh trong kỳ', '', '', '', '', '', '', ''],
          ['entry', 'Lương', names.LUONG, '', '', '', M(20), '', M(20)],
          [
            'entry',
            'Thuế TNCN khấu trừ',
            names.TNCN,
            '',
            '',
            '',
            '',
            M(2),
            M(18),
          ],
          [
            'total',
            '– Cộng số phát sinh trong kỳ',
            '',
            '',
            '',
            '',
            M(20),
            M(2),
            '',
          ],
          ['closing', '– Số dư cuối kỳ', '', '', '', '', '', '', M(18)],
        ],
      ],
      [
        'Tài khoản: 341 – Vay và nợ thuê tài chính; Đối tượng: (không có đối tượng)',
        [
          ['opening', '– Số dư đầu kỳ', '', '', '', '', '', '', '0.00'],
          ['movements', '– Số phát sinh trong kỳ', '', '', '', '', '', '', ''],
          ['entry', 'Vay ngắn hạn', names.VAY, '', '', '', M(80), '', M(80)],
          [
            'total',
            '– Cộng số phát sinh trong kỳ',
            '',
            '',
            '',
            '',
            M(80),
            '0.00',
            '',
          ],
          ['closing', '– Số dư cuối kỳ', '', '', '', '', '', '', M(80)],
        ],
      ],
    ],
    "one section per account and party; each side in its own columns; (116-4b, the lead) TT58's other debts: an advance, PIT, wages, a loan"
  );
  t.ok(
    b.checks.every((c: Any) => c.ties),
    "each party ties to the trial balance's"
  );
  t.end();
});

test('116-4 S4b-DNSN: the register with the period’s and the accumulated depreciation', async (t) => {
  const b = await book(S, 'VN-S4b-DNSN', ...Y27);
  const keys = [
    'voucherNo',
    'assetName',
    'inServiceMonth',
    'cost',
    'depreciationRate',
    'periodDepreciation',
    'accumulatedDepreciation',
    'decreaseVoucherNo',
  ];
  t.deepEqual(
    b.sections.map((s: Any) => [s.heading, rowsOf(s, keys)]),
    [
      [
        'Loại tài sản: 2111 – TSCĐ hữu hình',
        [
          [
            'entry',
            names.MUA_TS,
            'Máy mẫu',
            '01/2027',
            M(120),
            '20',
            M(D),
            M(D),
            '',
          ],
          ['total', '', 'Cộng', 'x', M(120), '', M(D), M(D), 'x'],
        ],
      ],
    ],
    'one asset; 3 and 4 are June’s depreciation'
  );
  const h1 = await book(S, 'VN-S4b-DNSN', '2027-07-01', '2027-12-31');
  t.deepEqual(
    rowsOf(h1.sections[0], [
      'periodDepreciation',
      'accumulatedDepreciation',
    ])[0],
    ['entry', '0.00', M(D)],
    'the second half: no depreciation in it, the accumulated carried'
  );
  t.ok(
    b.checks.every((c: Any) => c.ties),
    'the register ties to the ledger'
  );
  t.end();
});

test('116-4 S4b-DNSN: an asset brought in part-way in the period starts from its opening, not depreciation of the period', async (t) => {
  const T = await company();
  await setGroup(T, 'deduction', 'taxableIncome', '2027-01-01');
  await journal(T, '2027-02-28', 'Đưa TSCĐ vào sổ', [
    ['2111', 60],
    ['2141', -24],
    ['4111', -36],
  ]);
  await write(T, 'create_fixed_asset', {
    code: 'TS-02',
    name: 'Xe mẫu',
    inServiceDate: '2025-03-01',
    cost: '60000',
    usefulLifeMonths: 60,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
    openingDate: '2027-02-28',
    openingAccumulatedDepreciation: '24000',
    remainingLifeMonths: 36,
  });
  const keys = ['periodDepreciation', 'accumulatedDepreciation'];
  t.deepEqual(
    [
      rowsOf((await book(T, 'VN-S4b-DNSN', ...Y27)).sections[0], keys)[0],
      rowsOf(
        (await book(T, 'VN-S4b-DNSN', '2027-03-01', '2027-12-31')).sections[0],
        keys
      )[0],
    ],
    [
      ['entry', '0.00', M(24)],
      ['entry', '0.00', M(24)],
    ],
    'the 24 brought in is accumulated, not the period’s depreciation'
  );
  t.end();
});

test('116-4 S4c-DNSN: the other taxes, one section each; not VAT (33311), CIT (3334) or PIT (3335, in S4a)', async (t) => {
  const b = await book(S, 'VN-S4c-DNSN', ...Y27);
  t.deepEqual(
    b.sections.map((s: Any) => [
      s.account.code,
      rowsOf(s, ['description', 'credit', 'debit', 'creditBalance']),
    ]),
    [
      [
        '3339',
        [
          ['opening', 'Số dư đầu kỳ', '', '', '0.00'],
          ['entry', 'Lệ phí môn bài', M(3), '', M(3)],
          ['entry', 'Nộp lệ phí môn bài', '', M(3), '0.00'],
          ['total', 'Tổng cộng', M(3), M(3), ''],
          ['closing', 'Số dư cuối kỳ', '', '', '0.00'],
        ],
      ],
    ],
    'the licence fee; owed, paid, still owed (PIT is in S4a: 116-4b, the lead)'
  );
  t.ok(
    b.checks.every((c: Any) => c.ties),
    'each tax ties'
  );
  t.end();
});

test('116-4 S4d-DNSN: capital, then profit, in the form’s parts; the balance on the opening and closing only', async (t) => {
  const b = await book(S, 'VN-S4d-DNSN', ...Y27);
  t.deepEqual(
    b.sections.map((s: Any) => [
      s.heading,
      rowsOf(s, ['description', 'credit', 'debit', 'creditBalance']),
    ]),
    [
      [
        '1. Vốn góp của chủ sở hữu: 411 – Vốn đầu tư của chủ sở hữu',
        [
          ['opening', '1.1. Số dư đầu kỳ', '', '', '0.00'],
          ['movements', '1.2. Phát sinh trong kỳ', '', '', ''],
          ['entry', 'Góp vốn', M(500), '', ''],
          ['closing', '1.3. Số dư cuối kỳ', '', '', M(500)],
        ],
      ],
      [
        '2. Lợi nhuận sau thuế chưa phân phối: 421 – Lợi nhuận sau thuế chưa phân phối',
        [
          ['opening', '2.1. Số dư đầu kỳ', '', '', '0.00'],
          ['movements', '2.2. Phát sinh trong kỳ', '', '', ''],
          ['entry', 'Kết chuyển lãi', M(13 - D), '', ''],
          ['entry', 'Trích quỹ', '', M(1), ''],
          ['closing', '2.3. Số dư cuối kỳ', '', '', M(12 - D)],
        ],
      ],
      [
        '3. Các quỹ thuộc vốn chủ sở hữu: 418 – Các quỹ thuộc vốn chủ sở hữu',
        [
          ['opening', '3.1. Số dư đầu kỳ', '', '', '0.00'],
          ['movements', '3.2. Phát sinh trong kỳ', '', '', ''],
          ['entry', 'Trích quỹ', M(1), '', ''],
          ['closing', '3.3. Số dư cuối kỳ', '', '', M(1)],
        ],
      ],
    ],
    "no total rows; the funds (418) last, in the form's order, not by code"
  );
  t.ok(
    b.checks.every((c: Any) => c.ties),
    'each part ties'
  );
  t.end();
});

test('116-4 B01-DNSN: 200 = 500, each line from its books; 110 is S2d’s closing', async (t) => {
  const f = await form(S, 'VN-B01-DNSN', { asOf: '2027-12-31' });
  t.deepEqual(
    amounts(f),
    [
      ['110', M(467)],
      ['120', M(71)],
      ['130', '0.00'],
      ['140', M(120 - D)],
      ['150', M(5)],
      ['200', M(663 - D)],
      ['300', M(150)],
      ['310', M(134)],
      ['320', M(16)],
      ['400', M(513 - D)],
      ['410', M(500)],
      ['420', M(12 - D)],
      ['430', M(1)],
      ['500', M(663 - D)],
    ],
    '110 bank (not the gold, in 150); 120 the customer, the advance, the VAT; 310 the supplier and wages; 320 VAT, PIT, CIT'
  );
  t.deepEqual(
    f.checks.map((c: Any) => [c.id, c.ties]),
    [['assets-equal-sources', true]],
    '200 = 500'
  );
  t.deepEqual(f.leftOut, [], 'every account with a figure is on a line');
  t.deepEqual(
    f.lines.map((l: Any) => [l.code, l.books ?? null]),
    [
      ['110', ['VN-S2d-DNSN']],
      ['120', ['VN-S4a-DNSN', 'VN-S3b-DNSN']],
      ['130', ['VN-S2c-DNSN']],
      ['140', ['VN-S4b-DNSN']],
      ['150', []],
      ['200', null],
      ['300', null],
      ['310', ['VN-S4a-DNSN']],
      [
        '320',
        [
          'VN-S2a-DNSN',
          'VN-S3a-DNSN',
          'VN-S3b-DNSN',
          'VN-S2b-DNSN',
          'VN-S4a-DNSN',
          'VN-S4c-DNSN',
        ],
      ],
      ['400', null],
      ['410', ['VN-S4d-DNSN']],
      ['420', ['VN-S4d-DNSN']],
      ['430', ['VN-S4d-DNSN']],
      ['500', null],
    ],
    'each account line names the books TT58 reads it from'
  );
  const s2d = await book(S, 'VN-S2d-DNSN', ...Y27);
  t.equal(
    s2d.sections
      .reduce((a: number, s: Any) => a + Number(s.closing), 0)
      .toFixed(2),
    f.lines[0].amounts.current,
    "110 = S2d-DNSN's closings"
  );
  const s4d = await book(S, 'VN-S4d-DNSN', ...Y27);
  t.deepEqual(
    s4d.sections.map((s: Any) => (-Number(s.closing)).toFixed(2)),
    [
      f.lines[10].amounts.current,
      f.lines[11].amounts.current,
      f.lines[12].amounts.current,
    ],
    "410, 420 and 430 = S4d-DNSN's closings (the year closed)"
  );
  t.end();
});

test('116-4 B02-DNSN: 01 and 02 are S2b’s revenue and costs; the closing entries out', async (t) => {
  const f = await form(S, 'VN-B02-DNSN', {
    fromDate: '2027-01-01',
    toDate: '2027-12-31',
  });
  t.deepEqual(
    amounts(f),
    [
      ['01', M(100)],
      ['02', M(83 + D)],
      ['03', M(17 - D)],
      ['10', M(4)],
      ['20', M(13 - D)],
    ],
    '20 = what was closed to 4212'
  );
  t.deepEqual(f.leftOut, [], 'every income and expense account is on a line');
  const s2b = await book(S, 'VN-S2b-DNSN', ...Y27);
  const groupTotal = (key: string) =>
    s2b.sections
      .find((s: Any) => s.key === key)
      .rows.find((r: Any) => r.kind === 'groupTotal').cells.amount;
  t.deepEqual(
    [groupTotal('revenue'), groupTotal('costs')],
    [f.lines[0].amounts.current, f.lines[1].amounts.current],
    "01 and 02 = S2b-DNSN's revenue and costs"
  );
  t.end();
});

test('116-4 due: group 4 → the year end + 90 days (2028-03-30)', async (t) => {
  const b01 = await form(S, 'VN-B01-DNSN', { asOf: '2027-12-31' });
  const b02 = await form(S, 'VN-B02-DNSN', {
    fromDate: '2027-01-01',
    toDate: '2027-12-31',
  });
  t.deepEqual(
    [b01.filing, b02.filing].map((x: Any) => [
      x.group,
      x.fiscalYearEnd,
      x.required,
      x.due,
      x.basis,
    ]),
    [
      [
        4,
        '2027-12-31',
        true,
        '2028-03-30',
        'Thông tư 58/2026 Điều 10 khoản 1 điểm a',
      ],
      [
        4,
        '2027-12-31',
        true,
        '2028-03-30',
        'Thông tư 58/2026 Điều 10 khoản 1 điểm a',
      ],
    ],
    'both, within 90 days of the year end'
  );
  t.end();
});

test('116-4 due: none for groups 1 and 3; group 2 due; unknown with no group', async (t) => {
  const G = await company();
  t.equal(
    (await setGroup(G, 'revenuePercent', 'revenuePercent', '2027-01-01'))
      .status,
    200,
    'group 1 in 2027'
  );
  t.equal(
    (await setGroup(G, 'deduction', 'revenuePercent', '2028-01-01')).status,
    200,
    'group 3 in 2028'
  );
  t.equal(
    (await setGroup(G, 'revenuePercent', 'taxableIncome', '2029-01-01')).status,
    200,
    'group 2 in 2029'
  );
  const at = async (asOf: string) =>
    (await form(G, 'VN-B01-DNSN', { asOf })).filing;
  const rows = [];
  for (const asOf of ['2026-12-31', '2027-12-31', '2028-12-31', '2029-12-31']) {
    const x = await at(asOf);
    rows.push([asOf, x.group, x.required, x.due]);
  }
  t.deepEqual(
    rows,
    [
      ['2026-12-31', null, false, null],
      ['2027-12-31', 1, false, null],
      ['2028-12-31', 3, false, null],
      ['2029-12-31', 2, true, '2030-03-31'],
    ],
    'no B01/B02 is due for groups 1 and 3; group 2: 90 days'
  );
  t.ok(
    /không phải nộp/.test((await at('2028-12-31')).words.local),
    "group 3's words: none to submit"
  );
  t.end();
});

test('116-4 refusals and soundness: B01/B02-DNSN for a micro company only; definitions sound', async (t) => {
  const N = await company('tt133');
  let err: Any = null;
  try {
    await form(N, 'VN-B01-DNSN', { asOf: '2027-12-31' });
  } catch (e) {
    err = e;
  }
  t.ok(
    err instanceof AgentToolError &&
      (err as Any).details?.reason === 'FORM_NOT_FOR_ORGANIZATION_TYPE',
    'a TT133 company is refused B01-DNSN'
  );
  t.deepEqual(
    STATUTORY_FORMS.filter((f) => /-DNSN$/.test(f.id)).map((f) => [
      f.id,
      validateDefinition(f),
    ]),
    [
      ['VN-B01-DNSN', []],
      ['VN-B02-DNSN', []],
    ],
    'both registered and sound (every book a line names is built)'
  );
  const b01 = STATUTORY_FORMS.find((f) => f.id === 'VN-B01-DNSN')!;
  t.deepEqual(
    validateDefinition({
      ...b01,
      lines: b01.lines.map((l) =>
        l.code === '110' ? { ...l, books: ['VN-S9z-DNSN'] } : l
      ),
    }).map((i) => [i.code, i.problem]),
    [['110', 'names the book VN-S9z-DNSN, which is not built']],
    'a line naming a book that is not built is not sound'
  );
  t.end();
});

test('116-4b (verifier-2 r129 S3 1, S4 1): B01-DNSN on a year not yet closed: 420 is the year’s profit; CIT paid ahead is in 150', async (t) => {
  const V = await company();
  await setGroup(V, 'deduction', 'taxableIncome', '2027-01-01');
  for (const [name, role] of [
    ['KH A', 'Customer'],
    ['NCC A', 'Supplier'],
  ])
    await V.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
  await journal(V, '2027-01-05', 'Góp vốn', [
    ['1121', 500],
    ['4111', -500],
  ]);
  await journal(V, '2027-02-10', 'Bán hàng', [
    ['131', 330, 'KH A'],
    ['5111', -300],
    ['33311', -30],
  ]);
  await journal(V, '2027-02-20', 'Mua dịch vụ', [
    ['6422', 100],
    ['1331', 10],
    ['331', -110, 'NCC A'],
  ]);
  await journal(V, '2027-03-31', 'Lương', [
    ['6421', 40],
    ['334', -40],
  ]);
  await journal(V, '2027-04-10', 'Mua vàng', [
    ['1113', 10],
    ['1121', -10],
  ]);
  // CIT paid ahead with none accrued: 3334 on the debit side.
  await journal(V, '2027-07-30', 'Tạm nộp thuế TNDN', [
    ['3334', 5],
    ['1121', -5],
  ]);
  const f = await form(V, 'VN-B01-DNSN', { asOf: '2027-12-31' });
  t.deepEqual(
    [amounts(f), f.checks.map((c: Any) => [c.id, c.ties]), f.leftOut],
    [
      [
        ['110', M(485)],
        ['120', M(340)],
        ['130', '0.00'],
        ['140', '0.00'],
        ['150', M(15)],
        ['200', M(840)],
        ['300', M(180)],
        ['310', M(150)],
        ['320', M(30)],
        ['400', M(660)],
        ['410', M(500)],
        ['420', M(160)],
        ['430', '0.00'],
        ['500', M(840)],
      ],
      [['assets-equal-sources', true]],
      [],
    ],
    '420 = 300 − 100 − 40, not closed; 150 = the gold 10 + the CIT paid ahead 5; 320 the output VAT only'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
