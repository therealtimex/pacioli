/**
 * Pacioli (Spike 04 / WP1.3): foreign-currency accounts on journal entries.
 *
 * An account may carry a currency (`Account.currency`, e.g. a USD bank
 * account 1122-01). The ledger stays in the company currency (VND); each
 * journal line and ledger row on such an account also records the foreign
 * amount (`foreignDebit` / `foreignCredit`).
 *
 * Lines are written at the **transaction rate** (`exchangeRate`) and must
 * balance in the company currency at that rate. Then:
 *
 * - a line that adds to the account's foreign balance posts
 *   `round(foreign × rate)`;
 * - a line that takes from it (opposite sign to the current foreign balance)
 *   posts at the account's **book rate**, the moving average
 *   `company-currency balance ÷ foreign balance` of its live ledger rows up to
 *   the entry's date. Taking the whole foreign balance posts exactly the
 *   company-currency balance (no residue);
 * - the difference between the transaction-rate amounts and the posted
 *   amounts is put on one generated line (`isExchangeDifference`): a gain to
 *   `AccountingSettings.exchangeGainAccount` (515), a loss to
 *   `exchangeLossAccount` (635).
 *
 * This runs in the entry's formulas, on the draft, so the approval hash covers
 * the posted amounts and the generated line; if the book rate changes before
 * submit, the hash changes and the gate refuses.
 *
 * `fxAdjustment` marks a company-currency-only line on a foreign account
 * (revaluation, or an import whose source has no foreign amount): it posts
 * its debit or credit as given, with no foreign amount.
 *
 * Pacioli (#5): a line on a company-currency account that settles a
 * foreign-currency invoice (`referenceType` / `referenceName`,
 * journalReference.ts) is a foreign line too: it takes the invoice's
 * currency, its foreign amount is in that currency and `exchangeRate` is the
 * payment's rate. It takes from the invoice's own position
 * (Invoice/foreignInvoice.ts foreignInvoicePosition: what is still owed in
 * both currencies) instead of an account's balance, so the invoice is
 * settled at its own book value and the difference from the payment's rate
 * is the exchange gain or loss, on the same generated line.
 *
 * Year-end revaluation (`revalueForeignCurrencyAccounts`) restates each
 * foreign balance at the closing rate through 4131 and transfers the net of
 * 4131 to 515 / 635, as TT133 requires.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { isPesa } from 'fyo/utils';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { getPeriodLock } from 'models/closing/periodLock';
import { inRequest, keptInRequest } from 'models/requestReads';
import {
  foreignInvoicePosition,
  InvoicePosition,
  isForeignCurrencyDoc,
  laterDocumentsOf,
  PendingSettlement,
} from 'models/baseModels/Invoice/foreignInvoice';
import {
  cancelledOldPayments,
  leftBesideOldPayments,
  oldForeignPayments,
  revaluationsOf,
} from 'models/baseModels/Invoice/oldForeignPayments';
import {
  atStoredRate,
  divisorOf,
  printedRate,
  rateString,
  toBooks,
} from 'models/baseModels/Invoice/bookRate';
import {
  parseCalendarDate,
  storedCalendarDate,
  toCalendarDate,
} from 'utils/dates';
import { remarkDate, remarkNumber, remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';
import { laterEntriesRefusal } from './laterEntries';
import { cameBack, partsOf, ratesSince } from './ratesTakenBack';
import type { RatesOnInvoice, RatesPart } from './ratesTakenBack';

/** What a refusal's words say, for a page that words them per language. */
export type ForeignRefusalFacts =
  | {
      why: 'moreThanBalance';
      account: string;
      currency: string;
      amount: string;
      available: string;
    }
  | {
      why: 'laterEntries';
      account: string;
      currency: string;
      date: string;
      latest: string;
      /**
       * What to cancel first, the newest first. Not there where cancelling
       * isn't the way: `stop` is what is in its way, `moreThan` if too many.
       */
      entries?: { name: string; date: string }[];
      stop?: {
        name: string;
        date: string;
        by: 'closed' | 'bank' | 'other' | 'note';
      };
      moreThan?: number;
    }
  | { why: 'noGainAccount' | 'noLossAccount' }
  | {
      /**
       * Issue 453: rates of a later financial year stand on the invoice.
       * `laterYearRates`: cancel `rates`, in this order. The other two: ask
       * the accountant, as that year is closed or has payments after them.
       */
      why: 'laterYearRates' | 'laterYearClosed' | 'laterYearPaid';
      invoice: string;
      date: string;
      rates: { name: string; date: string }[];
    };

export class ForeignCurrencyError extends ValidationError {
  code: string;
  facts?: ForeignRefusalFacts;
  constructor(code: string, message: string, facts?: ForeignRefusalFacts) {
    super(message);
    this.code = code;
    this.facts = facts;
    this.name = 'ForeignCurrencyError';
  }
}

export function companyCurrency(fyo: Fyo): string {
  return (fyo.singles.SystemSettings?.currency as string) || '';
}

export function currencyDecimals(currency: string): number {
  return getCurrencyMinorUnit(currency)?.decimals ?? 2;
}

/** The account's currency if it differs from the company's, else null. */
export async function foreignCurrencyOf(
  fyo: Fyo,
  account: string | undefined | null
): Promise<string | null> {
  if (!account) {
    return null;
  }

  const currency = (await fyo.getValue(
    ModelNameEnum.Account,
    account,
    'currency'
  )) as string | null | undefined;
  if (!currency || currency === companyCurrency(fyo)) {
    return null;
  }

  return currency;
}

export interface ForeignBalance {
  /** Signed: debit positive. */
  foreign: Money;
  /** Signed, company currency. */
  base: Money;
  /** Issue 453: units that came back since later rates; they leave first. */
  back?: { units: Money; rate: string; ratesAt: string };
}

function pesa(fyo: Fyo, value: unknown): Money {
  if (value === null || value === undefined || value === '') {
    return fyo.pesa(0);
  }

  return fyo.pesa(
    typeof value === 'number' ? String(value) : (value as string)
  );
}

/**
 * Pacioli (Spike 08 r2): rows a projection counts as if posted. An approval
 * batch is computed in posting order: each entry's content is what it will
 * post after the batch entries before it, so the entries before it lend
 * their foreign-account rows here while it is projected. Only set inside
 * `withPendingForeignRows`; nothing is written.
 */
export interface PendingForeignRow {
  account: string;
  /** YYYY-MM-DD */
  date: string;
  /** Signed: debit positive. */
  foreign: Money;
  /** Signed, company currency. */
  base: Money;
  reference: { schemaName: string; name: string };
  /** Pacioli (#5): the foreign invoice the line settles, if any. */
  settles?: { schemaName: string; name: string };
  /**
   * Issue 229: not a foreign-account row (`account` is ''), so no balance
   * counts it: a company-currency invoice's settlement (`settled`, what it
   * takes, positive) or a held-tax move (`held`), of `settles`, for
   * models/baseModels/Invoice/heldTax.ts. Issue 353: `linked`, the lines of an
   * entry linked to that invoice alone, which may correct its held tax.
   */
  kind?: 'settled' | 'held' | 'linked';
  settled?: Money;
  held?: { payment_account: string; account: string; amount: Money };
  linked?: Record<string, unknown>[];
}

const pendingRows = new WeakMap<Fyo, PendingForeignRow[]>();

/**
 * The foreign-account rows a journal entry's posting content
 * (models/posting/postingContent.ts) writes when it posts: one per line on
 * a foreign-currency account, at its posted company amount. Other content
 * gives none (other documents cannot post to such an account).
 */
export function pendingForeignRowsOf(
  fyo: Fyo,
  content: Record<string, unknown>
): PendingForeignRow[] {
  if (content.schemaName === ModelNameEnum.Payment) {
    return pendingPaymentRowsOf(fyo, content);
  }
  if (content.schemaName !== ModelNameEnum.JournalEntry) {
    return [];
  }

  const date = String(content.date ?? '');
  const reference = {
    schemaName: ModelNameEnum.JournalEntry as string,
    name: String(content.name ?? ''),
  };
  const lines = (content.accounts ?? []) as Record<string, unknown>[];
  return [
    ...foreignRowsOf(fyo, lines, date, reference),
    ...pendingHeldRowsOf(fyo, lines, date, reference),
    ...pendingLinkedRowsOf(fyo, content, lines, date, reference),
  ];
}

/** Whether `rows` hold a foreign-account row (not issue 229's kinds). */
export function hasForeignRows(rows: PendingForeignRow[]): boolean {
  return rows.some((r) => !r.kind);
}

const noRow = (
  date: string,
  reference: { schemaName: string; name: string },
  settles: { schemaName: string; name: string },
  fyo: Fyo
) => ({
  account: '',
  date,
  foreign: fyo.pesa(0),
  base: fyo.pesa(0),
  reference,
  settles,
});

/**
 * Issue 229: a journal entry's company-currency settlements and its
 * generated held-tax lines (on the payment account's side, what moves:
 * a sales invoice's credit, a purchase invoice's debit).
 */
function pendingHeldRowsOf(
  fyo: Fyo,
  lines: Record<string, unknown>[],
  date: string,
  reference: { schemaName: string; name: string }
): PendingForeignRow[] {
  const rows: PendingForeignRow[] = [];
  for (const l of lines) {
    if (l.heldTaxOf) {
      if (l.account === l.heldTaxFrom) continue;
      const settles = {
        schemaName: String(l.heldTaxOfType),
        name: String(l.heldTaxOf),
      };
      const credit = pesa(fyo, l.credit).sub(pesa(fyo, l.debit));
      rows.push({
        ...noRow(date, reference, settles, fyo),
        kind: 'held',
        held: {
          payment_account: String(l.account),
          account: String(l.heldTaxFrom),
          amount:
            settles.schemaName === ModelNameEnum.SalesInvoice
              ? credit
              : credit.neg(),
        },
      });
    } else if (l.referenceType && l.referenceName && !l.currency) {
      const settles = {
        schemaName: String(l.referenceType),
        name: String(l.referenceName),
      };
      const credit = pesa(fyo, l.credit).sub(pesa(fyo, l.debit));
      rows.push({
        ...noRow(date, reference, settles, fyo),
        kind: 'settled',
        settled:
          settles.schemaName === ModelNameEnum.SalesInvoice
            ? credit
            : credit.neg(),
      });
    }
  }
  return rows;
}

/** Issue 353: a journal entry linked to one invoice, with its lines. */
function pendingLinkedRowsOf(
  fyo: Fyo,
  content: Record<string, unknown>,
  lines: Record<string, unknown>[],
  date: string,
  reference: { schemaName: string; name: string }
): PendingForeignRow[] {
  const links = (
    (content.links ?? []) as { linkedType: string; linkedName: string }[]
  ).filter(
    (l) =>
      l.linkedType === ModelNameEnum.SalesInvoice ||
      l.linkedType === ModelNameEnum.PurchaseInvoice
  );
  if (links.length !== 1) return [];
  const [{ linkedType: schemaName, linkedName: name }] = links;
  return [
    {
      ...noRow(date, reference, { schemaName, name }, fyo),
      kind: 'linked',
      linked: lines,
    },
  ];
}

/** Issue 229: a payment's settlements and its held-tax rows. */
function pendingPaymentRowsOf(
  fyo: Fyo,
  content: Record<string, unknown>
): PendingForeignRow[] {
  const date = String(content.date ?? '');
  const reference = {
    schemaName: ModelNameEnum.Payment as string,
    name: String(content.name ?? ''),
  };
  const rows: PendingForeignRow[] = [];
  for (const f of (content.for ?? []) as Record<string, unknown>[]) {
    if (!f.referenceType || !f.referenceName) continue;
    rows.push({
      ...noRow(
        date,
        reference,
        { schemaName: String(f.referenceType), name: String(f.referenceName) },
        fyo
      ),
      kind: 'settled',
      settled: pesa(fyo, f.amount).abs(),
    });
  }
  for (const t of (content.taxes ?? []) as Record<string, unknown>[]) {
    if (!t.heldTaxOf) continue;
    rows.push({
      ...noRow(
        date,
        reference,
        { schemaName: String(t.heldTaxOfType), name: String(t.heldTaxOf) },
        fyo
      ),
      kind: 'held',
      held: {
        payment_account: String(t.account),
        account: String(t.from_account),
        amount: pesa(fyo, t.amount),
      },
    });
  }
  return rows;
}

/** A journal entry's foreign-account rows (the projection's own kind). */
function foreignRowsOf(
  fyo: Fyo,
  lines: Record<string, unknown>[],
  date: string,
  reference: { schemaName: string; name: string }
): PendingForeignRow[] {
  return lines
    .filter((l) => l.currency && !l.isExchangeDifference)
    .map((l) => ({
      account: String(l.account),
      date,
      foreign: pesa(fyo, l.foreignDebit).sub(pesa(fyo, l.foreignCredit)),
      base: pesa(fyo, l.debit).sub(pesa(fyo, l.credit)),
      reference,
      ...(l.referenceType && l.referenceName
        ? {
            settles: {
              schemaName: String(l.referenceType),
              name: String(l.referenceName),
            },
          }
        : {}),
    }));
}

/**
 * Pacioli (#5): the settlements of foreign invoices among a projection's
 * pending rows, as amounts settled (a sales invoice's credit, a purchase
 * invoice's debit, positive).
 */
