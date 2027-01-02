/**
 * Pacioli (Spike 03 / WP1.5): bank statements, matching and reconciliation.
 *
 * Records: `BankStatement` (one import) and `BankStatementLine` (one bank
 * movement; amount signed: + money in, − money out, in company currency).
 *
 * Foreign-currency accounts (Spike 05 / WP1.1): a statement for an account
 * with a currency other than the company's is read in that currency. Its
 * lines keep `currency` and `foreignAmount` (signed, rounded to the
 * currency's minor unit) and have `amount` 0: their company-currency value
 * is known only when they are booked. The statement keeps
 * `foreignOpeningBalance` / `foreignClosingBalance`. Matching compares the
 * line's foreign amount with the foreign amount the document posted to the
 * account (same sign, same date window); the reconciliation is in the
 * account's currency, with the ledger's company-currency balance beside it.
 * A draft from a foreign line is a journal entry at a rate the caller gives;
 * Pacioli picks no rate. Company-currency statements are unchanged.
 *
 * De-duplication: a line's `hash` is sha256 of the canonical JSON of
 * `{ account, date, amount, description, reference, occurrence }` (a foreign
 * line: `{ account, date, currency, foreignAmount, … }`), where
 * `amount` is rounded to the currency's minor unit, `description` has its
 * whitespace collapsed, and `occurrence` numbers identical lines within one
 * import (1, 2, …) so that two genuine identical movements on a day are both
 * kept. Re-importing a statement, or an overlapping one, creates only the
 * lines whose hash is new; if none is new, nothing is created. An import
 * that failed part-way is finished by running it again: the statement is
 * named by its lines, so the retry reuses it and writes the missing lines.
 *
 * Matching (MATCH_WINDOW_DAYS = 3): a line matches a submitted, uncancelled
 * Payment (or JournalEntry) on the same bank account, with the same signed
 * amount (what the document posted to the bank account: debit − credit), dated at most 3 calendar days before or after the
 * line (banks book card and transfer movements up to a few days late). One
 * line clears at most one document and one document is cleared by at most
 * one line on each account (#92: a transfer journal entry between two bank
 * accounts is cleared once on each).
 *
 * `suggestMatches` keeps to that window. `reconcileBankLine` also accepts a
 * document dated any time before the line (a cheque cleared weeks after it
 * was written, also before the first imported statement); the caller and a
 * reason are required.
 *
 * A Payment or JournalEntry that a line clears cannot be cancelled
 * (BANK_DOCUMENT_RECONCILED, models/bank/errors.ts): `unreconcileBankLine`
 * first, which keeps what it undid in an AuditRecord.
 *
 * Reconciliation never writes to the submitted document (lead decision,
 * Spike 03: `Payment.clearanceDate` is in the approved posting content, so a
 * write would make the payment differ from its approval). The bank line is
 * the reconciliation record: its date is the day the bank cleared the
 * document, with the link, `reconciledBy`, the reason and `reconciledAt`.
 *
 * An unmatched line can become a *draft* Payment or JournalEntry; it posts
 * only through the normal submit, i.e. through the posting gate (approval).
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import {
  companyCurrency,
  foreignCurrencyOf,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import { toBooks } from 'models/baseModels/Invoice/bookRate';
import { canonicalJSON } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { createHash } from 'crypto';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDateToDate, toCalendarDate } from 'utils/dates';
import { BankCsvMapping, ParsedBankLine, parseBankCsv } from './csv';
import { BankError } from './errors';
import { inDbTransaction } from 'models/dbTransaction';
import { remarkPair } from 'utils/remarks';
import type { RemarkPair } from 'utils/remarks';
import { OWNER_MONEY_FIELD } from 'models/regionalModels/vn/householdOwnerMoney';
import type { OwnerMoneyKind } from 'models/regionalModels/vn/householdOwnerMoney';
import { REMARK_WORDS } from 'utils/remarkWords';

export const MATCH_WINDOW_DAYS = 3;

/**
 * Calendar day of a stored date value: `YYYY-MM-DD` and the stored
 * `YYYY-MM-DDT00:00:00.000Z` form are that day in every TZ (WP1.3 of
 * Spike 02); any other instant is read in local time.
 */
function calendarDay(value: unknown): string {
  if (typeof value === 'string') {
    const stored = storedCalendarDateToDate(value);
    if (stored) {
      return toCalendarDate(stored) ?? value;
    }
  }

  return toCalendarDate(value as string | Date) ?? String(value);
}

export type BankLineStatus = 'Unreconciled' | 'Drafted' | 'Reconciled';

export interface BankLine {
  name: string;
  statement: string;
  account: string;
  date: string;
  /** Company currency; 0 on a foreign line. */
  amount: Money;
  /** The account's currency on a foreign line, else null. */
  currency: string | null;
  /** Signed, in `currency`, on a foreign line; else null. */
  foreignAmount: Money | null;
  description: string;
  reference: string;
  status: BankLineStatus;
  payment: string | null;
  journalEntry: string | null;
  /**
   * Pacioli (#92): payment-app lines only (null on a bank line): Gross, Fee
   * or Transfer; the service's transaction id; the fee or bank account its
   * draft goes to; the name in the export; the layout.
   */
  kind: 'Gross' | 'Fee' | 'Transfer' | null;
  externalId: string | null;
  counterAccount: string | null;
  counterparty: string | null;
  layout: string | null;
}

export interface MatchCandidate {
  schemaName: 'Payment' | 'JournalEntry';
  name: string;
  date: string;
  /** What the document posted to the account, company currency. */
  amount: Money;
  /** On a foreign account: what it posted in the account's currency. */
  foreignAmount: Money | null;
  party: string | null;
  reference: string | null;
  /** Calendar days between the line and the document. */
  dayDistance: number;
  referenceMatches: boolean;
}

export { BankError };

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

export interface ImportInput {
  account: string;
  content: string;
  mapping: BankCsvMapping;
  source?: string;
  /**
   * The statement's currency, if the caller knows it. Must be the account's
   * (BANK_CURRENCY_MISMATCH). Amounts and balances are always read in the
   * account's currency.
   */
  currency?: string;
  openingBalance?: string | number;
  closingBalance?: string | number;
}

export interface ImportResult {
  statement: string | null;
  created: string[];
  duplicates: string[];
  lines: number;
}

export async function importBankStatementCsv(
  fyo: Fyo,
  input: ImportInput
): Promise<ImportResult> {
  return await importBankLines(fyo, {
    ...input,
    lines: parseBankCsv(input.content, input.mapping),
  });
}

/** Each line with what it is known by: equal ones are counted in the file. */
function identified(
  fyo: Fyo,
  account: string,
  currency: string | null,
  lines: ParsedBankLine[]
) {
  const occurrences = new Map<string, number>();
  return lines.map((line) => {
    const value = fyo.pesa(line.amount);
    const amount = currency ? fyo.pesa(0) : roundToCurrency(fyo, value);
    const foreignAmount = currency
      ? roundHalfAwayFromZero(value, foreignDecimals(currency))
      : null;
    const description = (line.description ?? '').trim().replace(/\s+/g, ' ');
    const reference = (line.reference ?? '').trim();
    const key = canonicalJSON(
      lineKey(fyo, {
        account,
        date: line.date,
        amount,
        currency,
        foreignAmount,
        description,
        reference,
      })
    );
    const occurrence = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, occurrence);
    const hash = lineHash(fyo, {
      account,
      date: line.date,
      amount,
      currency,
      foreignAmount,
      description,
      reference,
      occurrence,
    });
    return {
      ...line,
      amount,
      foreignAmount,
      description,
      reference,
      occurrence,
      hash,
    };
  });
}

/** What an import of these lines would add, by name. Writes nothing. */
export async function newBankLineNames(
  fyo: Fyo,
  account: string,
  lines: ParsedBankLine[]
): Promise<string[]> {
  const currency = await foreignCurrencyOf(fyo, account);
  const names: string[] = [];
  for (const { hash } of identified(fyo, account, currency, lines)) {
    const name = lineNameOf(hash);
    if (!(await fyo.db.exists(ModelNameEnum.BankStatementLine, name)))
      names.push(name);
  }
  return names;
}

