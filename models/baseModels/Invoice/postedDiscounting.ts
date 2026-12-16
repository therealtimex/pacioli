/**
 * Task pd1 (Refs #167, tb1 follow-up 13): the discounting each posted invoice
 * posted with, kept in `Invoice.postedDiscounting`.
 *
 * An invoice submitted from this release stores it at its submit
 * (Invoice.keepPostedDiscounting). One posted before is read here, when the
 * server opens the company (server/core.ts), and the value stored:
 *
 * 1. **No discount carried** (Invoice.carriesDiscount): on and off post the
 *    same, so nothing tells. `Unknown` (`no-discount`).
 * 2. **Its ledger rows:** its posting is rebuilt with discounting on, then
 *    off, and each compared with the rows its submit posted (a cancel's
 *    reversal rows left out), net by account. The loyalty expense account
 *    and Round Off are left out: a redemption's row is worked out with the
 *    program's point value today, which is what the stored totals can't be
 *    trusted for (sg Q4 Y_off). The rest differ between the two ways: "on"
 *    posts a row on the discount account, or (Vietnam, before tax) nets the
 *    discount into the income rows. Exactly one matching tells (`ledger`).
 * 3. **Its stored totals** (Invoice.postedWithDiscountingFromTotals, the
 *    reading before pd1), when the ledger matches both ways or neither
 *    (`totals`).
 * 4. Neither tells: `Unknown` (`unknown`), read as before pd1 (on).
 *
 * Where ledger and totals both tell and disagree, the ledger wins (it is what
 * posted); a dry run lists such invoices (`ledgerNotTotals`). A real run reads
 * the totals only where the ledger can't tell (they cost as much again).
 *
 * It only fills an empty value: a set one, the ledger and `modified` are never
 * changed. It writes in a transaction per batch, so a stop leaves whole
 * batches and the next open goes on; a batch whose write fails is rolled
 * back, listed in `failed`, and the next batches are still written. An invoice whose posting can't be
 * rebuilt is left empty and listed (`failed`): it reads as before, and the
 * next open tries it again. A second run finds nothing empty and writes
 * nothing. A company opened meanwhile by an older build loses the column
 * (backend/database/core.ts drops columns its schemas don't have); this
 * build adds it back, empty, and reads every invoice again.
 */
import type { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Transactional } from 'models/Transactional/Transactional';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  clearPostedReadingCaches,
  Invoice,
  PostedDiscountingValue,
} from './Invoice';

export const POSTED_DISCOUNTING_SCHEMAS = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
] as const;

export type PostedDiscountingReason =
  | 'no-discount'
  | 'ledger'
  | 'totals'
  | 'unknown';

export interface PostedDiscountingReading {
  value: PostedDiscountingValue;
  reason: PostedDiscountingReason;
  /** What the ledger told (undefined: it matched both ways or neither). */
  ledger?: boolean;
  /** What the stored totals told, when they were read. */
  totals?: boolean;
}

/** How a posted invoice posted, from its ledger rows, then its totals. */
export async function readPostedDiscounting(
  invoice: Invoice,
  options: { compareTotals?: boolean } = {}
): Promise<PostedDiscountingReading> {
  if (!invoice.carriesDiscount()) {
    return { value: 'Unknown', reason: 'no-discount' };
  }

  const ledger = await ledgerTells(invoice);
  // The totals cost as much as the ledger: read only where the ledger can't
  // tell, or to compare (a dry run, to list where they disagree).
  const compare = options.compareTotals ?? true;
  const totals =
    ledger === undefined || compare
      ? await invoice.postedWithDiscountingFromTotals()
      : undefined;
  if (ledger !== undefined) {
    return { value: ledger ? 'On' : 'Off', reason: 'ledger', ledger, totals };
  }
  if (totals !== undefined) {
    return { value: totals ? 'On' : 'Off', reason: 'totals', totals };
  }
  return { value: 'Unknown', reason: 'unknown' };
}

