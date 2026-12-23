/**
 * Issue 231: a record's related records, for its page and the agent's read.
 *
 * One list, each row saying how it is related (`how`):
 * - `linked`: a journal entry's header link (journalLinks.ts), signed with
 *   the entry;
 * - `settles`: an invoice a line of the journal entry settles (`line`, and
 *   `settled`, what that line settles, apart from the invoice's `total`);
 *   the held tax lines issue 229 generates for it are counted with it;
 * - `revalues`: an invoice a revaluation's line revalues (`line`; its
 *   company amount only, no settlement);
 * - `bankLine`: the bank line the entry was drafted from or is reconciled
 *   with (`BankStatementLine.journalEntry`);
 * - `corrects`: the purchase invoice an issue 221 correction entry clears
 *   the discount of (`discountCorrectionOf`, set by its tool);
 * - `linkedHere`: a journal entry that links this record;
 * - `correctedBy`: on a purchase invoice, an entry that corrects its
 *   discount.
 * Only `linked` rows are part of what an approval signs; the others are read
 * from the records as they are now.
 *
 * An invoice's settling journal entries are not repeated here: its
 * payments and credits list them (invoiceSettlements), and Product/UX
 * (issue 231 answer B) keeps them there.
 *
 * Each row describes its record now: `status` (draft, posted, cancelled,
 * or `missing` when a linked bank line is gone), date, party, its own total
 * with its currency, and for a note `isReturn`.
 */
import { Fyo } from 'fyo';
import { journalEntriesLinkedTo } from 'models/baseModels/JournalEntry/journalLinks';
import { journalLinksOf } from 'models/baseModels/JournalEntry/journalLinks';
import type { Doc } from 'fyo/model/doc';
import { liveYearMoves } from 'models/inventory/yearMoveEntries';
import { ModelNameEnum } from 'models/types';
import { moneyToString } from './money';
import { paymentMoneyOf } from './paymentMoney';
import type { PaymentMoney } from './viewTypes';
import type { QueryFilter } from 'utils/db/types';

export type RelatedHow =
  | 'linked'
  | 'settles'
  | 'revalues'
  | 'bankLine'
  | 'corrects'
  | 'linkedHere'
  | 'correctedBy'
  | 'movesPartOf'
  | 'partMovedBy';

export interface RelatedRecord {
  schemaName: string;
  name: string;
  how: RelatedHow;
  /** `settles`: the entry's line, counted from 1. */
  line?: number;
  /** `settles`: what the line settles, in the company currency. */
  settled?: string;
  status: 'draft' | 'posted' | 'cancelled' | 'missing';
  date: string | null;
  party: string | null;
  /** The record's own total (an invoice's grand total, a payment's amount,
   * an entry's debits, a bank line's amount), in `currency`: a bank line on
   * an account in another currency has its own amount there (issue 318). */
  total: string | null;
  /** Task ac1 (#245): a payment with a write-off: what moved, not `total`. */
  payment?: PaymentMoney;
  currency: string | null;
  isReturn?: boolean;
  /** A journal entry's type, a payment's type. */
  kind?: string | null;
  /** A journal entry's remark: its first line, at most 80 characters
   * (Product/UX answer B: a number alone doesn't say why it's linked). */
  remark?: string | null;
}

const BANK_LINE = 'BankStatementLine';

function iso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

function firstLine(value: unknown): string | null {
  const line = String(value ?? '')
    .split(/\r?\n/)[0]
    .trim();
  if (!line) return null;
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
}

function state(r: Record<string, unknown>): RelatedRecord['status'] {
  return r.cancelled ? 'cancelled' : r.submitted ? 'posted' : 'draft';
}