export async function importBankLines(
  fyo: Fyo,
  input: Omit<ImportInput, 'content' | 'mapping'> & { lines: ParsedBankLine[] }
): Promise<ImportResult> {
  await assertBankAccount(fyo, input.account);
  const currency = await foreignCurrencyOf(fyo, input.account);
  const accountCurrency = currency ?? companyCurrency(fyo);
  if (input.currency && input.currency !== accountCurrency) {
    throw new BankError(
      'BANK_CURRENCY_MISMATCH',
      `The statement is in ${input.currency}; account ${input.account} is ` +
        `in ${accountCurrency}. Nothing was imported.`
    );
  }

  if (!input.lines.length) {
    throw new BankError('BANK_EMPTY_STATEMENT', 'The statement has no lines.');
  }

  const prepared = identified(fyo, input.account, currency, input.lines);

  const created: string[] = [];
  const duplicates: string[] = [];
  const fresh: typeof prepared = [];
  for (const line of prepared) {
    const name = lineNameOf(line.hash);
    if (await fyo.db.exists(ModelNameEnum.BankStatementLine, name)) {
      duplicates.push(name);
    } else {
      fresh.push(line);
    }
  }

  const dates = prepared.map((l) => l.date).sort();
  const statementName = `BST-${sha256(
    canonicalJSON({
      account: input.account,
      lines: prepared.map((l) => l.hash),
    })
  ).slice(0, 12)}`;
  const hasBalances =
    input.openingBalance !== undefined || input.closingBalance !== undefined;
  const balances = {
    opening: statementAmount(fyo, currency, input.openingBalance),
    closing: statementAmount(fyo, currency, input.closingBalance),
    currency,
    hasBalances,
  };

  // The statement is named by its lines. If it exists, this is a retry
  // after a partial import (some lines missing) or a re-import (none
  // missing). Either way balances that disagree with the stored ones are
  // refused, never dropped without a word.
  const exists = await fyo.db.exists(
    ModelNameEnum.BankStatement,
    statementName
  );
  if (exists) {
    await assertSameBalances(fyo, statementName, balances);
  }

  if (!fresh.length) {
    return { statement: null, created, duplicates, lines: prepared.length };
  }

  if (!exists) {
    const statement = fyo.doc.getNewDoc(ModelNameEnum.BankStatement, {
      name: statementName,
      account: input.account,
      fromDate: dates[0],
      toDate: dates[dates.length - 1],
      ...(currency
        ? {
            currency,
            openingBalance: fyo.pesa(0),
            closingBalance: fyo.pesa(0),
            foreignOpeningBalance: Number(
              balances.opening.round(foreignDecimals(currency))
            ),
            foreignClosingBalance: Number(
              balances.closing.round(foreignDecimals(currency))
            ),
          }
        : {
            openingBalance: balances.opening,
            closingBalance: balances.closing,
          }),
      hasBalances,
      source: input.source ?? null,
      lineCount: 0,
    });
    await statement.sync();
  }

  for (const line of fresh) {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.BankStatementLine, {
      name: lineNameOf(line.hash),
      statement: statementName,
      account: input.account,
      date: line.date,
      amount: line.amount,
      ...(currency
        ? {
            currency,
            foreignAmount: Number(
              line.foreignAmount!.round(foreignDecimals(currency))
            ),
          }
        : {}),
      description: line.description,
      reference: line.reference,
      occurrence: line.occurrence,
      hash: line.hash,
      status: 'Unreconciled',
      // Pacioli (#92): payment-app lines; not in the hash.
      ...(line.extra
        ? {
            kind: line.extra.kind,
            externalId: line.extra.externalId,
            counterAccount: line.extra.counterAccount ?? null,
            counterparty: line.extra.counterparty ?? null,
            layout: line.extra.layout,
          }
        : {}),
    });
    await doc.sync();
    created.push(doc.name!);
  }

  const lineCount = (
    await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
      fields: ['name'],
      filters: { statement: statementName },
    })
  ).length;
  await fyo.db.update(ModelNameEnum.BankStatement, {
    name: statementName,
    lineCount,
  });

  return {
    statement: statementName,
    created,
    duplicates,
    lines: prepared.length,
  };
}

/**
 * Refuses balances that disagree with a stored statement's: different
 * figures, or balances given for a statement stored without any. A
 * re-import that gives no balances states nothing to compare and passes.
 */
async function assertSameBalances(
  fyo: Fyo,
  statementName: string,
  balances: {
    opening: Money;
    closing: Money;
    currency: string | null;
    hasBalances: boolean;
  }
) {
  if (!balances.hasBalances) {
    return;
  }

  const [stored] = (await fyo.db.getAllRaw(ModelNameEnum.BankStatement, {
    fields: [
      'hasBalances',
      'openingBalance',
      'closingBalance',
      'foreignOpeningBalance',
      'foreignClosingBalance',
    ],
    filters: { name: statementName },
  })) as Record<string, unknown>[];
  const currency = balances.currency;
  const opening = currency
    ? floatMoney(fyo, stored.foreignOpeningBalance)
    : fyo.pesa((stored.openingBalance ?? 0) as string);
  const closing = currency
    ? floatMoney(fyo, stored.foreignClosingBalance)
    : fyo.pesa((stored.closingBalance ?? 0) as string);
  const same =
    !!stored.hasBalances &&
    opening.eq(balances.opening) &&
    closing.eq(balances.closing);
  if (!same) {
    const show = (m: Money) =>
      currency
        ? `${m.round(foreignDecimals(currency))} ${currency}`
        : amountString(fyo, m);
    throw new BankError(
      'BANK_STATEMENT_CONFLICT',
      `Statement ${statementName} (the same lines) was imported earlier ` +
        `with other balances (opening ${show(opening)}, closing ` +
        `${show(closing)}` +
        `${stored.hasBalances ? '' : ', none recorded'}); nothing was imported.`
    );
  }
}

interface LineIdentity {
  account: string;
  date: string;
  amount: Money;
  /** Set on a foreign line, with foreignAmount. */
  currency?: string | null;
  foreignAmount?: Money | null;
  description: string;
  reference: string;
}

/**
 * What identifies a line. A company-currency line keeps the Spike 03 shape,
 * so its hash is unchanged; a foreign line is identified by its currency and
 * foreign amount instead of `amount`.
 */
function lineKey(fyo: Fyo, line: LineIdentity) {
  if (line.currency) {
    return {
      account: line.account,
      date: line.date,
      currency: line.currency,
      foreignAmount: line.foreignAmount!.round(foreignDecimals(line.currency)),
      description: line.description,
      reference: line.reference,
    };
  }

  return {
    account: line.account,
    date: line.date,
    amount: amountString(fyo, line.amount),
    description: line.description,
    reference: line.reference,
  };
}

export function lineHash(
  fyo: Fyo,
  line: LineIdentity & { occurrence: number }
): string {
  return sha256(
    canonicalJSON({ ...lineKey(fyo, line), occurrence: line.occurrence })
  );
}

export function lineNameOf(hash: string) {
  return `BSL-${hash.slice(0, 20)}`;
}

