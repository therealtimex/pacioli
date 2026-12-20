/**
 * Pacioli (#92): payment-app exports as bank lines, for
 * import_bank_statement's `paypal`, `venmo` and `eventbrite` layouts.
 *
 * The app (PayPal, Venmo, Eventbrite) is its own Bank-type account. Each
 * export row becomes one or more lines on it, which sum to the row's net
 * movement on that account:
 * - a sale or payment: a `Gross` line (the gross, to income or the party)
 *   and a `Fee` line per fee (to the fee account);
 * - a payout or transfer to (or from) the bank: a `Transfer` line, matched
 *   against the bank statement's own line; a fee on it is its own line;
 * - a refund or reversal: the same, with the export's sign.
 *
 * Columns are found by header name (from each service's public export
 * documentation), never by position; rows before the header are skipped.
 * - PayPal Activity Download: Date, Name, Type, Status, Currency, Gross,
 *   Fee, Net, Transaction ID, Reference Txn ID, Balance, Balance Impact,
 *   Subject / Item Title / Note.
 * - Venmo statement (business and personal): ID, Datetime, Type, Status,
 *   Note, From, To, Amount (total), Amount (fee), Amount (net), Funding
 *   Source, Destination, Beginning Balance, Ending Balance.
 * - Eventbrite payout export: itemized rows (Transaction date, Order ID,
 *   Adjustment ID, Transaction type, Item name, Gross sales, Eventbrite
 *   Service fee, payment processing fee, Eventbrite tax, Net sales) and
 *   payout rows (Payout date, Amount, Payout ID, Payout status).
 *
 * Rows that moved no money yet (pending, held, denied, memo) are not
 * imported; the result counts them by kind with their row numbers. A row in
 * another currency than the account's is refused, unless PayPal's own
 * currency conversion rows convert it: it is then converted at the export's
 * figures. All amounts are worked in minor units (BigInt), never floats.
 */
import { csvLineIndex, csvWidthProblem } from 'models/bank/csvSource';
import { fold } from './vatInvoices';
import { parseBankAmount } from './bankLayouts';

export const PAYMENT_APP_LAYOUTS = ['paypal', 'venmo', 'eventbrite'] as const;
export type PaymentAppLayout = typeof PAYMENT_APP_LAYOUTS[number];

export const APP_DATE_FORMATS = [
  'MM/DD/YYYY',
  'DD/MM/YYYY',
  'YYYY-MM-DD',
  'DD.MM.YYYY',
] as const;
export type AppDateFormat = typeof APP_DATE_FORMATS[number];

export type AppLineKind = 'Gross' | 'Fee' | 'Transfer';

/** What a fee line is for: the fee account, or Eventbrite's tax on fees. */
export type FeeRole = 'fee' | 'feeTax';

export interface AppLine {
  /** 1-based row of the file. */
  row: number;
  date: string;
  kind: AppLineKind;
  /** Signed decimal string in the account's currency. */
  amount: string;
  description: string;
  /** The service's transaction id (also the line's reference). */
  externalId: string;
  counterparty: string;
  /** Fee lines only. */
  feeRole?: FeeRole;
}

export interface AppConversion {
  row: number;
  transactionId: string;
  from: string;
  to: string;
  rate: string;
}

export type SkipKind = 'pending' | 'held' | 'denied' | 'memo' | 'notBalance';

export interface AppStatement {
  layout: PaymentAppLayout;
  /** 1-based row of the header. */
  headerRow: number;
  columns: Record<string, number>;
  lines: AppLine[];
  /** Rows with lines, by their duplicate key (account + externalId). */
  rowsById: Map<string, number[]>;
  /** Export rows that gave lines. */
  rowsImported: number;
  skipped: Record<SkipKind, number[]>;
  converted: AppConversion[];
  /** Account-currency totals of the lines, by kind (decimal strings). */
  totals: { gross: string; fees: string; transfers: string; net: string };
  hasFees: boolean;
  hasFeeTax: boolean;
  openingBalance: string | null;
  closingBalance: string | null;
  /** Why the balances were not taken, when they were not. */
  balanceNote: string | null;
  /**
   * PayPal, when the balances were taken: each imported row's balance
   * before and after it, oldest first. bank.ts takes an overlapping
   * re-export's balances from its new rows (#92 N1).
   */
  rowBalances?: { row: number; before: string; after: string }[];
  /** Eventbrite: net sales imported less payouts imported. */
  reserveHeld: string | null;
}

export interface AppParseOptions {
  /** The app account's currency (ISO code). */
  currency: string;
  decimals: number;
  dateFormat?: AppDateFormat;
}

/* ------------------------------------------------------------------ */
/* Minor units                                                         */
/* ------------------------------------------------------------------ */

/** A decimal string as minor units; null if it has more decimals. */
function toMinor(value: string, decimals: number): bigint | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!m) return null;
  const frac = (m[3] ?? '').replace(/0+$/, '');
  if (frac.length > decimals) return null;
  const units =
    BigInt(m[2]) * 10n ** BigInt(decimals) +
    BigInt((frac || '0').padEnd(decimals, '0'));
  return m[1] ? -units : units;
}