/**
 * True or false where exactly one way's rebuilt posting matches the rows
 * its submit posted (net by account, loyalty and Round Off left out);
 * undefined where both or neither do. Throws where the posting can't be
 * rebuilt either way.
 */
async function ledgerTells(invoice: Invoice): Promise<boolean | undefined> {
  const posted = await postedRows(invoice);
  if (!posted.size) return undefined;
  const skip = await skippedAccounts(invoice);
  const quick = quickLedgerTells(shapeOf(invoice), posted, skip);
  if (quick !== undefined) return quick;
  return await rebuiltLedgerTells(invoice, posted, skip);
}

/**
 * Both ledger readings, for the spec that pins they agree: the quick one
 * (undefined where it can't settle it) and the rebuilt one.
 */
export async function ledgerReadings(
  invoice: Invoice
): Promise<{ quick?: boolean; rebuilt?: boolean }> {
  const posted = await postedRows(invoice);
  const skip = await skippedAccounts(invoice);
  return {
    quick: quickLedgerTells(shapeOf(invoice), posted, skip),
    rebuilt: await rebuiltLedgerTells(invoice, posted, skip),
  };
}

/**
 * The ledger read without rebuilding the posting (a rebuild works the tax base
 * out twice each way: about 10 ms an invoice), for an invoice in the company's
 * currency:
 * - **On** where a row that isn't zero sits on its discount account (stored
 *   on it, else the settings'), and that account is none of its party, line,
 *   tax, Round Off or loyalty accounts: only a posted discount goes there.
 * - **Off** where every row that isn't zero sits on those accounts, each line
 *   account carries its lines' full amounts (a discount posted on nets into
 *   them, or posts a row elsewhere), and neither discount account is one of
 *   the party, tax, Round Off or loyalty accounts (whose amounts aren't
 *   checked).
 * - Anything else (another currency, accounts shared, a Vietnam line netted
 *   with a discount, rows of another kind): undefined, and the posting is
 *   rebuilt.
 */
function quickLedgerTells(
  shape: PostedShape,
  posted: Map<string, Money>,
  skip: Set<string>
): boolean | undefined {
  if (shape.multiCurrency) return undefined;
  const fyo = shape.fyo;
  const zero = fyo.pesa(0);
  const others = new Set<string>(skip);
  if (shape.account) others.add(shape.account);
  for (const account of shape.taxAccounts) others.add(account);
  const gross = new Map<string, Money>();
  for (const item of shape.items) {
    const account = item.account;
    if (!account || others.has(account)) return undefined;
    gross.set(account, (gross.get(account) ?? zero).add(item.amount));
  }
  const settingsAccount = fyo.singles.AccountingSettings?.discountAccount;
  const discountAccounts = [shape.discountAccount, settingsAccount].filter(
    (a): a is string => typeof a === 'string' && !!a
  );

  const known = (a: string) => others.has(a) || gross.has(a);
  for (const d of discountAccounts) {
    if (!known(d) && !(posted.get(d) ?? zero).isZero()) return true;
  }

  if (discountAccounts.some((d) => others.has(d))) return undefined;
  const sign = shape.schemaName === ModelNameEnum.SalesInvoice ? -1 : 1;
  for (const [account, net] of posted) {
    if (net.isZero()) continue;
    if (!known(account)) return undefined;
  }
  for (const [account, amount] of gross) {
    if (!(posted.get(account) ?? zero).eq(amount.mul(sign))) return undefined;
  }
  return false;
}

/** What the quick reading needs of a posted invoice. */
interface PostedShape {
  fyo: Fyo;
  schemaName: string;
  multiCurrency: boolean;
  account?: string | null;
  discountAccount?: string | null;
  taxAccounts: string[];
  items: { account?: string | null; amount: Money }[];
}