export function pendingSettlements(fyo: Fyo): PendingSettlement[] {
  return (pendingRows.get(fyo) ?? [])
    .filter((r) => r.settles && !r.kind)
    .map((r) => {
      const sales = r.settles!.schemaName === ModelNameEnum.SalesInvoice;
      return {
        schemaName: r.settles!.schemaName,
        name: r.settles!.name,
        reference: r.reference.name,
        foreign: sales ? r.foreign.neg() : r.foreign,
        base: sales ? r.base.neg() : r.base,
      };
    });
}

/**
 * Issue 229: a projection's pending company-currency settlements and
 * held-tax moves of one invoice.
 */
export function pendingHeldOf(
  fyo: Fyo,
  invoice: { schemaName: string; name: string }
): PendingForeignRow[] {
  return (pendingRows.get(fyo) ?? []).filter(
    (r) =>
      r.kind &&
      r.settles?.schemaName === invoice.schemaName &&
      r.settles?.name === invoice.name
  );
}

/**
 * Pacioli (#5): the foreign invoice a line on a company-currency account
 * settles, with its currency; null otherwise.
 */
export async function settledForeignInvoice(
  fyo: Fyo,
  line: { account?: string; referenceType?: unknown; referenceName?: unknown }
): Promise<{ schemaName: string; name: string; currency: string } | null> {
  const schemaName = line.referenceType as string | undefined;
  const name = line.referenceName as string | undefined;
  if (
    !schemaName ||
    !name ||
    (schemaName !== ModelNameEnum.SalesInvoice &&
      schemaName !== ModelNameEnum.PurchaseInvoice) ||
    (await foreignCurrencyOf(fyo, line.account))
  ) {
    return null;
  }

  const currency = (await fyo.getValue(schemaName, name, 'currency')) as
    | string
    | undefined;
  if (!isForeignCurrencyDoc(fyo, currency)) {
    return null;
  }

  return { schemaName, name, currency: currency! };
}

/**
 * The invoice's position as a signed balance (debit positive), before an entry
 * that `takes` so much of it. Issue 432: what is left beside a payment that
 * Frappe Books recorded is an estimate. An entry that takes more of it settles
 * all of the book value that is left, not a part of it and more at its rate.
 */
async function invoiceBalance(
  fyo: Fyo,
  ref: { schemaName: string; name: string },
  except: string | undefined,
  takes: Money
): Promise<ForeignBalance> {
  const position = await foreignInvoicePosition(
    fyo,
    ref.schemaName,
    ref.name,
    except,
    pendingSettlements(fyo)
  );
  if (!position) {
    return { foreign: fyo.pesa(0), base: fyo.pesa(0) };
  }

  const sales = ref.schemaName === ModelNameEnum.SalesInvoice;
  const most = position.old?.before.foreign;
  const foreign =
    // With nothing left it is refused (journalReference.ts), not posted at 0.
    most && position.foreign.isPositive() && takes.gt(position.foreign)
      ? takes.gt(most)
        ? most
        : takes
      : position.foreign;
  return {
    foreign: sales ? foreign : foreign.neg(),
    base: sales ? position.base : position.base.neg(),
  };
}

/** Runs `fn` with `rows` counted in every foreign balance of `fyo`. */
export async function withPendingForeignRows<T>(
  fyo: Fyo,
  rows: PendingForeignRow[],
  fn: () => Promise<T>
): Promise<T> {
  const before = pendingRows.get(fyo);
  pendingRows.set(fyo, rows);
  try {
    return await fn();
  } finally {
    if (before) {
      pendingRows.set(fyo, before);
    } else {
      pendingRows.delete(fyo);
    }
  }
}

/**
 * The account's foreign and company-currency balance from live ledger rows
 * dated on or before `date`, leaving out `exceptReference`'s own rows (and
 * any pending rows of a projection, see withPendingForeignRows).
 */
export async function getForeignBalance(
  fyo: Fyo,
  account: string,
  date: string,
  exceptReference?: { schemaName: string; name: string }
): Promise<ForeignBalance> {
  // Issue 378 (part C): in a request, the account's rows are read once and
  // kept while nothing is written (models/requestReads.ts); outside one, only
  // rows dated before the next day are read, a superset of those the loop
  // keeps (`date` is a Datetime: a stored "2026-12-25T…" is later than
  // "2026-12-25" as text).
  const rows = inRequest(fyo)
    ? await accountRowsOf(fyo, account)
    : await ledgerRowsOf(fyo, account, dayAfter(date));

  // Issue 378 (part C): summed as integers at the fyo's precision, each row
  // rounded as pesa rounds it, so the result is the one the Money sum gave,
  // without a Money for every row (10,000 rows, 100 entries: 54 s of pesa).
  const { precision } = fyo.pesa(0).internal;
  let foreign = 0n;
  let base = 0n;
  for (const r of rows) {
    if (r.day > date) {
      continue;
    }

    if (
      exceptReference &&
      r.referenceType === exceptReference.schemaName &&
      r.referenceName === exceptReference.name
    ) {
      continue;
    }

    const units = unitsOf(fyo, r, precision);
    foreign += units.foreign;
    base += units.base;
  }

  let foreignMoney = fyo.pesa(unitsText(foreign, precision));
  let baseMoney = fyo.pesa(unitsText(base, precision));
  for (const r of pendingRows.get(fyo) ?? []) {
    if (r.kind || r.account !== account || r.date > date) {
      continue;
    }

    if (
      exceptReference &&
      r.reference.schemaName === exceptReference.schemaName &&
      r.reference.name === exceptReference.name
    ) {
      continue;
    }

    foreignMoney = foreignMoney.add(r.foreign);
    baseMoney = baseMoney.add(r.base);
  }

  return { foreign: foreignMoney, base: baseMoney };
}

/** Issue 378: a ledger row of an account, its amounts scaled when needed. */
interface BalanceRow {
  day: string;
  referenceType: unknown;
  referenceName: unknown;
  raw: Record<string, unknown>;
  units?: { foreign: bigint; base: bigint; precision: number } | Error;
}

/** An account's live ledger rows, read once in a request (issue 378). */
function accountRowsOf(fyo: Fyo, account: string): Promise<BalanceRow[]> {
  return keptInRequest(
    fyo,
    `accountRows:${account}`,
    () => ledgerRowsOf(fyo, account, null),
    [ModelNameEnum.AccountingLedgerEntry]
  );
}

async function ledgerRowsOf(
  fyo: Fyo,
  account: string,
  before: string | null
): Promise<BalanceRow[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'date',
      'debit',
      'credit',
      'foreignDebit',
      'foreignCredit',
      'referenceType',
      'referenceName',
    ],
    filters: before
      ? { account, reverted: false, date: ['<', before] }
      : { account, reverted: false },
  })) as Record<string, unknown>[];
  return rows.map((raw) => ({
    day: String(raw.date).slice(0, 10),
    referenceType: raw.referenceType,
    referenceName: raw.referenceName,
    raw,
  }));
}

/**
 * A row's foreign and base amounts, debit less credit, scaled once. A value
 * pesa refuses throws its error each time the row is summed, as before: only
 * when the row is one the balance counts.
 */
function unitsOf(fyo: Fyo, row: BalanceRow, precision: number) {
  let units = row.units;
  if (!units || (!(units instanceof Error) && units.precision !== precision)) {
    try {
      const { foreignDebit, foreignCredit, debit, credit } = row.raw;
      units = {
        foreign:
          scaledAsPesa(fyo, foreignDebit, precision) -
          scaledAsPesa(fyo, foreignCredit, precision),
        base:
          scaledAsPesa(fyo, debit, precision) -
          scaledAsPesa(fyo, credit, precision),
        precision,
      };
    } catch (error) {
      units = error instanceof Error ? error : new Error(String(error));
    }
    row.units = units;
  }
  if (units instanceof Error) throw units;
  return units;
}

const PLAIN = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * Issue 378: a ledger value as pesa's integer at `precision`, the same as
 * `pesa(fyo, value)` would hold: a plain decimal is scaled here as pesa's
 * own scaler does (cut at `precision`, then one up, away from zero, when the
 * next digit is 5 or more). Anything else (an exponent, a delimiter, a value
 * pesa refuses) goes through pesa itself, so it gives, or throws, the same.
 */
export function scaledAsPesa(
  fyo: Fyo,
  value: unknown,
  precision: number
): bigint {
  if (value === null || value === undefined || value === '') return 0n;
  const text = typeof value === 'number' ? String(value) : value;
  const m = typeof text === 'string' ? PLAIN.exec(text) : null;
  if (!m) {
    const store = pesa(fyo, value).store;
    const again = PLAIN.exec(store);
    if (!again) throw new Error(`pesa gave ${store} for ${String(value)}`);
    return scaled(again, precision);
  }
  return scaled(m, precision);
}

function scaled(m: RegExpExecArray, precision: number): bigint {
  const [, sign, whole, fraction = ''] = m;
  let units = BigInt(
    whole + fraction.slice(0, precision).padEnd(precision, '0')
  );
  if (fraction.length > precision && Number(fraction[precision]) > 4)
    units += 1n;
  return sign === '-' ? -units : units;
}

/** An integer at `precision` as a decimal string pesa reads back exactly. */
function unitsText(units: bigint, precision: number): string {
  const negative = units < 0n;
  const digits = (negative ? -units : units)
    .toString()
    .padStart(precision + 1, '0');
  const cut = digits.length - precision;
  const text = precision
    ? `${digits.slice(0, cut)}.${digits.slice(cut)}`
    : digits;
  return negative ? `-${text}` : text;
}