/** One record, described as it is now. */
export async function describeRecord(
  fyo: Fyo,
  schemaName: string,
  name: string,
  how: RelatedHow
): Promise<RelatedRecord> {
  const company = (fyo.singles.SystemSettings?.currency as string) ?? null;
  const base = { schemaName, name, how };
  const missing: RelatedRecord = {
    ...base,
    status: 'missing',
    date: null,
    party: null,
    total: null,
    currency: null,
  };
  if (
    schemaName === ModelNameEnum.SalesInvoice ||
    schemaName === ModelNameEnum.PurchaseInvoice
  ) {
    const [r] = (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'date',
        'party',
        'grandTotal',
        'currency',
        'returnAgainst',
        'submitted',
        'cancelled',
      ],
      filters: { name },
    })) as Record<string, unknown>[];
    if (!r) return missing;
    return {
      ...base,
      status: state(r),
      date: iso(r.date),
      party: (r.party as string) ?? null,
      total: moneyToString(fyo.pesa((r.grandTotal as string) ?? 0)),
      currency: (r.currency as string) || company,
      isReturn: Boolean(r.returnAgainst),
    };
  }
  if (schemaName === ModelNameEnum.Payment) {
    const [r] = (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'date',
        'party',
        'amount',
        'writeoff',
        'paymentType',
        'submitted',
        'cancelled',
      ],
      filters: { name },
    })) as Record<string, unknown>[];
    if (!r) return missing;
    const payment = paymentMoneyOf({
      paymentType: r.paymentType,
      amount: moneyToString(fyo.pesa((r.amount as string) ?? 0)),
      writeoff: moneyToString(fyo.pesa((r.writeoff as string) ?? 0)),
    });
    return {
      ...base,
      status: state(r),
      date: iso(r.date),
      party: (r.party as string) ?? null,
      total: moneyToString(fyo.pesa((r.amount as string) ?? 0)),
      ...(payment ? { payment } : {}),
      currency: company,
      kind: (r.paymentType as string) ?? null,
    };
  }
  if (schemaName === ModelNameEnum.JournalEntry) {
    const [r] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['date', 'entryType', 'userRemark', 'submitted', 'cancelled'],
      filters: { name },
    })) as Record<string, unknown>[];
    if (!r) return missing;
    const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['debit', 'party'],
      filters: { parent: name, parentSchemaName: schemaName },
    })) as Record<string, unknown>[];
    const debits = lines.reduce(
      (sum, l) => sum.add((l.debit as string) ?? 0),
      fyo.pesa(0)
    );
    const parties = [
      ...new Set(lines.map((l) => l.party as string).filter(Boolean)),
    ];
    return {
      ...base,
      status: state(r),
      date: iso(r.date),
      party: parties.length === 1 ? parties[0] : null,
      total: moneyToString(debits),
      currency: company,
      kind: (r.entryType as string) ?? null,
      remark: firstLine(r.userRemark),
    };
  }
  if (schemaName === BANK_LINE) {
    const [r] = (await fyo.db.getAllRaw(BANK_LINE, {
      fields: ['date', 'amount', 'foreignAmount', 'currency', 'counterparty'],
      filters: { name },
    })) as Record<string, unknown>[];
    if (!r) return missing;
    return {
      ...base,
      status: 'posted',
      date: iso(r.date),
      party: (r.counterparty as string) || null,
      // Issue 318: a line on an account in another currency has its amount
      // there; `amount` is 0.
      total: moneyToString(
        fyo.pesa(((r.currency ? r.foreignAmount : r.amount) as string) ?? 0)
      ),
      currency: (r.currency as string) || company,
    };
  }
  return missing;
}

/**
 * A record's related records: for a journal entry, what it links, settles
 * and came from, then the entries linking it; for any other record, the
 * entries linking it.
 */
