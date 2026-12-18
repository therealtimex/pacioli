/**
 * Pacioli (#112, task 112b): the household follow-ups after part 1.
 *
 * 1. A period that spans a change of tax status gives each status its own
 *    book (`parts`): S1a-HKD up to the change, S2a-HKD from it, each with
 *    its own ties. A status set again (the same one) does not split it; a
 *    span before any status is the revenue lines, with no book.
 * 2. A household is not an enterprise: Circular 133's DNN books and forms
 *    don't apply to it (the lists say so), and asked for by address they
 *    are refused in words: the book, the form, their CSV and their PDF.
 *    A TT133 company's lists and reads are pinned byte for byte (sha256
 *    taken at base b55966c2). Widened (lead, 12-09): this holds for every
 *    type whose TT133 chart is hidden (`hiddenChart`): a micro-enterprise
 *    (Circular 58/2026) too, in its own words; tt99 is pinned unchanged.
 * 3. S2a's business-line shares round to the currency's minor unit: whole
 *    đồng for VND.
 * 4. A viewer reads the household view; the book's PDF and setting the
 *    tax status stay refused to a viewer.
 *
 * Synthetic companies, all names and figures made up (shared rule 9).
 */
import { createHash } from 'crypto';
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import { makeCredential } from 'server/credentials';
import { companyToday } from 'models/companyTimeZone';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { businessLineShares } from '../books/revenue';
import { runInCompany } from '../companyContext';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  handleAccountingBookPdfRequest,
  handleStatutoryFormPdfRequest,
  handleViewRequest,
} from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-household-112b-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const M = (n: number) => `${n * 1_000_000}.00`;

let seq = 0;
const opened: Fyo[] = [];

interface Co {
  fyo: Fyo;
  code: (c: string) => Promise<string>;
  read: (tool: string, input: Record<string, unknown>) => Promise<Any>;
  write: (tool: string, input: Record<string, unknown>) => Promise<Any>;
  refusal: (tool: string, input: Record<string, unknown>) => Promise<string>;
}

async function company(
  name: string,
  organizationType: string,
  year = 2026
): Promise<Co> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: name,
      country: 'Vietnam',
      currency: 'VND',
      bankName: 'Ngân hàng Mẫu',
      fiscalYearStart: `${year}-01-01`,
      fiscalYearEnd: `${year}-12-31`,
      chartOfAccounts: VN_CHART,
      organizationType,
    },
    fyo
  );
  const code = async (c: string) => {
    const a = await getAccountByCode(fyo, c);
    if (!a) throw new Error(`no account ${c}`);
    return typeof a === 'string' ? a : (a as Any).name;
  };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `hh112b-${tool}-${++seq}`,
      agentId: 'household-agent',
      reason: 'household test',
      ...input,
    });
  const refusal = async (tool: string, input: Record<string, unknown>) => {
    try {
      await invokeAgentTool(fyo, tool, input);
    } catch (e) {
      const x = e as Any;
      return `${String(x.code ?? '')}${
        x.details?.reason ? `/${String(x.details.reason)}` : ''
      } ${String(x.message)}`;
    }
    return '(not refused)';
  };
  return { fyo, code, read, write, refusal };
}

/** A tt99 company: its own chart (Circular 99/2025), from setup's options. */
async function tt99Company(name: string): Promise<Co> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: name,
      bankName: 'Ngân hàng Mẫu',
      country: 'Vietnam',
      currency: 'VND',
      organizationType: 'tt99',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any),
    fyo
  );
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  return {
    fyo,
    code: async () => '',
    read,
    write: read,
    refusal: async () => '',
  };
}