/** The day after a YYYY-MM-DD day (its first ten characters), or null. */
function dayAfter(date: string): string | null {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(date)?.[0];
  if (!day) return null;
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function sign(m: Money): number {
  return m.isZero() ? 0 : m.isPositive() ? 1 : -1;
}

interface Line extends Doc {
  account?: string;
  debit?: Money;
  credit?: Money;
  currency?: string | null;
  foreignDebit?: number | null;
  foreignCredit?: number | null;
  exchangeRate?: number | null;
  transactionAmount?: Money | null;
  fxAdjustment?: boolean;
  isExchangeDifference?: boolean;
}

/** A foreign line without a rate: its company amount is given, not computed. */
function isRateless(line: Line): boolean {
  return (
    Boolean(line.currency) &&
    !line.fxAdjustment &&
    !line.isExchangeDifference &&
    !(num(line.exchangeRate) > 0)
  );
}

function given(fyo: Fyo, line: Line): Money {
  const movement = foreignSide(line);
  const value = movement?.side === 'credit' ? line.credit : line.debit;
  return value ?? fyo.pesa(0);
}

function hasAmount(m: Money | null | undefined): m is Money {
  return isPesa(m) && !m.isZero();
}

/**
 * Spike 05 r3: a rate-less line's company amount (`transactionAmount`).
 *
 * `applyForeignCurrency` writes the posted amount into the line's debit or
 * credit, so from the second run on the given amount is only in
 * `transactionAmount`. It is kept on the first run (a line not yet stored, or
 * one the caller has just set the debit or credit of).
 *
 * A draft saved before Spike 05 r3 has none: its lines already hold the posted
 * amounts. If exactly one of its rate-less lines lacks one and the stored
 * entry balances, that line's transaction amount is the one that balances the
 * entry at the transaction rates (the stored entry balances exactly when they
 * do, as the generated line is their difference). Otherwise nothing is
 * changed, and validateForeignCurrency refuses the entry
 * (`FOREIGN_TRANSACTION_AMOUNT_LOST`).
 *
 * Returns false when a stored line's amount can't be recovered.
 */
async function settleTransactionAmounts(
  entry: ForeignCurrencyEntry,
  lines: Line[],
  generated: Line[]
): Promise<boolean> {
  const fyo = entry.fyo;
  const missing = lines.filter(
    (l) => isRateless(l) && !hasAmount(l.transactionAmount)
  );
  if (!missing.length) {
    return true;
  }

  const stored = await storedLineNames(entry);
  const lost = missing.filter((l) => l.name && stored.has(l.name));
  for (const line of missing) {
    if (!lost.includes(line)) {
      line.transactionAmount = given(fyo, line);
    }
  }

  if (!lost.length) {
    return true;
  }

  if (lost.length > 1 || !balances(fyo, [...lines, ...generated])) {
    return false;
  }

  // Signed (debit positive) transaction-rate amounts of the other lines.
  const decimalsOf = (l: Line) => currencyDecimals(l.currency as string);
  const round = (m: Money) =>
    roundHalfAwayFromZero(m, currencyDecimals(companyCurrency(fyo)));
  let others = fyo.pesa(0);
  for (const l of lines) {
    if (l === lost[0]) {
      continue;
    }

    const movement = foreignSide(l);
    let amount: Money;
    if (!l.currency || l.fxAdjustment || !movement) {
      amount = ((l.debit as Money) ?? fyo.pesa(0)).sub(
        (l.credit as Money) ?? fyo.pesa(0)
      );
    } else {
      // By the stored rate, as the draft was saved (before issue 276).
      const unsigned =
        num(l.exchangeRate) > 0
          ? round(
              roundHalfAwayFromZero(
                fyo.pesa(String(movement.amount)),
                decimalsOf(l)
              ).mul(rateString(num(l.exchangeRate)))
            )
          : (l.transactionAmount as Money);
      amount = movement.side === 'debit' ? unsigned : unsigned.neg();
    }

    others = others.add(amount);
  }

  const line = lost[0];
  const side = foreignSide(line)?.side;
  const recovered = side === 'debit' ? others.neg() : others;
  if (!side || !recovered.isPositive()) {
    return false;
  }

  line.transactionAmount = recovered;
  return true;
}

function balances(fyo: Fyo, rows: Line[]): boolean {
  let net = fyo.pesa(0);
  for (const r of rows) {
    net = net
      .add((r.debit as Money) ?? fyo.pesa(0))
      .sub((r.credit as Money) ?? fyo.pesa(0));
  }

  return net.isZero();
}

async function storedLineNames(entry: ForeignCurrencyEntry) {
  if (!entry.name) {
    return new Set<string>();
  }

  const rows = (await entry.fyo.db.getAllRaw(
    ModelNameEnum.JournalEntryAccount,
    { fields: ['name'], filters: { parent: entry.name } }
  )) as { name: string }[];
  return new Set(rows.map((r) => r.name));
}

/**
 * Spike 05 r3: refuses a draft saved before Spike 05 r3 whose rate-less line
 * lost its company amount and can't be recovered exactly. Its rows are left
 * as stored; it is never posted.
 */
export async function assertTransactionAmountsKept(
  entry: ForeignCurrencyEntry
) {
  const lost = await lostTransactionAmounts(entry);
  if (!lost.length) {
    return;
  }

  throw new ForeignCurrencyError(
    'FOREIGN_TRANSACTION_AMOUNT_LOST',
    `${entry.name ?? 'Journal entry'} ${lost.join(', ')}: this draft was ` +
      `saved before Pacioli kept the ${companyCurrency(
        entry.fyo
      )} amount of a foreign-currency line without exchangeRate, and the ` +
      `amount can't be recovered exactly. Nothing was changed or posted. ` +
      `Draft the entry again with exchangeRate on the line.`
  );
}

/**
 * The rate-less lines of a stored draft whose company amount was lost (saved
 * before Spike 05 r3 and not recoverable), as "row N (account)" labels.
 */
export async function lostTransactionAmounts(
  entry: ForeignCurrencyEntry
): Promise<string[]> {
  const lines = ((entry.accounts ?? []) as Line[]).filter(
    (l) => !l.isExchangeDifference
  );
  const missing = lines.filter(
    (l) => isRateless(l) && !hasAmount(l.transactionAmount) && l.name
  );
  if (!missing.length) {
    return [];
  }

  const stored = await storedLineNames(entry);
  return missing
    .filter((l) => stored.has(l.name!))
    .map(
      (l) =>
        `row ${typeof l.idx === 'number' ? l.idx + 1 : '?'} (${String(
          l.account
        )})`
    );
}

function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** A line's foreign amount (positive) and side, or null. */
function foreignSide(
  line: Pick<Line, 'foreignDebit' | 'foreignCredit'>
): { side: 'debit' | 'credit'; amount: number } | null {
  const fd = num(line.foreignDebit);
  const fc = num(line.foreignCredit);
  if (fd > 0 && fc === 0) {
    return { side: 'debit', amount: fd };
  }

  if (fc > 0 && fd === 0) {
    return { side: 'credit', amount: fc };
  }

  return null;
}

/**
 * A foreign line's side and amount as it posts: positive, rounded to its own
 * currency. Null when it has none. Issue 318: an approval shows it too.
 */
export function foreignMovement(
  fyo: Fyo,
  line: Pick<Line, 'currency' | 'foreignDebit' | 'foreignCredit'>
): { side: 'debit' | 'credit'; amount: Money } | null {
  const movement = foreignSide(line);
  return (
    movement && {
      side: movement.side,
      amount: roundHalfAwayFromZero(
        fyo.pesa(String(movement.amount)),
        currencyDecimals(line.currency as string)
      ),
    }
  );
}

async function exchangeAccount(
  fyo: Fyo,
  field: 'exchangeGainAccount' | 'exchangeLossAccount'
): Promise<string> {
  const account = (await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    field
  )) as string | undefined;
  if (!account) {
    throw new ForeignCurrencyError(
      'EXCHANGE_ACCOUNT_MISSING',
      `Set ${field} in Accounting Settings to post exchange differences.`,
      {
        why:
          field === 'exchangeGainAccount' ? 'noGainAccount' : 'noLossAccount',
      }
    );
  }

  return account;
}

export interface ForeignCurrencyEntry extends Doc {
  accounts?: Doc[];
  date?: Date | string;
}

/**
 * Sets the posted amounts of the entry's foreign-currency lines and its
 * generated exchange-difference line (issue 453: and those of rates taken
 * back). Returns the net difference (gain
 * positive), or 0. Leaves an entry without foreign-currency lines unchanged.
 */
export async function applyForeignCurrency(
  entry: ForeignCurrencyEntry
): Promise<Money> {
  const fyo = entry.fyo;
  const zero = fyo.pesa(0);
  const all = (entry.accounts ?? []) as Line[];
  const invoiceOf = new Map<Line, { schemaName: string; name: string }>();
  for (const line of all) {
    if (!line.isExchangeDifference) {
      const invoice = await settledForeignInvoice(fyo, line);
      if (invoice) {
        invoiceOf.set(line, invoice);
      }
      line.currency = invoice
        ? invoice.currency
        : await foreignCurrencyOf(fyo, line.account);
    }
  }

  const lines = all.filter((l) => !l.isExchangeDifference);
  const generated = all.filter((l) => l.isExchangeDifference);
  const foreignLines = lines.filter((l) => l.currency && !l.fxAdjustment);
  if (!foreignLines.length) {
    if (generated.length) {
      entry.accounts = lines;
      entry._setChildDocsIdx();
    }

    return zero;
  }

  const date = toCalendarDate(entry.date as Date | string) ?? '';
  // Issue 453: before a line is touched, so one that was approved before such
  // rates still reads as approved, and its page can say why it can't post.
  await assertNoLaterYearRates(fyo, foreignLines, invoiceOf, date);

  // Spike 05 r3: a rate-less line's company amount survives the first run.
  // A stored draft whose amount was lost is left exactly as it is.
  if (!(await settleTransactionAmounts(entry, lines, generated))) {
    return zero;
  }

  const baseDecimals = currencyDecimals(companyCurrency(fyo));
  const round = (m: Money) => roundHalfAwayFromZero(m, baseDecimals);
  const self = entry.name
    ? { schemaName: entry.schemaName, name: entry.name }
    : undefined;
  // Each foreign line, with the balance it moves as it is before the entry.
  const moves: ForeignMove[] = [];
  const opening = new Map<string, ForeignBalance>();
  for (const line of lines) {
    if (!line.currency || line.fxAdjustment) {
      continue;
    }

    const account = line.account!;
    const movement = foreignMovement(fyo, line);
    if (!movement) {
      continue; // validate() reports it
    }

    // A rate-less line's transaction amount is kept apart from its debit or
    // credit, which hold the posted amount after the first run.
    const rate = num(line.exchangeRate);
    const stated = round((line.transactionAmount as Money) ?? zero);
    if (rate > 0 && hasAmount(line.transactionAmount)) {
      line.transactionAmount = null; // the rate decides
    }

    // Pacioli (#5): a line settling a foreign invoice takes from the
    // invoice's position.
    const invoice = invoiceOf.get(line);
    const key = invoice
      ? `invoice:${invoice.schemaName}:${invoice.name}`
      : account;
    if (!opening.has(key)) {
      opening.set(
        key,
        invoice
          ? await invoiceBalance(
              fyo,
              invoice,
              entry.name,
              takenOf(fyo, invoice, lines, invoiceOf)
            )
          : await getForeignBalance(fyo, account, date, self)
      );
    }
    moves.push({
      line,
      key,
      side: movement.side,
      amount: movement.amount,
      rate,
      stated,
    });
  }

  for (const { line, key, side } of moves) {
    const invoice = invoiceOf.get(line);
    const balance = opening.get(key)!;
    if (!invoice || balance.back || !pays(invoice, side)) continue;
    const currency = String(line.currency);
    const rates = await ratesSince(fyo, { ...invoice, currency }, date);
    const back =
      rates &&
      cameBack(rates, balance, {
        books: baseDecimals,
        foreign: currencyDecimals(currency),
      });
    if (back) opening.set(key, { ...balance, back });
  }

  let result = postMoves(moves, opening, toBooks, baseDecimals);
  // Issue 276: an entry saved with the amounts its stored rate gave before
  // keeps them.
  if (moves.some((m) => divisorOf(m.rate))) {
    const before = postMoves(moves, opening, atStoredRate, baseDecimals);
    if (keepsSavedAmounts(entry, lines, generated, result, before)) {
      result = before;
    }
  }
  for (const { line, side, posted } of result.moves) {
    line.debit = side === 'debit' ? posted : zero;
    line.credit = side === 'credit' ? posted : zero;
  }
  let difference = result.difference;

  // Issue 230: the generated exchange line takes the rounding. A line
  // written in the company currency (a bank line) may be rounded another
  // way than the core's round(foreign × rate), half away from zero; a
  // banker's rounding of 7.77 × 78.5 = 609.945 is one unit short. A gap of
  // at most one minor unit per foreign line goes onto the exchange line;
  // anything more is a wrong amount, refused as before.
  difference = roundingTaken(entry, lines, foreignLines.length, difference);

  // Issue 453: what goes back of later rates, on lines of their own.
  const parts = await ratesTakenBack(
    fyo,
    result.moves,
    opening,
    invoiceOf,
    date
  );
  const own = parts.reduce((a, p) => a.sub(p.gain), difference);
  const wanted: DocValueMap[] = [];
  const add = (gain: Money, account: string, fxAdjustment: boolean) =>
    wanted.push({
      account,
      debit: gain.isPositive() ? zero : gain.abs(),
      credit: gain.isPositive() ? gain : zero,
      isExchangeDifference: true,
      currency: null,
      fxAdjustment,
    });
  if (!own.isZero()) add(own, await resultAccount(fyo, own), false);
  for (const { gain, account } of parts) add(gain, account, true);

  let rows: Doc[] = lines;
  for (const [i, values] of wanted.entries()) {
    const existing = generated[i];
    if (existing) {
      Object.assign(existing, values);
      rows = [...rows, existing];
    } else {
      entry.accounts = rows;
      entry.push('accounts', values);
      rows = entry.accounts;
    }
  }

  entry.accounts = rows;
  entry._setChildDocsIdx();
  return difference;
}

const resultAccount = (fyo: Fyo, gain: Money) =>
  exchangeAccount(
    fyo,
    gain.isPositive() ? 'exchangeGainAccount' : 'exchangeLossAccount'
  );

/** Whether a line on this side takes from what the invoice owes. */
const pays = (invoice: { schemaName: string }, side: 'debit' | 'credit') =>
  (side === 'credit') === (invoice.schemaName === ModelNameEnum.SalesInvoice);

async function assertNoLaterYearRates(
  fyo: Fyo,
  lines: Line[],
  invoiceOf: Map<Line, { schemaName: string; name: string }>,
  date: string
) {
  for (const line of lines) {
    const invoice = invoiceOf.get(line);
    const movement = invoice ? foreignMovement(fyo, line) : null;
    if (!invoice || !movement || !pays(invoice, movement.side)) continue;
    const currency = String(line.currency);
    const rates = await ratesSince(fyo, { ...invoice, currency }, date);
    if (rates?.since.some((r) => r.isLaterYear))
      throw await laterYearRefusal(fyo, invoice, rates.since, date);
  }
}

/** The same for a posted entry: whether it could be entered on its date again. */
export async function assertPaymentsBeforeRates(entry: ForeignCurrencyEntry) {
  const invoiceOf = new Map<Line, { schemaName: string; name: string }>();
  for (const line of (entry.accounts ?? []) as Line[]) {
    if (line.isExchangeDifference || line.fxAdjustment) continue;
    const invoice = await settledForeignInvoice(entry.fyo, line);
    if (invoice) invoiceOf.set(line, invoice);
  }
  const date = toCalendarDate(entry.date as Date | string) ?? '';
  const lines = [...invoiceOf.keys()];
  await assertNoLaterYearRates(entry.fyo, lines, invoiceOf, date);
}

/**
 * What stands on the invoices that `entry`, exchange rates of a period's end,
 * restates, dated after it. Once cancelled, the rates can't be entered on that
 * day again while those stand (`REVALUATION_LATER_SETTLEMENT`). So also of an
 * invoice posted since the rates: made again, they restate it as well.
 */
