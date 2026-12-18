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
 * - `linkedHere`: a journal entry that links this record.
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
import { ModelNameEnum } from 'models/types';
import { moneyToString } from './money';

export type RelatedHow =
  | 'linked'
  | 'settles'
  | 'revalues'
  | 'bankLine'
  | 'linkedHere';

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
   * an entry's debits, a bank line's amount), in `currency`. */
  total: string | null;
  currency: string | null;
  isReturn?: boolean;
  /** A journal entry's type, a payment's type. */
  kind?: string | null;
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
        'paymentType',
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
      total: moneyToString(fyo.pesa((r.amount as string) ?? 0)),
      currency: company,
      kind: (r.paymentType as string) ?? null,
    };
  }
  if (schemaName === ModelNameEnum.JournalEntry) {
    const [r] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['date', 'entryType', 'submitted', 'cancelled'],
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
    };
  }
  if (schemaName === BANK_LINE) {
    const [r] = (await fyo.db.getAllRaw(BANK_LINE, {
      fields: ['date', 'amount', 'currency', 'counterparty'],
      filters: { name },
    })) as Record<string, unknown>[];
    if (!r) return missing;
    return {
      ...base,
      status: 'posted',
      date: iso(r.date),
      party: (r.counterparty as string) || null,
      total: moneyToString(fyo.pesa((r.amount as string) ?? 0)),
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
  return out;
}
