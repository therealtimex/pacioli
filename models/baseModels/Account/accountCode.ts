/**
 * Pacioli (Spike 04 / WP1.1, WP1.2): accounts by code, and sub-accounts.
 *
 * A chart pack stores each account's number in `Account.accountNumber`
 * (Vietnam: the TT133 code, e.g. `1121`, `33311`). Sub-accounts such as
 * `1121-01`, `3388-02` or `642280` are created under any account, standard or
 * not, and are never part of a pack.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import {
  Repointed,
  repointReferences,
} from 'models/Transactional/groupAccounts';

export class AccountError extends ValidationError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'AccountError';
  }
}

export interface AccountByCode {
  name: string;
  accountNumber: string;
  parentAccount: string | null;
  isGroup: boolean;
  rootType: string;
  accountType: string | null;
  currency: string | null;
}

const FIELDS = [
  'name',
  'accountNumber',
  'parentAccount',
  'isGroup',
  'rootType',
  'accountType',
  'currency',
];

function toAccount(row: Record<string, unknown>): AccountByCode {
  return {
    name: row.name as string,
    accountNumber: (row.accountNumber as string) ?? '',
    parentAccount: (row.parentAccount as string) || null,
    isGroup: !!row.isGroup,
    rootType: row.rootType as string,
    accountType: (row.accountType as string) || null,
    currency: (row.currency as string) || null,
  };
}

export async function getAccountByCode(
  fyo: Fyo,
  code: string
): Promise<AccountByCode | null> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: FIELDS,
    filters: { accountNumber: code.trim() },
    limit: 1,
  })) as Record<string, unknown>[];
  return row ? toAccount(row) : null;
}

/** An account by code, or else by name. */
export async function findAccount(
  fyo: Fyo,
  codeOrName: string
): Promise<AccountByCode | null> {
  const byCode = await getAccountByCode(fyo, codeOrName);
  if (byCode) {
    return byCode;
  }

  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: FIELDS,
    filters: { name: codeOrName },
    limit: 1,
  })) as Record<string, unknown>[];
  return row ? toAccount(row) : null;
}

export interface SubAccountInput {
  /** The parent's code (`1121`) or account name. */
  parent: string;
  /** The sub-account's code, e.g. `1121-01`. */
  code: string;
  name: string;
  /** For a foreign-currency account, e.g. `USD`. */
  currency?: string | null;
}

export interface SubAccountResult {
  name: string;
  accountNumber: string;
  parentAccount: string;
  created: boolean;
  /** The parent was a leaf without postings and is now a group. */
  parentMadeGroup: boolean;
  /**
   * Pacioli (lead r10 item 2): when the parent was made a group, what named
   * it: settings and masters moved to the new sub-account (`moved`), a tax
   * template a posted invoice uses left (`kept`), drafts listed and not
   * touched (`drafts`; refused at submit until changed).
   */
  repointed?: Repointed;
}

/**
 * Creates `<code> - <name>` under `parent`, with the parent's root type and
 * account type. Idempotent: the same code, name and parent again creates
 * nothing. The one change made to the parent: a leaf with no ledger rows
 * becomes a group. A parent with ledger rows of its own is refused, since
 * its rows would then sit on a group.
 */
export async function createSubAccount(
  fyo: Fyo,
  input: SubAccountInput
): Promise<SubAccountResult> {
  const code = (input.code ?? '').trim();
  const label = (input.name ?? '').trim();
  if (!code || !label) {
    throw new AccountError(
      'VALIDATION_ERROR',
      'A sub-account needs a code and a name.'
    );
  }

  const parent = await findAccount(fyo, input.parent);
  if (!parent) {
    throw new AccountError(
      'ACCOUNT_NOT_FOUND',
      `Parent account ${input.parent} does not exist.`
    );
  }

  const name = `${code} - ${label}`;
  const existing = await getAccountByCode(fyo, code);
  if (existing) {
    if (existing.name === name && existing.parentAccount === parent.name) {
      if (
        input.currency !== undefined &&
        (input.currency || null) !== existing.currency
      ) {
        throw new AccountError(
          'ACCOUNT_CODE_CONFLICT',
          `Account ${code} exists with currency ${existing.currency ?? 'none'}.`
        );
      }

      return {
        name,
        accountNumber: code,
        parentAccount: parent.name,
        created: false,
        parentMadeGroup: false,
      };
    }

    throw new AccountError(
      'ACCOUNT_CODE_CONFLICT',
      `Account ${code} exists as "${existing.name}" under ` +
        `"${existing.parentAccount ?? '-'}"; not "${name}" under "${
          parent.name
        }".`
    );
  }

  if (await fyo.db.exists(ModelNameEnum.Account, name)) {
    throw new AccountError(
      'ACCOUNT_CODE_CONFLICT',
      `An account named "${name}" exists with another code.`
    );
  }

  let parentMadeGroup = false;
  if (!parent.isGroup) {
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
      filters: { account: parent.name },
      limit: 1,
    })) as { name: string }[];
    if (row) {
      throw new AccountError(
        'ACCOUNT_HAS_POSTINGS',
        `${parent.name} has ledger rows of its own, so it cannot hold ` +
          `sub-accounts.`
      );
    }

    await fyo.db.update(ModelNameEnum.Account, {
      name: parent.name,
      isGroup: true,
    });
    parentMadeGroup = true;
  }

  const currency = input.currency ?? parent.currency ?? null;
  if (currency && !(await fyo.db.exists(ModelNameEnum.Currency, currency))) {
    throw new AccountError(
      'VALIDATION_ERROR',
      `Currency ${currency} does not exist.`
    );
  }

  const doc = fyo.doc.getNewDoc(ModelNameEnum.Account, {
    name,
    parentAccount: parent.name,
    rootType: parent.rootType,
    accountType: parent.accountType ?? '',
    isGroup: false,
    accountNumber: code,
    currency,
  });
  await doc.sync();

  const repointed = parentMadeGroup
    ? await repointReferences(fyo, parent.name, name)
    : undefined;

  return {
    name,
    accountNumber: code,
    parentAccount: parent.name,
    created: true,
    parentMadeGroup,
    ...(repointed ? { repointed } : {}),
  };
}
