/**
 * Pacioli (#18 follow-up, lead core2-task r9 item 1): a group account holds
 * accounts, not entries. Frappe Books filters groups out of the account
 * pickers but never refused one at posting, so a line, a setting (stock in
 * hand, cost of goods sold, round off) or an import could post into one.
 *
 * - `assertNoGroupAccounts`: called by `LedgerPosting.post()` for every
 *   posting document (POSTING_SCHEMAS) before anything is written. It names
 *   the account and where the document took it from. A reversal (cancel) is
 *   not refused, so an entry already on a group can still be undone.
 * - `entriesOnGroupAccounts`: a read-only list of live ledger entries on
 *   accounts that are groups now. Nothing is changed.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';

export class GroupAccountError extends ValidationError {
  code = 'GROUP_ACCOUNT_POSTING' as const;
  accounts: string[];
  constructor(message: string, accounts: string[]) {
    super(message);
    this.name = 'GroupAccountError';
    this.accounts = accounts;
  }
}

/** Where a document names an account: its fields and its table rows. */
function placesOf(doc: Doc, account: string): string[] {
  const places: string[] = [];
  for (const field of doc.schema.fields) {
    if (
      field.fieldtype === 'Link' &&
      field.target === ModelNameEnum.Account &&
      doc[field.fieldname] === account
    ) {
      places.push(`field ${field.label ?? field.fieldname}`);
    }
    if (field.fieldtype !== 'Table') {
      continue;
    }
    const rows = (doc[field.fieldname] ?? []) as Doc[];
    rows.forEach((row, i) => {
      for (const rf of row.schema?.fields ?? []) {
        if (
          rf.fieldtype === 'Link' &&
          rf.target === ModelNameEnum.Account &&
          row[rf.fieldname] === account
        ) {
          places.push(
            `${field.label ?? field.fieldname} row ${i + 1} (${
              rf.label ?? rf.fieldname
            })`
          );
        }
      }
    });
  }
  return places;
}

export async function assertNoGroupAccounts(
  fyo: Fyo,
  doc: Doc,
  accounts: string[]
): Promise<void> {
  const names = [...new Set(accounts.filter(Boolean))];
  if (!names.length) {
    return;
  }
  const groups = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { name: ['in', names], isGroup: true },
    })) as { name: string }[]
  ).map((r) => r.name);
  if (!groups.length) {
    return;
  }
  const parts = groups.map((g) => {
    const places = placesOf(doc, g);
    const where = places.length
      ? places.join(', ')
      : 'not on a line: from a setting (e.g. Inventory Settings or the round-off account)';
    return `${g} (${where})`;
  });
  throw new GroupAccountError(
    `${doc.schemaName} ${String(doc.name ?? '')} posts to ${
      groups.length === 1 ? 'a group account' : 'group accounts'
    }: ${parts.join('; ')}. A group holds accounts, not entries: use one of ` +
      `its accounts. Nothing was posted.`,
    groups
  );
}

export interface EntryOnGroupAccount {
  account: string;
  referenceType: string;
  referenceName: string;
  debit: string;
  credit: string;
}

/**
 * Live ledger entries (not reverted) on accounts that are groups now, one
 * row per document and account, oldest first. Read-only.
 */
export async function entriesOnGroupAccounts(
  fyo: Fyo
): Promise<EntryOnGroupAccount[]> {
  const groups = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { isGroup: true },
    })) as { name: string }[]
  ).map((r) => r.name);
  if (!groups.length) {
    return [];
  }
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'referenceType',
      'referenceName',
      'debit',
      'credit',
      'reverted',
    ],
    filters: { account: ['in', groups] },
    orderBy: 'date',
    order: 'asc',
  })) as Record<string, unknown>[];
  const out = new Map<string, EntryOnGroupAccount>();
  for (const r of rows) {
    if (Number(r.reverted)) {
      continue;
    }
    const key = `${String(r.referenceType)}\u0000${String(
      r.referenceName
    )}\u0000${String(r.account)}`;
    const e = out.get(key) ?? {
      account: String(r.account),
      referenceType: String(r.referenceType),
      referenceName: String(r.referenceName),
      debit: '0',
      credit: '0',
    };
    e.debit = fyo.pesa(e.debit).add(String(r.debit ?? 0)).store;
    e.credit = fyo.pesa(e.credit).add(String(r.credit ?? 0)).store;
    out.set(key, e);
  }
  return [...out.values()];
}