export async function laterThanRates(
  entry: ForeignCurrencyEntry
): Promise<string[]> {
  const { fyo } = entry;
  // A payment can have such lines, too (issue 453): not rates of its own.
  const raw = entry.revaluationBasis as string | undefined | null;
  if (!raw) return [];
  const date = toCalendarDate(entry.date as Date | string) ?? '';
  const restated = new Map<string, { schemaName: string; name: string }>();
  const add = (schemaName: string, name: string) =>
    restated.set(`${schemaName}:${name}`, { schemaName, name });
  for (const line of (entry.accounts ?? []) as Line[])
    if (line.fxAdjustment && line.referenceType && line.referenceName)
      add(String(line.referenceType), String(line.referenceName));
  const basis = JSON.parse(raw) as RevaluationBasis;
  if (basis.invoices) {
    const base = companyCurrency(fyo);
    for (const { schemaName, name } of await openForeignInvoices(
      fyo,
      date,
      base
    )) {
      if (restated.has(`${schemaName}:${name}`)) continue;
      const at = await foreignInvoicePosition(
        fyo,
        schemaName,
        name,
        undefined,
        [],
        date
      );
      if (!at || at.foreign.isZero()) continue;
      const rate = rateFor(
        basis.rates[at.currency],
        schemaName === (ModelNameEnum.SalesInvoice as string)
          ? 'receivable'
          : 'payable'
      );
      const is = rate && toBooks(at.foreign, rate, currencyDecimals(base));
      if (!is || !is.sub(at.base).isZero()) add(schemaName, name);
    }
  }
  const later: string[] = [];
  for (const { schemaName, name } of restated.values())
    later.push(...(await laterDocumentsOf(fyo, schemaName, name, date)));
  return [...new Set(later)];
}

/** Issue 453: such a payment would put a part of the rates into a wrong year. */
async function laterYearRefusal(
  fyo: Fyo,
  { schemaName, name }: { schemaName: string; name: string },
  since: RatesOnInvoice[],
  date: string
): Promise<ForeignCurrencyError> {
  // Newest first. Those of the payment's own year can stay.
  const rates = since
    .filter((r) => r.isLaterYear)
    .map((r) => ({ name: r.name, date: r.day }))
    .reverse();
  const first = rates[rates.length - 1].date;
  const all = new Set(rates.map((r) => r.name));
  const { lockDate } = await getPeriodLock(fyo);
  const cause =
    String(lockDate ?? '') >= first
      ? ('laterYearClosed' as const)
      : (await laterDocumentsOf(fyo, schemaName, name, first)).some(
          (n) => !all.has(n)
        )
      ? ('laterYearPaid' as const)
      : ('laterYearRates' as const);
  const listed = rates.map((r) => `${r.name} (${r.date})`).join(', then ');
  const ask = 'Cancel nothing, and ask the accountant.';
  return new ForeignCurrencyError(
    'FOREIGN_PAYMENT_BEFORE_RATES',
    `${name}: exchange rates of a later financial year stand on it ` +
      `(${listed}). A payment dated ${date} would put a part of them into the ` +
      `wrong year. Nothing was posted. ` +
      {
        laterYearClosed: `That time is closed. ${ask}`,
        laterYearPaid: `It has payments or credit notes after those rates. ${ask}`,
        laterYearRates:
          `Cancel ${listed}. Then enter this payment, and make the rates ` +
          `again, the oldest first.`,
      }[cause],
    { why: cause, invoice: name, date, rates }
  );
}

/** Issue 453: of rates that came after a payment's day, but were in before it. */
async function ratesTakenBack(
  fyo: Fyo,
  moves: PostedMoves['moves'],
  opening: Map<string, ForeignBalance>,
  invoiceOf: Map<Line, { schemaName: string; name: string }>,
  date: string
): Promise<RatesPart[]> {
  const all = new Map<string, RatesPart>();
  const back = new Map<string, Money>();
  for (const { line, key, side, amount, posted } of moves) {
    const invoice = invoiceOf.get(line);
    if (!invoice) continue;
    if (!pays(invoice, side)) continue;
    const isReceivable = invoice.schemaName === ModelNameEnum.SalesInvoice;
    const currency = String(line.currency);
    const rates = await ratesSince(fyo, { ...invoice, currency }, date);
    if (!rates) continue;
    const accounts = {
      gain: await exchangeAccount(fyo, 'exchangeGainAccount'),
      loss: await exchangeAccount(fyo, 'exchangeLossAccount'),
    };
    const units = back.get(key) ?? opening.get(key)?.back?.units;
    const first = units ? min(units, amount) : null;
    if (units && first) back.set(key, units.sub(first));
    for (const part of partsOf(rates, {
      amount: first ? amount.sub(first) : amount,
      posted: first
        ? posted.sub(
            toBooks(first, rates.before, currencyDecimals(companyCurrency(fyo)))
          )
        : posted,
      isReceivable,
      decimals: currencyDecimals(companyCurrency(fyo)),
      accountOf: (isGain) => (isGain ? accounts.gain : accounts.loss),
    }) ?? []) {
      const has = all.get(part.account);
      all.set(
        part.account,
        has ? { ...part, gain: has.gain.add(part.gain) } : part
      );
    }
  }
  return [...all.values()].filter((p) => !p.gain.isZero());
}

/** What an entry's lines take of an invoice, in its currency. */
function takenOf(
  fyo: Fyo,
  { schemaName, name }: { schemaName: string; name: string },
  lines: Line[],
  invoiceOf: Map<Line, { schemaName: string; name: string }>
): Money {
  const pays = schemaName === ModelNameEnum.SalesInvoice ? 'credit' : 'debit';
  return lines.reduce((sum, line) => {
    const of = invoiceOf.get(line);
    const move =
      of?.schemaName === schemaName && of.name === name && !line.fxAdjustment
        ? foreignMovement(fyo, line)
        : null;
    if (!move) return sum;
    return move.side === pays ? sum.add(move.amount) : sum.sub(move.amount);
  }, fyo.pesa(0));
}

interface ForeignMove {
  line: Line;
  /** The invoice or account whose balance the line moves. */
  key: string;
  side: 'debit' | 'credit';
  amount: Money;
  rate: number;
  /** A rate-less line's company amount. */
  stated: Money;
}

const min = (a: Money, b: Money) => (a.lt(b) ? a : b);

interface PostedMoves {
  moves: (ForeignMove & { posted: Money })[];
  /** Gain positive. */
  difference: Money;
}

/**
 * The foreign lines' posted amounts and their exchange difference, with an
 * amount at a rate worked out by `way`. Nothing is written.
 */
function postMoves(
  moves: ForeignMove[],
  opening: Map<string, ForeignBalance>,
  way: typeof toBooks,
  decimals: number
): PostedMoves {
  const running = new Map(opening);
  const out: PostedMoves['moves'] = [];
  // Gain positive: credit lines posted below, debit lines posted above, their
  // transaction-rate amounts.
  let difference: Money | null = null;
  for (const move of moves) {
    const { line, key, side, amount, rate } = move;
    const zero = amount.mul(0);
    difference ??= zero;
    const atRate = rate > 0 ? way(amount, rate, decimals) : move.stated;
    const balance = running.get(key)!;
    const signed = side === 'debit' ? amount : amount.neg();
    let posted = atRate;
    if (
      sign(balance.foreign) !== 0 &&
      sign(signed) === -sign(balance.foreign)
    ) {
      // Takes from the balance: the part up to the balance at the book rate.
      const available = balance.foreign.abs();
      const taken = amount.lte(available) ? amount : available;
      const first = balance.back && min(balance.back.units, taken);
      const atBook = taken.eq(available)
        ? balance.base.abs()
        : first && balance.back
        ? toBooks(first, balance.back.rate, decimals).add(
            toBooks(taken.sub(first), balance.back.ratesAt, decimals)
          )
        : roundHalfAwayFromZero(
            balance.base.abs().mul(taken).div(available),
            decimals
          );
      const rest = amount.sub(taken);
      if (!rest.isZero() && !(rate > 0)) {
        const currency = line.currency!;
        const shown = (m: Money) =>
          `${m.round(currencyDecimals(currency))} ${currency}`;
        throw new ForeignCurrencyError(
          'EXCHANGE_RATE_REQUIRED',
          `${line.account!}: the line is for ${shown(amount)}, more than ` +
            `the account's balance of ${shown(available)} in the posted ` +
            `entries. If an earlier entry is missing or still a draft, post ` +
            `it first. Otherwise give exchangeRate, the rate of the whole line.`,
          {
            why: 'moreThanBalance',
            account: line.account!,
            currency,
            amount: String(amount.round(currencyDecimals(currency))),
            available: String(available.round(currencyDecimals(currency))),
          }
        );
      }

      posted = atBook.add(rest.isZero() ? zero : way(rest, rate, decimals));
      const delta = atRate.sub(posted);
      difference =
        side === 'credit' ? difference.add(delta) : difference.sub(delta);
    }

    out.push({ ...move, posted });
    running.set(key, {
      foreign: balance.foreign.add(signed),
      base: balance.base.add(side === 'debit' ? posted : posted.neg()),
      ...(balance.back
        ? {
            back: {
              ...balance.back,
              units: balance.back.units.sub(min(balance.back.units, amount)),
            },
          }
        : {}),
    });
  }

  return { moves: out, difference: difference ?? moves[0]?.amount.mul(0) };
}

/**
 * Issue 276: whether an entry was saved with the amounts the stored rate
 * gave before (`before`), not those at the printed rate (`now`): its rows
 * hold them, or its company-currency rows balance with them only. A new entry
 * whose company-currency row was given at the old figure takes that way too:
 * the row as given wins, by a few cents, and the entry balances.
 */
function keepsSavedAmounts(
  entry: ForeignCurrencyEntry,
  lines: Line[],
  generated: Line[],
  now: PostedMoves,
  before: PostedMoves
): boolean {
  const net = (l: Line, zero: Money) =>
    ((l.debit as Money) ?? zero).sub((l.credit as Money) ?? zero);
  const zero = now.difference.mul(0);
  const total = (rows: Line[]) =>
    rows.reduce((a, l) => a.add(net(l, zero)), zero);
  const signed = (m: PostedMoves['moves'][number]) =>
    m.side === 'debit' ? m.posted : m.posted.neg();
  const holds = (p: PostedMoves) =>
    p.moves.every((m) => net(m.line, zero).eq(signed(m))) &&
    // Its exchange line may hold the rounding too (issue 230).
    total(generated)
      .neg()
      .eq(roundingTaken(entry, lines, p.moves.length, p.difference));
  if (holds(now)) {
    return false;
  }
  if (holds(before)) {
    return true;
  }

  const own = new Set(now.moves.map((m) => m.line));
  const others = total(lines.filter((l) => !own.has(l)));
  const balanced = (p: PostedMoves) =>
    p.moves.reduce((a, m) => a.add(signed(m)), others).eq(p.difference);
  return !balanced(now) && balanced(before);
}

/**
 * Issue 230: the exchange difference that balances the entry, when its other
 * lines are off from `difference` by at most one minor unit of the company
 * currency per foreign line; else `difference` as it is.
 */
function roundingTaken(
  entry: ForeignCurrencyEntry,
  lines: Line[],
  foreignLines: number,
  difference: Money
): Money {
  const fyo = entry.fyo;
  const zero = fyo.pesa(0);
  const money = (v: unknown) => (isPesa(v) ? v : zero);
  // Gain positive, as `difference`: what the exchange line must credit.
  const needed = lines.reduce(
    (a, l) => a.add(money(l.debit)).sub(money(l.credit)),
    zero
  );
  if (needed.eq(difference)) {
    return difference;
  }

  const unit = fyo.pesa(1).div(10 ** currencyDecimals(companyCurrency(fyo)));
  return needed.sub(difference).abs().lte(unit.mul(foreignLines))
    ? needed
    : difference;
}

/** Throws unless every line on a foreign-currency account is well formed. */
export async function validateForeignCurrency(entry: ForeignCurrencyEntry) {
  const fyo = entry.fyo;
  for (const line of (entry.accounts ?? []) as Line[]) {
    if (line.isExchangeDifference) {
      continue;
    }

    // Pacioli (#5): a line settling a foreign invoice is in its currency.
    const invoice = await settledForeignInvoice(fyo, line);
    const currency =
      invoice?.currency ?? (await foreignCurrencyOf(fyo, line.account));
    const hasForeign =
      num(line.foreignDebit) !== 0 || num(line.foreignCredit) !== 0;
    const label = `${entry.name ?? 'Journal entry'} row ${
      typeof line.idx === 'number' ? line.idx + 1 : '?'
    } (${String(line.account)})`;
    if (!currency) {
      if (hasForeign || num(line.exchangeRate) !== 0) {
        throw new ForeignCurrencyError(
          'FOREIGN_AMOUNT_ON_COMPANY_ACCOUNT',
          `${label}: the account has no foreign currency, so the line takes no foreign amount or rate.`
        );
      }

      continue;
    }

    if (line.fxAdjustment) {
      if (hasForeign) {
        throw new ForeignCurrencyError(
          'FOREIGN_AMOUNT_ON_ADJUSTMENT',
          `${label}: a company-currency adjustment has no foreign amount.`
        );
      }

      continue;
    }

    if (
      num(line.foreignDebit) < 0 ||
      num(line.foreignCredit) < 0 ||
      !foreignSide(line)
    ) {
      throw new ForeignCurrencyError(
        'FOREIGN_AMOUNT_REQUIRED',
        `${label}: a ${currency} account needs a positive foreignDebit or foreignCredit (one of them), or fxAdjustment for a ${companyCurrency(
          fyo
        )}-only line.`
      );
    }

    if (invoice && !(num(line.exchangeRate) > 0)) {
      throw new ForeignCurrencyError(
        'EXCHANGE_RATE_REQUIRED',
        `${label}: settling ${invoice.name} (${currency}) needs exchangeRate, the payment's rate.`
      );
    }

    const given = ((line.debit as Money) ?? fyo.pesa(0)).add(
      (line.credit as Money) ?? fyo.pesa(0)
    );
    if (!(num(line.exchangeRate) > 0) && given.isZero()) {
      throw new ForeignCurrencyError(
        'EXCHANGE_RATE_REQUIRED',
        `${label}: give exchangeRate, or the ${companyCurrency(
          fyo
        )} amount with the foreign amount.`
      );
    }
  }
}