function fromMinor(units: bigint, decimals: number): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const scale = 10n ** BigInt(decimals);
  const int = (abs / scale).toString();
  const frac = decimals
    ? `.${(abs % scale).toString().padStart(decimals, '0')}`
    : '';
  return `${negative ? '-' : ''}${int}${frac}`;
}

/** a × b / c, rounded half away from zero. */
function mulDiv(a: bigint, b: bigint, c: bigint): bigint {
  const n = a * b;
  const negative = n < 0n !== c < 0n;
  const [an, ac] = [n < 0n ? -n : n, c < 0n ? -c : c];
  const q = (an * 2n + ac) / (ac * 2n);
  return negative ? -q : q;
}

/**
 * An amount cell ("1,234.56", "-2.39", "+ $60.00", "($5.00)", "USD 7.10")
 * as minor units of a currency with `decimals`: 0n for an empty cell, null
 * when it isn't a number. `explicitPlus` tells whether it had a "+".
 */
function cellMinor(
  text: string,
  decimals: number
): { units: bigint; explicitPlus: boolean } | null {
  const raw = (text ?? '').trim();
  const explicitPlus = /^\+/.test(raw);
  const cleaned = raw.replace(/[$€£¥₫]/g, '').replace(/\b[A-Z]{3}\b/g, '');
  const parsed = parseBankAmount(cleaned, decimals);
  if (parsed === null) return null;
  if (parsed === '') return { units: 0n, explicitPlus };
  const units = toMinor(parsed, decimals);
  return units === null ? null : { units, explicitPlus };
}

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

