/**
 * Issue 241 round 3: print_pack (spec 06, 4.9; 9 checks 6, 10 and 13 for
 * the PDFs; B3: pinned dates, a header and footer on every page).
 *
 * Companies (synthetic, shared rule 9): L (companyL241) with Bank D's set,
 * and V (Vietnam, Circular 99) for the Vietnamese lender pack.
 */
import { createHash } from 'crypto';
import type { Fyo } from 'fyo';
import { companyTodaySync } from 'models/companyTimeZone';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setCovenants } from '../covenants';
import { taxIdLabel } from '../print/language';
import {
  CODE_WORDS,
  PackKind,
  packPrintModel,
  paperText,
  renderPack,
} from '../print/packPdf';
import {
  AS_OF,
  companyL,
  counts,
  inZone,
  je,
  opened,
  read,
} from './companyL241';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: "Bank D's facility letter (synthetic)",
};
const BANK_D = {
  lender: 'Bank D',
  covenants: [
    {
      measure: 'currentRatio',
      comparator: '>=',
      threshold: '1.50',
      testFrequency: 'quarterly',
    },
    {
      measure: 'minimumCash',
      comparator: '>=',
      threshold: '100000',
      testFrequency: 'monthly',
    },
  ],
  loanAccounts: ['Loans-Current', 'Loans-Non Current'],
  interestAccounts: ['Interest on Loan'],
};

const PACKS: [PackKind, string, Record<string, unknown>][] = [
  ['brief', 'get_owner_brief', { asOf: AS_OF }],
  ['board', 'get_board_summary', { month: '2026-12' }],
  ['lender', 'get_lender_pack', { testDate: AS_OF }],
];
const inputOf = (kind: PackKind, input: Record<string, unknown>) => ({
  pack: kind,
  ...input,
});
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
/** The page's rows as a reader sees them: runs on one line, left to right. */
const rowsOf = (out: {
  runs?: { text: string; page: number; x: number; y: number }[];
}) => {
  const at = new Map<string, { x: number; text: string }[]>();
  for (const r of out.runs ?? []) {
    const k = `${r.page}:${r.y.toFixed(1)}`;
    at.set(k, [...(at.get(k) ?? []), { x: r.x, text: r.text }]);
  }
  return [...at.values()].map((xs) =>
    xs.sort((a, b) => a.x - b.x).map((x) => x.text)
  );
};
const hasRow = (rows: string[][], want: string[]) =>
  rows.some((r) => JSON.stringify(r) === JSON.stringify(want));
/** No internal name on paper (Product/UX r3, S3-4). */
const internal = (texts: string[]) =>
  texts.filter((x) =>
    /get_[a-z_]+|\[\d+\]\.|#\d{3}|[A-Z]+_[A-Z_]+|\basOf\b|onAccount|APA-\d|\d\.\d{6}/.test(
      x
    )
  );

/** The tool's own model, rendered here so the drawn strings can be read. */
async function direct(
  fyo: Fyo,
  kind: PackKind,
  tool: string,
  input: Record<string, unknown>,
  lang?: 'en' | 'vi'
) {
  const answer = await read(fyo, tool, input);
  const language = lang ?? (answer.country === 'vn' ? 'vi' : 'en');
  const model = packPrintModel(kind, answer as Any, {
    language,
    taxIdLabel: taxIdLabel(answer.country, language),
    taxId: null,
    today: companyTodaySync(fyo),
  });
  return { model, out: await renderPack(model) };
}

let l: Fyo;

test('setup: L with Bank D', async (t) => {
  l = await companyL();
  await setCovenants(l, { ...BANK_D, ...owner } as Any);
  t.end();
});