/**
 * Pacioli (Spike 04 r2, lead decision 5): a line with a foreign amount dated
 * before the account's latest live ledger row is refused
 * (`FOREIGN_LINE_BACKDATED`): the book rate of the later rows would no
 * longer hold. Same-day lines are allowed. VND-only `fxAdjustment` lines
 * (the year-end revaluation, often posted after the new year's first
 * entries) are not checked. Imports go in date order per account.
 */
export async function assertForeignLinesInDateOrder(
  entry: ForeignCurrencyEntry
) {
  const later = await laterForeignEntries(entry);
  if (later.length) throw await laterEntriesRefusal(entry, later);
}

export interface LaterForeign {
  account: string;
  currency: string;
  /** The entry's own day, and that of the account's latest row. */
  date: string;
  latest: string;
  /** The entries of a later day on it. */
  entries: string[];
}

/**
 * The foreign-currency accounts an entry has a foreign amount on, that hold
 * live rows of a later day: it can't be posted on its date. Issue 345: also
 * asked before a cancel, as the entry then can't be entered again. `without`:
 * a journal entry about to be cancelled, whose rows don't count.
 */
export async function laterForeignEntries(
  entry: ForeignCurrencyEntry,
  without?: string
): Promise<LaterForeign[]> {
  const fyo = entry.fyo;
  const date = toCalendarDate(entry.date as Date | string) ?? '';
  const checked = new Set<string>();
  const later: LaterForeign[] = [];
  for (const line of (entry.accounts ?? []) as Line[]) {
    if (line.isExchangeDifference || line.fxAdjustment || !line.account) {
      continue;
    }

    const account = line.account;
    if (checked.has(account) || !(await foreignCurrencyOf(fyo, account))) {
      continue;
    }

    checked.add(account);
    // Issue 378: the account's rows, read once in a request.
    const rows = inRequest(fyo)
      ? (await accountRowsOf(fyo, account)).map((r) => r.raw)
      : ((await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: ['date', 'referenceType', 'referenceName'],
          filters: { account, reverted: false },
        })) as Record<string, unknown>[]);
    const after = rows.filter(
      (r) =>
        String(r.date).slice(0, 10) > date &&
        !(
          r.referenceType === entry.schemaName &&
          (r.referenceName === entry.name || r.referenceName === without)
        )
    );
    if (after.length) {
      const currency = String(line.currency ?? 'foreign');
      const days = after.map((r) => String(r.date).slice(0, 10)).sort();
      const entries = [...new Set(after.map((r) => String(r.referenceName)))];
      later.push({ account, currency, date, latest: days.pop()!, entries });
    }
  }

  return later;
}

/** Refuses a posting by another document to a foreign-currency account. */
export async function assertNoForeignAccounts(
  fyo: Fyo,
  schemaName: string,
  name: string,
  accounts: string[]
) {
  if (schemaName === ModelNameEnum.JournalEntry) {
    return;
  }

  for (const account of new Set(accounts)) {
    const currency = await foreignCurrencyOf(fyo, account);
    if (currency) {
      throw new ForeignCurrencyError(
        'FOREIGN_ACCOUNT_NEEDS_JOURNAL',
        `${schemaName} ${name} posts to ${account}, a ${currency} account. ` +
          `Only journal entries, which record the ${currency} amount, can ` +
          `post to it. Nothing was posted.`
      );
    }
  }
}

/**
 * A closing rate (company currency per unit): one for both sides, or one
 * for receivables (assets: a receivable, a foreign bank or cash account)
 * and one for payables (liabilities), for accounting rules that use two.
 * In Vietnam TT133 (Art. 52) and TT99 (account 413) use one for both: the
 * average of the bank's transfer buying and selling rates at the closing
 * date. The caller always gives the rates.
 */
export type RevaluationRate =
  | string
  | number
  | { receivable: string | number; payable: string | number };

export interface RevaluationInput {
  /** Calendar date of the revaluation, `YYYY-MM-DD`. */
  date: string;
  /** Closing rate per currency, e.g. `{ USD: '25400' }` or `{ USD: { receivable: '25400', payable: '25550' } }`. */
  rates: Record<string, RevaluationRate>;
  /** Limit to these accounts (names or codes); default all foreign accounts. */
  accounts?: string[];
  /**
   * Also revalue open foreign-currency invoices (#5): what each still owes
   * at `date`, at the receivable (sales) or payable (purchase) rate.
   */
  invoices?: boolean;
  /** Issue 439: and no account: each stays at its own bank's rate. */
  invoicesOnly?: boolean;
}

/** The rate for one side; undefined when not given. */
function rateFor(
  rate: RevaluationRate | undefined,
  side: 'receivable' | 'payable'
): string | number | undefined {
  if (rate === undefined || rate === null) {
    return undefined;
  }
  return typeof rate === 'object' ? rate[side] : rate;
}

export interface RevaluationLine {
  /** Pacioli (#5): the invoice revalued, for an invoice line. */
  invoice?: { schemaName: string; name: string; party: string };
  /** Which rate was used: the receivable (asset) or payable side. */
  side?: 'receivable' | 'payable';
  account: string;
  currency: string;
  foreignBalance: string;
  bookBalance: string;
  rate: string;
  revalued: string;
  difference: string;
}

/** Issue 432: an open foreign invoice with payments that Frappe Books recorded. */
interface OldPaidInvoice {
  schemaName: string;
  name: string;
  party: string;
  currency: string;
  /** Those payments, by name; none for `atOne`. */
  payments: string[];
  /** Left out for its rate of 1 (invoicesAtRateOne), whatever paid it. */
  atOne?: true;
  /** For `atOne`: what rates posted before booked on it, a gain positive. */
  booked?: { dates: string[]; gain: string };
  /** About what is still owed at the date, in its currency; 0 when paid. */
  owed: string;
}

/**
 * One that year-end rates leave out, as such a payment is dated after their
 * day: it can't be cancelled and posted again, so its rates would stay in the
 * books of an invoice that is paid. `payments`: those dated after it.
 */
export interface LeftOutInvoice extends OldPaidInvoice {
  /** The book value left at the date, positive while owed. */
  bookValue: string;
}

/**
 * One that no rates have counted by what is really open: before v0.4.78 they
 * took all of it for open, and v0.4.78 to v0.4.81 left it out. A person reads
 * it before the yes, apart from the invoices that always had a line.
 */
export interface FirstInRates extends OldPaidInvoice {
  /** `payments` were cancelled: all that Pacioli's entries leave is open. */
  cancelled?: true;
  /** With rates: what its line books, a gain positive. */
  gain?: string;
  /** With earlier rates: what is right in all, while nothing else paid it. */
  right?: string;
  /** What rates posted before have booked for it, and when it was paid. */
  earlier?: {
    dates: string[];
    gain: string;
    /** All of it, in its currency: what they took for open. */
    counted: string;
    /** The payments were made before them, after them, or neither for all. */
    paid: 'before' | 'after' | 'mixed';
  };
}

export interface RevaluationResult {
  /** Issue 432: not in the draft; absent with none. */
  leftOut?: LeftOutInvoice[];
  /** Issue 432: in the draft for the first time; absent with none. */
  first?: FirstInRates[];
  /** The draft journal entry, or null when nothing changes. */
  journalEntry: string | null;
  lines: RevaluationLine[];
  /** Net gain (positive) or loss, company currency. */
  net: string;
}

/**
 * Builds (does not submit) the year-end revaluation of foreign-currency
 * balances: for each account, `round(foreign × rate) − balance` against the
 * revaluation account (4131), then the net of those moved from 4131 to the
 * exchange gain (515) or loss (635) account. The draft goes through approval
 * like any journal entry.
 *
 * Spike 04 r2 item 10: the draft records what it was built from
 * (`revaluationBasis`); at submit it is rebuilt from that and refused
 * (`REVALUATION_STALE`) if its lines no longer match, e.g. after another
 * revaluation or a receipt on the account (assertRevaluationCurrent).
 */
export async function revalueForeignCurrencyAccounts(
  fyo: Fyo,
  input: RevaluationInput
): Promise<RevaluationResult> {
  const { date, lines, rows, net, leftOut, first, oldPayments } =
    await buildRevaluation(fyo, input);
  const base = companyCurrency(fyo);
  const beside = {
    ...(leftOut.length ? { leftOut } : {}),
    ...(first.length ? { first } : {}),
  };
  if (!rows.length) {
    return {
      journalEntry: null,
      ...beside,
      lines,
      net: net.round(currencyDecimals(base)),
    };
  }

  const basis: RevaluationBasis = {
    ...revaluationBasisOf(date, input),
    ...(oldPayments ? { oldPayments: true } : {}),
  };
  // Issue 276: a rate for đồng is written as the bank prints it.
  const rateWords = (c: string, r: string, number = (v: string) => v) => {
    const printed = c === 'VND' && base !== 'VND' ? printedRate(r) : null;
    return printed
      ? `1 ${base} = ${number(printed)} ${c}`
      : `${c} ${number(r)}`;
  };
  const entry = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Exchange Rate Revaluation',
    date: parseCalendarDate(date),
    // Task en1: with its English copy.
    ...remarkPair(fyo, (language) =>
      language === 'en'
        ? `Revaluation of foreign-currency balances${
            basis.invoices ? ' and open invoices' : ''
          } at ${date}: ${Object.entries(basis.rates)
            .map(([c, r]) =>
              typeof r === 'object'
                ? `${c} receivable ${r.receivable}, payable ${r.payable}`
                : rateWords(c, r)
            )
            .join('; ')}`
        : // Task lr1: vi or pl, the rates and date in its format.
          `${REMARK_WORDS.revaluation[language].head(
            !!basis.invoices,
            remarkDate(language, date)
          )}${Object.entries(basis.rates)
            .map(([c, r]) =>
              typeof r === 'object'
                ? REMARK_WORDS.revaluation[language].sides(
                    c,
                    remarkNumber(language, String(r.receivable)),
                    remarkNumber(language, String(r.payable))
                  )
                : rateWords(c, r, (v) => remarkNumber(language, v))
            )
            .join('; ')}`
    ),
    revaluationBasis: JSON.stringify(basis),
    accounts: rows,
  } as DocValueMap);
  await entry.sync();
  return {
    journalEntry: entry.name!,
    ...beside,
    lines,
    net: net.round(currencyDecimals(base)),
  };
}

/** What a revaluation draft was built from, as stored on it. */
export interface RevaluationBasis {
  date: string;
  rates: Record<string, string | { receivable: string; payable: string }>;
  accounts?: string[];
  invoices?: boolean;
  /** Issue 439: no accounts. Rates from before it don't have this. */
  invoicesOnly?: boolean;
  /**
   * Issue 432: its invoices have payments that Frappe Books recorded, and it
   * counts them. Rates from before v0.4.82 don't have this.
   */
  oldPayments?: true;
}

function revaluationBasisOf(
  date: string,
  input: RevaluationInput
): RevaluationBasis {
  const rates = Object.fromEntries(
    Object.entries(input.rates)
      .map(
        ([c, r]) =>
          [
            c,
            typeof r === 'object'
              ? { receivable: String(r.receivable), payable: String(r.payable) }
              : String(r),
          ] as [string, string | { receivable: string; payable: string }]
      )
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  );
  return {
    date,
    rates,
    ...(input.accounts?.length
      ? { accounts: input.accounts.map((a) => a.trim()) }
      : {}),
    ...(input.invoices || input.invoicesOnly ? { invoices: true } : {}),
    ...(input.invoicesOnly ? { invoicesOnly: true } : {}),
  };
}

/** A journal line as compared: account, signed amount, fxAdjustment. */
function lineKey(
  fyo: Fyo,
  row: Record<string, unknown>,
  decimals: number
): string | null {
  const money = (v: unknown) => (isPesa(v) ? v : pesa(fyo, v));
  const amount = money(row.debit).sub(money(row.credit));
  if (amount.isZero()) {
    return null;
  }

  return `${String(row.account)} ${amount.round(decimals)}${
    row.fxAdjustment ? ' fx' : ''
  }${row.referenceName ? ` ${String(row.referenceName)}` : ''}`;
}

/**
 * Spike 04 r2 item 10: a revaluation draft (one with `revaluationBasis`) is
 * rebuilt from its basis at submit. If its date or lines differ from the
 * rebuilt ones, it is refused with `REVALUATION_STALE` and stays a draft;
 * nothing is adjusted. Draft the revaluation again.
 */