function ymd(y: number, mo: number, d: number): string | null {
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== mo - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(
    d
  ).padStart(2, '0')}`;
}

/**
 * The calendar day of a date cell, as the export states it (the service's
 * own day; no time-zone shift). ISO dates and datetimes are always read;
 * slashed and dotted dates in `format`; "Jan 15, 2026" and "15 Jan 2026".
 */
export function parseAppDate(
  text: string,
  format: AppDateFormat
): string | null {
  const v = (text ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?$/.exec(v);
  if (m) return ymd(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})([/.])(\d{1,2})\2(\d{4})(?:[ ,T].*)?$/.exec(v);
  if (m) {
    const [a, b, y] = [Number(m[1]), Number(m[3]), Number(m[4])];
    if (m[2] === '.' || format === 'DD.MM.YYYY') return ymd(y, b, a);
    return format === 'DD/MM/YYYY' ? ymd(y, b, a) : ymd(y, a, b);
  }
  m = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/.exec(v);
  if (m && MONTHS.includes(m[1].toLowerCase())) {
    return ymd(
      Number(m[3]),
      MONTHS.indexOf(m[1].toLowerCase()) + 1,
      Number(m[2])
    );
  }
  m = /^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.?,? (\d{4})/.exec(v);
  if (m && MONTHS.includes(m[2].toLowerCase())) {
    return ymd(
      Number(m[3]),
      MONTHS.indexOf(m[2].toLowerCase()) + 1,
      Number(m[1])
    );
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Header                                                              */
/* ------------------------------------------------------------------ */

type Rule = [key: string, test: (h: string) => boolean];

function findHeader(
  grid: string[][],
  rules: Rule[],
  required: string[][]
): { row: number; line: number; columns: Record<string, number> } | null {
  for (let i = 0; i < Math.min(grid.length, 40); i++) {
    const heads = (grid[i] ?? []).map((x) => fold(x ?? ''));
    const columns: Record<string, number> = {};
    const used = new Set<number>();
    for (const [key, test] of rules) {
      const c = heads.findIndex((x, j) => !used.has(j) && !!x && test(x));
      if (c >= 0) {
        columns[key] = c;
        used.add(c);
      }
    }
    if (required.some((set) => set.every((k) => k in columns))) {
      return { row: i, line: csvLineIndex(grid[i], i) + 1, columns };
    }
  }
  return null;
}

const eq =
  (...names: string[]) =>
  (h: string) =>
    names.includes(h);

/* ------------------------------------------------------------------ */
/* Shared                                                              */
/* ------------------------------------------------------------------ */

class Builder {
  lines: AppLine[] = [];
  rowsById = new Map<string, number[]>();
  rowsImported = 0;
  skipped: Record<SkipKind, number[]> = {
    pending: [],
    held: [],
    denied: [],
    memo: [],
    notBalance: [],
  };
  converted: AppConversion[] = [];
  bad: string[] = [];
  /** #141 (task bg1): rows with more cells than the header (see isWide). */
  wide: { cells: string[]; line: number }[] = [];
  /** The header row's cell count, set once the header is found. */
  width = 0;
  foreign: number[] = [];
  foreignCurrencies = new Set<string>();
  sums = { gross: 0n, fees: 0n, transfers: 0n };

  constructor(readonly layout: PaymentAppLayout, readonly decimals: number) {}

  /**
   * #141 (task bg1, after set2b item 5): whether a row the parser reads
   * has more cells than the header. An unquoted "2,345.67" splits into "2"
   * and "345.67", so every column after it shifts and the gross reads as
   * 2: such a row is kept aside, and the whole file stops (refusal).
   *
   * Unlike a bank layout's check, an empty extra cell counts: PayPal,
   * Venmo and Eventbrite write every row at the header's width, and their
   * rows end in empty columns (Venmo's Disclaimer, Eventbrite's payout
   * columns on an order row), so a split there pushes out only an empty
   * cell. A Venmo balance row split that way read $1,100.00 as $1.
   */
  isWide(cells: string[], line: number): boolean {
    if (cells.length === this.width) return false;
    this.wide.push({ cells, line });
    return true;
  }

  add(
    row: number,
    externalId: string,
    lines: Omit<AppLine, 'row' | 'externalId'>[]
  ) {
    const kept = lines.filter((l) => l.amount !== 'zero');
    if (!kept.length) return;
    this.rowsImported++;
    const rows = this.rowsById.get(externalId) ?? [];
    if (!rows.includes(row)) rows.push(row);
    this.rowsById.set(externalId, rows);
    for (const l of kept) this.lines.push({ ...l, row, externalId });
  }

  /** A line from minor units, or none for 0. */
  line(
    kind: AppLineKind,
    units: bigint,
    date: string,
    description: string,
    counterparty: string,
    feeRole?: FeeRole
  ): Omit<AppLine, 'row' | 'externalId'> {
    if (kind === 'Gross') this.sums.gross += units;
    if (kind === 'Fee') this.sums.fees += units;
    if (kind === 'Transfer') this.sums.transfers += units;
    return {
      date,
      kind,
      amount: units === 0n ? 'zero' : fromMinor(units, this.decimals),
      description: description.replace(/\s+/g, ' ').trim().slice(0, 140),
      counterparty: counterparty.trim().slice(0, 140),
      ...(kind === 'Fee' ? { feeRole: feeRole ?? 'fee' } : {}),
    };
  }

  result(
    header: { row: number; line: number; columns: Record<string, number> },
    extra: Pick<
      AppStatement,
      | 'openingBalance'
      | 'closingBalance'
      | 'balanceNote'
      | 'reserveHeld'
      | 'rowBalances'
    >
  ): AppStatement {
    const d = this.decimals;
    const { gross, fees, transfers } = this.sums;
    return {
      layout: this.layout,
      headerRow: header.line,
      columns: header.columns,
      lines: this.lines,
      rowsById: this.rowsById,
      rowsImported: this.rowsImported,
      skipped: this.skipped,
      converted: this.converted,
      totals: {
        gross: fromMinor(gross, d),
        fees: fromMinor(fees, d),
        transfers: fromMinor(transfers, d),
        net: fromMinor(gross + fees + transfers, d),
      },
      hasFees: this.lines.some((l) => l.kind === 'Fee'),
      hasFeeTax: this.lines.some((l) => l.feeRole === 'feeTax'),
      ...extra,
    };
  }
}

export interface AppParseError {
  error: string;
  /** BANK_CURRENCY_MISMATCH for foreign rows. */
  bankCode?: string;
  rows?: number[];
  currencies?: string[];
}

function refusal(b: Builder): AppParseError | null {
  // The width first: a split row explains the misread cells after it.
  const widthProblem = b.wide.length
    ? csvWidthProblem(
        [Array<string>(b.width).fill(''), ...b.wide.map((w) => w.cells)],
        b.wide.map((w) => w.line),
        { countEmptyCells: true, countMissingCells: true }
      )
    : null;
  if (widthProblem) return { error: `${b.layout}: ${widthProblem}` };
  if (b.bad.length) {
    return {
      error: `${b.layout}: ${b.bad.length} unreadable row(s): ${b.bad
        .slice(0, 10)
        .join('; ')}`,
    };
  }
  if (b.foreign.length) {
    const rows = [...new Set(b.foreign)].sort((x, y) => x - y);
    const currencies = [...b.foreignCurrencies].sort();
    return {
      error:
        `${b.layout}: row(s) ${rows.join(', ')} are in ${currencies.join(
          ', '
        )}, not the account's currency, and the export has no currency ` +
        `conversion rows for them; nothing was imported. Import them into ` +
        `an account in that currency, or export them with PayPal's ` +
        `conversion rows.`,
      bankCode: 'BANK_CURRENCY_MISMATCH',
      rows,
      currencies,
    };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* PayPal                                                              */
/* ------------------------------------------------------------------ */

const PAYPAL_RULES: Rule[] = [
  ['date', eq('date')],
  ['name', eq('name')],
  ['type', eq('type')],
  ['status', eq('status')],
  ['currency', eq('currency')],
  ['gross', eq('gross')],
  ['fee', eq('fee')],
  ['net', eq('net')],
  ['time', eq('time')],
  ['transactionId', eq('transaction id')],
  ['referenceTxnId', eq('reference txn id')],
  ['balance', eq('balance')],
  ['balanceImpact', eq('balance impact')],
  ['subject', eq('subject')],
  ['itemTitle', eq('item title')],
  ['note', eq('note')],
];

const PAYPAL_DONE = [
  'completed',
  'reversed',
  'refunded',
  'partially refunded',
  'cleared',
  'paid',
];
const PAYPAL_PENDING = [
  'pending',
  'processing',
  'created',
  'unverified',
  'payment pending',
  'active',
];
const PAYPAL_DENIED = [
  'denied',
  'voided',
  'canceled',
  'cancelled',
  'expired',
  'failed',
  'error',
  'removed',
];

