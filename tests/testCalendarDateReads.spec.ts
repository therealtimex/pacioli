/**
 * Issue 183: no read takes a day as stored for a day in local time.
 *
 * The date of a ledger entry, invoice, quote or payment is stored as
 * midnight UTC of its day. `toCalendarDate` reads an instant in local time,
 * so west of UTC it gives the day before; `storedCalendarDate` gives the
 * day. Two guards, each for what the other can't see:
 * - `toCalendarDate` throws on such a text in a test run, in every zone
 *   (PACIOLI_TEST_REFUSE_STORED_DAYS, set by scripts/test.sh);
 * - READS below names every product file that uses `toCalendarDate`, what
 *   form the value has there, and how many times, so a new read that no
 *   spec runs is looked at too.
 */
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import test from 'tape';
import ts from 'typescript';
import { storedCalendarDate, toCalendarDate } from 'utils/dates';

const FLAG = 'PACIOLI_TEST_REFUSE_STORED_DAYS';

/** What the value is, where `toCalendarDate` is right. */
const DATE_FIELD = 'a Date field: stored as the plain day, YYYY-MM-DD';
const IN_MEMORY =
  "a document's date in memory: local midnight of its day, or a moment";
const STORED_FIRST =
  'the stored form is read by storedCalendarDateToDate just before';
// No product file reads today on this computer (issue 224): the company's
// day is companyTodaySync's; tests/testCompanyToday224.spec.ts guards it.