function shapeOf(invoice: Invoice): PostedShape {
  const zero = invoice.fyo.pesa(0);
  return {
    fyo: invoice.fyo,
    schemaName: invoice.schemaName,
    multiCurrency: invoice.isMultiCurrency,
    account: invoice.account,
    discountAccount: invoice.discountAccount,
    taxAccounts: (invoice.taxes ?? [])
      .map((t) => t.account)
      .filter((a): a is string => !!a),
    items: (invoice.items ?? []).map((i) => ({
      account: i.account,
      amount: i.amount ?? zero,
    })),
  };
}

/** The posting rebuilt both ways and compared with the ledger. */
async function rebuiltLedgerTells(
  invoice: Invoice,
  posted: Map<string, Money>,
  skip: Set<string>
): Promise<boolean | undefined> {
  if (!posted.size) return undefined;

  let failure: unknown;
  const matches: boolean[] = [];
  for (const on of [true, false]) {
    let rebuilt: Map<string, Money> | undefined;
    try {
      rebuilt = await rebuiltRows(invoice, on);
    } catch (error) {
      failure ??= error;
    }
    matches.push(!!rebuilt && sameRows(posted, rebuilt, skip, invoice.fyo));
  }
  if (failure !== undefined && !matches.some(Boolean)) throw failure;

  const [on, off] = matches;
  if (on === off) return undefined;
  return on;
}

/** The rows its submit posted, net by account (debit − credit). */
export async function postedRows(
  invoice: Invoice
): Promise<Map<string, Money>> {
  const rows = (await invoice.fyo.db.getAllRaw(
    ModelNameEnum.AccountingLedgerEntry,
    {
      fields: ['account', 'debit', 'credit', 'reverts'],
      filters: {
        referenceType: invoice.schemaName,
        referenceName: invoice.name as string,
      },
    }
  )) as {
    account: string;
    debit: unknown;
    credit: unknown;
    reverts?: unknown;
  }[];
  return netByAccount(invoice.fyo, rows);
}

type LedgerRaw = {
  account: string;
  debit: unknown;
  credit: unknown;
  reverts?: unknown;
};

/** Rows net by account (debit − credit), a cancel's reversal rows left out. */
function netByAccount(fyo: Fyo, rows: LedgerRaw[]): Map<string, Money> {
  const out = new Map<string, Money>();
  for (const row of rows) {
    if (row.reverts) continue;
    const net = fyo
      .pesa(String(row.debit ?? 0))
      .sub(fyo.pesa(String(row.credit ?? 0)));
    out.set(row.account, (out.get(row.account) ?? fyo.pesa(0)).add(net));
  }
  return out;
}

/**
 * Its posting rebuilt as the instance stands, net by account.
 * Transactional's, not Invoice's: Invoice.getPosting first reads the
 * discounting it posted with, which is what is being worked out.
 */
export async function rebuiltPosting(
  invoice: Invoice
): Promise<Map<string, Money>> {
  const fyo = invoice.fyo;
  const posting = await Transactional.prototype.getPosting.call(invoice);
  const out = new Map<string, Money>();
  for (const entry of posting?.entries ?? []) {
    const account = entry.account as string;
    const net = (entry.debit ?? fyo.pesa(0)).sub(entry.credit ?? fyo.pesa(0));
    out.set(account, (out.get(account) ?? fyo.pesa(0)).add(net));
  }
  return out;
}

/** Its posting rebuilt with discounting on or off, net by account. */
async function rebuiltRows(
  invoice: Invoice,
  on: boolean
): Promise<Map<string, Money>> {
  const saved = invoice._postedDiscounting;
  const savedBase = invoice._taxBase;
  try {
    invoice._postedDiscounting = on;
    return await rebuiltPosting(invoice);
  } finally {
    invoice._postedDiscounting = saved;
    invoice._taxBase = savedBase;
  }
}

/** What skippedAccounts reads of an invoice (loaded, or its stored row). */
type LoyaltyOf = {
  fyo: Fyo;
  redeemLoyaltyPoints?: unknown;
  loyaltyExpenseAccount?: string | null;
  loyaltyProgram?: string;
};