function paypalKind(type: string): 'conversion' | 'held' | 'transfer' | 'sale' {
  if (/currency conversion|conversion to cover/.test(type)) return 'conversion';
  if (/\bholds?\b|\breserve\b/.test(type)) return 'held';
  if (
    /withdraw|auto-?sweep|transfer to bank|bank deposit to pp|add(ed)? funds|deposit from bank|transfer from bank|general credit card deposit/.test(
      type
    )
  ) {
    return 'transfer';
  }
  return 'sale';
}

interface PaypalRow {
  row: number;
  date: string;
  name: string;
  type: string;
  typeText: string;
  currency: string;
  gross: bigint;
  fee: bigint;
  net: bigint;
  id: string;
  refId: string;
  balance: string;
  /** The Time cell (HH:MM:SS), '' without one. */
  time: string;
  label: string;
}

export function parsePaypal(
  grid: string[][],
  options: AppParseOptions
): AppStatement | AppParseError {
  const header = findHeader(grid, PAYPAL_RULES, [
    ['date', 'type', 'status', 'gross', 'fee', 'net', 'transactionId'],
  ]);
  if (!header) {
    return {
      error:
        'paypal: no header row with Date, Type, Status, Gross, Fee, Net and Transaction ID (PayPal Activity Download)',
    };
  }
  const { columns } = header;
  const fmt = options.dateFormat ?? 'MM/DD/YYYY';
  const b = new Builder('paypal', options.decimals);
  b.width = (grid[header.row] ?? []).length;
  const rows: PaypalRow[] = [];
  let heldSkipped = false;

  for (let i = header.row + 1; i < grid.length; i++) {
    const r = grid[i] ?? [];
    if (!r.some((x) => (x ?? '').trim())) continue;
    const cell = (k: string) =>
      k in columns ? (r[columns[k]] ?? '').trim() : '';
    const row = csvLineIndex(r, i) + 1;
    if (b.isWide(r, row)) continue;
    const date = parseAppDate(cell('date'), fmt);
    const id = cell('transactionId');
    if (!date || !id) {
      b.bad.push(`row ${row}: no date or Transaction ID`);
      continue;
    }
    const type = fold(cell('type'));
    const status = fold(cell('status'));
    const kind = paypalKind(type);
    if (fold(cell('balanceImpact')) === 'memo') {
      b.skipped.memo.push(row);
      continue;
    }
    if (kind === 'held') {
      b.skipped.held.push(row);
      heldSkipped = true;
      continue;
    }
    if (PAYPAL_PENDING.includes(status)) {
      b.skipped.pending.push(row);
      continue;
    }
    if (PAYPAL_DENIED.includes(status)) {
      b.skipped.denied.push(row);
      continue;
    }
    if (!PAYPAL_DONE.includes(status)) {
      b.bad.push(
        `row ${row}: status "${cell('status')}" is not one PayPal documents`
      );
      continue;
    }
    const currency = (cell('currency') || options.currency).toUpperCase();
    // Amounts in the row's currency; a foreign row's decimals are assumed 2
    // unless it is the account's (JPY-like rows convert by figures anyway).
    const decimals = currency === options.currency ? options.decimals : 2;
    const gross = cellMinor(cell('gross'), decimals);
    const fee = cellMinor(cell('fee'), decimals);
    const net = cellMinor(cell('net'), decimals);
    if (!gross || !fee || !net) {
      b.bad.push(`row ${row}: Gross/Fee/Net is not a number`);
      continue;
    }
    // PayPal states the fee signed (−2.39 on a sale); an unsigned fee on a
    // sale is still a cost.
    let feeUnits = fee.units;
    if (
      feeUnits > 0n &&
      !fee.explicitPlus &&
      gross.units + feeUnits !== net.units
    ) {
      feeUnits = -feeUnits;
    }
    if (gross.units + feeUnits !== net.units) {
      b.bad.push(
        `row ${row}: Gross ${cell('gross')} + Fee ${cell(
          'fee'
        )} is not Net ${cell('net')}`
      );
      continue;
    }
    rows.push({
      row,
      date,
      name: cell('name'),
      type: kind,
      typeText: cell('type'),
      currency,
      gross: gross.units,
      fee: feeUnits,
      net: net.units,
      id,
      refId: cell('referenceTxnId'),
      balance: cell('balance'),
      time: cell('time'),
      label: cell('subject') || cell('itemTitle') || cell('note'),
    });
  }

  // Currency conversions: pairs (−foreign, +account currency or the
  // reverse) whose Reference Txn ID names the row they convert.
  const conversions = rows.filter((r) => r.type === 'conversion');
  const used = new Set<number>();
  for (const r of rows) {
    if (r.type === 'conversion') continue;
    const desc = `PayPal ${r.typeText}${r.name ? `: ${r.name}` : ''}${
      r.label ? ` (${r.label})` : ''
    }`;
    if (r.currency === options.currency) {
      const out =
        r.type === 'transfer'
          ? [
              b.line(
                'Transfer',
                r.gross,
                r.date,
                `PayPal ${r.typeText}`,
                r.name
              ),
              b.line('Fee', r.fee, r.date, `PayPal fee: ${r.typeText}`, ''),
            ]
          : [
              b.line('Gross', r.gross, r.date, desc, r.name),
              b.line('Fee', r.fee, r.date, `PayPal fee: ${desc}`, ''),
            ];
      b.add(r.row, r.id, out);
      continue;
    }
    const foreignSide = conversions.find(
      (c) =>
        !used.has(c.row) &&
        c.refId === r.id &&
        c.currency === r.currency &&
        c.net === -r.net
    );
    const homeSide = conversions.find(
      (c) =>
        !used.has(c.row) && c.refId === r.id && c.currency === options.currency
    );
    if (!foreignSide || !homeSide || r.net === 0n) {
      b.foreign.push(r.row);
      b.foreignCurrencies.add(r.currency);
      continue;
    }
    used.add(foreignSide.row).add(homeSide.row);
    const toUnits = homeSide.net;
    const grossConv = mulDiv(r.gross, toUnits, r.net);
    const feeConv = toUnits - grossConv;
    const rateScale = 10n ** 6n;
    const rate = mulDiv(
      toUnits * 10n ** 2n,
      rateScale,
      r.net * 10n ** BigInt(options.decimals)
    );
    b.converted.push({
      row: r.row,
      transactionId: r.id,
      from: `${r.currency} ${fromMinor(r.net, 2)}`,
      to: `${options.currency} ${fromMinor(toUnits, options.decimals)}`,
      rate: fromMinor(rate, 6),
    });
    const note = ` (converted from ${r.currency} at the export's rate)`;
    const out =
      r.type === 'transfer'
        ? [
            b.line(
              'Transfer',
              grossConv,
              r.date,
              `PayPal ${r.typeText}${note}`,
              r.name
            ),
            b.line(
              'Fee',
              feeConv,
              r.date,
              `PayPal fee: ${r.typeText}${note}`,
              ''
            ),
          ]
        : [
            b.line('Gross', grossConv, r.date, `${desc}${note}`, r.name),
            b.line('Fee', feeConv, r.date, `PayPal fee: ${desc}${note}`, ''),
          ];
    b.add(r.row, r.id, out);
  }
  // A conversion that converts no imported row moves a balance held in
  // another currency, whose own rows are not imported: refused with it.
  for (const c of conversions) {
    if (used.has(c.row)) continue;
    b.foreign.push(c.row);
    if (c.currency !== options.currency) b.foreignCurrencies.add(c.currency);
  }
  const refused = refusal(b);
  if (refused) return refused;

  // Balances: PayPal's running Balance (available balance, account
  // currency). Not taken when a hold was skipped: it moves the available
  // balance without being imported.
  const home = rows.filter(
    (r) => r.currency === options.currency && r.type !== 'conversion'
  );
  let openingBalance: string | null = null;
  let closingBalance: string | null = null;
  let balanceNote: string | null = null;
  let rowBalances: AppStatement['rowBalances'];
  if (heldSkipped) {
    balanceNote =
      "held rows were skipped and they move PayPal's available balance, so the Balance column was not used";
  } else if (!('balance' in columns)) {
    balanceNote = 'no Balance column';
  } else if (b.converted.length) {
    balanceNote =
      'currency conversions: the Balance column was not used; give closingBalance';
  } else if (home.length) {
    const ends = oldestAndNewest(home, options.decimals);
    if ('note' in ends) {
      balanceNote = ends.note;
    } else {
      rowBalances = ends.ordered.map((r) => ({
        row: r.row,
        before: fromMinor(r.bal - r.net, options.decimals),
        after: fromMinor(r.bal, options.decimals),
      }));
      openingBalance = rowBalances[0].before;
      closingBalance = rowBalances[rowBalances.length - 1].after;
    }
  }
  return b.result(header, {
    openingBalance,
    closingBalance,
    balanceNote,
    reserveHeld: null,
    ...(rowBalances ? { rowBalances } : {}),
  });
}