function sha256(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

function currencyDecimals(fyo: Fyo): number | undefined {
  const currency = fyo.singles.SystemSettings?.currency;
  return getCurrencyMinorUnit(currency)?.decimals;
}

function roundToCurrency(fyo: Fyo, amount: Money): Money {
  const decimals = currencyDecimals(fyo);
  return decimals === undefined
    ? amount
    : roundHalfAwayFromZero(amount, decimals);
}

function amountString(fyo: Fyo, amount: Money): string {
  return amount.round(currencyDecimals(fyo) ?? 2);
}

function foreignDecimals(currency: string): number {
  return getCurrencyMinorUnit(currency)?.decimals ?? 2;
}

/** A Float field (foreign amounts) as Money; null and '' are 0. */
function floatMoney(fyo: Fyo, value: unknown): Money {
  if (value === null || value === undefined || value === '') {
    return fyo.pesa(0);
  }

  return fyo.pesa(String(value));
}

/** A statement balance as given, rounded to a foreign currency's minor unit. */
function statementAmount(
  fyo: Fyo,
  currency: string | null,
  value: string | number | undefined
): Money {
  const amount = fyo.pesa(value ?? 0);
  return currency
    ? roundHalfAwayFromZero(amount, foreignDecimals(currency))
    : amount;
}

/** A line or document amount in the account's currency, as text. */
function showAmount(fyo: Fyo, line: BankLine, amount: Money | null): string {
  return line.currency
    ? `${(amount ?? fyo.pesa(0)).round(foreignDecimals(line.currency))} ${
        line.currency
      }`
    : (amount ?? fyo.pesa(0)).round(2);
}

async function assertBankAccount(fyo: Fyo, account: string) {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType', 'isGroup'],
    filters: { name: account },
  })) as { accountType?: string; isGroup?: unknown }[];
  if (!row) {
    throw new BankError(
      'BANK_ACCOUNT_NOT_FOUND',
      `Account ${account} does not exist.`
    );
  }

  if (row.isGroup || !['Bank', 'Cash'].includes(row.accountType ?? '')) {
    throw new BankError(
      'BANK_ACCOUNT_INVALID',
      `Account ${account} is not a Bank or Cash ledger account.`
    );
  }
}

/* ------------------------------------------------------------------ */
/* Lines                                                               */
/* ------------------------------------------------------------------ */

const LINE_FIELDS = [
  'name',
  'statement',
  'account',
  'date',
  'amount',
  'currency',
  'foreignAmount',
  'description',
  'reference',
  'status',
  'payment',
  'journalEntry',
  'kind',
  'externalId',
  'counterAccount',
  'counterparty',
  'layout',
];

function toLine(fyo: Fyo, raw: Record<string, unknown>): BankLine {
  return {
    name: raw.name as string,
    statement: raw.statement as string,
    account: raw.account as string,
    date: calendarDay(raw.date),
    amount: fyo.pesa((raw.amount ?? 0) as string),
    currency: (raw.currency as string) || null,
    foreignAmount: raw.currency ? floatMoney(fyo, raw.foreignAmount) : null,
    description: (raw.description as string) ?? '',
    reference: (raw.reference as string) ?? '',
    status: (raw.status as BankLineStatus) ?? 'Unreconciled',
    payment: (raw.payment as string) || null,
    journalEntry: (raw.journalEntry as string) || null,
    kind: (raw.kind as BankLine['kind']) || null,
    externalId: (raw.externalId as string) || null,
    counterAccount: (raw.counterAccount as string) || null,
    counterparty: (raw.counterparty as string) || null,
    layout: (raw.layout as string) || null,
  };
}

export async function getBankLine(fyo: Fyo, name: string): Promise<BankLine> {
  const [raw] = (await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
    fields: LINE_FIELDS,
    filters: { name },
  })) as Record<string, unknown>[];
  if (!raw) {
    throw new BankError(
      'BANK_LINE_NOT_FOUND',
      `Bank line ${name} does not exist.`
    );
  }

  return toLine(fyo, raw);
}

/** Lines not reconciled yet (Unreconciled and Drafted), oldest first. */
export async function listUnreconciledBankLines(
  fyo: Fyo,
  filters: { account?: string; statement?: string } = {}
): Promise<BankLine[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
    fields: LINE_FIELDS,
    filters: {
      ...filters,
      status: ['in', ['Unreconciled', 'Drafted']],
    },
    orderBy: ['date', 'name'],
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map((r) => toLine(fyo, r));
}

/* ------------------------------------------------------------------ */
/* Matching                                                            */
/* ------------------------------------------------------------------ */