async function je(co: Co, date: string, lines: [string, number][]) {
  const draft = await co.write('create_draft_journal_entry', {
    date,
    userRemark: `synthetic ${date}`,
    lines: await Promise.all(
      lines.map(async ([c, v]) => ({
        account: await co.code(c),
        ...(v > 0 ? { debit: M(v) } : { credit: M(-v) }),
      }))
    ),
  });
  const req = await co.write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: draft.name }],
  });
  await decideBatch(
    co.fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'chu-ho',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await co.write('submit_batch', { batchId: req.batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
}

const auth = (token = APPROVER_TOKEN) => ({
  authorization: `Bearer ${token}`,
});

const approvals = (
  fyo: Fyo,
  action: 'settings',
  body: unknown,
  token = APPROVER_TOKEN
) =>
  handleApprovalsRequest(
    {
      method: body === undefined ? 'GET' : 'POST',
      action,
      query: {},
      body,
      headers: auth(token),
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const setStatus = (
  fyo: Fyo,
  status: string,
  effectiveFrom: string,
  token = APPROVER_TOKEN
) =>
  approvals(
    fyo,
    'settings',
    {
      householdTaxStatus: { status, effectiveFrom },
      approverId: 'Chủ Hộ',
      approverKind: 'human',
      reason: 'tình trạng thuế',
    },
    token
  );

const view = (
  fyo: Fyo,
  route: Parameters<typeof handleViewRequest>[0]['route'],
  query: Record<string, string>,
  token = APPROVER_TOKEN
) =>
  handleViewRequest(
    { method: 'GET', route, params: {}, query, headers: auth(token) },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const sha = (v: unknown) =>
  createHash('sha256')
    .update(typeof v === 'string' ? v : JSON.stringify(v))
    .digest('hex');

const errorText = (r: { status: number; payload: Any }) =>
  `${r.status} ${String(
    r.payload?.reason ?? r.payload?.details?.reason ?? ''
  )} ${String(r.payload?.error ?? '')}`;

/* ------------------------------------------------------------------ */

let hh: Co;
let sme: Co;

test('setup: a household with two items on two business lines, and a TT133 company', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  hh = await company('Hộ Thử 112b', 'household');
  sme = await company('Công ty Thử 112b', 'tt133');
  const goods = await hh.code('5111');
  for (const [item, line] of [
    ['Trà Thử', 'Đồ uống'],
    ['Bánh Thử', 'Bánh ngọt'],
  ] as const)
    await hh.fyo.doc
      .getNewDoc('Item', {
        name: item,
        rate: hh.fyo.pesa(10000),
        for: 'Sales',
        itemType: 'Product',
        incomeAccount: goods,
        businessLine: line,
      })
      .sync();
  await hh.fyo.doc
    .getNewDoc('Party', {
      name: 'Khách Thử',
      role: 'Customer',
      defaultAccount: await hh.code('131'),
    })
    .sync();
  // Revenue on 10 March (30 million) and 20 November (20 million).
  await je(hh, '2026-03-10', [
    ['1111', 30],
    ['5111', -30],
  ]);
  await je(hh, '2026-11-20', [
    ['1111', 20],
    ['5111', -20],
  ]);
  t.pass('set up');
});

test('3. business-line shares round to the currency minor unit (whole đồng for VND)', async (t) => {
  const inv = hh.fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Khách Thử',
    date: new Date('2026-04-01T00:00:00'),
  });
  await inv.append('items', {
    item: 'Trà Thử',
    quantity: 1,
    rate: hh.fyo.pesa(10000),
  });
  await inv.append('items', {
    item: 'Bánh Thử',
    quantity: 2,
    rate: hh.fyo.pesa(10000),
  });
  await inv.sync();
  // Revenue of 100,000 shared 1:2 (a voucher whose revenue differs from
  // its lines' amounts, as after a discount or a rate): 33,333.33 and
  // 66,666.67 at 2 places; whole đồng in VND.
  const voucher = {
    date: '2026-04-01',
    referenceType: 'SalesInvoice',
    referenceName: inv.name!,
    party: 'Khách Thử',
    net: hh.fyo.pesa(100000),
    tillSession: null,
  };
  const shares = (await businessLineShares(hh.fyo, [voucher])).get(voucher)!;
  t.deepEqual(
    shares.map((s) => [s.line, s.net.float]),
    [
      ['Đồ uống', 33333],
      ['Bánh ngọt', 66667],
    ],
    'VND: 33,333 and 66,667, no fraction of a đồng'
  );
  t.equal(
    shares.reduce((a, s) => a.add(s.net), hh.fyo.pesa(0)).float,
    100000,
    'the shares still add up to the voucher'
  );
  await inv.delete();
});

/**
 * core2 r127: master fb37aff3 merged core2 r126 (#116 116-2) after this
 * spec was written on b55966c2: list_accounting_books also lists the five
 * micro books (TT58, `-DNSN`), which apply to a micro company only. The
 * pins below leave them out, so they still say b55966c2's books are
 * unchanged, byte for byte.
 */
const DNSN_BOOKS = [
  'VN-S1-DNSN',
  'VN-S2a-DNSN',
  'VN-S2b-DNSN',
  'VN-S2c-DNSN',
  'VN-S2d-DNSN',
  'VN-S3a-DNSN',
  'VN-S3b-DNSN',
  // core2 116-4: the optional books S4a–S4d.
  'VN-S4a-DNSN',
  'VN-S4b-DNSN',
  'VN-S4c-DNSN',
  'VN-S4d-DNSN',
];
/** core2 r131: Circular 99's books and Circular 152's Art. 6–7 books. */
const R131_BOOKS = [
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
  'VN-S2b-HKD',
  'VN-S2c-HKD',
  'VN-S2d-HKD',
  'VN-S2e-HKD',
  'VN-S3a-HKD',
];
const TT152_BASE_SOURCE = {
  text: 'Thông tư 152/2025/TT-BTC with its forms, as reproduced on a private legal host (expertis.vn), a second reproduction agreeing',
  url: 'https://expertis.vn/van-ban/thong-tu-152-2025-tt-btc-huong-dan-ke-toan-cho-cac-ho-kinh-doanh/',
  kind: 'secondary',
};
const asAtBase140 = (b: Any) => ({
  ...b,
  source: TT152_BASE_SOURCE,
  statusNote:
    typeof b.statusNote === 'string'
      ? b.statusNote.replace(
          'Layout read from Circular 152/2025’s signed text in the Official Gazette (Công báo No. 51, 23/01/2026).',
          'Layout read from Circular 152/2025 as reproduced on a private legal host (a second reproduction agrees), not from the Official Gazette: secondary.'
        )
      : b.statusNote,
  columns: (b.columns as Any[]).map((c) =>
    b.id === 'VN-S2a-HKD' && c.code === 'B'
      ? { ...c, label: { ...c.label, local: 'Ngày tháng' } }
      : c
  ),
});
const FOREIGN_WORDS =
  / A fund or account in foreign currency is in its đồng value, .* is not in this book\.$/;
const asAtBaseVn10 = (note: string | null) =>
  note &&
  note
    .replace(
      /(A row that is its entry's only one on its side is split by contra account\.) A fund or account in foreign currency .*$/,
      '$1'
    )
    .replace(
      'Cash (1111 in đồng, 1112 in foreign currency), one section per cash fund (each account under them).',
      'Cash in đồng (1111), one section per cash fund (each account under 1111).'
    )
    .replace(
      'cash (1111 in đồng, 1112 in foreign currency), one section per cash fund;',
      'cash in đồng (1111), one section per cash fund;'
    )
    .replace(
      'Deposits (1121 in đồng, 1122 in foreign currency), one section per bank account (each account under them;',
      'Deposits in đồng (1121), one section per bank account (each account under 1121;'
    )
    .replace(
      FOREIGN_WORDS,
      /Deposits \(1121/.test(note)
        ? ' Foreign currency deposits (1122) are not in this book.'
        : ' Foreign currency cash (1112) is not in this book.'
    );
/** Issue 204 (task vn10): the books of debts in a foreign currency. */
const ISSUE204_BOOKS = ['VN-S13-DNN', 'VN-S14-DNN', 'VN-S32-DN', 'VN-S33-DN'];
const withoutDnsn = (out: Any) => {
  const books = (out.books as Any[])
    .filter(
      (b) =>
        !DNSN_BOOKS.includes(b.id) &&
        !R131_BOOKS.includes(b.id) &&
        !ISSUE204_BOOKS.includes(b.id)
    )
    // #134 (task hh2): S2a-HKD's name and statusNote changed with its tax
    // rows; the rest of its entry, and every other book, as at base
    // (the pins below re-taken at 53526fd1 with this map, the same there).
    .map((b) =>
      b.id === 'VN-S2a-HKD' ? { ...b, name: null, statusNote: null } : b
    )
    // #140 (task hh6): Circular 152's books cite its signed text (source,
    // and the note's first sentence), and S2a-HKD's column B is the form's
    // "Ngày, tháng" (pinned in testHouseholdEinvoice140). Put back as at
    // base, so everything else is still checked byte for byte.
    .map((b) => (/-HKD$/.test(b.id) ? asAtBase140(b) : b))
    // Task vn10 (#108): the cash and bank books take the foreign-currency
    // accounts too, and their notes say so; put back as at base.
    .map((b) =>
      /^VN-S0(4a|4b|5)-DNN$/.test(b.id)
        ? {
            ...b,
            reads: {
              ...b.reads,
              accounts: b.reads.accounts.filter((c: string) => /1$/.test(c)),
            },
            statusNote: asAtBaseVn10(b.statusNote),
          }
        : b
    )
    // Issue 204 (task vn10): S12-DNN's note now points to S13-DNN; put
    // back as at base.
    .map((b) =>
      b.id === 'VN-S12-DNN'
        ? {
            ...b,
            statusNote: b.statusNote.replace(
              'In đồng; the debts in a foreign currency are in S13-DNN.',
              'In đồng; S13-DNN (in a foreign currency) is not built.'
            ),
          }
        : b
    );
  return { ...out, count: books.length, books };
};
/** core2 116-4: TT58's statements, which apply to a micro company only. */
const DNSN_FORMS = ['VN-B01-DNSN', 'VN-B02-DNSN'];
/**
 * core2 r135: Circular 99's interim statements, added after the pins below
 * were taken (each pinned in server/tests/testInterimForms135.spec.ts).
 */
const INTERIM_FORMS = [
  'VN-B01a-DN',
  'VN-B02a-DN',
  'VN-B03a-DN',
  // core2 r136: the condensed set and the selected notes.
  ...['VN-B01b-DN', 'VN-B02b-DN', 'VN-B03b-DN', 'VN-B09a-DN'],
];
const cashNoteAtBase = (note: string) =>
  note
    .replace(
      "21 to 35 show cash that moved, received and paid apart: a purchase on credit or a contribution in kind is on no line, and a loan the bank pays straight to a supplier is on 33 and on what it paid for (2.4.1.10); profit paid from a 3388 balance brought in at the books' opening stays in payables (12), since Pacioli can't tell it from other payables;",
      "23/24, 31/32 and 33/34 show each account's net for the period, not the gross received and paid;"
    )
    .replace(
      '21 to 36 show cash that moved, received and paid apart: a purchase on credit or a contribution in kind is on no line, and a loan the bank pays straight to a supplier is on 33 and on what it paid for (1.10); deferred tax is not on 15; dividends paid through 332 are on 36.',
      "23/24, 25/26, 31/32 and 33/34 show each account's net for the period, not the gross received and paid; dividends paid through 332 are on 36."
    );
/**
 * Task vn10: B09-DNN's seven more tables (#108), and V.3's word on loans;
 * B09-DN's ten more (#110).
 */
const VN10_TABLES = [
  ...['01', '02', '04', '06', '07', '08', '12'].map((n) => `VN-B09-DNN-V${n}`),
  ...['02', '04', '07', '12', '12B', '14', '18', '23', '25', '29'].map(
    (n) => `VN-B09-DN-V${n}`
  ),
];
const withoutLoans = (note: string) =>
  note.replace(
    / Loans made that are kept in 1288 are not in this table: .*?stays for your accountant\./,
    ''
  );
/** Task vn10 (#198): the two TT133 balance sheets' word on loans made. */
const withoutLoansMade = (note: string) =>
  note.replace(
    /( B01a-DNN:)? Loans made \(kept in 1288\) are on line .*?stays for your accountant\./,
    ''
  );
/** Task vn10 (#110): B09-DN V.1's word on restricted cash, put back too. */
const withoutRestricted = (note: string) =>
  note.replace(
    ' Cash the company may not use freely is here too, and belongs in V.15 (B01-DN 165): your accountant moves it.',
    ''
  );
/** Task vn10: V.3's and V.9's word on parties marked as related for tax. */
const withoutTaxMarks = (note: string) =>
  note.replace(
    / \(those marked for tax are not read here\) or (bad|overdue) debts \(Pacioli does not know them\)/,
    ' or $1 debts (Pacioli knows neither)'
  );
const withoutDnsnForms = (out: Any) => {
  const forms = (out.forms as Any[])
    .filter(
      (f) =>
        !DNSN_FORMS.includes(f.id) &&
        !INTERIM_FORMS.includes(f.id) &&
        !VN10_TABLES.includes(f.id)
    )
    .map((f) =>
      f.id === 'VN-B09-DNN-V03'
        ? {
            ...f,
            statusNote: withoutTaxMarks(withoutLoans(String(f.statusNote))),
          }
        : f.id === 'VN-B09-DNN-V09'
        ? { ...f, statusNote: withoutTaxMarks(String(f.statusNote)) }
        : ['VN-B01a-DNN', 'VN-B01b-DNN'].includes(f.id)
        ? { ...f, statusNote: withoutLoansMade(String(f.statusNote)) }
        : f.id === 'VN-B09-DN-V01'
        ? { ...f, statusNote: withoutRestricted(String(f.statusNote)) }
        : f
    )
    // core2 r136 (verifier-2 r135 S4-2): B03-DN's note no longer names an
    // issue ("#28's"): the one deliberate change, put back for the pins.
    .map((f) =>
      f.id === 'VN-B03-DN'
        ? {
            ...f,
            statusNote: String(f.statusNote).replace(
              "B03-DN: Pacioli's cash flow statement",
              "B03-DN: #28's cash flow statement"
            ),
          }
        : f
    )
    // Task vn10 (#108, #110): B03's note says its lines show cash that
    // moved; put back as at base, so every other word is still checked.
    .map((f) =>
      /^VN-B03-DNN?$/.test(f.id)
        ? { ...f, statusNote: cashNoteAtBase(String(f.statusNote)) }
        : f
    )
    // Issue 205: the forms with lines for loan interest say so; which ones
    // is pinned in testVnInterest205.
    .map(({ loanInterest: _, ...f }) => f);
  return { ...out, count: forms.length, forms };
};

const DNN_BOOKS = [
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

test('2a. a household: no DNN book or form applies; its HKD books do', async (t) => {
  const books = (await hh.read('list_accounting_books', {})).books as Any[];
  t.deepEqual(
    books.map((b) => [b.id, b.applies]),
    [
      ...DNN_BOOKS.map((id) => [id, false]),
      ...R131_BOOKS.filter((id) => id.endsWith('-DN')).map((id) => [id, false]),
      ['VN-S1a-HKD', true],
      ['VN-S2a-HKD', true],
      ...R131_BOOKS.filter((id) => id.endsWith('-HKD')).map((id) => [id, true]),
      ...DNSN_BOOKS.map((id) => [id, false]),
    ],
    'books: the nine DNN and the nine DN books do not apply, the HKD books do'
  );
  const forms = (await hh.read('list_statutory_forms', {})).forms as Any[];
  const vn = forms.filter((f) => f.country === 'Vietnam');
  t.ok(
    vn.some((f) => /DNN/.test(f.id)),
    'the list still names the DNN forms'
  );
  t.deepEqual(
    vn.filter((f) => f.applies).map((f) => f.id),
    [],
    'forms: no Vietnamese form applies to a household (DNN: enterprise; DN: tt99)'
  );
});

test('2b. a household: a DNN book or form asked for by address is refused in words, as JSON, CSV and PDF', async (t) => {
  const hhWords = (s: string) =>
    /household/.test(s) && /Circular 152/.test(s) && /enterprise/.test(s);
  for (const book of ['VN-S03a-DNN', 'VN-S12-DNN']) {
    for (const format of ['json', 'csv']) {
      const r = await hh.refusal('get_accounting_book', {
        book,
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
        format,
      });
      t.ok(
        /BOOK_NOT_FOR_ORGANIZATION_TYPE/.test(r) && hhWords(r),
        `get_accounting_book ${book} (${format}): refused in words (${r})`
      );
    }
    const p = await hh.refusal('print_accounting_book', {
      book,
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    t.ok(
      /BOOK_NOT_FOR_ORGANIZATION_TYPE/.test(p) && hhWords(p),
      `print_accounting_book ${book}: refused (${p.slice(0, 80)}…)`
    );
  }
  for (const [form, args] of [
    ['VN-B01a-DNN', { asOf: '2026-12-31' }],
    ['VN-B02-DNN', { fromDate: '2026-01-01', toDate: '2026-12-31' }],
    ['VN-F01-DNN', { fromDate: '2026-01-01', toDate: '2026-12-31' }],
    ['VN-B09-DNN-V09', { asOf: '2026-12-31' }],
  ] as const) {
    for (const format of ['json', 'csv']) {
      const r = await hh.refusal('get_statutory_form', {
        form,
        ...args,
        format,
      });
      t.ok(
        /FORM_NOT_FOR_ORGANIZATION_TYPE/.test(r) && hhWords(r),
        `get_statutory_form ${form} (${format}): refused in words (${r.slice(
          0,
          120
        )}…)`
      );
    }
  }
  const p = await hh.refusal('print_statutory_form', {
    form: 'VN-B02-DNN',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.ok(
    /FORM_NOT_FOR_ORGANIZATION_TYPE/.test(p) && hhWords(p),
    'print_statutory_form VN-B02-DNN: refused'
  );
  // The views: the page's reads, its CSV and its PDF.
  const bookView = await view(hh.fyo, 'accounting-book', {
    book: 'VN-S03b-DNN',
    from: '2026-01-01',
    to: '2026-12-31',
    format: 'csv',
  });
  t.ok(
    bookView.status === 422 || bookView.status === 400,
    `view accounting-book csv: refused (${errorText(bookView).slice(0, 100)})`
  );
  t.ok(hhWords(String(bookView.payload.error)), 'in words');
  const formView = await view(hh.fyo, 'statutory-form', {
    form: 'VN-B02-DNN',
    from: '2026-01-01',
    to: '2026-12-31',
    format: 'csv',
  });
  t.ok(
    formView.status >= 400 && hhWords(String(formView.payload.error)),
    `view statutory-form csv: refused in words (${formView.status})`
  );
  const bookPdf = await handleAccountingBookPdfRequest(
    {
      method: 'GET',
      query: { book: 'VN-S04a-DNN', from: '2026-01-01', to: '2026-12-31' },
      headers: auth(),
    },
    { getFyo: () => hh.fyo }
  );
  t.ok(
    bookPdf.status >= 400 &&
      hhWords(String((bookPdf as Any).payload?.error ?? (bookPdf as Any).body)),
    `accounting-book.pdf: refused in words (${bookPdf.status})`
  );
  const formPdf = await handleStatutoryFormPdfRequest(
    {
      method: 'GET',
      query: { form: 'VN-B01a-DNN', asOf: '2026-12-31' },
      headers: auth(),
    },
    { getFyo: () => hh.fyo }
  );
  t.ok(
    formPdf.status >= 400 &&
      hhWords(String((formPdf as Any).payload?.error ?? (formPdf as Any).body)),
    `statutory-form.pdf: refused in words (${formPdf.status})`
  );
  // Its own books still read.
  const s1a = await hh.read('get_accounting_book', {
    book: 'VN-S1a-HKD',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.equal(s1a.book.id, 'VN-S1a-HKD', 'S1a-HKD still reads');
});

test('2c. a TT133 company: its lists and reads are unchanged, byte for byte', async (t) => {
  const pins: [string, () => Promise<unknown>, string][] = [
    [
      'list_accounting_books',
      async () => withoutDnsn(await sme.read('list_accounting_books', {})),
      'e59c727ae8163f4d5688b34df15e2f9887fc1505c9fba94dad86a2b9e92832b6',
    ],
    [
      'list_statutory_forms',
      async () => withoutDnsnForms(await sme.read('list_statutory_forms', {})),
      '18305debba0c64d576876a4194682cfec40e8ae91c91be846366d65652f1a05f',
    ],
    [
      'get_accounting_book S03a-DNN csv',
      async () =>
        (
          await sme.read('get_accounting_book', {
            book: 'VN-S03a-DNN',
            fromDate: '2026-01-01',
            toDate: '2026-12-31',
            format: 'csv',
          })
        ).csv,
      'ae9f6742f1d1201093738ab99bfaf8ee4c9aadf38f47414d089e3b141a7e69e9',
    ],
    [
      'get_statutory_form B01a-DNN csv',
      async () =>
        (
          await sme.read('get_statutory_form', {
            form: 'VN-B01a-DNN',
            asOf: '2026-12-31',
            format: 'csv',
          })
        ).csv,
      '7dacb9f8381dab7f284607d17731617ca06ec47fe2ae34abd6749272d9ce4f2c',
    ],
    [
      'get_statutory_form F01-DNN csv',
      async () =>
        (
          await sme.read('get_statutory_form', {
            form: 'VN-F01-DNN',
            fromDate: '2026-01-01',
            toDate: '2026-12-31',
            format: 'csv',
          })
        ).csv,
      'eb73d643ef874e9479d768c1bf494888441453510dbc3cd5f4d922e76c9e7592',
    ],
  ];
  for (const [what, get, pin] of pins) {
    const out = await get();
    t.equal(sha(out), pin, `${what}: sha256 as at base b55966c2`);
  }
  const s1a = await sme.refusal('get_accounting_book', {
    book: 'VN-S1a-HKD',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.equal(
    s1a,
    '(not refused)',
    "a household's book by address on a TT133 company: as before (not refused)"
  );
});

test('1. a period spanning a change of tax status: each status its own book', async (t) => {
  // A status from 1 June only: before it, the revenue lines with no book.
  t.equal((await setStatus(hh.fyo, 'notSubject', '2026-06-01')).status, 200);
  let r = await view(hh.fyo, 'household', {
    from: '2026-01-01',
    to: '2026-12-31',
  });
  t.equal(r.status, 200, 'view 200');
  const brief = (parts: Any[]) =>
    parts.map((p) => [
      p.from,
      p.to,
      p.status,
      p.book,
      p.read.book.id,
      p.read.totals.credit === undefined ? null : undefined,
    ]);
  t.deepEqual(
    brief(r.payload.household.parts).map((x: Any[]) => x.slice(0, 5)),
    [
      ['2026-01-01', '2026-05-31', null, null, 'VN-S1a-HKD'],
      ['2026-06-01', '2026-12-31', 'notSubject', 'VN-S1a-HKD', 'VN-S1a-HKD'],
    ],
    'no status before 1 June: the revenue lines (S1a read, no book); then S1a-HKD'
  );

  // Not subject from 1 January (a second notSubject row: no split), then
  // % of revenue from 15 November.
  t.equal((await setStatus(hh.fyo, 'notSubject', '2026-01-01')).status, 200);
  t.equal(
    (await setStatus(hh.fyo, 'revenuePercent', '2026-11-15')).status,
    200
  );
  r = await view(hh.fyo, 'household', { from: '2026-01-01', to: '2026-12-31' });
  const parts = r.payload.household.parts as Any[];
  t.deepEqual(
    parts.map((p) => [p.from, p.to, p.status, p.book, p.read.book.id]),
    [
      ['2026-01-01', '2026-11-14', 'notSubject', 'VN-S1a-HKD', 'VN-S1a-HKD'],
      [
        '2026-11-15',
        '2026-12-31',
        'revenuePercent',
        'VN-S2a-HKD',
        'VN-S2a-HKD',
      ],
    ],
    'S1a-HKD to 14 November, S2a-HKD from 15 November (the two notSubject rows are one span)'
  );
  t.deepEqual(
    parts.map((p) => [p.read.fromDate, p.read.toDate]),
    [
      ['2026-01-01', '2026-11-14'],
      ['2026-11-15', '2026-12-31'],
    ],
    "each part's book is read for its own span"
  );
  const total = (p: Any) =>
    (p.read.sections as Any[])
      .flatMap((s) => s.rows)
      .filter((row: Any) => row.kind === 'entry')
      .reduce((a: number, row: Any) => a + Number(row.cells.amount), 0);
  t.deepEqual(
    parts.map(total),
    [30_000_000, 20_000_000],
    'S1a has March’s 30 million, S2a November’s 20 million'
  );
  t.deepEqual(
    parts.map((p) => (p.read.checks as Any[]).every((c) => c.ties)),
    [true, true],
    'each part ties on its own'
  );
  t.deepEqual(
    r.payload.household.bookFor,
    {
      status: 'revenuePercent',
      book: 'VN-S2a-HKD',
      changes: [
        { status: 'notSubject', effectiveFrom: '2026-06-01' },
        { status: 'revenuePercent', effectiveFrom: '2026-11-15' },
      ],
    },
    'bookFor as before (the status at the end, and each row taking effect inside the period)'
  );

  // No change inside the period: one part, the whole period.
  r = await view(hh.fyo, 'household', { from: '2026-12-01', to: '2026-12-31' });
  t.deepEqual(
    (r.payload.household.parts as Any[]).map((p) => [
      p.from,
      p.to,
      p.status,
      p.book,
    ]),
    [['2026-12-01', '2026-12-31', 'revenuePercent', 'VN-S2a-HKD']],
    'December alone: one part'
  );
  t.equal(
    sha(r.payload.household.parts[0].read),
    sha(r.payload.household.book),
    'one part: its read is the view’s book'
  );
});

test('4. a viewer reads the household view; no PDF, no tax status', async (t) => {
  // A person's sign-in is the request's company's (the server runs each
  // request inside it): the household, here.
  const ctx = {
    id: 'main',
    fyo: () => hh.fyo,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => undefined,
  };
  await runInCompany(ctx, () => viewerChecks(t));
});

async function viewerChecks(t: test.Test) {
  const made = await makeCredential(
    hh.fyo,
    { kind: 'viewer', fullName: 'Người Xem Thử' },
    { approverId: 'Chủ Hộ', approverKind: 'human', reason: '112b test' }
  );
  const viewer = made.token;
  t.ok(viewer.startsWith('pacioli-viewer-'), 'a viewer sign-in made');
  const r = await view(
    hh.fyo,
    'household',
    { from: '2026-01-01', to: '2026-12-31' },
    viewer
  );
  t.equal(r.status, 200, `a viewer reads the household view (${errorText(r)})`);
  t.equal(
    (r.payload.household?.parts ?? []).length,
    2,
    'the same view (two parts)'
  );
  const pdf = await handleAccountingBookPdfRequest(
    {
      method: 'GET',
      query: { book: 'VN-S1a-HKD', from: '2026-01-01', to: '2026-11-14' },
      headers: auth(viewer),
    },
    { getFyo: () => hh.fyo }
  );
  t.equal(pdf.status, 403, 'the book PDF: 403 for a viewer');
  const r2 = await view(
    hh.fyo,
    'household',
    { from: '2026-01-01', to: '2026-12-31' },
    APPROVER_TOKEN
  );
  t.equal(r2.status, 200, 'the owner still reads it');
  const set = await setStatus(hh.fyo, 'notSubject', '2026-12-01', viewer);
  t.equal(set.status, 403, 'setting the tax status: 403 for a viewer');
  t.match(
    String(set.payload.error ?? set.payload.code ?? ''),
    /viewer|VIEWER/i,
    'refused as a viewer'
  );
}

test('2d. widened (lead): a micro-enterprise, on a hidden TT133 chart too, gets no DNN book or form, in its own words', async (t) => {
  const micro = await company('Doanh nghiệp Siêu nhỏ Thử', 'micro');
  t.equal(
    (await micro.read('get_company_context', {})).organizationType,
    'micro',
    'stored as micro'
  );
  const books = (await micro.read('list_accounting_books', {})).books as Any[];
  t.deepEqual(
    books.filter((b) => /DNN/.test(b.id)).map((b) => [b.id, b.applies]),
    DNN_BOOKS.map((id) => [id, false]),
    'books: the nine DNN books do not apply'
  );
  const forms = (await micro.read('list_statutory_forms', {})).forms as Any[];
  t.deepEqual(
    forms.filter((f) => f.country === 'Vietnam' && f.applies).map((f) => f.id),
    DNSN_FORMS,
    "forms: no DNN (or DN) form applies; TT58's B01/B02-DNSN do (116-4)"
  );
  const microWords = (s: string) =>
    /micro-enterprise/.test(s) && /Circular 58\/2026/.test(s);
  for (const [tool, args, reason] of [
    [
      'get_accounting_book',
      { book: 'VN-S03b-DNN', fromDate: '2026-01-01', toDate: '2026-12-31' },
      'BOOK_NOT_FOR_ORGANIZATION_TYPE',
    ],
    [
      'print_accounting_book',
      { book: 'VN-S05-DNN', fromDate: '2026-01-01', toDate: '2026-12-31' },
      'BOOK_NOT_FOR_ORGANIZATION_TYPE',
    ],
    [
      'get_statutory_form',
      { form: 'VN-B01a-DNN', asOf: '2026-12-31', format: 'csv' },
      'FORM_NOT_FOR_ORGANIZATION_TYPE',
    ],
    [
      'print_statutory_form',
      { form: 'VN-B02-DNN', fromDate: '2026-01-01', toDate: '2026-12-31' },
      'FORM_NOT_FOR_ORGANIZATION_TYPE',
    ],
  ] as const) {
    const r = await micro.refusal(tool, args);
    t.ok(
      r.includes(reason) && microWords(r),
      `${tool} ${Object.values(args)[0]}: refused in micro's words (${r.slice(
        0,
        140
      )}…)`
    );
  }
});

test('2e. tt99 unchanged: its lists, byte for byte', async (t) => {
  const tt99 = await tt99Company('Công ty TT99 Thử 112b');
  // core2 r131 (#110): Circular 99's books apply to it and Circular 133's
  // don't; with that undone, the rest is byte for byte as before.
  const list = await tt99.read('list_accounting_books', {});
  t.deepEqual(
    (list.books as Any[])
      .filter((b) => /-DNN?$/.test(b.id))
      .map((b) => [b.id, b.applies]),
    [
      ...DNN_BOOKS.map((id) => [id, false]),
      ...R131_BOOKS.filter((id) => id.endsWith('-DN')).map((id) => [id, true]),
    ],
    'tt99: the DN books apply, the DNN books not (core2 r131)'
  );
  const asBefore = withoutDnsn(list);
  t.equal(
    sha({
      ...asBefore,
      books: (asBefore.books as Any[]).map((b) =>
        DNN_BOOKS.includes(b.id) ? { ...b, applies: true } : b
      ),
    }),
    'e59c727ae8163f4d5688b34df15e2f9887fc1505c9fba94dad86a2b9e92832b6',
    'tt99 list_accounting_books: sha256 as before, but for that'
  );
  t.equal(
    sha(withoutDnsnForms(await tt99.read('list_statutory_forms', {}))),
    '843a4ea0147836956fcf6d60a8a4f9fd22aaf399af67945ab9e600d0432b1ae0',
    'tt99 list_statutory_forms: sha256 as before'
  );
});

/* ------------------------------------------------------------------ */
/* v2 (core-dev's S2, tools-dev's S3-1): the type on the read's own day */
/* ------------------------------------------------------------------ */

const changeType = (fyo: Fyo, organizationType: string) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        organizationType,
        approverId: 'Chủ Doanh Nghiệp',
        approverKind: 'human',
        reason: `to ${organizationType}`,
      },
      headers: auth(),
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const dayBefore = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
};

/** The company's today, read before it exists: Vietnam's zone (UTC+7). */
const vnToday = () =>
  new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

test("2f. micro from this year's start: last year's DNN statements and books still read; this year's are refused", async (t) => {
  const year = Number(vnToday().slice(0, 4));
  const co = await company('Công ty Chuyển Siêu nhỏ Thử', 'tt133', year);
  // Nothing posted this year: the change into micro takes this year's start.
  const r = await changeType(co.fyo, 'micro');
  t.equal(r.status, 200, `tt133 → micro (${String(r.payload?.error ?? '')})`);
  const lastYear = `${year - 1}-12-31`;
  for (const [tool, args] of [
    ['get_statutory_form', { form: 'VN-B01a-DNN', asOf: lastYear }],
    [
      'get_statutory_form',
      { form: 'VN-B02-DNN', fromDate: `${year - 1}-01-01`, toDate: lastYear },
    ],
    [
      'get_accounting_book',
      { book: 'VN-S03b-DNN', fromDate: `${year - 1}-01-01`, toDate: lastYear },
    ],
  ] as const)
    t.equal(
      await co.refusal(tool, args),
      '(not refused)',
      `${tool} ${Object.values(args)[0]} for ${year - 1} (tt133 then): read`
    );
  const now = await co.refusal('get_statutory_form', {
    form: 'VN-B01a-DNN',
    asOf: `${year}-12-31`,
  });
  t.ok(
    /FORM_NOT_FOR_ORGANIZATION_TYPE/.test(now) && /micro-enterprise/.test(now),
    `this year (micro): refused (${now.slice(0, 90)}…)`
  );
});

test('2g. a change into micro waiting for next year: a day after it is refused, this year reads', async (t) => {
  const year = Number(vnToday().slice(0, 4));
  const co = await company('Công ty Chờ Siêu nhỏ Thử', 'tt133', year);
  await je(co, `${year}-01-01`, [
    ['6422', 1],
    ['1111', -1],
  ]);
  const r = await changeType(co.fyo, 'micro');
  t.equal(r.status, 200, 'tt133 → micro, posted this year: waits');
  t.equal(
    await co.refusal('get_statutory_form', {
      form: 'VN-B01a-DNN',
      asOf: `${year}-12-31`,
    }),
    '(not refused)',
    'this year (still tt133): B01a-DNN reads'
  );
  const next = await co.refusal('get_statutory_form', {
    form: 'VN-B01a-DNN',
    asOf: `${year + 1}-01-15`,
  });
  t.ok(
    /FORM_NOT_FOR_ORGANIZATION_TYPE/.test(next) &&
      /micro-enterprise/.test(next),
    `a day in next year (micro by then): refused (${next.slice(0, 80)}…)`
  );
  const book = await co.refusal('get_accounting_book', {
    book: 'VN-S03a-DNN',
    fromDate: `${year + 1}-01-01`,
    toDate: `${year + 1}-01-31`,
  });
  t.ok(
    /BOOK_NOT_FOR_ORGANIZATION_TYPE/.test(book),
    'a book for a month of next year: refused'
  );
});

test('2h. an enterprise that becomes a household today: the days before still read; from today refused', async (t) => {
  const today = await companyToday(hh.fyo);
  const year = Number(today.slice(0, 4));
  const co = await company('Công ty Thành Hộ Thử', 'tt133', year);
  const r = await changeType(co.fyo, 'household');
  t.equal(
    r.status,
    200,
    `tt133 → household (${String(r.payload?.error ?? '')})`
  );
  const before = dayBefore(await companyToday(co.fyo));
  t.equal(
    await co.refusal('get_accounting_book', {
      book: 'VN-S03a-DNN',
      fromDate: before,
      toDate: before,
    }),
    '(not refused)',
    `S03a-DNN to ${before} (tt133 then): read`
  );
  t.equal(
    await co.refusal('get_statutory_form', {
      form: 'VN-B01a-DNN',
      asOf: before,
    }),
    '(not refused)',
    `B01a-DNN at ${before}: read`
  );
  const after = await co.refusal('get_accounting_book', {
    book: 'VN-S03a-DNN',
    fromDate: before,
    toDate: `${year + 1}-01-31`,
  });
  t.ok(
    /BOOK_NOT_FOR_ORGANIZATION_TYPE/.test(after) && /household/.test(after),
    'a period ending once a household: refused'
  );
});

test('cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  for (const fyo of opened) await fyo.close();
  t.end();
});