/**
 * v2 (agent-dev reading P1): the imported rows oldest first, whichever
 * way the export lists them. A day's export can list every row on one date,
 * so the date alone can't tell. In order:
 * 1. PayPal's running Balance: oldest first, each row's Balance is the one
 *    before plus its Net; newest first, the other way round;
 * 2. else the Date and Time of the first and last rows;
 * 3. else no balances, and a note says why.
 */
function oldestAndNewest(
  rows: PaypalRow[],
  decimals: number
): { ordered: { row: number; bal: bigint; net: bigint }[] } | { note: string } {
  const bals = rows.map((r) =>
    r.balance ? cellMinor(r.balance, decimals) : null
  );
  if (bals.some((v) => !v)) {
    return {
      note: 'a row has no Balance, so the Balance column was not used; give openingBalance and closingBalance',
    };
  }
  const at = (i: number) => ({
    row: rows[i].row,
    bal: bals[i]!.units,
    net: rows[i].net,
  });
  const n = rows.length;
  const listed = rows.map((_, i) => at(i));
  const asListed = { ordered: listed };
  const reversed = { ordered: [...listed].reverse() };
  if (n === 1) return asListed;
  let ascending = true;
  let descending = true;
  for (let i = 1; i < n; i++) {
    if (at(i).bal !== at(i - 1).bal + at(i).net) ascending = false;
    if (at(i - 1).bal !== at(i).bal + at(i - 1).net) descending = false;
  }
  if (ascending !== descending) {
    return ascending ? asListed : reversed;
  }
  const stamp = (r: PaypalRow) => `${r.date} ${r.time.padStart(8, '0')}`;
  const [first, last] = [stamp(rows[0]), stamp(rows[n - 1])];
  if (first !== last && rows[0].time && rows[n - 1].time) {
    return first < last ? asListed : reversed;
  }
  if (rows[0].date !== rows[n - 1].date) {
    return rows[0].date < rows[n - 1].date ? asListed : reversed;
  }
  return {
    note: "the rows' order (oldest or newest first) can't be told from the Balance column or the dates and times, so the Balance column was not used; give openingBalance and closingBalance",
  };
}