export async function relatedRecordsOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  doc?: Doc
): Promise<RelatedRecord[]> {
  const out: RelatedRecord[] = [];
  if (schemaName === ModelNameEnum.JournalEntry && doc) {
    for (const l of journalLinksOf(doc))
      out.push(await describeRecord(fyo, l.linkedType, l.linkedName, 'linked'));
    // Lead (verdict v33 S4): issue 221's correction names its invoice in
    // the header; its lines don't, so this is its one row.
    if (doc.discountCorrectionOf)
      out.push(
        await describeRecord(
          fyo,
          ModelNameEnum.PurchaseInvoice,
          String(doc.discountCorrectionOf),
          'corrects'
        )
      );
    // Issue 301: the bill whose part it moves, and the entry it follows.
    if (doc.yearMoveOf)
      out.push(
        await describeRecord(
          fyo,
          ModelNameEnum.PurchaseInvoice,
          String(doc.yearMoveOf),
          'movesPartOf'
        )
      );
    if (doc.yearMoveAfter)
      out.push(
        await describeRecord(
          fyo,
          ModelNameEnum.JournalEntry,
          String(doc.yearMoveAfter),
          'linked'
        )
      );
    for (const [i, line] of ((doc.accounts as Doc[]) ?? []).entries()) {
      if (!line.referenceType || !line.referenceName) continue;
      const line1 = typeof line.idx === 'number' ? line.idx + 1 : i + 1;
      // A year-end revaluation's line (foreignCurrency.ts): it moves the
      // invoice's book value, it settles nothing.
      if (doc.revaluationBasis && line.fxAdjustment) {
        out.push({
          ...(await describeRecord(
            fyo,
            String(line.referenceType),
            String(line.referenceName),
            'revalues'
          )),
          line: line1,
        });
        continue;
      }
      const settledAmount =
        (line.debit as { isZero?: () => boolean })?.isZero?.() === false
          ? line.debit
          : line.credit;
      out.push({
        ...(await describeRecord(
          fyo,
          String(line.referenceType),
          String(line.referenceName),
          'settles'
        )),
        line: line1,
        settled: moneyToString(settledAmount),
      });
    }
    const bank = (await fyo.db.getAllRaw(BANK_LINE, {
      fields: ['name'],
      filters: { journalEntry: name },
    })) as { name: string }[];
    // Verdict v31 S3: a posted entry that links a bank line can be
    // reconciled to it afterwards; the line is listed once, as linked (the
    // row the approval signed).
    const linked = new Set(
      journalLinksOf(doc)
        .filter((l) => l.linkedType === BANK_LINE)
        .map((l) => l.linkedName)
    );
    for (const b of bank)
      if (!linked.has(b.name))
        out.push(await describeRecord(fyo, BANK_LINE, b.name, 'bankLine'));
  }
  for (const entry of await journalEntriesLinkedTo(fyo, schemaName, name))
    out.push(
      await describeRecord(fyo, ModelNameEnum.JournalEntry, entry, 'linkedHere')
    );
  if (schemaName === ModelNameEnum.JournalEntry && doc?.yearMoveOf)
    for (const x of await liveYearMoves(fyo, String(doc.yearMoveOf)))
      if (x.after === name)
        out.push(await describeRecord(fyo, schemaName, x.name, 'linkedHere'));
  if (schemaName === ModelNameEnum.PurchaseInvoice) {
    const corrections = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name'],
      filters: { discountCorrectionOf: name },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    for (const c of corrections)
      out.push(
        await describeRecord(
          fyo,
          ModelNameEnum.JournalEntry,
          c.name,
          'correctedBy'
        )
      );
    for (const x of await liveYearMoves(fyo, name))
      out.push(
        await describeRecord(
          fyo,
          ModelNameEnum.JournalEntry,
          x.name,
          'partMovedBy'
        )
      );
  }
  return out;
}

/**
 * Issue 231 part 2 (lead): the figure a person types, as a plain number, or
 * null when it isn't one. Grouping is read either way: "1,000,000.50", and
 * as Vietnamese writes it, "1.000.000,50". A dot followed by groups of
 * exactly three digits groups ("1.000" is 1000); any other dot is a decimal
 * point ("1.5"). A lone comma before other than three digits is a decimal
 * comma ("12,5"). Spaces group too ("1 000 000").
 *
 * Sweep 12-19 item 39 (lead D8): with the page's language, one mark used
 * once before exactly three digits ("1.000", "1,000") is read the way that
 * language writes numbers: its decimal mark is a decimal ("1.000" is 1 on
 * en, "1,000" is 1 on vi and pl), any other mark groups. Every other form
 * reads the same in every language, and without a language (an agent's
 * call) nothing changes.
 */