function dayDistance(a: string, b: string) {
  const ms = Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`);
  return Math.abs(Math.round(ms / 86_400_000));
}

function shiftDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Documents already cleared by a reconciled line, keyed by document and the
 * line's account (`clearedKey`). Pacioli (#92): per account, so a transfer
 * journal entry between two bank accounts (PayPal → bank) is cleared once on
 * each: by the PayPal line and by the bank line. A Payment posts to one bank
 * account only, so for payments this is the per-document rule as before.
 * Nothing is stored under the key: it is read from the reconciled lines
 * (their own `account`) each time, so lines reconciled before #92 count on
 * their account unchanged.
 */
async function clearedTargets(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
    fields: ['name', 'account', 'payment', 'journalEntry'],
    filters: { status: 'Reconciled' },
  })) as {
    name: string;
    account: string;
    payment?: string;
    journalEntry?: string;
  }[];
  const map = new Map<string, string>();
  for (const r of rows) {
    if (r.payment) {
      map.set(clearedKey('Payment', r.payment, r.account), r.name);
    }
    if (r.journalEntry) {
      map.set(clearedKey('JournalEntry', r.journalEntry, r.account), r.name);
    }
  }
  return map;
}

function clearedKey(schemaName: string, name: string, account: string) {
  return `${schemaName}:${name}@${account}`;
}

/**
 * Bank movements of submitted, uncancelled Payments and JournalEntries. On a
 * foreign account each also carries the foreign amount it posted
 * (`foreignDebit − foreignCredit`); a company-currency-only line
 * (`fxAdjustment`, e.g. a revaluation) adds nothing to it.
 */
async function bankDocuments(
  fyo: Fyo,
  account: string,
  fromDate: string,
  toDate: string
): Promise<Omit<MatchCandidate, 'dayDistance' | 'referenceMatches'>[]> {
  const docs: Omit<MatchCandidate, 'dayDistance' | 'referenceMatches'>[] = [];
  const foreign = !!(await foreignCurrencyOf(fyo, account));

  // A payment's bank movement is what it posted to the bank account (debit −
  // credit), not what its paymentType says: one stored before issue 271 can
  // be a Receive that credits the bank (a party with role Both and no
  // reference), and a write-off changes the bank amount.
  const payRows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'debit', 'credit'],
    filters: { account, referenceType: ModelNameEnum.Payment, reverted: false },
  })) as { referenceName: string; debit: string; credit: string }[];
  const byPayment = new Map<string, Money>();
  for (const r of payRows) {
    byPayment.set(
      r.referenceName,
      (byPayment.get(r.referenceName) ?? fyo.pesa(0))
        .add(r.debit ?? 0)
        .sub(r.credit ?? 0)
    );
  }
  for (const [name, amount] of byPayment) {
    const [r] = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: [
        'name',
        'date',
        'party',
        'referenceId',
        'submitted',
        'cancelled',
      ],
      filters: { name },
    })) as Record<string, unknown>[];
    if (!r?.submitted || r.cancelled || amount.isZero()) {
      continue;
    }

    const date = calendarDay(r.date);
    if (date < fromDate || date > toDate) {
      continue;
    }

    docs.push({
      schemaName: 'Payment',
      name,
      date,
      amount,
      // Only journal entries post to a foreign account
      // (FOREIGN_ACCOUNT_NEEDS_JOURNAL).
      foreignAmount: foreign ? fyo.pesa(0) : null,
      party: (r.party as string) || null,
      reference: (r.referenceId as string) || null,
    });
  }

  const jeRows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'debit', 'credit', 'foreignDebit', 'foreignCredit'],
    filters: { account },
  })) as {
    parent: string;
    debit: string;
    credit: string;
    foreignDebit?: number | null;
    foreignCredit?: number | null;
  }[];
  const byJe = new Map<string, Money>();
  const foreignByJe = new Map<string, Money>();
  for (const r of jeRows) {
    byJe.set(
      r.parent,
      (byJe.get(r.parent) ?? fyo.pesa(0)).add(r.debit ?? 0).sub(r.credit ?? 0)
    );
    foreignByJe.set(
      r.parent,
      (foreignByJe.get(r.parent) ?? fyo.pesa(0))
        .add(floatMoney(fyo, r.foreignDebit))
        .sub(floatMoney(fyo, r.foreignCredit))
    );
  }
  for (const [name, amount] of byJe) {
    const [je] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name', 'date', 'referenceNumber', 'submitted', 'cancelled'],
      filters: { name },
    })) as Record<string, unknown>[];
    if (!je?.submitted || je.cancelled || amount.isZero()) {
      continue;
    }

    const date = calendarDay(je.date);
    if (date < fromDate || date > toDate) {
      continue;
    }

    docs.push({
      schemaName: 'JournalEntry',
      name,
      date,
      amount,
      foreignAmount: foreign ? foreignByJe.get(name) ?? fyo.pesa(0) : null,
      party: null,
      reference: (je.referenceNumber as string) || null,
    });
  }

  return docs;
}

/**
 * Documents that a line may be reconciled to: same bank account, same signed
 * amount, within MATCH_WINDOW_DAYS, not cleared by another line. Ordered by
 * reference match, then date distance, then name.
 */
export async function suggestMatches(
  fyo: Fyo,
  lineName: string,
  windowDays = MATCH_WINDOW_DAYS
): Promise<MatchCandidate[]> {
  const line = await getBankLine(fyo, lineName);
  const cleared = await clearedTargets(fyo);
  const docs = await bankDocuments(
    fyo,
    line.account,
    shiftDays(line.date, -windowDays),
    shiftDays(line.date, windowDays)
  );

  return docs
    .filter((d) => sameAmount(line, d))
    .filter((d) => {
      const by = cleared.get(clearedKey(d.schemaName, d.name, line.account));
      return !by || by === line.name;
    })
    .map((d) => ({
      ...d,
      dayDistance: dayDistance(d.date, line.date),
      referenceMatches:
        !!line.reference && !!d.reference && line.reference === d.reference,
    }))
    .sort(
      (a, b) =>
        Number(b.referenceMatches) - Number(a.referenceMatches) ||
        a.dayDistance - b.dayDistance ||
        a.name.localeCompare(b.name)
    );
}

/**
 * A line and a document match on the amount in the account's currency: the
 * signed company-currency amount, or on a foreign line the signed foreign
 * amount. A zero amount matches nothing.
 */
function sameAmount(
  line: BankLine,
  doc: { amount: Money; foreignAmount: Money | null }
): boolean {
  if (line.currency) {
    return (
      !!line.foreignAmount &&
      !!doc.foreignAmount &&
      !line.foreignAmount.isZero() &&
      doc.foreignAmount.eq(line.foreignAmount)
    );
  }

  return doc.amount.eq(line.amount);
}

/* ------------------------------------------------------------------ */
/* Reconcile                                                           */
/* ------------------------------------------------------------------ */

export interface ReconcileInput {
  /** Exactly one of payment / journalEntry. */
  payment?: string;
  journalEntry?: string;
  /** Who reconciles (agent id, user). Required. */
  by: string;
  reason: string;
}

export interface ReconcileResult {
  line: string;
  schemaName: 'Payment' | 'JournalEntry';
  name: string;
  /** The line's date: the day the bank cleared the document. */
  clearedOn: string;
  changed: boolean;
}

/**
 * Reconciles a line to an existing posted Payment or JournalEntry.
 * Idempotent: reconciling a line again to the same document changes nothing.
 */
export async function reconcileBankLine(
  fyo: Fyo,
  lineName: string,
  input: ReconcileInput
): Promise<ReconcileResult> {
  if (!!input.payment === !!input.journalEntry) {
    throw new BankError(
      'BANK_TARGET_REQUIRED',
      'Give exactly one of payment or journalEntry.'
    );
  }

  if (!input.by?.trim() || !input.reason?.trim()) {
    throw new BankError(
      'BANK_CALLER_REQUIRED',
      'Reconciliation needs who reconciles (by) and a reason.'
    );
  }

  const schemaName = input.payment ? 'Payment' : 'JournalEntry';
  const target = (input.payment ?? input.journalEntry)!;
  const line = await getBankLine(fyo, lineName);
  const current = line.payment ?? line.journalEntry;

  if (line.status === 'Reconciled') {
    if (current === target && (schemaName === 'Payment') === !!line.payment) {
      return {
        line: line.name,
        schemaName,
        name: target,
        clearedOn: line.date,
        changed: false,
      };
    }

    throw new BankError(
      'BANK_LINE_ALREADY_RECONCILED',
      `Bank line ${line.name} is already reconciled to ${current ?? '?'}.`
    );
  }

  const clearedBy = (await clearedTargets(fyo)).get(
    clearedKey(schemaName, target, line.account)
  );
  if (clearedBy && clearedBy !== line.name) {
    throw new BankError(
      'BANK_DOCUMENT_ALREADY_RECONCILED',
      `${schemaName} ${target} is already cleared by bank line ${clearedBy}.`
    );
  }

  // Any date up to MATCH_WINDOW_DAYS after the line: a cheque can clear
  // weeks after it was written, also one written before the first imported
  // statement. suggestMatches keeps to ±MATCH_WINDOW_DAYS.
  const cleared = await clearedTargets(fyo);
  const match = (
    await bankDocuments(
      fyo,
      line.account,
      '0000-01-01',
      shiftDays(line.date, MATCH_WINDOW_DAYS)
    )
  ).find(
    (d) =>
      d.schemaName === schemaName &&
      d.name === target &&
      sameAmount(line, d) &&
      (!cleared.get(clearedKey(d.schemaName, d.name, line.account)) ||
        cleared.get(clearedKey(d.schemaName, d.name, line.account)) ===
          line.name)
  );
  if (!match) {
    throw new BankError(
      'BANK_NO_MATCH',
      `${schemaName} ${target} does not match bank line ${line.name}: it must ` +
        `be submitted and not cancelled, on account ${line.account}, for ` +
        `${showAmount(fyo, line, line.foreignAmount ?? line.amount)}` +
        `${line.currency ? ` (its ${line.currency} amount)` : ''}, ` +
        `dated no later than ${MATCH_WINDOW_DAYS} ` +
        `days after ${line.date}, and not cleared by another line.`
    );
  }

  const doc = await fyo.doc.getDoc(ModelNameEnum.BankStatementLine, line.name, {
    skipDocumentCache: true,
  });
  await doc.setAndSync({
    status: 'Reconciled',
    payment: schemaName === 'Payment' ? target : null,
    journalEntry: schemaName === 'JournalEntry' ? target : null,
    reconciledBy: input.by.trim(),
    reconcileReason: input.reason.trim(),
    reconciledAt: new Date(),
  });

  return {
    line: line.name,
    schemaName,
    name: target,
    clearedOn: line.date,
    changed: true,
  };
}

export interface UnreconcileInput {
  /** Who unreconciles (agent id, user). Required. */
  by: string;
  reason: string;
}

export interface UnreconcileResult {
  line: string;
  /** The document the line was reconciled to; null if it was not. */
  schemaName: 'Payment' | 'JournalEntry' | null;
  name: string | null;
  changed: boolean;
  /** The AuditRecord that keeps the undone reconciliation. */
  auditRecord: string | null;
}

/**
 * Undoes a reconciliation: the line is Unreconciled again with no link (the
 * document is not written to), and an AuditRecord
 * (`BankLineUnreconciled`) keeps what was undone (document, who reconciled
 * it, why, when) and who undid it and why. Needed before the document can be
 * cancelled (BANK_DOCUMENT_RECONCILED). Idempotent: a line that is not
 * reconciled is left as it is.
 */
export async function unreconcileBankLine(
  fyo: Fyo,
  lineName: string,
  input: UnreconcileInput
): Promise<UnreconcileResult> {
  if (!input.by?.trim() || !input.reason?.trim()) {
    throw new BankError(
      'BANK_CALLER_REQUIRED',
      'Unreconciling needs who unreconciles (by) and a reason.'
    );
  }

  const line = await getBankLine(fyo, lineName);
  if (line.status !== 'Reconciled') {
    return {
      line: line.name,
      schemaName: null,
      name: null,
      changed: false,
      auditRecord: null,
    };
  }

  const schemaName = line.payment ? 'Payment' : 'JournalEntry';
  const target = (line.payment ?? line.journalEntry)!;
  const doc = await fyo.doc.getDoc(ModelNameEnum.BankStatementLine, line.name, {
    skipDocumentCache: true,
  });
  const at = new Date();
  const run = `bankUnreconcile@${at.toISOString()}`;
  const record = fyo.doc.getNewDoc(ModelNameEnum.AuditRecord, {
    name: `${run}#${line.name}`,
    run,
    source: 'bank',
    kind: 'BankLineUnreconciled',
    referenceType: schemaName,
    referenceName: target,
    targetType: ModelNameEnum.BankStatementLine,
    targetName: line.name,
    before: JSON.stringify({
      status: 'Reconciled',
      [schemaName === 'Payment' ? 'payment' : 'journalEntry']: target,
      reconciledBy: doc.reconciledBy ?? null,
      reconcileReason: doc.reconcileReason ?? null,
      reconciledAt: doc.reconciledAt
        ? new Date(doc.reconciledAt as Date).toISOString()
        : null,
      clearedOn: line.date,
    }),
    after: JSON.stringify({ status: 'Unreconciled' }),
    note: `Unreconciled by ${input.by.trim()}: ${input.reason.trim()}`,
  });

  await doc.setAndSync({
    status: 'Unreconciled',
    payment: null,
    journalEntry: null,
    reconciledBy: null,
    reconcileReason: null,
    reconciledAt: null,
  });
  await record.sync();

  return {
    line: line.name,
    schemaName,
    name: target,
    changed: true,
    auditRecord: record.name!,
  };
}