/** file: [uses, what the value is]. */
const READS: Record<string, [number, string]> = {
  'agent-tools/investmentValuation.ts': [1, `${DATE_FIELD} (fiscalYearStart)`],
  'agent-tools/money.ts': [2, `${STORED_FIRST} (dateToISO)`],
  'agent-tools/recurring/recurring.ts': [
    1,
    `${DATE_FIELD} (a template's dates, a run's period)`,
  ],
  'agent-tools/tools/allocations.ts': [
    1,
    `${IN_MEMORY} (the source, read with db.get, which converts it)`,
  ],
  'agent-tools/tools/fairValueAdjustment.ts': [
    1,
    `${DATE_FIELD} (fiscalYearStart)`,
  ],
  'agent-tools/tools/stockLinks.ts': [
    1,
    `${IN_MEMORY} (the receipt or shipment)`,
  ],
  'agent-tools/vatCutOffer.ts': [1, `${IN_MEMORY} (the quote or order)`],
  'agent-tools/vatReturnSides.ts': [
    1,
    `${IN_MEMORY} (the invoice; a credit note's sale, read with getValue, which converts it)`,
  ],
  'backend/database/bespoke.ts': [
    2,
    'a moment: the bounds getStockQuantity is given',
  ],
  'fyo/core/converter.ts': [1, `${IN_MEMORY}, about to be stored`],
  'models/Transactional/LedgerPosting.ts': [1, `${IN_MEMORY}, being posted`],
  'models/allocations/allocations.ts': [1, `${DATE_FIELD} (openingDate)`],
  'models/bank/bankStatement.ts': [2, `${STORED_FIRST} (calendarDay)`],
  'models/baseModels/Budget/Budget.ts': [2, `${DATE_FIELD} (from, to)`],
  'models/baseModels/Invoice/Invoice.ts': [3, `${IN_MEMORY} (date, dueDate)`],
  'models/baseModels/Invoice/dueDate.ts': [1, IN_MEMORY],
  'models/baseModels/JournalEntry/foreignCurrency.ts': [
    7,
    `a journal entry's date, ${DATE_FIELD} or in memory; the revaluation's date as given`,
  ],
  'models/baseModels/RecurringTemplate/RecurringTemplate.ts': [
    3,
    `${DATE_FIELD} (start, end, a run's period)`,
  ],
  'models/baseModels/SalesInvoice/SalesInvoice.ts': [1, IN_MEMORY],
  'models/baseModels/Tax/wrongSide.ts': [
    2,
    `${IN_MEMORY} (the order, quote or invoice)`,
  ],
  'models/closing/yearEnd.ts': [9, `a journal entry's date, ${DATE_FIELD}`],
  'models/einvoice/einvoiceBlock.ts': [2, `${STORED_FIRST} (calendarDay)`],
  'models/fiscalYear.ts': [1, `${DATE_FIELD} (fiscal year start, end)`],
  'models/fixedAssets/fixedAssets.ts': [
    2,
    `${DATE_FIELD} (inServiceDate, openingDate)`,
  ],
  // #246 round 2 (task fa2).
  'models/fixedAssets/matches.ts': [
    4,
    `${DATE_FIELD} (a journal entry's date and referenceDate, a disposal entry's date, a match's entryDate)`,
  ],
  'models/helpers.ts': [
    3,
    `${DATE_FIELD} (a loyalty program's fromDate); ${IN_MEMORY}; the last day of a return's points, worked out from parseCalendarDate`,
  ],
  'models/inventory/billDiscount.ts': [1, `${IN_MEMORY} (the bill)`],
  'models/inventory/invoiceReturnStock.ts': [1, `${IN_MEMORY} (the note)`],
  'models/inventory/stockLinks.ts': [
    5,
    `${IN_MEMORY} (the invoice, the stock document)`,
  ],
  'models/inventory/stockReturn.ts': [
    2,
    `${IN_MEMORY} (the stock document, and a return of it)`,
  ],
  'models/inventory/traceReads.ts': [2, `${DATE_FIELD} (a batch's dates)`],
  'models/microTaxGroup.ts': [
    2,
    `${DATE_FIELD} (effectiveFrom, fiscalYearStart)`,
  ],
  'models/organizationType.ts': [1, `${DATE_FIELD} (effectiveFrom)`],
  'models/posting/postingContent.ts': [
    2,
    `${STORED_FIRST} (calendarDateString)`,
  ],
  'models/regionalModels/in/ShippingBill.ts': [1, `${DATE_FIELD} (billDate)`],
  'models/regionalModels/vn/vatCut.ts': [
    2,
    `${IN_MEMORY} (an invoice's date), and ${DATE_FIELD} (invoiceDate)`,
  ],
  'models/regionalModels/in/exports.ts': [
    3,
    `${DATE_FIELD} (an LUT's dates); ${IN_MEMORY}`,
  ],
  'reports/AccountReport.ts': [1, `${DATE_FIELD} (fiscal year start, end)`],
  'utils/dates.ts': [1, 'storedCalendarDate, for a moment'],
  'models/vatMethod.ts': [1, `${DATE_FIELD} (effectiveFrom)`],
};

/**
 * Uses of `toCalendarDate` in a source, by the parser: not its imports, its
 * definition, nor the word in a comment or a message. An import under
 * another name counts as a use, so it can't hide one.
 */
function usesIn(source: string, file = 'x.ts'): number {
  if (!source.includes('toCalendarDate')) return 0;
  const code = file.endsWith('.vue')
    ? [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
        .map((m) => m[1])
        .join('\n')
    : source;
  let n = 0;
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node) && node.text === 'toCalendarDate') {
      const { parent } = node;
      const plainImport = ts.isImportSpecifier(parent) && !parent.propertyName;
      const definition = ts.isFunctionDeclaration(parent);
      if (!plainImport && !definition) n++;
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true));
  return n;
}

test('every product file that uses toCalendarDate is listed with what its value is', (t) => {
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--', '*.ts', '*.js', '*.mjs', '*.cjs', '*.vue'],
    { encoding: 'utf8', maxBuffer: 2 ** 26 }
  )
    .split('\0')
    .filter((f) => f && !/(^|\/)tests\/|\.spec\.ts$/.test(f));
  t.ok(files.length > 500, `${files.length} product files read`);
  const found: Record<string, number> = {};
  for (const file of files) {
    const n = usesIn(readFileSync(file, 'utf8'), file);
    if (n) found[file] = n;
  }
  for (const file of [
    ...new Set([...Object.keys(READS), ...Object.keys(found)]),
  ].sort()) {
    const listed = READS[file]?.[0] ?? 0;
    t.equal(
      found[file] ?? 0,
      listed,
      `${file}: ${listed} listed. If this fails: is the value a stored ledger, invoice, quote or payment date? Then use storedCalendarDate. If not, update READS here and say what the value is`
    );
  }
  t.end();
});