/* ------------------------------------------------------------------ */
/* Venmo                                                               */
/* ------------------------------------------------------------------ */

const VENMO_RULES: Rule[] = [
  ['id', eq('id')],
  ['datetime', eq('datetime', 'date')],
  ['type', eq('type')],
  ['status', eq('status')],
  ['note', eq('note')],
  ['from', eq('from')],
  ['to', eq('to')],
  ['total', eq('amount (total)')],
  ['tip', eq('amount (tip)')],
  ['tax', eq('amount (tax)')],
  ['fee', eq('amount (fee)')],
  ['net', eq('amount (net)')],
  ['fundingSource', eq('funding source')],
  ['destination', eq('destination')],
  ['beginningBalance', eq('beginning balance')],
  ['endingBalance', eq('ending balance')],
];

const VENMO_DONE = ['complete', 'completed', 'issued'];
const VENMO_PENDING = ['pending', 'processing', 'held'];
const VENMO_DENIED = ['failed', 'cancelled', 'canceled', 'declined', 'expired'];

/** A funding source or destination that is the Venmo balance (or none). */
const venmoBalance = (s: string) => !s.trim() || /venmo balance/i.test(s);

export function parseVenmo(
  grid: string[][],
  options: AppParseOptions
): AppStatement | AppParseError {
  const header = findHeader(grid, VENMO_RULES, [
    ['id', 'datetime', 'type', 'status', 'total'],
  ]);
  if (!header) {
    return {
      error:
        'venmo: no header row with ID, Datetime, Type, Status and Amount (total) (Venmo statement)',
    };
  }
  if (options.currency !== 'USD') {
    return {
      error: `venmo: Venmo statements are in USD; the account is in ${options.currency}`,
      bankCode: 'BANK_CURRENCY_MISMATCH',
    };
  }
  const { columns } = header;
  const fmt = options.dateFormat ?? 'MM/DD/YYYY';
  const d = options.decimals;
  const b = new Builder('venmo', d);
  b.width = (grid[header.row] ?? []).length;
  let openingBalance: string | null = null;
  let closingBalance: string | null = null;

  for (let i = header.row + 1; i < grid.length; i++) {
    const r = grid[i] ?? [];
    if (!r.some((x) => (x ?? '').trim())) continue;
    const cell = (k: string) =>
      k in columns ? (r[columns[k]] ?? '').trim() : '';
    const row = csvLineIndex(r, i) + 1;
    const begin = cell('beginningBalance');
    const end = cell('endingBalance');
    // A transaction row, or a balance row (its balance is read): checked.
    // Other summary rows are skipped below, as before.
    const read = !!(begin || end || cell('id') || cell('datetime'));
    if (read && b.isWide(r, row)) continue;
    if (begin && openingBalance === null) {
      const v = cellMinor(begin, d);
      if (v) openingBalance = fromMinor(v.units, d);
    }
    if (end) {
      const v = cellMinor(end, d);
      if (v) closingBalance = fromMinor(v.units, d);
    }
    const id = cell('id');
    if (!id && !cell('datetime')) continue; // a balance or summary row
    const date = parseAppDate(cell('datetime'), fmt);
    if (!id || !date) {
      b.bad.push(`row ${row}: no ID or Datetime`);
      continue;
    }
    const status = fold(cell('status'));
    if (VENMO_PENDING.includes(status)) {
      b.skipped.pending.push(row);
      continue;
    }
    if (VENMO_DENIED.includes(status)) {
      b.skipped.denied.push(row);
      continue;
    }
    if (!VENMO_DONE.includes(status)) {
      b.bad.push(
        `row ${row}: status "${cell('status')}" is not one Venmo uses`
      );
      continue;
    }
    const total = cellMinor(cell('total'), d);
    const fee = cellMinor(cell('fee'), d);
    const net = 'net' in columns ? cellMinor(cell('net'), d) : null;
    if (!total || !fee || ('net' in columns && cell('net') && !net)) {
      b.bad.push(`row ${row}: an amount is not a number`);
      continue;
    }
    const incoming = total.units > 0n;
    // Money out paid by card or bank, money in sent to the bank: not the
    // Venmo balance.
    const touches = incoming
      ? venmoBalance(cell('destination'))
      : venmoBalance(cell('fundingSource'));
    const type = fold(cell('type'));
    const transfer = /transfer/.test(type);
    if (!touches && !transfer) {
      b.skipped.notBalance.push(row);
      continue;
    }
    const absFee = fee.units < 0n ? -fee.units : fee.units;
    // A fee is a cost (out) unless the export marks it "+" (returned).
    const feeLine = fee.explicitPlus ? absFee : -absFee;
    // The movement on the balance: Amount (net) when given; else the total
    // less the fee on money in, the total on money out (the fee is inside).
    let movement: bigint;
    if (net && cell('net')) movement = net.units;
    else movement = incoming ? total.units + feeLine : total.units;
    const main = movement - feeLine;
    if (net && cell('net') && incoming && main !== total.units) {
      b.bad.push(
        `row ${row}: Amount (total) ${cell('total')} less the fee ${cell(
          'fee'
        )} is not Amount (net) ${cell('net')}`
      );
      continue;
    }
    const counterparty = incoming ? cell('from') : cell('to');
    const note = cell('note');
    if (transfer) {
      b.add(row, id, [
        b.line(
          'Transfer',
          main,
          date,
          `Venmo ${cell('type')}${
            cell('destination') ? ` to ${cell('destination')}` : ''
          }`,
          ''
        ),
        b.line('Fee', feeLine, date, `Venmo fee: ${cell('type')}`, ''),
      ]);
    } else {
      const desc = `Venmo ${cell('type')}${
        counterparty ? `: ${counterparty}` : ''
      }${note ? ` (${note})` : ''}`;
      b.add(row, id, [
        b.line('Gross', main, date, desc, counterparty),
        b.line('Fee', feeLine, date, `Venmo fee: ${desc}`, ''),
      ]);
    }
  }
  const refused = refusal(b);
  if (refused) return refused;
  return b.result(header, {
    openingBalance,
    closingBalance,
    balanceNote:
      openingBalance === null || closingBalance === null
        ? 'no Beginning Balance / Ending Balance in the statement'
        : null,
    reserveHeld: null,
  });
}