export interface ReleaseDraftedInput {
  /** The draft the line must name; the caller is about to delete it. */
  expectedDocument: { schemaName: 'Payment' | 'JournalEntry'; name: string };
}

export interface ReleaseDraftedResult {
  line: string;
  schemaName: 'Payment' | 'JournalEntry';
  name: string;
  /** Always 'Unreconciled'. */
  status: BankLineStatus;
}

/**
 * Pacioli (Spike 06 core-task r3): releases a `Drafted` line from the draft
 * that `createDraftFromBankLine` made for it, so the caller can delete that
 * draft (the line's link would otherwise refuse the delete) and the line can
 * be matched or drafted again.
 *
 * It acts only when:
 * - the line is `Drafted` (`Reconciled` → BANK_LINE_RECONCILED: unreconcile
 *   it instead; `Unreconciled` → BANK_LINE_NOT_DRAFTED);
 * - its link names `expectedDocument` exactly, schema and name
 *   (BANK_LINE_DRAFT_MISMATCH otherwise);
 * - that document exists and was never submitted (BANK_DRAFT_NOT_FOUND,
 *   BANK_DRAFT_SUBMITTED);
 * - it runs inside `withDbTransaction` (models/dbTransaction.ts) together
 *   with the caller's delete, so both commit or both roll back
 *   (BANK_RELEASE_NEEDS_TRANSACTION otherwise).
 *
 * Then the line is `Unreconciled` with no `payment` or `journalEntry`, and
 * nothing else is written: no ledger row, no statement total, no audit
 * record (the line never cleared anything; the caller records its own
 * action). Every refusal writes nothing.
 *
 *   await withDbTransaction(fyo, async () => {
 *     await releaseDraftedBankLine(fyo, lineName, {
 *       expectedDocument: { schemaName: 'Payment', name: draft.name },
 *     });
 *     await draft.delete();
 *   });
 */
export async function releaseDraftedBankLine(
  fyo: Fyo,
  lineName: string,
  input: ReleaseDraftedInput
): Promise<ReleaseDraftedResult> {
  const expected = input?.expectedDocument;
  if (
    !expected ||
    (expected.schemaName !== 'Payment' &&
      expected.schemaName !== 'JournalEntry') ||
    !expected.name
  ) {
    throw new BankError(
      'BANK_TARGET_REQUIRED',
      'Give expectedDocument: { schemaName: "Payment" | "JournalEntry", name }.'
    );
  }

  if (!inDbTransaction(fyo)) {
    throw new BankError(
      'BANK_RELEASE_NEEDS_TRANSACTION',
      `Releasing bank line ${lineName} must run inside withDbTransaction, ` +
        `with the delete of ${expected.name}, so both commit or neither ` +
        `does. Nothing was changed.`
    );
  }

  const line = await getBankLine(fyo, lineName);
  const linked = line.payment
    ? { schemaName: 'Payment', name: line.payment }
    : line.journalEntry
    ? { schemaName: 'JournalEntry', name: line.journalEntry }
    : null;

  if (line.status === 'Reconciled') {
    throw new BankError(
      'BANK_LINE_RECONCILED',
      `Bank line ${line.name} is reconciled to ${linked?.name ?? '?'}, not ` +
        `drafted. Unreconcile it (unreconcileBankLine) instead. Nothing was ` +
        `changed.`
    );
  }

  if (line.status !== 'Drafted') {
    throw new BankError(
      'BANK_LINE_NOT_DRAFTED',
      `Bank line ${line.name} is ${line.status}: there is no draft to ` +
        `release. Nothing was changed.`
    );
  }

  if (
    !linked ||
    linked.schemaName !== expected.schemaName ||
    linked.name !== expected.name
  ) {
    throw new BankError(
      'BANK_LINE_DRAFT_MISMATCH',
      `Bank line ${line.name} is drafted as ${
        linked ? `${linked.schemaName} ${linked.name}` : 'nothing'
      }, not ${expected.schemaName} ${expected.name}. Nothing was changed.`
    );
  }

  const [doc] = (await fyo.db.getAllRaw(expected.schemaName, {
    fields: ['name', 'submitted', 'cancelled'],
    filters: { name: expected.name },
  })) as { submitted?: unknown; cancelled?: unknown }[];
  if (!doc) {
    throw new BankError(
      'BANK_DRAFT_NOT_FOUND',
      `${expected.schemaName} ${expected.name} does not exist. Nothing was ` +
        `changed.`
    );
  }

  if (doc.submitted || doc.cancelled) {
    throw new BankError(
      'BANK_DRAFT_SUBMITTED',
      `${expected.schemaName} ${expected.name} has been submitted; only a ` +
        `draft that was never submitted releases its bank line. Nothing was ` +
        `changed.`
    );
  }

  const lineDoc = await fyo.doc.getDoc(
    ModelNameEnum.BankStatementLine,
    line.name,
    { skipDocumentCache: true }
  );
  await lineDoc.setAndSync({
    status: 'Unreconciled',
    payment: null,
    journalEntry: null,
  });

  return {
    line: line.name,
    schemaName: expected.schemaName,
    name: expected.name,
    status: 'Unreconciled',
  };
}

/* ------------------------------------------------------------------ */
/* Drafts from unmatched lines                                         */
/* ------------------------------------------------------------------ */

export type DraftInput =
  | {
      type: 'Payment';
      party: string;
      /**
       * Party side (Receivable/Payable). Default: the party's default
       * account, else the only one it can be (`partyAccountFor`), checked
       * against the party's role. A given account
       * must be receivable or payable.
       */
      account?: string;
      paymentMethod?: string;
      /**
       * Issue 317: the credit or debit note the line refunds, on `account`.
       * The caller has checked it; the payment checks it again as it saves.
       */
      note?: { schemaName: string; name: string };
    }
  | {
      type: 'JournalEntry';
      /** The other side of the bank movement (expense, income, …). */
      account: string;
      entryType?: string;
      /**
       * On the `account` line: the party, for a receivable or payable
       * account (JournalEntryAccount.party rules apply).
       */
      party?: string;
      /**
       * Foreign line only, and required there: company currency per unit of
       * the line's currency, as printed on the bank advice. Pacioli picks no
       * rate.
       */
      exchangeRate?: string | number;
      /**
       * Issue 138 (task vn9): a household owner's own money, from
       * create_draft_household_owner_money only: its kind and its remark
       * (instead of the bank's description).
       */
      ownerMoney?: { kind: OwnerMoneyKind; remark: RemarkPair };
    };