/** Round Off, and the account a redemption's points post to. */
async function skippedAccounts(invoice: LoyaltyOf): Promise<Set<string>> {
  const fyo = invoice.fyo;
  const skip = new Set<string>();
  const roundOff = fyo.singles.AccountingSettings?.roundOffAccount;
  if (typeof roundOff === 'string' && roundOff) skip.add(roundOff);
  if (invoice.redeemLoyaltyPoints) {
    if (invoice.loyaltyExpenseAccount) skip.add(invoice.loyaltyExpenseAccount);
    if (invoice.loyaltyProgram) {
      const expense = await fyo.getValue(
        ModelNameEnum.LoyaltyProgram,
        invoice.loyaltyProgram,
        'expenseAccount'
      );
      if (typeof expense === 'string' && expense) skip.add(expense);
    }
  }
  return skip;
}

export function sameRows(
  a: Map<string, Money>,
  b: Map<string, Money>,
  skip: Set<string>,
  fyo: Fyo
): boolean {
  const zero = fyo.pesa(0);
  for (const account of new Set([...a.keys(), ...b.keys()])) {
    if (skip.has(account)) continue;
    if (!(a.get(account) ?? zero).eq(b.get(account) ?? zero)) return false;
  }
  return true;
}

export interface PostedDiscountingBackfill {
  dryRun: boolean;
  /** Posted invoices found with no value. */
  empty: number;
  /** Values written (or, in a dry run, that would be). */
  written: number;
  /** By schema, value and reason, e.g. `SalesInvoice On ledger`. */
  counts: Record<string, number>;
  /** Where the ledger and the totals both told, and disagreed (ledger kept). */
  ledgerNotTotals: string[];
  /** Left empty: the posting could not be rebuilt (read as before). */
  failed: { name: string; error: string }[];
  ms: number;
}

/**
 * Reads and stores the value of every posted invoice that has none. With
 * `dryRun`, writes nothing and returns the same counts. `batchSize` invoices
 * are written per transaction.
 */
export async function backfillPostedDiscounting(
  fyo: Fyo,
  options: { dryRun?: boolean; batchSize?: number } = {}
): Promise<PostedDiscountingBackfill> {
  const started = Date.now();
  const dryRun = !!options.dryRun;
  const batchSize = Math.max(1, options.batchSize ?? 200);
  const result: PostedDiscountingBackfill = {
    dryRun,
    empty: 0,
    written: 0,
    counts: {},
    ledgerNotTotals: [],
    failed: [],
    ms: 0,
  };

  for (const schemaName of POSTED_DISCOUNTING_SCHEMAS) {
    if (!fyo.schemaMap[schemaName]?.fields.some(isTheField)) continue;
    const names = (
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['name'],
        filters: { submitted: true, postedDiscounting: null },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    ).map((r) => r.name);
    result.empty += names.length;

    for (let i = 0; i < names.length; i += batchSize) {
      const batch: {
        name: string;
        value: PostedDiscountingValue;
        key: string;
        disagrees: boolean;
      }[] = [];
      const slice = names.slice(i, i + batchSize);
      let raw: Map<string, RawInvoice>;
      try {
        raw = await rawInvoices(fyo, schemaName, slice);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        for (const name of slice)
          result.failed.push({ name: `${schemaName} ${name}`, error: message });
        continue;
      }
      for (const name of slice) {
        let reading: PostedDiscountingReading;
        try {
          const r = raw.get(name);
          const quick =
            r?.carries && !dryRun
              ? quickLedgerTells(
                  r.shape,
                  r.posted,
                  await skippedAccounts(r.row)
                )
              : undefined;
          if (r && !r.mayCarry) {
            // No discount on it or its lines: nothing to load.
            reading = { value: 'Unknown', reason: 'no-discount' };
          } else if (quick !== undefined) {
            // Its stored rows and ledger tell, without loading it.
            reading = {
              value: quick ? 'On' : 'Off',
              reason: 'ledger',
              ledger: quick,
            };
          } else {
            const invoice = await loadUncached(fyo, schemaName, name);
            reading = await readPostedDiscounting(invoice, {
              compareTotals: dryRun,
            });
          }
        } catch (error) {
          result.failed.push({
            name: `${schemaName} ${name}`,
            error: error instanceof Error ? error.message : String(error),
          });
          continue;
        }
        batch.push({
          name,
          value: reading.value,
          key: `${schemaName} ${reading.value} ${reading.reason}`,
          disagrees:
            reading.ledger !== undefined &&
            reading.totals !== undefined &&
            reading.ledger !== reading.totals,
        });
      }
      if (!dryRun && batch.length) {
        try {
          await writeBatch(fyo, schemaName, batch);
        } catch (error) {
          // The batch's transaction is rolled back: all of it stays empty,
          // and the next open reads it again.
          const message =
            error instanceof Error ? error.message : String(error);
          for (const { name } of batch) {
            result.failed.push({
              name: `${schemaName} ${name}`,
              error: message,
            });
          }
          continue;
        }
      }
      for (const b of batch) {
        result.counts[b.key] = (result.counts[b.key] ?? 0) + 1;
        if (b.disagrees) result.ledgerNotTotals.push(`${schemaName} ${b.name}`);
      }
      result.written += batch.length;
    }
  }

  if (!dryRun && result.written) {
    clearPostedReadingCaches();
    dropCachedInstances(fyo);
  }
  result.ms = Date.now() - started;
  return result;
}