test('check 10: each pack prints, with a header and footer on every page', async (t) => {
  for (const [kind, tool, input] of PACKS) {
    const pdf = await read(l, 'print_pack', inputOf(kind, input));
    const { model, out } = await direct(l, kind, tool, input);
    t.equal(
      pdf.sha256,
      sha(out.bytes),
      `${kind}: the page drawn here is the tool's`
    );
    t.deepEqual(
      [pdf.contentType, pdf.language, pdf.pages, pdf.fileName.slice(-4)],
      ['application/pdf', 'en', out.pages, '.pdf'],
      `${kind}: a PDF in en`
    );
    for (let p = 1; p <= out.pages; p++) {
      const on = out.runs!.filter((r) => r.page === p).map((r) => r.text);
      t.deepEqual(
        [
          on.includes('Sample Lantern Pte. Ltd.'),
          on.some((x) => x.includes('SGD') && x.includes('unaudited')),
          on.includes(`Page ${p} of ${out.pages}`),
        ],
        [true, true, true],
        `${kind}, page ${p}: the company, the details and the page number`
      );
    }
    t.ok(
      out.runs!.every((r) => r.x >= 41 && r.x + r.width <= 595.28 - 41),
      `${kind}: nothing drawn past the margins`
    );
    if (kind === 'brief') t.equal(out.pages, 1, 'the brief fits one A4 page');
    const rows = rowsOf(out);
    t.deepEqual(internal(out.texts), [], `${kind}: no internal name on paper`);
    if (kind === 'board')
      t.deepEqual(
        [
          out.runs!.find((x) => x.text === 'Appendix')!.page,
          hasRow(rows, ['Income', '175,000', '2,000,000']),
          hasRow(rows, ['Profit (loss)', '−91,500', '150,485']),
          hasRow(rows, [
            'Income',
            '2,000,000',
            '2,100,000',
            '−100,000',
            '−4.8%',
          ]),
          hasRow(rows, ['Change in cash', '−57,250']),
          rows.some((r) => r[0] === 'Borrowings'),
          hasRow(rows, [
            'Current ratio',
            '2.00',
            'at least 1.50',
            'Met',
            '25.0%',
          ]),
          out.texts.filter((x) => x.startsWith('Depreciation rose')).length,
          out.texts.some((x) => x.startsWith('Results: the profit and loss')),
          out.texts.includes('The month’s controls review: not available yet'),
        ],
        [out.pages, true, true, true, true, false, true, 0, true, true],
        'the board (S3-1, S3-4, S3-8): results, budget, cash and covenants as tables, no zero step, each change once, sources in words, the appendix last'
      );
    if (kind === 'lender')
      t.deepEqual(
        [
          out.pages,
          out.texts[out.texts.indexOf('Sample Lantern Pte. Ltd.') + 2],
          out.runs!.find((x) => x.text === 'Ratios and covenants')!.page,
          out.runs!.find((x) => x.text === 'Statements')!.page,
          hasRow(rows, ['Current ratio', '2.00']),
          hasRow(rows, [
            'Minimum cash',
            '180,000',
            'at least 100,000',
            'Met',
            '44.4%',
          ]),
        ],
        [2, 'Management accounts for the bank', 1, 2, true, true],
        "the lender pack (S3-3, S3-5): no cover; 4.9's Singapore title, ratios to 2 places and covenants on page 1, statements on page 2"
      );
    if (kind === 'brief')
      t.deepEqual(
        [
          hasRow(rows, [
            'Customer C1',
            'SINV-1010, group A, 22 days overdue, later than usual',
            '40,000',
          ]),
          hasRow(rows, ['Total to chase', '83,000']),
          out.texts.filter((x) => /items? waits? for your approval/.test(x))
            .length,
          out.texts.some((x) => /^0 /.test(x)),
          out.texts.includes('Week 8: 96,000'),
        ],
        [true, true, 1, false, false],
        'the brief (S3-1, S3-8): the chase list a table; no repeat of a decision, no zero line, the week in its shortfall'
      );
    const dates = [
      ...Buffer.from(pdf.pdfBase64, 'base64')
        .toString('latin1')
        .matchAll(/\/(CreationDate|ModDate) ?\(D:(\d{8})/g),
    ]
      .map((x) => `${x[1]} ${x[2]}`)
      .sort();
    t.deepEqual(
      dates,
      ['CreationDate 20261231', 'ModDate 20261231'],
      `${kind}: B3, the PDF's dates are the pack's own, not today's`
    );
    t.ok(
      model.blocks.length > 5,
      `${kind}: ${model.blocks.length} blocks from the answer`
    );
  }
  t.end();
});

test('check 10: the same input gives the same bytes, and nothing is stored', async (t) => {
  const before = await counts(l);
  for (const [kind, , input] of PACKS) {
    const a = await read(l, 'print_pack', inputOf(kind, input));
    const b = await read(l, 'print_pack', inputOf(kind, input));
    t.equal(a.sha256, b.sha256, `${kind}: the same sha256 twice`);
  }
  t.deepEqual(await counts(l), before, 'no row written');
  t.end();
});

test('check 13: the same PDF in both time zones', async (t) => {
  for (const [kind, , input] of PACKS) {
    const a = await inZone('Asia/Ho_Chi_Minh', () =>
      read(l, 'print_pack', inputOf(kind, input))
    );
    const b = await inZone('America/Los_Angeles', () =>
      read(l, 'print_pack', inputOf(kind, input))
    );
    t.equal(a.sha256, b.sha256, `${kind}: Ho Chi Minh City and Los Angeles`);
  }
  t.end();
});

test('refused: the board without a month, the lender pack without a test date', async (t) => {
  const codes: unknown[] = [];
  for (const kind of ['board', 'lender'] as const)
    try {
      await read(l, 'print_pack', { pack: kind });
      codes.push(null);
    } catch (e) {
      codes.push([
        (e as Any).code,
        (e as Any).details?.field ?? (e as Any).details?.issues?.[0]?.field,
      ]);
    }
  t.deepEqual(
    codes,
    [
      ['VALIDATION_ERROR', 'month'],
      ['VALIDATION_ERROR', 'testDate'],
    ],
    'each names its field'
  );
  t.end();
});

test('S3-2: a covenant not met stands out without colour (L2, after the dividend)', async (t) => {
  const l2 = await companyL({ dividend: true });
  await setCovenants(l2, { ...BANK_D, ...owner } as Any);
  for (const [kind, tool, input] of PACKS.slice(1)) {
    const { model, out } = await direct(l2, kind, tool, input);
    const row = model.blocks
      .flatMap((b) => (b.kind === 'table' ? b.rows : []))
      .find((r) => r.cells[0] === 'Minimum cash')!;
    t.deepEqual(
      [row.cells.slice(1, 4), row.strong, hasRow(rowsOf(out), row.cells)],
      [['70,000', 'at least 100,000', 'NOT MET'], true, true],
      `${kind}: in bold, its status in its own column`
    );
    if (kind !== 'board') continue;
    // Verifier r3 S2-1: L2's cost of sales ("Cost of Sales", Singapore's
    // standard chart) has no type, so get_finance_kpis gives
    // NO_COST_OF_SALES; the page says what was checked, not that no cost of
    // sales is booked (the Changes section lists it).
    const page = out.texts.join(' ');
    const why =
      'not available (no account of type Cost of Goods Sold moved in the period; set that type on the cost of sales account)';
    t.deepEqual(
      [
        page.includes(`Days inventory outstanding (DIO): ${why}`),
        page.includes(`Cash conversion cycle: ${why}`),
        page.includes('Cost of Sales'),
        /cost of sales is booked/i.test(page),
      ],
      [true, true, true, false],
      'board: DIO and the cycle say what get_finance_kpis checked, on a page that lists Cost of Sales'
    );
  }
  const { out } = await direct(l2, 'brief', 'get_owner_brief', {
    asOf: AS_OF,
  });
  const twice = out.texts.filter(
    (x, i) => x.length > 12 && out.texts.indexOf(x) !== i
  );
  t.deepEqual(
    [
      out.pages,
      twice,
      out.texts.includes('Cash at 31 Dec 2026: 70,000'),
      out.texts.some((x) => x.startsWith('Cash forecast: ')),
    ],
    [1, [], false, true],
    "L2's brief (D6 and more findings) still fits one page: nothing said twice, D6's figures not again under Covenants, a source's notes on one line"
  );
  t.end();
});

test('check 6: V’s lender pack in Vietnamese, en beneath, with the preview banner', async (t) => {
  const v = getTestFyo();
  opened.push(v);
  const options = await resolveSetupWizardOptions(v, {
    companyName: 'Công ty Mẫu Vân',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'tt99',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, v);
  const leaf = async (prefix: string) => {
    const rows = (await v.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber'],
      filters: { isGroup: false },
      orderBy: 'accountNumber',
      order: 'asc',
    })) as { name: string; accountNumber?: string }[];
    return rows.find((r) => String(r.accountNumber ?? '').startsWith(prefix))!
      .name;
  };
  const m = 1_000_000;
  await je(
    v,
    '2026-10-01',
    [
      [await leaf('1121'), 400 * m, 0],
      [await leaf('156'), 300 * m, 0],
      [await leaf('331'), 0, 250 * m],
      [await leaf('411'), 0, 450 * m],
    ] as Any,
    'Opening Entry'
  );
  // A December sale, so the balances read at the test date.
  await je(v, '2026-12-31', [
    [await leaf('1121'), 50 * m, 0],
    [await leaf('511'), 0, 50 * m],
  ] as Any);
  await setCovenants(v, {
    lender: 'Ngân hàng Mẫu',
    covenants: [
      {
        measure: 'currentRatio',
        comparator: '>=',
        threshold: '1.20',
        testFrequency: 'quarterly',
      },
    ],
    ...owner,
  } as Any);
  const pdf = await read(v, 'print_pack', {
    pack: 'lender',
    testDate: AS_OF,
  });
  const { model, out } = await direct(v, 'lender', 'get_lender_pack', {
    testDate: AS_OF,
  });
  // Product/UX r3 S4 (#241 follow-up): a "label: figure" line gives its
  // English label beneath, not the figure again in English format.
  const figureLines = model.blocks.filter(
    (b) => b.kind === 'text' && /: [−-]?[\d.,]+%?$/.test(b.text) && b.en
  ) as { text: string; en?: string }[];
  t.deepEqual(
    [
      figureLines.length > 3,
      figureLines
        .filter((b) => /: [−-]?[\d.,]+%?$/.test(String(b.en)))
        .map((b) => b.en),
      figureLines.map((b) => b.en),
    ],
    [
      true,
      [],
      [
        'Total assets',
        'Total liabilities',
        'Total equity',
        'Income',
        'Expense',
        'Net profit, 1 Oct 2026–31 Dec 2026',
      ],
    ],
    `V's statements: ${figureLines.length} figure lines, each with its English label beneath, no figure`
  );
  t.deepEqual(
    [pdf.language, pdf.sha256],
    ['vi', sha(out.bytes)],
    'vi by the company, the page drawn here'
  );
  t.deepEqual(
    [
      out.texts.includes('Hồ sơ tài chính gửi ngân hàng'),
      out.texts.includes('Management accounts for the bank'),
      out.texts.some((x) => x.startsWith('B01, B02 (bản xem trước')),
      out.texts.some((x) => x.startsWith('B01, B02 (preview')),
      out.texts.some((x) => x.includes('Trang 1/')),
      hasRow(rowsOf(out), ['Hệ số thanh toán ngắn hạn', '3,00']),
      hasRow(rowsOf(out), [
        'Hệ số thanh toán ngắn hạn',
        '3,00',
        'tối thiểu 1,20',
        'Đạt',
        '60,0%',
      ]),
      out.texts.some((x, i) => x.length > 12 && x === out.texts[i + 1]),
      internal(out.texts),
    ],
    [true, true, true, true, true, true, true, false, []],
    "4.9's Vietnamese title with the English beneath, the preview banner, Vietnamese page numbers; ratios and the covenant in tables, no text printed twice (S3-6)"
  );
  t.end();
});