export interface DraftResult {
  line: string;
  schemaName: 'Payment' | 'JournalEntry';
  name: string;
  created: boolean;
}

/** The rate a foreign line's entry takes, as the bank prints it (#276). */
function rateToGive(fyo: Fyo, currency: string): string {
  const company = companyCurrency(fyo);
  return currency === 'VND'
    ? `vndRate, the đồng for one ${company} as the bank prints it`
    : `exchangeRate, the ${company} for one ${currency} as the bank prints it`;
}

/**
 * Turns an unmatched line into a draft Payment or JournalEntry. The draft
 * posts only through submit (the posting gate). Idempotent: a line already
 * drafted returns its draft.
 */
export async function createDraftFromBankLine(
  fyo: Fyo,
  lineName: string,
  input: DraftInput
): Promise<DraftResult> {
  const line = await getBankLine(fyo, lineName);
  if (line.status === 'Reconciled') {
    throw new BankError(
      'BANK_LINE_ALREADY_RECONCILED',
      `Bank line ${line.name} is already reconciled.`
    );
  }

  if (line.status === 'Drafted') {
    const schemaName = line.payment ? 'Payment' : 'JournalEntry';
    const name = (line.payment ?? line.journalEntry)!;
    const [draft] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'cancelled'],
      filters: { name },
    })) as { cancelled?: unknown }[];
    if (draft && !draft.cancelled) {
      return { line: line.name, schemaName, name, created: false };
    }
  }

  if (line.currency && input.type === 'Payment') {
    throw new BankError(
      'BANK_FOREIGN_LINE_NEEDS_JOURNAL',
      `Bank line ${line.name} is in ${line.currency}: only a journal entry, ` +
        `which records the ${line.currency} amount, can post to ` +
        `${line.account}. Draft type JournalEntry with account and ` +
        `${rateToGive(fyo, line.currency)} (and the party on a receivable ` +
        `or payable account). Nothing was created.`
    );
  }

  const draft =
    input.type === 'Payment'
      ? await draftPayment(fyo, line, input)
      : await draftJournalEntry(fyo, line, input);

  const doc = await fyo.doc.getDoc(ModelNameEnum.BankStatementLine, line.name, {
    skipDocumentCache: true,
  });
  await doc.setAndSync({
    status: 'Drafted',
    payment: input.type === 'Payment' ? draft.name : null,
    journalEntry: input.type === 'JournalEntry' ? draft.name : null,
  });

  return {
    line: line.name,
    schemaName: input.type,
    name: draft.name!,
    created: true,
  };
}

async function draftPayment(
  fyo: Fyo,
  line: BankLine,
  input: Extract<DraftInput, { type: 'Payment' }>
): Promise<Doc> {
  const receive = line.amount.isPositive();
  const partyAccount = await partyAccountFor(fyo, input, receive);
  const doc = fyo.doc.getNewDoc(ModelNameEnum.Payment);
  await doc.set('paymentType', receive ? 'Receive' : 'Pay');
  await doc.set('party', input.party);
  await doc.set('date', line.date);
  if (input.paymentMethod) {
    await doc.set('paymentMethod', input.paymentMethod);
  }

  // Both sides are set, and the payment's type follows them (issue 271,
  // Payment.getDirection): its account defaults would put the bank on both
  // sides of a movement against the party's role (money out to a customer,
  // in from a supplier).
  if (receive) {
    await doc.set('paymentAccount', line.account);
    await doc.set('account', partyAccount);
  } else {
    await doc.set('account', line.account);
    await doc.set('paymentAccount', partyAccount);
  }

  if (input.note) {
    await doc.set('for', [
      {
        referenceType: input.note.schemaName,
        referenceName: input.note.name,
        amount: line.amount.abs(),
      },
    ]);
  }
  await doc.set('amount', line.amount.abs());
  await doc.set('referenceId', line.reference || line.name);
  await doc.set('referenceDate', line.date);
  await doc.set('clearanceDate', line.date);
  await doc.sync();
  return doc;
}

const PARTY_ROLES: Record<string, string[]> = {
  Receivable: ['Customer', 'Both'],
  Payable: ['Supplier', 'Both'],
};

/**
 * Pacioli (Spike 05 / WP1.4, Spike 04 risk 8): the party's account a draft
 * payment uses, and the party's role checked against it. The account given,
 * else the party's default account, else the one that all its posted invoices
 * stand on, else the company's only receivable (Customer) or payable
 * (Supplier) one; open and in the company's currency. Otherwise it has to be
 * given (BANK_PARTY_ACCOUNT_NEEDED). When no account is given,
 * the one chosen must fit the party's role (PARTY_ROLE_MISMATCH); a given one
 * must be receivable or payable.
 *
 * Issue 271: a party with both roles needs the account given. Money in may be
 * a customer's payment or a supplier's refund, and money out the other two;
 * the bank line doesn't say which, and its default account is only one side's.
 */
async function partyAccountFor(
  fyo: Fyo,
  input: Extract<DraftInput, { type: 'Payment' }>,
  receive: boolean
): Promise<string> {
  const [party] = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['role', 'defaultAccount'],
    filters: { name: input.party },
  })) as { role?: string; defaultAccount?: string }[];
  if (!party) {
    throw new BankError(
      'PARTY_NOT_FOUND',
      `Party ${input.party} does not exist. Nothing was created.`
    );
  }

  const role = party.role ?? '';
  if (role === 'Both' && !input.account) {
    throw new BankError(
      'BANK_PARTY_SIDE_NEEDED',
      await partySideQuestion(fyo, input.party, receive)
    );
  }

  let account = input.account || party.defaultAccount || '';
  if (!account) {
    const type = role === 'Supplier' ? 'Payable' : 'Receivable';
    const usable = await usablePartyAccounts(fyo, type);
    // Its own invoices say which. The first by name was another one as soon
    // as somebody opened an account.
    const invoiced = await accountsOfInvoices(fyo, input.party, type);
    const its = invoiced.length ? invoiced : usable;
    const first = its.length === 1 && usable.includes(its[0]) ? its[0] : '';
    if (!first && usable.length) {
      throw new BankError(
        'BANK_PARTY_ACCOUNT_NEEDED',
        `${input.party} has no ${type.toLowerCase()} account of its own` +
          (invoiced.length
            ? `, its posted invoices stand on ${someOf(invoiced)}, `
            : ', ') +
          `and a payment can go to ${someOf(usable)}. Give the party's ` +
          `account for this payment, or set it on the party. ` +
          `Nothing was created.`
      );
    }
    if (!first) {
      throw new BankError(
        'BANK_PARTY_ACCOUNT_NOT_FOUND',
        `No ${type} account for ${input.party} (${role || 'no role'}); ` +
          `give the party's account. Nothing was created.`
      );
    }

    account = first;
  }

  const type = (await fyo.getValue(
    ModelNameEnum.Account,
    account,
    'accountType'
  )) as string | undefined;
  const allowed = PARTY_ROLES[type ?? ''];
  if (!allowed) {
    throw new BankError(
      'BANK_PARTY_ACCOUNT_INVALID',
      `${account} is not a Receivable or Payable account; a payment's ` +
        `party account must be one. Nothing was created.`
    );
  }

  // An account the caller gives is taken as given (upstream allows a
  // customer's refund through a payable account); one chosen here must fit
  // the party's role.
  if (!input.account && !allowed.includes(role)) {
    throw new BankError(
      'PARTY_ROLE_MISMATCH',
      `${input.party} is a ${role || 'party without a role'}; ${account} ` +
        `(${String(type)}) takes a ${allowed.join(' or ')} party. Give the ` +
        `party's account, or set its role to Both. Nothing was created.`
    );
  }

  return account;
}

