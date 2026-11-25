/**
 * Pacioli (Spike 04 r2, lead decision 1): a party on journal-entry lines.
 *
 * A line on a Receivable or Payable account may name a party. It posts to
 * the ledger row's `party` (rows are kept apart per account and party) and
 * is part of the approval hash. The party counts in `Party.outstandingAmount`
 * (see journalOutstanding).
 *
 * Refused:
 * - a party on any other account (`JOURNAL_PARTY_NOT_ALLOWED`);
 * - a party whose role does not fit the account (`PARTY_ROLE_MISMATCH`): a
 *   receivable needs a Customer (or Both), a payable a Supplier (or Both).
 *   A customer advance sits on 131 and a supplier advance on 331, so the
 *   account, not the sign, decides; a party that is both needs role Both.
 * - an unknown party (`PARTY_NOT_FOUND`).
 *
 * Lines without a party, and existing entries, are unchanged.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';

export class JournalPartyError extends ValidationError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'JournalPartyError';
  }
}

const ROLES: Record<string, string[]> = {
  [AccountTypeEnum.Receivable]: ['Customer', 'Both'],
  [AccountTypeEnum.Payable]: ['Supplier', 'Both'],
};

export async function validateJournalParties(entry: Doc) {
  const fyo = entry.fyo;
  for (const line of (entry.accounts ?? []) as Doc[]) {
    const party = line.party as string | undefined;
    if (!party) {
      continue;
    }

    const account = line.account as string;
    const label = `${entry.name ?? 'Journal entry'} row ${String(
      line.idx ?? ''
    )} (${account})`;
    const accountType = (await fyo.getValue(
      ModelNameEnum.Account,
      account,
      'accountType'
    )) as string | undefined;
    const allowed = ROLES[accountType ?? ''];
    if (!allowed) {
      throw new JournalPartyError(
        'JOURNAL_PARTY_NOT_ALLOWED',
        `${label}: a party is allowed only on a Receivable or Payable ` +
          `account; this one is ${accountType || 'neither'}.`
      );
    }

    if (!(await fyo.db.exists(ModelNameEnum.Party, party))) {
      throw new JournalPartyError(
        'PARTY_NOT_FOUND',
        `${label}: party ${party} does not exist.`
      );
    }

    const role = (await fyo.getValue(ModelNameEnum.Party, party, 'role')) as
      | string
      | undefined;
    if (!allowed.includes(role ?? '')) {
      throw new JournalPartyError(
        'PARTY_ROLE_MISMATCH',
        `${label}: ${party} is a ${role || 'party without a role'}; a ` +
          `${String(accountType)} account takes a ${allowed.join(
            ' or '
          )} party. ` +
          `Set the party's role to Both if it is a customer and a supplier.`
      );
    }
  }
}

/** The distinct parties named on the entry's lines. */
export function journalParties(entry: Doc): string[] {
  return [
    ...new Set(
      ((entry.accounts ?? []) as Doc[])
        .map((line) => line.party as string | undefined)
        .filter((p): p is string => !!p)
    ),
  ];
}

/**
 * A party's balance from its live journal-entry ledger rows: on receivable
 * accounts debit − credit (what it owes), on payable accounts credit − debit
 * (what is owed to it).
 */
export async function journalOutstanding(
  fyo: Fyo,
  party: string
): Promise<{ receivable: Money; payable: Money }> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: {
      party,
      referenceType: ModelNameEnum.JournalEntry,
      reverted: false,
    },
  })) as { account: string; debit: string; credit: string }[];

  let receivable = fyo.pesa(0);
  let payable = fyo.pesa(0);
  const types = new Map<string, string | undefined>();
  for (const row of rows) {
    if (!types.has(row.account)) {
      types.set(
        row.account,
        (await fyo.getValue(
          ModelNameEnum.Account,
          row.account,
          'accountType'
        )) as string | undefined
      );
    }

    const net = fyo.pesa(row.debit ?? 0).sub(row.credit ?? 0);
    const type = types.get(row.account);
    if (type === AccountTypeEnum.Receivable) {
      receivable = receivable.add(net);
    } else if (type === AccountTypeEnum.Payable) {
      payable = payable.sub(net);
    }
  }

  return { receivable, payable };
}

/** Refreshes the outstanding amount of every party on the entry. */
export async function updateJournalParties(entry: Doc) {
  for (const party of journalParties(entry)) {
    const doc = await entry.fyo.doc.getDoc(ModelNameEnum.Party, party);
    await (
      doc as Doc & { updateOutstandingAmount(): Promise<void> }
    ).updateOutstandingAmount();
  }
}