export async function assertRevaluationCurrent(entry: Doc): Promise<void> {
  const raw = entry.revaluationBasis as string | undefined | null;
  if (!raw) {
    return;
  }

  const fyo = entry.fyo;
  const label = entry.name ?? 'Revaluation entry';
  let basis: RevaluationBasis;
  try {
    basis = JSON.parse(raw) as RevaluationBasis;
  } catch {
    throw new ForeignCurrencyError(
      'REVALUATION_STALE',
      `${label}: its revaluation basis cannot be read. Draft it again.`
    );
  }

  const stale = (why: string) =>
    new ForeignCurrencyError(
      'REVALUATION_STALE',
      `${label}: the revaluation at ${basis.date} no longer matches the ` +
        `books (${why}). It was not posted and stays a draft. Draft the ` +
        `revaluation again for ${basis.date} with the same rates; that ` +
        `makes a new entry, which needs its own approval.`
    );

  if (toCalendarDate(entry.date as Date) !== basis.date) {
    throw stale(`its date is ${String(toCalendarDate(entry.date as Date))}`);
  }

  let rebuilt: Awaited<ReturnType<typeof buildRevaluation>>;
  try {
    rebuilt = await buildRevaluation(fyo, basis);
  } catch (error) {
    throw stale(String((error as Error).message));
  }

  const decimals = currencyDecimals(companyCurrency(fyo));
  const keys = (rows: Record<string, unknown>[]) =>
    rows
      .map((r) => lineKey(fyo, r, decimals))
      .filter((k): k is string => k !== null)
      .sort();
  const draft = keys(
    (entry.accounts ?? []) as Doc[] as unknown as Record<string, unknown>[]
  );
  const now = keys(rebuilt.rows as Record<string, unknown>[]);
  if (draft.join('\n') !== now.join('\n')) {
    // Issue 276: one drafted with the amounts the stored rate gave before
    // keeps them, when the books still give the same.
    const before = await buildRevaluation(fyo, basis, atStoredRate);
    if (
      draft.join('\n') ===
      keys(before.rows as Record<string, unknown>[]).join('\n')
    ) {
      return;
    }
    const fmt = (k: string[]) => (k.length ? k.join('; ') : 'no lines');
    throw stale(`draft: ${fmt(draft)}; now: ${fmt(now)}`);
  }
}

/**
 * Spike 04 r3 item 5: `revaluationBasis` is fixed when the entry is first
 * written. Any later change to it, clearing included, is refused
 * (`REVALUATION_BASIS_LOCKED`), so a stale revaluation cannot shed its check.
 * Re-drafting makes a new entry.
 */
export async function assertRevaluationBasisUnchanged(
  entry: Doc
): Promise<void> {
  if (!entry.name) {
    return;
  }

  const [stored] = (await entry.fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['revaluationBasis'],
    filters: { name: entry.name },
  })) as { revaluationBasis?: string | null }[];
  if (!stored) {
    return;
  }

  const before = stored.revaluationBasis || '';
  const now = (entry.revaluationBasis as string | null | undefined) || '';
  if (before !== now) {
    throw new ForeignCurrencyError(
      'REVALUATION_BASIS_LOCKED',
      `${entry.name}: revaluationBasis cannot change once the entry is ` +
        `written (${before ? 'it is set' : 'it was not set'}). Draft the ` +
        `revaluation again for a new entry.`
    );
  }
}

/** The revaluation's lines and journal rows, computed; nothing is written. */
/**
 * Pacioli (#5): posted sales and purchase invoices in a currency other than
 * `base`, dated on or before `date`, not returns; by type, then name.
 */
async function openForeignInvoices(
  fyo: Fyo,
  date: string,
  base: string
): Promise<
  {
    schemaName: string;
    name: string;
    party: string;
    account: string;
    atOne: boolean;
  }[]
> {
  const out: Awaited<ReturnType<typeof openForeignInvoices>> = [];
  for (const schemaName of [
    ModelNameEnum.PurchaseInvoice,
    ModelNameEnum.SalesInvoice,
  ]) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: [
        ...['name', 'party', 'account', 'currency', 'date', 'returnAgainst'],
        'exchangeRate',
      ],
      filters: { submitted: true, cancelled: false },
    })) as Record<string, unknown>[];
    for (const r of rows) {
      if (
        !r.currency ||
        r.currency === base ||
        r.returnAgainst ||
        // Issue 183: as stored, midnight UTC; read in local time it is the
        // day before, west of UTC.
        (storedCalendarDate(r.date as string) ?? '') > date
      ) {
        continue;
      }
      out.push({
        schemaName,
        name: String(r.name),
        party: String(r.party),
        account: String(r.account),
        atOne: Number(r.exchangeRate) === 1,
      });
    }
  }
  return out.sort((a, b) =>
    a.schemaName === b.schemaName
      ? a.name < b.name
        ? -1
        : a.name > b.name
        ? 1
        : 0
      : a.schemaName < b.schemaName
      ? -1
      : 1
  );
}

/** When a document's ledger rows were first written (posting time). */
async function postedAt(fyo: Fyo, name: string): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['created'],
    filters: { referenceName: name },
  })) as { created?: unknown }[];
  const times = rows
    .map((r) => (r.created ? new Date(String(r.created)).toISOString() : ''))
    .filter(Boolean)
    .sort();
  return times[0] ?? null;
}

/** The posted revaluations dated `date`, with what each was built from. */
async function revaluationsDated(
  fyo: Fyo,
  date: string
): Promise<{ name: string; basis: RevaluationBasis }[]> {
  return (await postedRevaluations(fyo)).filter(({ day }) => day === date);
}

/** The posted revaluations, with their day and what each was built from. */
async function postedRevaluations(
  fyo: Fyo
): Promise<{ name: string; day: string; basis: RevaluationBasis }[]> {
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'revaluationBasis'],
    filters: { submitted: true, cancelled: false },
  })) as { name: string; date: unknown; revaluationBasis?: string }[];
  const out: Awaited<ReturnType<typeof postedRevaluations>> = [];
  for (const e of entries) {
    if (!e.revaluationBasis) {
      continue;
    }
    try {
      out.push({
        name: e.name,
        day: storedCalendarDate(e.date as string) ?? '',
        basis: JSON.parse(e.revaluationBasis) as RevaluationBasis,
      });
    } catch {
      // Not a basis: it covers nothing that can be read.
    }
  }
  return out;
}

export interface UnrevaluedAccount {
  account: string;
  currency: string;
  /** Debit positive, in the account's currency. */
  foreignBalance: string;
  /** Debit positive, in the company's currency. */
  bookBalance: string;
  /** A liability (a loan, a payable): its credit balance is what is owed. */
  liability: boolean;
  /** The last revaluation that day to cover it, when it changed since. */
  changedSince: string | null;
  /** Issue 439: its currency's rates in that one, to make them again. */
  again?: RevaluationBasis['rates'];
}

/**
 * Pacioli (issue 186): for the year-end checklist, the foreign-currency
 * accounts with a balance at `date` that aren't at a revaluation's rate: no
 * revaluation dated `date` covers the account, or one did and its book value
 * is no longer its foreign balance at the last one's rate (`changedSince`). Pacioli
 * never knows the closing rate, and a revaluation that changes nothing
 * leaves no entry, so an account no revaluation covered is listed whatever
 * its rate: "none found", never "missing". A reminder, not a block.
 */
export async function foreignAccountsNotRevalued(
  fyo: Fyo,
  date: string
): Promise<UnrevaluedAccount[]> {
  const base = companyCurrency(fyo);
  const accounts = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name', 'accountNumber', 'currency', 'isGroup', 'rootType'],
    })) as {
      name: string;
      accountNumber?: string;
      currency?: string;
      isGroup?: number;
      rootType?: string;
    }[]
  ).filter((a) => !a.isGroup && a.currency && a.currency !== base);
  if (!accounts.length) {
    return [];
  }
  const key = (a: { name: string; accountNumber?: string }) =>
    a.accountNumber || a.name;
  accounts.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));

  // In the order they posted: the last that covers an account set its rate.
  const revaluations = await asPosted(fyo, await revaluationsDated(fyo, date));
  const round = (m: Money) => roundHalfAwayFromZero(m, currencyDecimals(base));
  const out: UnrevaluedAccount[] = [];
  for (const account of accounts) {
    const currency = account.currency!;
    const balance = await getForeignBalance(fyo, account.name, date);
    if (balance.foreign.isZero() && balance.base.isZero()) {
      continue;
    }
    const side = account.rootType === 'Asset' ? 'receivable' : 'payable';
    const covering = revaluations.filter(
      ({ basis }) =>
        rateFor(basis.rates?.[currency], side) !== undefined &&
        !basis.invoicesOnly &&
        (!basis.accounts?.length ||
          basis.accounts.includes(account.name) ||
          basis.accounts.includes(account.accountNumber ?? ''))
    );
    const last = covering[covering.length - 1];
    const atItsRate =
      !!last &&
      // At the printed rate, or as a revaluation before issue 276 left it.
      [toBooks, atStoredRate].some((way) =>
        way(
          balance.foreign,
          rateFor(last.basis.rates[currency], side)!,
          currencyDecimals(base)
        ).eq(balance.base)
      );
    if (atItsRate) {
      continue;
    }
    // Issue 439: an amount in the books only, when rates made it: those of
    // this day before an entry was cancelled, or some that were cancelled.
    if (
      balance.foreign.isZero() &&
      ((last &&
        balance.base
          .abs()
          .lte(
            roundingAt(fyo, currency, rateFor(last.basis.rates[currency], side))
          )) ||
        (!last && !(await ofCancelledRates(fyo, { account: account.name }))))
    ) {
      continue;
    }
    out.push({
      account: account.name,
      currency,
      foreignBalance: balance.foreign
        .round(currencyDecimals(currency))
        .toString(),
      bookBalance: balance.base.round(currencyDecimals(base)).toString(),
      liability: account.rootType === 'Liability',
      changedSince: last?.name ?? null,
      ...(last ? { again: { [currency]: last.basis.rates[currency] } } : {}),
    });
  }
  return out;
}

export interface UnrevaluedInvoice {
  schemaName: string;
  name: string;
  party: string;
  currency: string;
  /** Still owed at the date, in its currency. */
  owed: string;
  /** Issue 432: rates leave it out; what to tell the accountant. */
  leftOut?: LeftOutInvoice;
  /** Issue 432: rates would have it for the first time. */
  first?: FirstInRates;
  /** Issue 439: rates of that day covered it, and it changed after them. */
  changed?: ChangedAfterRates;
  /**
   * Issue 439: nothing is owed on it, but this is still on its account in the
   * company's currency (debit positive): of rates cancelled after it was paid.
   */
  stillInBooks?: string;
}

/** Issue 439: what the same rates, made again, would book on an invoice. */
export interface ChangedAfterRates {
  /** The last revaluation of that day to cover it, and its rate. */
  since: string;
  rate: string;
  /** A gain, or below 0 a loss, in the company's currency. */
  gain: string;
  /** Dated after that day: these stand in the way of rates made again. */
  later: string[];
}

/**
 * Pacioli (#5, lead core2-task r4): for the year-end checklist, the open
 * foreign-currency invoices at `date` that a revaluation of invoices dated
 * `date` has not covered yet: no revaluation line dated `date` names it,
 * and it posted after the last such revaluation (or there is none). An
 * invoice a revaluation considered with no difference has no line but
 * posted before it, so it is not listed. Issue 439: but one that is no longer
 * at those rates is, with `changed`: a payment or a credit note was cancelled
 * after them, or other rates of that day were. A reminder, not a block.
 */
export async function foreignInvoicesNotRevalued(
  fyo: Fyo,
  date: string
): Promise<UnrevaluedInvoice[]> {
  const base = companyCurrency(fyo);
  const revaluations = (await revaluationsDated(fyo, date)).filter((r) =>
    Boolean(r.basis?.invoices)
  );
  const named = new Set(
    revaluations.length
      ? (
          (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
            fields: ['referenceName'],
            filters: {
              parent: ['in', revaluations.map((r) => r.name)],
              fxAdjustment: true,
            } as never,
          })) as { referenceName?: string }[]
        )
          .map((l) => l.referenceName)
          .filter((n): n is string => Boolean(n))
      : []
  );
  // The last that covers an invoice set its rate.
  const inOrder = await asPosted(fyo, revaluations);
  const lastRevaluation = inOrder[inOrder.length - 1]?.at || null;

  // One that the last rates counted, as theirs was about 1 too, is as others.
  const last = lastRates(inOrder);
  const old = await notAsOthers(fyo, {
    date,
    rates: Object.keys(last).length ? last : undefined,
  });
  const out: UnrevaluedInvoice[] = [];
  const add = (
    { schemaName, name, party, currency, owed }: OldPaidInvoice,
    beside: Partial<UnrevaluedInvoice>
  ) => out.push({ schemaName, name, party, currency, owed, ...beside });
  for (const { leftOut, first, counted, position } of old.values()) {
    if (leftOut) add(leftOut, { leftOut });
    else if (first) add(first, { first });
    // Rates of this day that count these payments are enough, also without a
    // line for it, as there was nothing to change.
    else if (
      counted &&
      position &&
      !counted.includes(date) &&
      !position.foreign.isZero()
    )
      add(oldPaid(position.invoice, position), {});
    else if (
      counted?.includes(date) &&
      position &&
      !position.foreign.isZero()
    ) {
      const changed = await changedAfterRates(
        fyo,
        position.invoice,
        position,
        date,
        inOrder
      );
      if (changed) add(oldPaid(position.invoice, position), { changed });
    }
  }
  for (const invoice of await openForeignInvoices(fyo, date, base)) {
    if (old.has(`${invoice.schemaName}:${invoice.name}`)) {
      continue;
    }
    const position = await foreignInvoicePosition(
      fyo,
      invoice.schemaName,
      invoice.name,
      undefined,
      [],
      date
    );
    if (!position) continue;
    if (position.foreign.isZero()) {
      const book = position.base;
      const ownRate = await fyo.getValue(
        invoice.schemaName,
        invoice.name,
        'exchangeRate'
      );
      if (book.abs().lte(roundingAt(fyo, position.currency, ownRate))) continue;
      if (
        !(await ofCancelledRates(fyo, {
          referenceType: invoice.schemaName,
          referenceName: invoice.name,
        }))
      )
        continue;
      const changed = await changedAfterRates(
        fyo,
        invoice,
        position,
        date,
        inOrder
      );
      out.push({
        ...oldPaid(invoice, position),
        ...(changed ? { changed } : {}),
        stillInBooks: (sideOf(invoice) === 'receivable'
          ? book
          : book.neg()
        ).round(currencyDecimals(base)),
      });
      continue;
    }
    const at = await postedAt(fyo, invoice.name);
    const covered =
      named.has(invoice.name) ||
      (!!lastRevaluation && !!at && at <= lastRevaluation);
    const changed = covered
      ? await changedAfterRates(fyo, invoice, position, date, inOrder)
      : undefined;
    // Rates of that day, but none for its currency: nothing of it was open.
    if (covered && !changed && hasRateFor(invoice, position, inOrder)) {
      continue;
    }
    out.push({
      schemaName: invoice.schemaName,
      name: invoice.name,
      party: invoice.party,
      currency: position.currency,
      owed: position.foreign
        .round(currencyDecimals(position.currency))
        .toString(),
      ...(changed ? { changed } : {}),
    });
  }
  return out;
}

