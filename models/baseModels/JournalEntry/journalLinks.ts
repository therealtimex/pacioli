/**
 * Issue 231: a journal entry linked to the Pacioli records it adjusts,
 * accrues, reverses or reclassifies (a sales or purchase invoice or note, a
 * payment, another journal entry, a bank line).
 *
 * The record is a child table `links` (schema JournalEntryLink:
 * `linkedType`, `linkedName`). `linkedName` is Data, not a DynamicLink: a
 * link from a journal entry's table back to invoices, payments or journal
 * entries would close a cycle of links (schemas/tests/testLinkCycles), as
 * issue 229's `heldTaxOf`. So the record is checked here instead.
 *
 * - Links are evidence the approver reads, so they are signed with the
 *   entry, only when set (models/posting/postingContent.ts `links`): a link
 *   added, removed or changed after the request makes the approval stale,
 *   and every entry signed before keeps its hash.
 * - A posted entry keeps its links (`JOURNAL_LINKS_POSTED`), as it keeps
 *   its source files: what was signed stays what was posted. More evidence
 *   comes with a new entry (a reversal, a correction) that links this one.
 * - One way to say a thing: an invoice a line of the entry settles
 *   (`referenceType` / `referenceName`) and the bank line the entry was
 *   drafted from or is reconciled with (`BankStatementLine.journalEntry`)
 *   already say how they are related; linking them again is refused, and
 *   the readers show them as related anyway.
 *
 * Refused, with a code:
 * - `JOURNAL_LINK_INCOMPLETE`: a row without its type or its record;
 * - `JOURNAL_LINK_TYPE`: not one of LINKED_TYPES;
 * - `JOURNAL_LINK_TOO_MANY`: more than MAX_JOURNAL_LINKS;
 * - `JOURNAL_LINK_SELF`: the entry itself;
 * - `JOURNAL_LINK_TWICE`: the same record twice;
 * - `JOURNAL_LINK_NOT_FOUND`: no such record;
 * - `JOURNAL_LINK_DRAFT`: a draft (it could be discarded, leaving the link
 *   naming nothing); posted and cancelled records may be linked;
 * - `JOURNAL_LINK_SETTLED_BY_LINE`: an invoice a line of the entry names
 *   (settles it, or a revaluation's line revalues it);
 * - `JOURNAL_LINK_BANK_LINE`: the entry's own bank line;
 * - `JOURNAL_LINK_CORRECTS`: the purchase invoice the entry is a discount
 *   correction of (issue 221's `discountCorrectionOf` already relates them);
 * - `JOURNAL_LINKS_POSTED`: the links of an entry stored as submitted
 *   changed.
 */
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';

export const LINKED_TYPES = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
  ModelNameEnum.Payment,
  ModelNameEnum.JournalEntry,
  'BankStatementLine',
] as string[];

/** Submittable: a draft of these can't be linked. */
const SUBMITTABLE = new Set<string>([
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
  ModelNameEnum.Payment,
  ModelNameEnum.JournalEntry,
]);

export const MAX_JOURNAL_LINKS = 20;

export class JournalLinkError extends ValidationError {
  code: string;
  /** The row of `links` the refusal is about, when it is one row's. */
  row?: number;

  constructor(code: string, message: string, row?: number) {
    super(message);
    this.name = 'JournalLinkError';
    this.code = code;
    if (row !== undefined) this.row = row;
  }
}

export interface JournalLink {
  linkedType: string;
  linkedName: string;
}

/** The entry's links as stored, sorted by type, then name. */
export function journalLinksOf(doc: Doc): JournalLink[] {
  return ((doc.links as Doc[] | undefined) ?? [])
    .map((row) => ({
      linkedType: String(row.linkedType ?? ''),
      linkedName: String(row.linkedName ?? ''),
    }))
    .sort((a, b) =>
      a.linkedType === b.linkedType
        ? cmp(a.linkedName, b.linkedName)
        : cmp(a.linkedType, b.linkedType)
    );
}