test('S3-7: a heading is never left alone at a page foot', async (t) => {
  const moved: number[] = [];
  for (let k = 40; k <= 80; k++) {
    const out = await renderPack({
      pack: 'board',
      language: 'en',
      bilingual: false,
      title: 'A test page',
      fileName: 'test.pdf',
      header: { company: 'Sample Co (synthetic)', details: 'SGD' },
      pageWords: 'Page {n} of {count}',
      pinned: '2026-12-31',
      blocks: [
        { kind: 'title', text: 'A test page' },
        ...Array.from({ length: k }, (_, i) => ({
          kind: 'text' as const,
          text: `Line ${i + 1}`,
        })),
        { kind: 'heading', text: 'Section B' },
        { kind: 'text', text: 'B one' },
        { kind: 'text', text: 'B two' },
        { kind: 'text', text: 'B three' },
      ],
    });
    const page = (x: string) => out.runs!.find((r) => r.text === x)!.page;
    if (page('Section B') !== page('B three')) moved.push(k);
  }
  t.deepEqual(
    moved,
    [],
    'Section B and its lines on one page, wherever it falls'
  );
  t.end();
});

test('follow-up: a Vietnamese board print says the cash steps in Vietnamese', async (t) => {
  const { model } = await direct(
    l,
    'board',
    'get_board_summary',
    { month: '2026-12' },
    'vi'
  );
  const bridge = model.blocks.find(
    (b) =>
      b.kind === 'table' &&
      b.columns.some((c) => c.text === 'Ảnh hưởng đến tiền')
  ) as Extract<typeof model.blocks[number], { kind: 'table' }>;
  const labels = bridge.rows.map((r) => r.cells[0]);
  t.deepEqual(
    [
      labels.includes('Phải thu khách hàng'),
      labels.includes('Khấu hao TSCĐ'),
      labels.filter((x) =>
        /receivables|payables|Depreciation|Net cash/.test(x)
      ),
    ],
    [true, true, []],
    `the bridge table's rows in Vietnamese: ${labels.join(' | ')}`
  );
  t.end();
});