type RatesPosted = { name: string; basis: RevaluationBasis };

const sideOf = ({ schemaName }: { schemaName: string }) =>
  schemaName === ModelNameEnum.SalesInvoice ? 'receivable' : 'payable';

/** Posted revaluations in the order they posted. */
async function asPosted<T extends { name: string }>(
  fyo: Fyo,
  revaluations: T[]
): Promise<(T & { at: string })[]> {
  const timed = await Promise.all(
    revaluations.map(async (r) => ({
      ...r,
      at: (await postedAt(fyo, r.name)) ?? '',
    }))
  );
  return timed.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/** Each currency's last rates of these: one can be corrected alone. */
const lastRates = (rates: RatesPosted[]): RevaluationBasis['rates'] =>
  Object.assign({}, ...rates.map(({ basis }) => basis.rates ?? {})) as Record<
    string,
    RevaluationBasis['rates'][string]
  >;

/** Issue 439: the last rates of `date` for invoices, to make them again. */
export async function lastInvoiceRates(
  fyo: Fyo,
  date: string
): Promise<RevaluationBasis['rates']> {
  const dated = await revaluationsDated(fyo, date);
  return lastRates(
    await asPosted(
      fyo,
      dated.filter(({ basis }) => basis?.invoices)
    )
  );
}

/** What the smallest amount of a currency is worth, and a rounding. */
function roundingAt(fyo: Fyo, currency: string, rate: unknown): Money {
  const smallest = (places: number) => fyo.pesa(1).div(10 ** places);
  return smallest(currencyDecimals(currency))
    .mul(String(rate))
    .add(smallest(currencyDecimals(companyCurrency(fyo))).mul(2));
}

const hasRateFor = (
  invoice: Listed,
  { currency }: InvoicePosition,
  rates: RatesPosted[]
) =>
  rates.some(
    ({ basis }) =>
      rateFor(basis.rates?.[currency], sideOf(invoice)) !== undefined
  );

/**
 * Issue 439: what the last of `rates` (in the order they posted) would book on
 * the invoice now, if anything. Payments entered late, at the revalued rate,
 * can leave it off by a rounding: less than the smallest amount of its
 * currency is worth is nothing.
 */
async function changedAfterRates(
  fyo: Fyo,
  invoice: Listed,
  { currency, foreign, base }: InvoicePosition,
  date: string,
  rates: RatesPosted[]
): Promise<ChangedAfterRates | undefined> {
  const side = sideOf(invoice);
  const covering = rates.filter(
    ({ basis }) => rateFor(basis.rates?.[currency], side) !== undefined
  );
  const last = covering[covering.length - 1];
  if (!last) return undefined;
  const rate = rateFor(last.basis.rates[currency], side)!;
  const decimals = currencyDecimals(companyCurrency(fyo));
  // At the printed rate, or as a revaluation before issue 276 left it.
  const [off, asBefore] = [toBooks, atStoredRate].map((way) =>
    way(foreign, rate, decimals).sub(base)
  );
  const rounding = roundingAt(fyo, currency, rate);
  if (off.abs().lte(rounding) || asBefore.abs().lte(rounding)) {
    return undefined;
  }
  return {
    since: last.name,
    rate: String(rate),
    gain: (side === 'receivable' ? off : off.neg()).round(decimals),
    later: await laterDocumentsOf(fyo, invoice.schemaName, invoice.name, date),
  };
}

type Listed = { schemaName: string; name: string; party: string };

const oldPaid = (
  { schemaName, name, party }: Listed,
  { currency, foreign, old }: InvoicePosition
): OldPaidInvoice => ({
  schemaName,
  name,
  party,
  currency,
  payments: old?.payments ?? [],
  owed: foreign.round(currencyDecimals(currency)),
});

/**
 * What rates have to take off (or add to) the book value of an invoice that
 * old payments and Pacioli's own entries paid in full, debit positive. Money
 * that was paid twice is no gain or loss of rates: it stays.
 */
async function restOfPaid(
  fyo: Fyo,
  { schemaName, name }: Listed,
  position: InvoicePosition,
  date: string
): Promise<Money> {
  const { old, base } = position;
  const twice = old!.before.foreign.lt(old!.paidForeign);
  const rest =
    twice && !base.isZero()
      ? (await leftBesideOldPayments(fyo, schemaName, name, position, date))!
          .revaluedTooMuch
      : base;
  const shown = roundHalfAwayFromZero(
    rest,
    currencyDecimals(companyCurrency(fyo))
  );
  // Less than the books can show is no line.
  if (shown.isZero()) return fyo.pesa(0);
  return schemaName === ModelNameEnum.SalesInvoice ? rest.neg() : rest;
}

/** The rates posted by `date` that name the invoice: their days and gain. */
async function ratesOn(
  fyo: Fyo,
  { schemaName, name }: Listed,
  date: string
): Promise<{ day: string; gain: Money; oldPayments: boolean }[]> {
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'debit', 'credit'],
    filters: {
      referenceType: schemaName,
      referenceName: name,
      fxAdjustment: true,
    },
  })) as { parent: string; debit: unknown; credit: unknown }[];
  if (!lines.length) return [];
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'revaluationBasis'],
    filters: {
      name: ['in', [...new Set(lines.map((line) => line.parent))]],
      submitted: true,
      cancelled: false,
    } as never,
  })) as { name: string; date: unknown; revaluationBasis?: string | null }[];
  return entries
    .map((entry) => ({
      day: storedCalendarDate(entry.date as string) ?? '',
      // Written by JSON.stringify above, so without spaces.
      oldPayments: !!entry.revaluationBasis?.includes('"oldPayments":true'),
      gain: lines
        .filter((line) => line.parent === entry.name)
        .reduce(
          (sum, line) =>
            sum.add(pesa(fyo, line.debit)).sub(pesa(fyo, line.credit)),
          fyo.pesa(0)
        ),
    }))
    .filter(({ day }) => day <= date)
    .sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** Issue 439: rates with a line on the invoice or account were cancelled. */
async function ofCancelledRates(
  fyo: Fyo,
  line: { referenceType: string; referenceName: string } | { account: string }
): Promise<boolean> {
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent'],
    filters: { ...line, fxAdjustment: true },
  })) as { parent: string }[];
  if (!lines.length) return false;
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['revaluationBasis'],
    filters: {
      name: ['in', [...new Set(lines.map((line) => line.parent))]],
      cancelled: true,
    } as never,
  })) as { revaluationBasis?: string | null }[];
  return entries.some((entry) => !!entry.revaluationBasis);
}

interface PostedRates {
  day: string;
  /** When they were posted. */
  at: string;
  basis: RevaluationBasis;
}

/** The posted rates with invoices, of every day up to `date`. */
async function invoiceRates(fyo: Fyo, date: string): Promise<PostedRates[]> {
  const out: PostedRates[] = [];
  for (const { name, day, basis } of await postedRevaluations(fyo)) {
    if (!basis?.invoices || day > date) continue;
    out.push({ day, basis, at: (await postedAt(fyo, name)) ?? '' });
  }
  return out;
}

/**
 * The days of rates that counted an invoice by its old payments but had no
 * line for it, as it stood at that rate already: posted after it, of a day
 * when none of its old payments was still to come. At a rate of 1 it was left
 * out, unless theirs was about 1 too.
 */
async function countedWithoutLine(
  fyo: Fyo,
  invoice: Listed & { atOne: boolean },
  { position, days }: { position: InvoicePosition; days: string[] },
  rates: PostedRates[]
): Promise<string[]> {
  const { schemaName, name, atOne } = invoice;
  const posted = await postedAt(fyo, name);
  if (!posted) return [];
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['date'],
    filters: { name },
  })) as { date: unknown }[];
  const from = [storedCalendarDate(row.date as string) ?? '', ...days].sort();
  const side =
    schemaName === ModelNameEnum.SalesInvoice ? 'receivable' : 'payable';
  return rates
    .filter(
      ({ day, at, basis }) =>
        basis.oldPayments &&
        day >= from[from.length - 1] &&
        at >= posted &&
        (!atOne || isAboutOne(rateFor(basis.rates?.[position.currency], side)))
    )
    .map(({ day }) => day);
}

/** When the last of these documents was cancelled: its last ledger rows. */
async function lastWritten(fyo: Fyo, names: string[]): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['created'],
    filters: { referenceName: ['in', names] } as never,
  })) as { created?: unknown }[];
  const times = rows
    .map((r) => (r.created ? new Date(String(r.created)).toISOString() : ''))
    .sort();
  return times[times.length - 1] ?? '';
}

interface OldPaidAt {
  /** Absent for one at a rate of 1. */
  position?: InvoicePosition & { invoice: Listed };
  /** Rates of the day don't count it. */
  leftOut?: LeftOutInvoice;
  /** Else, while no rates have counted it with its old payments. */
  first?: FirstInRates;
  /** The days of those that have, also of those with nothing to change. */
  counted?: string[];
}

/**
 * The foreign invoices that Frappe Books recorded a payment on, as rates of
 * `date` see them, by `schemaName:name`. One that is paid with nothing for
 * rates to do has neither `leftOut` nor `first`.
 */
async function oldPaidInvoices(
  fyo: Fyo,
  date: string
): Promise<Map<string, OldPaidAt>> {
  const found = new Map<string, OldPaidAt>();
  const decimals = currencyDecimals(companyCurrency(fyo));
  let posted: PostedRates[] | undefined;
  for (const invoice of await openForeignInvoices(
    fyo,
    date,
    companyCurrency(fyo)
  )) {
    const { schemaName, name } = invoice;
    const old = await oldForeignPayments(fyo, schemaName, name);
    // Left out while its payment stood; now it comes in like any other.
    const cancelled = old
      ? []
      : await cancelledOldPayments(fyo, schemaName, name);
    if (!old && !cancelled.length) continue;
    const at = await foreignInvoicePosition(
      fyo,
      schemaName,
      name,
      undefined,
      [],
      date
    );
    if (!at) continue;
    const position = { ...at, invoice };
    const key = `${schemaName}:${name}`;
    posted ??= await invoiceRates(fyo, date);
    if (!old) {
      const since = await lastWritten(fyo, cancelled);
      // Rates posted after it was cancelled had it like any other.
      if (
        !at.foreign.isZero() &&
        !(await ratesOn(fyo, invoice, date)).length &&
        !(since && posted.some((x) => x.at > since))
      )
        found.set(key, {
          position,
          first: {
            ...oldPaid(invoice, at),
            payments: cancelled,
            cancelled: true,
          },
        });
      continue;
    }
    const later = old.each.filter(({ day }) => day > date);
    if (later.length) {
      const leftOut = {
        ...oldPaid(invoice, at),
        payments: [...new Set(later.map(({ payment }) => payment))].sort(),
        bookValue: at.base.round(decimals),
      };
      found.set(key, {
        position,
        // Settled by then all the same: nothing to say.
        ...(at.foreign.isZero() ? {} : { leftOut }),
      });
      continue;
    }

    const rates = await ratesOn(fyo, invoice, date);
    const counted = [
      ...rates.filter((x) => x.oldPayments).map(({ day }) => day),
      ...(await countedWithoutLine(
        fyo,
        invoice,
        { position: at, days: old.days },
        posted
      )),
    ];
    const nothing =
      at.foreign.isZero() &&
      (await restOfPaid(fyo, invoice, at, date)).isZero();
    if (counted.length || nothing) {
      found.set(key, { position, counted });
      continue;
    }
    const dates = [...new Set(rates.map(({ day }) => day))];
    const { days } = old;
    found.set(key, {
      position,
      first: {
        ...oldPaid(invoice, at),
        ...(dates.length
          ? {
              earlier: {
                dates,
                gain: rates
                  .reduce((sum, x) => sum.add(x.gain), fyo.pesa(0))
                  .round(decimals),
                counted: old.total.foreign.round(currencyDecimals(at.currency)),
                paid:
                  days[days.length - 1] <= dates[0]
                    ? 'before'
                    : days[0] > dates[dates.length - 1]
                    ? 'after'
                    : 'mixed',
              },
            }
          : {}),
      },
    });
  }
  return found;
}