test('the count sees calls, references and an import under another name; not plain imports, comments or messages', (t) => {
  t.equal(
    usesIn(
      [
        "import {\n  parseCalendarDate,\n  toCalendarDate,\n} from 'utils/dates';",
        '// toCalendarDate(a)',
        '/** toCalendarDate(b) */',
        'const x = toCalendarDate(c);',
        'const y = rows.map(toCalendarDate);',
        'const z = `${toCalendarDate(d)}`;',
        'throw new Error(`toCalendarDate was given ${d}`);',
        "import { toCalendarDate as day } from 'utils/dates';",
      ].join('\n')
    ),
    4
  );
  t.end();
});

const ZONES = ['America/Los_Angeles', 'UTC', 'Asia/Ho_Chi_Minh'];
const STORED = '2026-01-01T00:00:00.000Z';

const dayOrError = (text: string) => {
  try {
    return toCalendarDate(text);
  } catch (e) {
    return String(e);
  }
};

/** Runs `body` in each zone with the flag as given, then puts both back. */
function inEachZone(flag: string | undefined, body: (zone: string) => void) {
  const was = { zone: process.env.TZ, flag: process.env[FLAG] };
  const put = (key: string, value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  try {
    put(FLAG, flag);
    for (const zone of ZONES) {
      process.env.TZ = zone;
      body(zone);
    }
  } finally {
    put('TZ', was.zone);
    put(FLAG, was.flag);
  }
}

test('this run has the check on, as every run of scripts/test.sh', (t) => {
  t.equal(process.env[FLAG], '1');
  t.end();
});

test('on: a day as stored is refused in every zone; every other value reads as before', (t) => {
  inEachZone('1', (zone) => {
    for (const text of [STORED, '2026-01-01T00:00:00Z'])
      t.throws(
        () => toCalendarDate(text),
        /Use storedCalendarDate/,
        `${zone}: ${text} refused`
      );
    t.deepEqual(
      [
        storedCalendarDate(STORED),
        toCalendarDate('2026-01-01'),
        toCalendarDate(new Date(2026, 0, 1)),
        toCalendarDate('2026-06-15T12:00:00.000Z'),
        toCalendarDate(null),
      ],
      ['2026-01-01', '2026-01-01', '2026-01-01', '2026-06-15', null],
      `${zone}: the rest`
    );
  });
  t.end();
});

/** What the same text gave before the check was added. */
const BEFORE: Record<string, string> = {
  'America/Los_Angeles': '2025-12-31',
  UTC: '2026-01-01',
  'Asia/Ho_Chi_Minh': '2026-01-01',
};

test("off, as in an owner's app: never throws, and gives what it gave before", (t) => {
  for (const flag of [undefined, '', '0', 'true'])
    inEachZone(flag, (zone) =>
      t.equal(
        dayOrError(STORED),
        BEFORE[zone],
        `${zone}, the flag ${JSON.stringify(flag) ?? 'unset'}`
      )
    );
  t.end();
});

test('in a browser, with no process: never throws', (t) => {
  const own = Object.getOwnPropertyDescriptor(globalThis, 'process')!;
  const read = (value: unknown) => {
    Object.defineProperty(globalThis, 'process', {
      configurable: true,
      writable: true,
      value,
    });
    try {
      return dayOrError(STORED);
    } finally {
      Object.defineProperty(globalThis, 'process', own);
    }
  };
  const days = [read(undefined), read({})];
  t.ok(
    days.every((d) => d === '2026-01-01' || d === '2025-12-31'),
    `a day each time: ${days.join(', ')}`
  );
  t.end();
});