test('follow-up: the code words say what was checked', (t) => {
  t.deepEqual(
    [CODE_WORDS.NO_CURRENT_GROUPS, CODE_WORDS.EXECUTION_ERROR],
    [
      {
        en: 'the chart of accounts has no "Current Assets" or "Current Liabilities" group',
        vi: 'hệ thống tài khoản không có nhóm "Current Assets" hoặc "Current Liabilities"',
      },
      {
        en: 'the report could not be read: an error in Pacioli',
        vi: 'không đọc được báo cáo: lỗi trong Pacioli',
      },
    ],
    'get_finance_kpis refuses when either group is missing: "or" (verifier r3 v2 S4); a fault is no refusal (S4-2)'
  );
  t.end();
});

test('S4-3: paper drops field names in brackets, not names like eBay', (t) => {
  t.deepEqual(
    [
      paperText('Sold on (eBay), for an (iPhone) case'),
      paperText('Cash now (openingCash)'),
      paperText('Lowest week (rows[3].closingCash)'),
      paperText('Spendable (spendable.dueWithin30 and spendable.unknown)'),
      paperText('Covenants (NOT_MET) at asOf (#241 round 2)'),
    ],
    [
      'Sold on (eBay), for an (iPhone) case',
      'Cash now',
      'Lowest week',
      'Spendable',
      'Covenants at the date',
    ]
  );
  t.end();
});

test('close', async () => {
  for (const f of opened.splice(0)) await f.close();
});