/** What rates of `input` say of invoices with old payments, for display. */
export async function oldPaidInRates(
  fyo: Fyo,
  input: RevaluationInput
): Promise<{ leftOut: LeftOutInvoice[]; first: FirstInRates[] }> {
  const { leftOut, first } = await buildRevaluation(fyo, input);
  return { leftOut, first };
}

/** Within 5 percent of 1, as two currencies of the same value are. */
const isAboutOne = (rate: string | number | undefined) =>
  rate !== undefined && Math.abs(Number(rate) - 1) < 0.0501;

/**
 * The open invoices in another currency that were posted at a rate of 1, so
 * what they owe in it is probably the amount in the books: up to v0.4.78 a
 * bill from a goods receipt was drafted so. Year-end rates would book a gain
 * or loss of nearly the whole rate from it. Not those whose rate now is about
 * 1 too: some currencies do have the same value.
 */
export async function invoicesAtRateOne(
  fyo: Fyo,
  { date, rates }: { date: string; rates?: RevaluationInput['rates'] }
): Promise<LeftOutInvoice[]> {
  const base = companyCurrency(fyo);
  const decimals = currencyDecimals(base);
  const out: LeftOutInvoice[] = [];
  for (const invoice of await openForeignInvoices(fyo, date, base)) {
    if (!invoice.atOne) continue;
    const { schemaName, name, party } = invoice;
    const position = await foreignInvoicePosition(
      fyo,
      schemaName,
      name,
      undefined,
      [],
      date
    );
    if (!position) continue;
    const sales = schemaName === ModelNameEnum.SalesInvoice;
    const side = sales ? 'receivable' : 'payable';
    if (isAboutOne(rateFor(rates?.[position.currency], side))) continue;
    const { foreign, base: book } =
      (await leftBesideOldPayments(fyo, schemaName, name, position, date)) ??
      position;
    if (foreign.isZero()) continue;
    // At a rate of 1 both amounts are the same but for a rounding, also of
    // half a đồng; the rest came from rates, if any were posted.
    const booked = roundHalfAwayFromZero(book.sub(foreign), decimals);
    const dates = booked.isZero()
      ? []
      : await revaluationsOf(fyo, schemaName, name, date);
    out.push({
      schemaName,
      name,
      party,
      currency: position.currency,
      payments: [],
      atOne: true,
      owed: foreign.round(currencyDecimals(position.currency)),
      bookValue: book.round(decimals),
      ...(dates.length
        ? {
            booked: {
              dates,
              gain: (sales ? booked : booked.neg()).round(decimals),
            },
          }
        : {}),
    });
  }
  return out;
}

/**
 * The invoices that rates don't take like the others: those posted at a rate
 * of 1, and those with old payments. A rate of 1 goes first: what is left
 * beside an old payment is worked out at the invoice's own rate.
 */
async function notAsOthers(
  fyo: Fyo,
  input: { date: string; rates?: RevaluationInput['rates'] }
): Promise<Map<string, OldPaidAt>> {
  const found = new Map<string, OldPaidAt>();
  for (const leftOut of await invoicesAtRateOne(fyo, input))
    found.set(`${leftOut.schemaName}:${leftOut.name}`, { leftOut });
  for (const [key, one] of await oldPaidInvoices(fyo, input.date))
    if (!found.has(key)) found.set(key, one);
  return found;
}

async function buildRevaluation(
  fyo: Fyo,
  input: RevaluationInput,
  way: typeof toBooks = toBooks
): Promise<{
  date: string;
  lines: RevaluationLine[];
  rows: DocValueMap[];
  net: Money;
  leftOut: LeftOutInvoice[];
  first: FirstInRates[];
  /** It counts invoices with payments that Frappe Books recorded. */
  oldPayments: boolean;
}> {
  const date = toCalendarDate(input.date);
  if (!date) {
    throw new ForeignCurrencyError(
      'VALIDATION_ERROR',
      `Invalid date: ${input.date}`
    );
  }

  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'currency', 'isGroup', 'rootType'],
  })) as {
    name: string;
    accountNumber?: string;
    currency?: string;
    isGroup?: number;
    rootType?: string;
  }[];
  const base = companyCurrency(fyo);
  const wanted = input.invoicesOnly ? [] : input.accounts?.map((a) => a.trim());
  const targets = accounts.filter(
    (a) =>
      !a.isGroup &&
      a.currency &&
      a.currency !== base &&
      (!wanted ||
        wanted.includes(a.name) ||
        wanted.includes(a.accountNumber ?? ''))
  );
  // Deterministic lines (and so a deterministic draft and hash): by code.
  const key = (a: { name: string; accountNumber?: string }) =>
    a.accountNumber || a.name;
  targets.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  if (wanted) {
    const unknown = wanted.filter(
      (w) => !targets.some((a) => a.name === w || a.accountNumber === w)
    );
    if (unknown.length) {
      throw new ForeignCurrencyError(
        'ACCOUNT_NOT_FOUND',
        `Not foreign-currency accounts: ${unknown.join(', ')}.`
      );
    }
  }

  const round = (m: Money) => roundHalfAwayFromZero(m, currencyDecimals(base));
  const revaluation = (await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    'exchangeRevaluationAccount'
  )) as string | undefined;
  if (!revaluation) {
    throw new ForeignCurrencyError(
      'EXCHANGE_ACCOUNT_MISSING',
      'Set exchangeRevaluationAccount in Accounting Settings.'
    );
  }

  const lines: RevaluationLine[] = [];
  const leftOut: LeftOutInvoice[] = [];
  const first: FirstInRates[] = [];
  let oldPayments = false;
  const rows: DocValueMap[] = [];
  let net = fyo.pesa(0);
  for (const account of targets) {
    const currency = account.currency!;
    const side = account.rootType === 'Asset' ? 'receivable' : 'payable';
    const rate = rateFor(input.rates[currency], side);
    const balance = await getForeignBalance(fyo, account.name, date);
    if (balance.foreign.isZero() && balance.base.isZero()) {
      continue;
    }

    if (rate === undefined || !(Number(rate) > 0)) {
      throw new ForeignCurrencyError(
        'EXCHANGE_RATE_REQUIRED',
        `No closing rate for ${currency} (${account.name}).`
      );
    }

    const revalued = way(balance.foreign, rate, currencyDecimals(base));
    const difference = revalued.sub(balance.base);
    lines.push({
      side,
      account: account.name,
      currency,
      foreignBalance: balance.foreign.round(currencyDecimals(currency)),
      bookBalance: balance.base.round(currencyDecimals(base)),
      rate: String(rate),
      revalued: revalued.round(currencyDecimals(base)),
      difference: difference.round(currencyDecimals(base)),
    });
    if (difference.isZero()) {
      continue;
    }

    net = net.add(difference);
    const up = difference.isPositive();
    const abs = difference.abs();
    rows.push(
      {
        account: account.name,
        debit: up ? abs : fyo.pesa(0),
        credit: up ? fyo.pesa(0) : abs,
        fxAdjustment: true,
      },
      {
        account: revaluation,
        debit: up ? fyo.pesa(0) : abs,
        credit: up ? abs : fyo.pesa(0),
      }
    );
  }

  // Pacioli (#5): open foreign-currency invoices, each at what it still
  // owes at `date` (foreignInvoicePosition as of that day), by its side's
  // rate. The line is on the invoice's own receivable or payable account,
  // names the invoice and its party, and carries the company amount only
  // (fxAdjustment): the book value moves, what is owed in the currency
  // does not. Signed like an account (debit positive), so the rest is the
  // account revaluation's.
  if (input.invoices || input.invoicesOnly) {
    const old = await notAsOthers(fyo, { date, rates: input.rates });
    for (const invoice of await openForeignInvoices(fyo, date, base)) {
      const oldPaidAt = old.get(`${invoice.schemaName}:${invoice.name}`);
      if (oldPaidAt && !oldPaidAt.counted && !oldPaidAt.first) {
        if (oldPaidAt.leftOut) leftOut.push(oldPaidAt.leftOut);
        continue;
      }
      const sales = invoice.schemaName === ModelNameEnum.SalesInvoice;
      const position = await foreignInvoicePosition(
        fyo,
        invoice.schemaName,
        invoice.name,
        undefined,
        [],
        date
      );
      if (!position || (position.foreign.isZero() && position.base.isZero())) {
        continue;
      }
      const restPaid =
        oldPaidAt && position.foreign.isZero()
          ? await restOfPaid(fyo, invoice, position, date)
          : null;
      if (oldPaidAt && !oldPaidAt.first?.cancelled) oldPayments = true;
      if (restPaid?.isZero()) continue;

      const side = sales ? 'receivable' : 'payable';
      const rate = rateFor(input.rates[position.currency], side);
      if (rate === undefined || !(Number(rate) > 0)) {
        throw new ForeignCurrencyError(
          'EXCHANGE_RATE_REQUIRED',
          `No closing ${side} rate for ${position.currency} ` +
            `(${invoice.schemaName} ${invoice.name}).`
        );
      }

      const foreign = sales ? position.foreign : position.foreign.neg();
      const book = sales ? position.base : position.base.neg();
      const revalued = restPaid
        ? book.add(restPaid)
        : way(foreign, rate, currencyDecimals(base));
      const difference = revalued.sub(book);
      if (oldPaidAt?.first) {
        const { earlier } = oldPaidAt.first;
        const { old } = position;
        first.push({
          ...oldPaidAt.first,
          gain: difference.round(currencyDecimals(base)),
          ...(earlier && old?.before.foreign.eq(old.total.foreign)
            ? {
                right: difference
                  .add(pesa(fyo, earlier.gain))
                  .round(currencyDecimals(base)),
              }
            : {}),
        });
      }
      lines.push({
        invoice: {
          schemaName: invoice.schemaName,
          name: invoice.name,
          party: invoice.party,
        },
        side,
        account: invoice.account,
        currency: position.currency,
        foreignBalance: foreign.round(currencyDecimals(position.currency)),
        bookBalance: book.round(currencyDecimals(base)),
        rate: String(rate),
        revalued: revalued.round(currencyDecimals(base)),
        difference: difference.round(currencyDecimals(base)),
      });
      if (difference.isZero()) {
        continue;
      }

      // verifier-2 r11: a settlement, credit note or revaluation dated
      // after `date` has already taken from the book value this would
      // restate; with no reversal on the next day, the difference would
      // stay on an invoice that owes nothing. Revalue first, then post the
      // later documents (or cancel them and post them again after).
      const later = await laterDocumentsOf(
        fyo,
        invoice.schemaName,
        invoice.name,
        date
      );
      if (later.length) {
        throw new ForeignCurrencyError(
          'REVALUATION_LATER_SETTLEMENT',
          `${invoice.schemaName} ${invoice.name} cannot be revalued at ` +
            `${date}: ${later.join(', ')}, dated after it, already ` +
            `${later.length > 1 ? 'take' : 'takes'} from its book value. ` +
            `Post the revaluation before documents dated after it: cancel ` +
            `${later.join(', ')}, post the revaluation, then post ` +
            `${later.length > 1 ? 'them' : 'it'} again.`
        );
      }

      net = net.add(difference);
      const up = difference.isPositive();
      const abs = difference.abs();
      rows.push(
        {
          account: invoice.account,
          party: invoice.party,
          referenceType: invoice.schemaName,
          referenceName: invoice.name,
          debit: up ? abs : fyo.pesa(0),
          credit: up ? fyo.pesa(0) : abs,
          fxAdjustment: true,
        },
        {
          account: revaluation,
          debit: up ? fyo.pesa(0) : abs,
          credit: up ? abs : fyo.pesa(0),
        }
      );
    }
  }

  if (!rows.length) {
    return { date, lines, rows, net, leftOut, first, oldPayments };
  }

  // Close this revaluation's 4131 into 515 / 635.
  const gain = net.isPositive();
  const target = (await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    gain ? 'exchangeGainAccount' : 'exchangeLossAccount'
  )) as string | undefined;
  if (!target) {
    throw new ForeignCurrencyError(
      'EXCHANGE_ACCOUNT_MISSING',
      `Set ${
        gain ? 'exchangeGainAccount' : 'exchangeLossAccount'
      } in Accounting Settings.`
    );
  }

  if (!net.isZero()) {
    const abs = net.abs();
    rows.push(
      {
        account: revaluation,
        debit: gain ? abs : fyo.pesa(0),
        credit: gain ? fyo.pesa(0) : abs,
      },
      {
        account: target,
        debit: gain ? fyo.pesa(0) : abs,
        credit: gain ? abs : fyo.pesa(0),
      }
    );
  }

  return { date, lines, rows, net, leftOut, first, oldPayments };
}