/* ------------------------------------------------------------------ */
/* Eventbrite                                                          */
/* ------------------------------------------------------------------ */

const EVENTBRITE_RULES: Rule[] = [
  ['transactionDate', (h) => h === 'transaction date' || h === 'order date'],
  ['orderId', eq('order id', 'order #', 'order no.')],
  ['adjustmentId', eq('adjustment id')],
  ['transactionType', eq('transaction type')],
  ['itemName', (h) => h === 'item name' || h === 'event name' || h === 'event'],
  ['gross', eq('gross sales', 'gross')],
  ['processingFee', (h) => /processing/.test(h)],
  ['serviceFee', (h) => /eventbrite (service )?fees?$/.test(h)],
  ['feeTax', eq('eventbrite tax')],
  ['net', eq('net sales', 'net')],
  ['currency', eq('currency')],
  ['payoutDate', eq('payout date')],
  ['payoutId', eq('payout id')],
  ['payoutAmount', (h) => h === 'amount' || h === 'payout amount'],
  ['payoutStatus', eq('payout status')],
];

const PAYOUT_DONE = ['paid', 'completed', 'complete', 'sent', 'succeeded'];
const PAYOUT_PENDING = [
  'pending',
  'scheduled',
  'in progress',
  'processing',
  'initiated',
  'in transit',
];