const someOf = (names: string[]) =>
  `${names.slice(0, 10).join(', ')}${names.length > 10 ? ', …' : ''}`;

/** Those that a payment in the company's currency can go to, by name. */
async function usablePartyAccounts(
  fyo: Fyo,
  accountType: string
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'disabled', 'currency'],
    filters: { accountType, isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; disabled?: unknown; currency?: string | null }[];
  const company = fyo.singles.SystemSettings?.currency;
  return rows
    .filter((r) => !r.disabled && (!r.currency || r.currency === company))
    .map((r) => r.name);
}

/** Where the party's posted invoices, or bills, stand. */
async function accountsOfInvoices(
  fyo: Fyo,
  party: string,
  accountType: 'Receivable' | 'Payable'
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(
    accountType === 'Receivable'
      ? ModelNameEnum.SalesInvoice
      : ModelNameEnum.PurchaseInvoice,
    {
      fields: ['account'],
      filters: { party, submitted: true, cancelled: false },
    }
  )) as { account: string }[];
  return [...new Set(rows.map((r) => r.account))];
}

/** Issue 271: what to give for a party that is a customer and a supplier. */
async function partySideQuestion(
  fyo: Fyo,
  party: string,
  receive: boolean
): Promise<string> {
  // Some charts have ten of each: name a few it can use.
  const named = async (accountType: string) => {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name', 'disabled'],
      filters: { accountType, isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string; disabled?: unknown }[];
    const names = rows.filter((r) => !r.disabled).map((r) => r.name);
    const other = `${accountType.toLowerCase()} account`;
    if (!names.length) return `a ${other}`;
    return names.length > 3
      ? `${names.slice(0, 3).join(', ')} or another ${other}`
      : names.join(' or ');
  };
  const [customer, supplier] = receive
    ? ['they paid you or left a deposit', 'they gave you a refund']
    : ['you gave them a refund', 'you paid them or left a deposit'];
  return (
    `${party} is both a customer and a supplier, and the bank line doesn't ` +
    `say which this money is for. Give the party's account: ` +
    `${await named('Receivable')} if ${customer} as a customer, ` +
    `${await named('Payable')} if ${supplier} as a supplier. ` +
    `If it settles an invoice, draft the payment for that invoice instead ` +
    `(create_draft_payment): the invoice decides. Nothing was created.`
  );
}

async function draftJournalEntry(
  fyo: Fyo,
  line: BankLine,
  input: Extract<DraftInput, { type: 'JournalEntry' }>
): Promise<Doc> {
  const zero = fyo.pesa(0);
  const party = input.party ? { party: input.party } : {};
  const head = {
    entryType: input.entryType ?? 'Bank Entry',
    date: line.date,
    referenceNumber: line.reference || line.name,
    referenceDate: line.date,
    // Task lr1: the remark in the company's language; en1: and its English
    // copy. The bank's own description is passed through, single.
    ...(input.ownerMoney
      ? {
          ...input.ownerMoney.remark,
          [OWNER_MONEY_FIELD]: input.ownerMoney.kind,
        }
      : line.description
      ? { userRemark: line.description }
      : remarkPair(fyo, (language) =>
          language === 'en'
            ? `Bank line ${line.name}`
            : REMARK_WORDS.bankLine[language](line.name)
        )),
  };

  if (!line.currency) {
    if (input.exchangeRate !== undefined && input.exchangeRate !== null) {
      throw new BankError(
        'BANK_EXCHANGE_RATE_NOT_ALLOWED',
        `Bank line ${line.name} is in the company currency; it takes no ` +
          `exchangeRate. Nothing was created.`
      );
    }

    const amount = line.amount.abs();
    const moneyIn = line.amount.isPositive();
    const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      ...head,
      accounts: [
        {
          account: line.account,
          debit: moneyIn ? amount : zero,
          credit: moneyIn ? zero : amount,
        },
        {
          account: input.account,
          ...party,
          debit: moneyIn ? zero : amount,
          credit: moneyIn ? amount : zero,
        },
      ],
    } as DocValueMap);
    await doc.sync();
    return doc;
  }

  // A foreign line: the bank side carries the foreign amount at the given
  // rate (applyForeignCurrency posts it, at the book rate when it takes from
  // the balance, and adds the exchange difference); the other side is the
  // foreign amount at that rate in the company currency.
  const rate = exchangeRateOf(line, input.exchangeRate);
  const counter = await foreignCurrencyOf(fyo, input.account);
  if (counter) {
    throw new BankError(
      'BANK_COUNTER_ACCOUNT_FOREIGN',
      `${input.account} is a ${counter} account. A draft from a bank line ` +
        `takes a company-currency account on the other side; book a ` +
        `transfer between foreign accounts with a journal entry and ` +
        `reconcile the line to it. Nothing was created.`
    );
  }

  const decimals = foreignDecimals(line.currency);
  const foreign = line.foreignAmount!.abs();
  const moneyIn = line.foreignAmount!.isPositive();
  const base = toBooks(
    foreign,
    rate,
    getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2
  );
  const foreignValue = Number(foreign.round(decimals));
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    ...head,
    accounts: [
      {
        account: line.account,
        foreignDebit: moneyIn ? foreignValue : 0,
        foreignCredit: moneyIn ? 0 : foreignValue,
        exchangeRate: Number(rate),
      },
      {
        account: input.account,
        ...party,
        debit: moneyIn ? zero : base,
        credit: moneyIn ? base : zero,
      },
    ],
  } as DocValueMap);
  await doc.sync();
  return doc;
}

/** The caller's rate for a foreign line, as a decimal string; never picked. */
function exchangeRateOf(
  line: BankLine,
  value: string | number | undefined | null
): string {
  if (value === undefined || value === null || value === '') {
    throw new BankError(
      'BANK_EXCHANGE_RATE_REQUIRED',
      `Bank line ${line.name} is in ${String(line.currency)}: give ` +
        `exchangeRate (company currency per ${String(line.currency)}, as on ` +
        `the bank advice). Pacioli picks no rate. Nothing was created.`
    );
  }

  const text = String(value).trim();
  if (!/^\d+(\.\d+)?$/.test(text) || !(Number(text) > 0)) {
    throw new BankError(
      'BANK_EXCHANGE_RATE_INVALID',
      `exchangeRate must be a positive decimal number; got ${JSON.stringify(
        value
      )}. Nothing was created.`
    );
  }

  return text;
}

/* ------------------------------------------------------------------ */
/* Reconciliation summary                                              */
/* ------------------------------------------------------------------ */

/**
 * Every amount is in `currency`, the account's currency: the company's for
 * a company-currency account (unchanged from Spike 03), else the foreign
 * currency (Spike 05). `baseLedgerBalance` is in the company currency.
 */