function isTheField(field: { fieldname: string }) {
  return field.fieldname === 'postedDiscounting';
}

/**
 * A posted invoice loaded fresh, not put in the document cache, and without
 * Invoice.load's own reading of its discounting (what is being worked out).
 */
async function loadUncached(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<Invoice> {
  const doc = fyo.doc.getNewDoc(schemaName, { name }, false) as Invoice;
  await Doc.prototype.load.call(doc);
  return doc;
}

interface RawInvoice {
  row: LoyaltyOf;
  shape: PostedShape;
  posted: Map<string, Money>;
  /**
   * A discount field on it or a line isn't zero (an amount or a percentage):
   * one with none is read without loading it (Invoice.carriesDiscount: no
   * discount gives zero either way).
   */
  mayCarry: boolean;
  /**
   * A discount that comes to something on its own row: an amount, or a
   * percentage of an amount that isn't zero. Only then is it read from its
   * raw rows; else it is loaded (Invoice.carriesDiscount decides).
   */
  carries: boolean;
}

/**
 * The stored rows of a batch of posted invoices, their lines, their tax rows
 * and their ledger rows, in five queries: what the quick ledger reading
 * needs, so most invoices are read without loading them (about 2 ms each).
 */
async function rawInvoices(
  fyo: Fyo,
  schemaName: string,
  names: string[]
): Promise<Map<string, RawInvoice>> {
  const out = new Map<string, RawInvoice>();
  if (!names.length) return out;
  const zero = fyo.pesa(0);
  const money = (v: unknown) =>
    v === null || v === undefined || v === '' ? zero : fyo.pesa(String(v));
  const nonZero = (v: unknown) => !money(v).isZero();
  const company = fyo.singles.SystemSettings?.currency;

  // Only the columns its schema has (a bill has no loyalty fields).
  const has = (schema: string) => {
    const fields = new Set(
      (fyo.schemaMap[schema]?.fields ?? []).map((f) => f.fieldname)
    );
    return (names: string[]) => names.filter((n) => fields.has(n));
  };
  type Row = Record<string, unknown> & { name: string };
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: has(schemaName)([
      'name',
      'account',
      'currency',
      'discountAccount',
      'setDiscountAmount',
      'discountAmount',
      'discountPercent',
      'netTotal',
      'redeemLoyaltyPoints',
      'loyaltyExpenseAccount',
      'loyaltyProgram',
    ]),
    filters: { name: ['in', names] },
  })) as Row[];
  type Line = Record<string, unknown> & { parent: string };
  const lines = (await fyo.db.getAllRaw(`${schemaName}Item`, {
    fields: has(`${schemaName}Item`)([
      'parent',
      'account',
      'amount',
      'quantity',
      'setItemDiscountAmount',
      'itemDiscountAmount',
      'itemDiscountPercent',
    ]),
    filters: { parent: ['in', names] },
    orderBy: 'idx',
    order: 'asc',
  })) as Line[];
  const taxes = (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
    fields: ['parent', 'account'],
    filters: { parent: ['in', names], parentSchemaName: schemaName },
  })) as { parent: string; account: string }[];
  const ledger = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'account', 'debit', 'credit', 'reverts'],
    filters: { referenceType: schemaName, referenceName: ['in', names] },
  })) as (LedgerRaw & { referenceName: string })[];

  const group = <T>(list: T[], key: (t: T) => string) => {
    const m = new Map<string, T[]>();
    for (const x of list) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
    return m;
  };
  const linesOf = group(lines, (l) => l.parent);
  const taxesOf = group(taxes, (t) => t.parent);
  const ledgerOf = group(ledger, (l) => l.referenceName);

  for (const r of rows) {
    const own = linesOf.get(r.name) ?? [];
    const mayCarry =
      nonZero(r.discountAmount) ||
      nonZero(r.discountPercent) ||
      own.some(
        (l) => nonZero(l.itemDiscountAmount) || nonZero(l.itemDiscountPercent)
      );
    const carries =
      (r.setDiscountAmount
        ? nonZero(r.discountAmount)
        : nonZero(r.discountPercent) && nonZero(r.netTotal)) ||
      own.some((l) =>
        l.setItemDiscountAmount
          ? nonZero(l.itemDiscountAmount) && nonZero(l.quantity)
          : nonZero(l.itemDiscountPercent) && nonZero(l.amount)
      );
    const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
    out.set(r.name, {
      row: {
        fyo,
        redeemLoyaltyPoints: !!r.redeemLoyaltyPoints,
        loyaltyExpenseAccount: text(r.loyaltyExpenseAccount),
        loyaltyProgram: text(r.loyaltyProgram) ?? undefined,
      },
      shape: {
        fyo,
        schemaName,
        multiCurrency:
          !!text(r.currency) && !!company && r.currency !== company,
        account: text(r.account),
        discountAccount: text(r.discountAccount),
        taxAccounts: (taxesOf.get(r.name) ?? []).map((t) => t.account),
        items: own.map((l) => ({
          account: text(l.account),
          amount: money(l.amount),
        })),
      },
      posted: netByAccount(fyo, ledgerOf.get(r.name) ?? []),
      mayCarry,
      carries,
    });
  }
  return out;
}

/**
 * One transaction per batch. Each invoice was selected with no value, and the
 * read runs as the company opens, before the server takes any request, so
 * nothing else writes one in between: no row is read again before it is
 * written.
 */
async function writeBatch(
  fyo: Fyo,
  schemaName: string,
  batch: { name: string; value: PostedDiscountingValue }[]
) {
  await withDbTransaction(fyo, async () => {
    for (const { name, value } of batch) {
      await fyo.db.update(schemaName, { name, postedDiscounting: value });
    }
  });
}

/**
 * Cached instances loaded before the values were stored hold none: they are
 * dropped, so the next read loads the stored value. (A re-save of one still
 * held elsewhere keeps the stored value: Invoice.keepPostedDiscounting.)
 */
export function dropCachedInstances(fyo: Fyo) {
  for (const schemaName of POSTED_DISCOUNTING_SCHEMAS) {
    const docs = fyo.doc.docs.get(schemaName) as
      | Record<string, Doc>
      | undefined;
    for (const name of Object.keys(docs ?? {})) {
      fyo.doc.removeFromCache(schemaName, name);
    }
  }
}