export function parseEventbrite(
  grid: string[][],
  options: AppParseOptions
): AppStatement | AppParseError {
  const header = findHeader(grid, EVENTBRITE_RULES, [
    ['transactionDate', 'orderId', 'gross'],
    ['payoutDate', 'payoutId', 'payoutAmount'],
  ]);
  if (!header) {
    return {
      error:
        'eventbrite: no header row with Transaction date, Order ID and Gross sales, or Payout date, Payout ID and Amount (Eventbrite payout export)',
    };
  }
  const { columns } = header;
  const fmt = options.dateFormat ?? 'MM/DD/YYYY';
  const d = options.decimals;
  const b = new Builder('eventbrite', d);
  b.width = (grid[header.row] ?? []).length;
  let netSales = 0n;
  let paidOut = 0n;

  for (let i = header.row + 1; i < grid.length; i++) {
    const r = grid[i] ?? [];
    if (!r.some((x) => (x ?? '').trim())) continue;
    const cell = (k: string) =>
      k in columns ? (r[columns[k]] ?? '').trim() : '';
    const row = csvLineIndex(r, i) + 1;
    const currency = (cell('currency') || options.currency).toUpperCase();
    const isOrder = !!cell('gross') && !!cell('orderId');
    const isPayout = !isOrder && !!cell('payoutId') && !!cell('payoutAmount');
    if (!isOrder && !isPayout) {
      // A missing cell can shift the order ID or amount out of its mapped
      // column. A dated row is still an export row, not a totals note.
      if (r.length < b.width && r.some((value) => !!parseAppDate(value, fmt)))
        b.isWide(r, row);
      continue; // totals, notes
    }
    if (b.isWide(r, row)) continue;
    if (currency !== options.currency) {
      b.foreign.push(row);
      b.foreignCurrencies.add(currency);
      continue;
    }
    if (isPayout) {
      const status = fold(cell('payoutStatus'));
      if (PAYOUT_PENDING.includes(status)) {
        b.skipped.pending.push(row);
        continue;
      }
      if (status && !PAYOUT_DONE.includes(status)) {
        b.skipped.denied.push(row);
        continue;
      }
      const date = parseAppDate(cell('payoutDate'), fmt);
      const amount = cellMinor(cell('payoutAmount'), d);
      if (!date || !amount) {
        b.bad.push(`row ${row}: payout date or amount is not readable`);
        continue;
      }
      paidOut += amount.units;
      b.add(row, `payout:${cell('payoutId')}`, [
        b.line(
          'Transfer',
          -amount.units,
          date,
          `Eventbrite payout ${cell('payoutId')}`,
          ''
        ),
      ]);
      continue;
    }
    const date = parseAppDate(cell('transactionDate'), fmt);
    const gross = cellMinor(cell('gross'), d);
    const service = cellMinor(cell('serviceFee'), d);
    const processing = cellMinor(cell('processingFee'), d);
    const tax = cellMinor(cell('feeTax'), d);
    const net = cell('net') ? cellMinor(cell('net'), d) : null;
    if (
      !date ||
      !gross ||
      !service ||
      !processing ||
      !tax ||
      (cell('net') && !net)
    ) {
      b.bad.push(`row ${row}: a date or an amount is not readable`);
      continue;
    }
    // Eventbrite shows fees as positive amounts it keeps (negative on a
    // refund, where they are returned): the lines are their negatives.
    const rowNet = gross.units - service.units - processing.units - tax.units;
    if (net && rowNet !== net.units) {
      b.bad.push(
        `row ${row}: Gross sales less the fees and Eventbrite tax is not Net sales ${cell(
          'net'
        )}`
      );
      continue;
    }
    netSales += rowNet;
    const type = cell('transactionType');
    const id = cell('adjustmentId')
      ? `${cell('orderId')}:${cell('adjustmentId')}`
      : cell('orderId');
    const what = `Eventbrite ${type || 'order'} ${cell('orderId')}${
      cell('itemName') ? ` (${cell('itemName')})` : ''
    }`;
    b.add(row, id, [
      b.line('Gross', gross.units, date, what, ''),
      b.line(
        'Fee',
        -service.units,
        date,
        `Eventbrite service fee: ${what}`,
        ''
      ),
      b.line(
        'Fee',
        -processing.units,
        date,
        `Eventbrite payment processing fee: ${what}`,
        ''
      ),
      b.line(
        'Fee',
        -tax.units,
        date,
        `${EVENTBRITE_FEE_TAX}: ${what}`,
        '',
        'feeTax'
      ),
    ]);
  }
  const refused = refusal(b);
  if (refused) return refused;
  return b.result(header, {
    openingBalance: null,
    closingBalance: null,
    balanceNote: 'an Eventbrite export states no balances',
    reserveHeld: netSales || paidOut ? fromMinor(netSales - paidOut, d) : null,
  });
}

export function parsePaymentApp(
  layout: PaymentAppLayout,
  grid: string[][],
  options: AppParseOptions
): AppStatement | AppParseError {
  if (layout === 'paypal') return parsePaypal(grid, options);
  if (layout === 'venmo') return parseVenmo(grid, options);
  return parseEventbrite(grid, options);
}

/* ------------------------------------------------------------------ */
/* Zelle (on the bank statement)                                       */
/* ------------------------------------------------------------------ */

/**
 * The other party of a Zelle line, from the bank's description, or null.
 * US banks word it as, for example:
 * - "Zelle payment from <name> Conf# …", "Zelle payment to <name> …";
 * - "ZELLE FROM <name> ON 01/15 REF # …", "ZELLE TO <name> ON …";
 * - "Zelle Transfer Conf# …; <name>";
 * - "Zelle credit from <name>", "Zelle debit to <name>".
 * The name ends at a confirmation or reference marker, an "on MM/DD"
 * date, a ";" or a run of digits.
 */
export function zelleCounterparty(description: string): string | null {
  const text = (description ?? '').replace(/\s+/g, ' ').trim();
  if (!/\bzelle\b/i.test(text)) return null;
  let m = /\bzelle\b[^;]*;\s*(.+)$/i.exec(text);
  let name = m?.[1] ?? null;
  if (!name) {
    m =
      /\bzelle\b(?:\s+(?:payment|transfer|credit|debit|instant|deposit|send|sent|received))*\s+(?:from|to)\s+(.+)$/i.exec(
        text
      );
    name = m?.[1] ?? null;
  }
  if (!name) return null;
  name = name
    .replace(
      /\s+(?:conf(?:irmation)?\s*(?:#|no\.?|number)|ref(?:erence)?\s*(?:#|no\.?|:)|id\s*:|trn\s*:|memo\s*:|on\s+\d{1,2}\/\d{1,2}).*$/i,
      ''
    )
    .replace(/\s*;.*$/, '')
    .replace(/\s+[A-Za-z]{0,4}\d[\dA-Za-z]{4,}.*$/, '')
    .replace(/\s+\d{4,}.*$/, '')
    .trim();
  return name || null;
}

/**
 * How an Eventbrite tax-on-fees line's description starts. bank.ts reads it
 * to keep the tax account out of the remembered fee account (#92 N2).
 */
export const EVENTBRITE_FEE_TAX = 'Eventbrite tax on fees';

/** A name compared without case, punctuation or extra spaces. */
export function nameKey(name: string): string {
  return fold(name ?? '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