export interface BankReconciliation {
  account: string;
  date: string;
  currency: string;
  /** True when `currency` is not the company's. */
  foreign: boolean;
  ledgerBalance: Money;
  /** The ledger balance in the company currency (= ledgerBalance if not foreign). */
  baseLedgerBalance: Money;
  statementBalance: Money | null;
  /** Bank lines up to `date` not reconciled: on the statement, not yet in the books. */
  unreconciledLines: { name: string; date: string; amount: Money }[];
  /**
   * Posted bank movements from the first imported line up to `date` that no
   * line up to `date` clears.
   */
  unclearedDocuments: BankDocumentAmount[];
  /**
   * Books and bank before the first imported line. The first statement's
   * opening balance is the bank's side; `ledgerBefore` the books' (the
   * live ledger rows of the documents dated before the first line; a
   * cancelled document has none, whenever it was cancelled). Documents
   * dated before the first line that a line has since cleared (a cheque
   * written before the statement, cleared on it) are taken out:
   *
   *   amount = ledgerBefore − statementOpening − clearedSince
   *
   * Non-zero means something before the first line is in the books and not
   * yet in the bank (an outstanding cheque), the other way round, or a books
   * error; `candidates` are the uncleared documents dated in the
   * OPENING_LOOKBACK_DAYS before the first line, the likely items. It is not
   * added into `difference`, which therefore stays non-zero until the item
   * is reconciled or corrected. Null when
   * the first statement has no balances: then the books and the bank are
   * taken to agree before the first line.
   */
  openingDifference: {
    date: string;
    ledgerBefore: Money;
    statementOpening: Money;
    clearedSince: Money;
    amount: Money;
    candidates: BankDocumentAmount[];
  } | null;
  /**
   * ledgerBalance − (statementBalance − Σ unreconciled lines + Σ uncleared
   * documents). 0 means books and bank agree. When the statements add up,
   * it equals `openingDifference.amount`: a disagreement before the first
   * line (an outstanding cheque not yet reconciled, or a books error) is
   * not reconciled away; `openingDifference` explains it (verifier r2 R5).
   */
  difference: Money | null;
}

export interface BankDocumentAmount {
  schemaName: string;
  name: string;
  date: string;
  /** In the account's currency. */
  amount: Money;
}

export const OPENING_LOOKBACK_DAYS = 90;

/**
 * The bank account's ledger balance at the statement's last date, and the
 * reconciling items that explain its difference from the statement's
 * closing balance: unreconciled lines and uncleared documents.
 * `openingDifference` explains a difference that comes from before the first
 * imported line. `difference` is 0 only when books and bank agree.
 */
export async function getBankReconciliation(
  fyo: Fyo,
  statementName: string
): Promise<BankReconciliation> {
  const statement = await fyo.doc.getDoc(
    ModelNameEnum.BankStatement,
    statementName
  );
  const account = statement.account as string;
  const date = calendarDay(statement.toDate);
  const foreignCurrency = await foreignCurrencyOf(fyo, account);
  const currency = foreignCurrency ?? companyCurrency(fyo);

  // Live rows only, as the trial balance counts them. A cancel marks the
  // document's rows and their reversals reverted, and dates the reversals
  // on the day of the cancel: summing all rows up to `date` would keep a
  // document cancelled after `date` without its reversal.
  const ledgerRows = (await fyo.db.getAllRaw(
    ModelNameEnum.AccountingLedgerEntry,
    {
      fields: [
        'date',
        'debit',
        'credit',
        'foreignDebit',
        'foreignCredit',
        'referenceType',
        'referenceName',
      ],
      filters: { account, reverted: false },
    }
  )) as Record<string, unknown>[];

  let ledgerBalance = fyo.pesa(0);
  let baseLedgerBalance = fyo.pesa(0);
  const byDocument = new Map<string, BankDocumentAmount>();
  for (const r of ledgerRows) {
    const rowDate = calendarDay(r.date);
    if (rowDate > date) {
      continue;
    }

    const base = fyo
      .pesa((r.debit ?? 0) as string)
      .sub((r.credit ?? 0) as string);
    // On a foreign account the reconciliation is in its currency: a
    // company-currency-only row (revaluation, fxAdjustment) moves nothing.
    const net = foreignCurrency
      ? floatMoney(fyo, r.foreignDebit).sub(floatMoney(fyo, r.foreignCredit))
      : base;
    ledgerBalance = ledgerBalance.add(net);
    baseLedgerBalance = baseLedgerBalance.add(base);
    const key = `${String(r.referenceType)}:${String(r.referenceName)}`;
    const entry = byDocument.get(key) ?? {
      schemaName: r.referenceType as string,
      name: r.referenceName as string,
      date: rowDate,
      amount: fyo.pesa(0),
    };
    entry.amount = entry.amount.add(net);
    entry.date = entry.date < rowDate ? entry.date : rowDate;
    byDocument.set(key, entry);
  }

  const lines = (
    await fyo.db.getAllRaw(ModelNameEnum.BankStatementLine, {
      fields: LINE_FIELDS,
      filters: { account },
    })
  )
    .map((r) => toLine(fyo, r as Record<string, unknown>))
    .filter((l) => l.date <= date);

  const clearedKeys = new Set(
    lines
      .filter((l) => l.status === 'Reconciled')
      .map((l) =>
        l.payment ? `Payment:${l.payment}` : `JournalEntry:${l.journalEntry!}`
      )
  );

  const firstLine = [...lines].sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  )[0];
  const firstDate = firstLine?.date ?? date;
  const byDate = (a: BankDocumentAmount, b: BankDocumentAmount) =>
    a.date.localeCompare(b.date) || a.name.localeCompare(b.name);
  const sum = (items: { amount: Money }[]) =>
    items.reduce((a, i) => a.add(i.amount), fyo.pesa(0));

  const unreconciledLines = lines
    .filter((l) => l.status !== 'Reconciled')
    .map((l) => ({
      name: l.name,
      date: l.date,
      amount: foreignCurrency ? l.foreignAmount ?? fyo.pesa(0) : l.amount,
    }))
    .sort(
      (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
    );
  // A document is before or after the first line by its earliest live row.
  // A cancelled document has no live rows, so it is neither uncleared nor
  // an opening candidate.
  const documents = [...byDocument.entries()];
  const unclearedDocuments = documents
    .filter(
      ([key, d]) =>
        !clearedKeys.has(key) && !d.amount.isZero() && d.date >= firstDate
    )
    .map(([, d]) => d)
    .sort(byDate);

  const openingDifference = await getOpeningDifference(
    fyo,
    firstLine,
    documents,
    clearedKeys,
    sum,
    byDate,
    !!foreignCurrency
  );

  const statementBalance = !statement.hasBalances
    ? null
    : foreignCurrency
    ? floatMoney(fyo, statement.foreignClosingBalance)
    : (statement.closingBalance as Money);
  const difference = statementBalance
    ? ledgerBalance.sub(
        statementBalance
          .sub(sum(unreconciledLines))
          .add(sum(unclearedDocuments))
      )
    : null;

  return {
    account,
    date,
    currency,
    foreign: !!foreignCurrency,
    ledgerBalance,
    baseLedgerBalance,
    statementBalance,
    unreconciledLines,
    unclearedDocuments,
    openingDifference,
    difference,
  };
}

async function getOpeningDifference(
  fyo: Fyo,
  firstLine: BankLine | undefined,
  documents: [string, BankDocumentAmount][],
  clearedKeys: Set<string>,
  sum: (items: { amount: Money }[]) => Money,
  byDate: (a: BankDocumentAmount, b: BankDocumentAmount) => number,
  foreign: boolean
): Promise<BankReconciliation['openingDifference']> {
  if (!firstLine) {
    return null;
  }

  const first = await fyo.doc.getDoc(
    ModelNameEnum.BankStatement,
    firstLine.statement
  );
  if (!first.hasBalances) {
    return null;
  }

  const boundary = firstLine.date;
  const before = documents.filter(([, d]) => d.date < boundary);
  const ledgerBefore = sum(before.map(([, d]) => d));
  const clearedSince = sum(
    before.filter(([key]) => clearedKeys.has(key)).map(([, d]) => d)
  );
  const statementOpening = foreign
    ? floatMoney(fyo, first.foreignOpeningBalance)
    : (first.openingBalance as Money);
  const lookback = shiftDays(boundary, -OPENING_LOOKBACK_DAYS);
  const candidates = before
    .filter(
      ([key, d]) =>
        !clearedKeys.has(key) && !d.amount.isZero() && d.date >= lookback
    )
    .map(([, d]) => d)
    .sort(byDate);

  return {
    date: boundary,
    ledgerBefore,
    statementOpening,
    clearedSince,
    amount: ledgerBefore.sub(statementOpening).sub(clearedSince),
    candidates,
  };
}