export function amountOf(text: string, lang?: SearchLanguage): string | null {
  const t = text.replace(/\s/g, '');
  const sign = t.startsWith('-') ? '-' : '';
  const body = sign ? t.slice(1) : t;
  const once = /^\d{1,3}([.,])\d{3}$/.exec(body);
  if (lang && once)
    return (
      sign +
      (once[1] === DECIMAL_MARK[lang]
        ? body.replace(once[1], '.')
        : body.replace(once[1], ''))
    );
  let plain: string | null = null;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(body))
    plain = body.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(body))
    plain = body.replace(/,/g, '');
  else if (/^\d+(\.\d+)?$/.test(body)) plain = body;
  else if (/^\d+,\d+$/.test(body)) plain = body.replace(',', '.');
  return plain === null ? null : sign + plain;
}

/** The languages the pages write numbers in, and each one's decimal mark. */
export const SEARCH_LANGUAGES = ['en', 'vi', 'pl'] as const;
export type SearchLanguage = typeof SEARCH_LANGUAGES[number];
const DECIMAL_MARK: Record<SearchLanguage, string> = {
  en: '.',
  vi: ',',
  pl: ',',
};

/** The numeric field a type's records are searched by, and their party's. */
const SEARCH_FIELDS: Record<string, { amount: string | null; party: string }> =
  {
    [ModelNameEnum.SalesInvoice]: { amount: 'grandTotal', party: 'party' },
    [ModelNameEnum.PurchaseInvoice]: { amount: 'grandTotal', party: 'party' },
    [ModelNameEnum.Payment]: { amount: 'amount', party: 'party' },
    [ModelNameEnum.JournalEntry]: { amount: null, party: 'userRemark' },
    [BANK_LINE]: { amount: 'amount', party: 'counterparty' },
  };

/**
 * Issue 231 (Product/UX S3-1): the records of one type a journal entry may
 * link, for the picker: posted ones only (a bank line has no draft), newest
 * first, found by number, party (an entry: its remark) or amount (a bank
 * line's either way round). Each as describeRecord gives it.
 */
export async function linkCandidates(
  fyo: Fyo,
  schemaName: string,
  q: string,
  limit = 20,
  lang?: SearchLanguage
): Promise<RelatedRecord[]> {
  const fields = SEARCH_FIELDS[schemaName];
  if (!fields) return [];
  const posted: QueryFilter =
    schemaName === BANK_LINE ? {} : { submitted: true, cancelled: false };
  const text = q.trim();
  const tries: QueryFilter[] = [];
  if (!text) tries.push({});
  else {
    const like: [string, string] = ['like', `%${text.replace(/[%_]/g, '')}%`];
    tries.push({ name: like }, { [fields.party]: like });
    // Verdict v34 S2: a Currency is stored as text, the way fyo writes it
    // (pesa's `store`), so the figure given is written the same way; a
    // bank line's either way round.
    const figure = amountOf(text, lang);
    if (fields.amount && figure !== null) {
      const stored = (v: string) => fyo.pesa(v).store;
      const abs = figure.replace(/^-/, '');
      if (schemaName !== BANK_LINE)
        tries.push({ [fields.amount]: stored(figure) });
      else if (Number(abs) !== 0)
        // Issue 318: a line on an account in another currency has its amount
        // in `foreignAmount`, a number, and 0 in `amount`: 0 finds no line.
        tries.push(
          { [fields.amount]: ['in', [stored(abs), stored(`-${abs}`)]] },
          { foreignAmount: ['in', [Number(abs), -Number(abs)]] }
        );
    }
  }
  const found = new Map<string, string>();
  for (const filter of tries) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date'],
      filters: { ...posted, ...filter },
      orderBy: 'date',
      order: 'desc',
      limit,
    })) as { name: string; date: unknown }[];
    for (const r of rows) found.set(r.name, iso(r.date) ?? '');
  }
  const names = [...found.entries()]
    .sort((a, b) => b[1].localeCompare(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name]) => name);
  const out: RelatedRecord[] = [];
  for (const name of names)
    out.push(await describeRecord(fyo, schemaName, name, 'linked'));
  return out;
}