function cmp(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

const key = (l: JournalLink) => `${l.linkedType}\u0000${l.linkedName}`;

function rowLabel(entry: Doc, i: number) {
  return `${String(entry.name ?? 'Journal entry')} link ${i + 1}`;
}

/** A record's words: "Sales invoice SINV-1001". */
function recordWords(type: string, name: string) {
  const words: Record<string, string> = {
    SalesInvoice: 'Sales invoice',
    PurchaseInvoice: 'Purchase invoice',
    Payment: 'Payment',
    JournalEntry: 'Journal entry',
    BankStatementLine: 'Bank line',
  };
  return `${words[type] ?? type} ${name}`;
}

/**
 * Checks the links of a draft entry (validate, every save and the submit's
 * sync). An entry stored as submitted is held by assertJournalLinksKept.
 */
export async function validateJournalLinks(entry: Doc): Promise<void> {
  const rows = (entry.links as Doc[] | undefined) ?? [];
  if (!rows.length) return;
  const fyo = entry.fyo;

  if (rows.length > MAX_JOURNAL_LINKS) {
    throw new JournalLinkError(
      'JOURNAL_LINK_TOO_MANY',
      `${String(entry.name ?? 'Journal entry')}: at most ` +
        `${MAX_JOURNAL_LINKS} linked records (${rows.length} given).`
    );
  }

  const settled = new Map<string, number>();
  for (const line of (entry.accounts as Doc[] | undefined) ?? []) {
    if (line.referenceType && line.referenceName)
      settled.set(
        key({
          linkedType: String(line.referenceType),
          linkedName: String(line.referenceName),
        }),
        typeof line.idx === 'number' ? line.idx + 1 : 0
      );
  }

  const seen = new Set<string>();
  for (const [i, row] of rows.entries()) {
    const label = rowLabel(entry, i);
    const type = typeof row.linkedType === 'string' ? row.linkedType : '';
    const name =
      typeof row.linkedName === 'string' ? row.linkedName.trim() : '';
    // Verdict v31 S4-1: stored and signed as found, without spaces around.
    if (name && row.linkedName !== name) row.linkedName = name;
    if (!type || !name) {
      throw new JournalLinkError(
        'JOURNAL_LINK_INCOMPLETE',
        `${label}: a linked record needs both its type and its name.`,
        i
      );
    }
    if (!LINKED_TYPES.includes(type)) {
      throw new JournalLinkError(
        'JOURNAL_LINK_TYPE',
        `${label}: a journal entry can be linked to a sales or purchase ` +
          `invoice, a payment, another journal entry or a bank line, not ` +
          `a ${type}.`,
        i
      );
    }
    const words = recordWords(type, name);
    if (type === ModelNameEnum.JournalEntry && name === entry.name) {
      throw new JournalLinkError(
        'JOURNAL_LINK_SELF',
        `${label}: an entry can't be linked to itself.`,
        i
      );
    }
    const k = key({ linkedType: type, linkedName: name });
    if (seen.has(k)) {
      throw new JournalLinkError(
        'JOURNAL_LINK_TWICE',
        `${label}: ${words} is linked already.`,
        i
      );
    }
    seen.add(k);

    // Lead (verdict v33 S4): issue 221's correction entry already names the
    // invoice it corrects; the same invoice isn't linked a second time.
    if (
      type === ModelNameEnum.PurchaseInvoice &&
      entry.discountCorrectionOf === name
    ) {
      throw new JournalLinkError(
        'JOURNAL_LINK_CORRECTS',
        `${label}: the entry corrects ${words}'s discount, which already ` +
          `relates them; it isn't linked a second time.`,
        i
      );
    }

    // Issue 301: the same for the bill whose part it moves to a later year,
    // and for the entry it follows.
    if (
      (type === ModelNameEnum.PurchaseInvoice && entry.yearMoveOf === name) ||
      (type === ModelNameEnum.JournalEntry && entry.yearMoveAfter === name)
    ) {
      throw new JournalLinkError(
        'JOURNAL_LINK_CORRECTS',
        `${label}: the entry moves a part of a bill to a later year, which ` +
          `already relates it to ${words}; it isn't linked a second time.`,
        i
      );
    }

    const line = settled.get(k);
    if (line !== undefined) {
      throw new JournalLinkError(
        'JOURNAL_LINK_SETTLED_BY_LINE',
        `${label}: line ${line} of the entry names ${words} (it settles or ` +
          `revalues it), which already relates them; it isn't linked a ` +
          `second time.`,
        i
      );
    }

    if (!(await fyo.db.exists(type, name))) {
      throw new JournalLinkError(
        'JOURNAL_LINK_NOT_FOUND',
        `${label}: there is no ${words}.`,
        i
      );
    }

    if (SUBMITTABLE.has(type)) {
      const [stored] = (await fyo.db.getAllRaw(type, {
        fields: ['submitted', 'cancelled'],
        filters: { name },
      })) as { submitted?: unknown; cancelled?: unknown }[];
      if (!stored?.submitted && !stored?.cancelled) {
        throw new JournalLinkError(
          'JOURNAL_LINK_DRAFT',
          `${label}: ${words} is a draft, which can still be discarded. ` +
            `Link it once it is posted.`,
          i
        );
      }
    } else if (entry.name) {
      const [line] = (await fyo.db.getAllRaw('BankStatementLine', {
        fields: ['journalEntry'],
        filters: { name },
      })) as { journalEntry?: unknown }[];
      if (line?.journalEntry && line.journalEntry === entry.name) {
        throw new JournalLinkError(
          'JOURNAL_LINK_BANK_LINE',
          `${label}: ${words} names this entry already (the entry was ` +
            `drafted from it or it is reconciled with it); it isn't ` +
            `linked a second time.`,
          i
        );
      }
    }
  }
}

/**
 * Throws if an entry stored as submitted would gain, lose or change links
 * (`JOURNAL_LINKS_POSTED`). A draft may change them freely.
 */
export async function assertJournalLinksKept(entry: Doc): Promise<void> {
  if (!entry.fieldMap?.links || !entry.name) return;
  const fyo = entry.fyo;
  if (!(await fyo.db.exists(entry.schemaName, entry.name))) return;
  const [stored] = (await fyo.db.getAllRaw(entry.schemaName, {
    fields: ['submitted'],
    filters: { name: entry.name },
  })) as { submitted?: unknown }[];
  if (!stored?.submitted) return;

  const before = (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryLink, {
      fields: ['linkedType', 'linkedName'],
      filters: { parent: entry.name, parentSchemaName: entry.schemaName },
    })) as unknown as JournalLink[]
  )
    .map(key)
    .sort();
  const now = journalLinksOf(entry).map(key).sort();
  if (before.join('\n') !== now.join('\n')) {
    throw new JournalLinkError(
      'JOURNAL_LINKS_POSTED',
      `${entry.schemaName} ${entry.name} is posted: its linked records are ` +
        `the ones its approval signed and can't change. A new entry (a ` +
        `reversal or a correction) can link it.`
    );
  }
}

/**
 * The journal entries linked to a record (its "linked here"), any state,
 * sorted by name. Reads the link rows; never the entries' own content.
 */
export async function journalEntriesLinkedTo(
  fyo: Doc['fyo'],
  linkedType: string,
  linkedName: string
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryLink, {
    fields: ['parent'],
    filters: {
      linkedType,
      linkedName,
      parentSchemaName: ModelNameEnum.JournalEntry,
    },
  })) as { parent: string }[];
  return [...new Set(rows.map((r) => String(r.parent)))].sort();
}
