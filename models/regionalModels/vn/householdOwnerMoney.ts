/**
 * Pacioli (issue 138, VN-5, task vn9): a Vietnamese household business
 * owner's own money, kept apart from the business's costs and revenue.
 *
 * Decree 68/2026 Art. 6(2) (Công báo 152, 19/03/2026) names what is never
 * deductible: (a) costs not related to the business; (c) the pay of the
 * owner and household members, *except their compulsory insurance*; (g)
 * personal and family spending, which is to be tracked apart.
 *
 * - **Accounts.** What the owner puts in is 4111, the chart's own. What
 *   they take out is `4111-01 - Chủ hộ rút vốn, chi tiêu riêng`, made on
 *   first use beside 4111 (a leaf that may have postings, so never made a
 *   group), as the cooperative's accounts are. Both are found again by
 *   AccountingSettings links (`ownerCapitalAccount`, `ownerDrawsAccount`),
 *   never by name. Nothing is drafted for them at the year end (the
 *   accountant's VN-Q5 a).
 * - **The kind** of an entry (`JournalEntry.householdOwnerMoney`) is set
 *   when create_draft_household_owner_money drafts it, is signed with the
 *   approval (models/posting/postingContent.ts shape 9), and is fixed once
 *   the entry is written. An entry that carries one must be what the kind
 *   says: cash or bank on one line, the owner's account on the other, the
 *   right way round, in a household on its date. So no other writer can
 *   put a kind on an entry it doesn't describe.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import {
  CooperativeAccountError,
  ensureBesideLeaf,
} from 'models/cooperative/accounts';
import { withDbTransaction } from 'models/dbTransaction';
import { organizationTypeOn } from 'models/organizationType';
import { calendarDateString } from 'models/posting/postingContent';
import {
  OWNER_CAPITAL_FIELD,
  OWNER_DRAWS_FIELD,
} from 'models/soleProprietor/accounts';
import { settingName } from 'models/statements/classification';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';

export const OWNER_MONEY_FIELD = 'householdOwnerMoney';
export const HOUSEHOLD_CAPITAL_LEAF = '4111';
export const HOUSEHOLD_DRAWS_LABEL = 'Chủ hộ rút vốn, chi tiêu riêng';

export const OWNER_MONEY_KINDS = [
  'putIn',
  'takenOut',
  'personalSpending',
  'ownerPay',
] as const;
export type OwnerMoneyKind = typeof OWNER_MONEY_KINDS[number];
export const isOwnerMoneyKind = (v: unknown): v is OwnerMoneyKind =>
  OWNER_MONEY_KINDS.includes(v as OwnerMoneyKind);

/** The point of Decree 68/2026 Art. 6(2) that keeps each kind out of costs. */
export const OWNER_MONEY_RULE: Record<OwnerMoneyKind, 'a' | 'c' | 'g' | null> =
  { putIn: null, takenOut: 'a', personalSpending: 'g', ownerPay: 'c' };

/** The remark's start, and what S2e-HKD calls the row. */
export const OWNER_MONEY_REMARK: Record<
  OwnerMoneyKind,
  { en: string; vi: string; pl: string }
> = {
  putIn: {
    vi: 'Chủ hộ góp vốn',
    en: 'Owner put money in',
    pl: 'Wpłata właściciela',
  },
  takenOut: {
    vi: 'Chủ hộ rút tiền',
    en: 'Owner took money out',
    pl: 'Wypłata właściciela',
  },
  personalSpending: {
    vi: 'Chi tiêu cá nhân, gia đình',
    en: 'Personal and family spending',
    pl: 'Wydatki osobiste i rodzinne',
  },
  ownerPay: {
    vi: 'Tiền công của chủ hộ, thành viên hộ',
    en: 'Pay to the owner or household members',
    pl: 'Wynagrodzenie właściciela lub członków gospodarstwa',
  },
};

export class HouseholdOwnerMoneyError extends ValidationError {
  code: string;
  constructor(
    code: string,
    message: string,
    more: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'HouseholdOwnerMoneyError';
    this.code = code;
    this.more = { code, ...more };
  }
}

interface AccountRow {
  name: string;
  accountNumber: string | null;
  accountType: string | null;
  rootType: string;
  isGroup: boolean;
  disabled: boolean;
}

async function accountRows(fyo: Fyo): Promise<AccountRow[]> {
  const raw = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: [
      'name',
      'accountNumber',
      'accountType',
      'rootType',
      'isGroup',
      'disabled',
    ],
  })) as Record<string, unknown>[];
  return raw.map((r) => ({
    name: String(r.name),
    accountNumber: (r.accountNumber as string) || null,
    accountType: (r.accountType as string) || null,
    rootType: String(r.rootType ?? ''),
    isGroup: Boolean(r.isGroup),
    disabled: Boolean(r.disabled),
  }));
}

export interface HouseholdOwnerAccounts {
  capital: string | null;
  draws: string | null;
}

const linkOf = async (fyo: Fyo, field: string) =>
  ((await fyo.getValue(ModelNameEnum.AccountingSettings, field)) as
    | string
    | undefined) || null;

/**
 * The owner's accounts: by their links, or 4111 itself while no link is
 * set (entries made straight on it count). `draws` is null until first use.
 */
export async function householdOwnerAccounts(
  fyo: Fyo
): Promise<HouseholdOwnerAccounts> {
  const rows = await accountRows(fyo);
  const has = (n: string | null) =>
    n && rows.some((r) => r.name === n) ? n : null;
  const leaf = rows.find(
    (r) => r.accountNumber === HOUSEHOLD_CAPITAL_LEAF && !r.isGroup
  );
  return {
    capital: has(await linkOf(fyo, OWNER_CAPITAL_FIELD)) ?? leaf?.name ?? null,
    draws: has(await linkOf(fyo, OWNER_DRAWS_FIELD)),
  };
}

/**
 * The owner's two accounts, the withdrawals one made when there is none,
 * with their links and its classification (capital / distributions).
 * Idempotent, in one transaction; existing entries never move.
 */
export async function ensureHouseholdOwnerAccounts(
  fyo: Fyo
): Promise<{ capital: string; draws: string; created: string | null }> {
  return withDbTransaction(fyo, async () => {
    const rows = await accountRows(fyo);
    const usable = (name: string | null, what: string) => {
      const r = name ? rows.find((x) => x.name === name) : undefined;
      if (!r)
        throw new HouseholdOwnerMoneyError(
          'OWNER_ACCOUNT_MISSING',
          `${what} goes with account ${HOUSEHOLD_CAPITAL_LEAF}, and this company has none that entries can be posted to. Add it to the chart of accounts first. Nothing was drafted.`
        );
      if (r.disabled)
        throw new HouseholdOwnerMoneyError(
          'OWNER_ACCOUNT_CLOSED',
          `The account for ${what}, ${r.name}, is closed. Open it again in the chart of accounts first. Nothing was drafted.`,
          { account: r.name }
        );
      return r.name;
    };
    const now = await householdOwnerAccounts(fyo);
    const capital = usable(now.capital, "the owner's capital");
    let draws = now.draws;
    let created: string | null = null;
    if (draws) usable(draws, 'what the owner takes out');
    else {
      try {
        const a = await ensureBesideLeaf(
          fyo,
          HOUSEHOLD_CAPITAL_LEAF,
          HOUSEHOLD_DRAWS_LABEL,
          'what the owner takes out'
        );
        draws = a.name;
        if (a.created) created = a.name;
      } catch (e) {
        if (!(e instanceof CooperativeAccountError)) throw e;
        // Its words name a cooperative: said again for a household.
        throw new HouseholdOwnerMoneyError(
          e.code === 'ACCOUNT_CLOSED'
            ? 'OWNER_ACCOUNT_CLOSED'
            : 'OWNER_ACCOUNT_MISSING',
          e.code === 'ACCOUNT_CLOSED'
            ? `The account for what the owner takes out, ${
                e.facts.account ?? ''
              }, is closed. Open it again in the chart of accounts first. Nothing was drafted.`
            : `What the owner takes out goes beside account ${HOUSEHOLD_CAPITAL_LEAF}, and this company has none. Add it to the chart of accounts first. Nothing was drafted.`,
          e.facts
        );
      }
    }
    const settings = fyo.singles.AccountingSettings!;
    if ((await linkOf(fyo, OWNER_CAPITAL_FIELD)) !== capital)
      await settings.setAndSync(OWNER_CAPITAL_FIELD, capital);
    if ((await linkOf(fyo, OWNER_DRAWS_FIELD)) !== draws)
      await settings.setAndSync(OWNER_DRAWS_FIELD, draws);
    const name = settingName('equity', draws);
    if (!(await fyo.db.exists(ModelNameEnum.StatementClassification, name)))
      await fyo.doc
        .getNewDoc(ModelNameEnum.StatementClassification, {
          name,
          statement: 'equity',
          account: draws,
          component: 'capital',
          movement: 'distributions',
        })
        .sync();
    return { capital, draws, created };
  });
}

/**
 * JournalEntry.validate: the kind is fixed once the entry is written, and
 * an entry that carries one is what the kind says.
 */
export async function validateHouseholdOwnerMoney(doc: Doc): Promise<void> {
  const { fyo } = doc;
  if (!fyo.getField(ModelNameEnum.JournalEntry, OWNER_MONEY_FIELD)) return;
  const kind = (doc[OWNER_MONEY_FIELD] as string | null | undefined) || null;
  const [stored] = (
    doc.name
      ? await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
          fields: [OWNER_MONEY_FIELD, 'submitted'],
          filters: { name: doc.name },
        })
      : []
  ) as Record<string, unknown>[];
  if (stored && ((stored[OWNER_MONEY_FIELD] as string) || null) !== kind)
    throw new HouseholdOwnerMoneyError(
      'OWNER_MONEY_KIND_LOCKED',
      `${String(
        doc.name
      )}: what it says about the owner's money can't change once the entry is written. ${
        stored.submitted
          ? 'Cancel it, with its own approval, and draft it again'
          : 'Discard the draft and draft it again'
      }. Nothing was changed.`
    );
  if (!kind || stored?.submitted) return;

  const refuse = (message: string) => {
    throw new HouseholdOwnerMoneyError(
      'OWNER_MONEY_ENTRY_INVALID',
      `${message} Nothing was saved.`,
      { kind }
    );
  };
  if (!isOwnerMoneyKind(kind))
    return refuse(`"${kind}" is not a kind of the owner's money.`);
  const day = calendarDateString(doc.date);
  if (!day || (await organizationTypeOn(fyo, day)) !== 'household')
    return refuse(
      `Only a household business's entry records the owner's money, and this company isn't one on ${
        day ?? 'that day'
      }.`
    );
  const { capital, draws } = await householdOwnerAccounts(fyo);
  const owner = kind === 'putIn' ? capital : draws;
  const types = new Map(
    (await accountRows(fyo)).map((r) => [r.name, r.accountType])
  );
  const rows = (doc.accounts as Doc[] | undefined) ?? [];
  const debits = rows.filter((r) => !(r.debit as Money).isZero());
  const credits = rows.filter((r) => !(r.credit as Money).isZero());
  const isCash = (r: Doc) =>
    ['Cash', 'Bank'].includes(types.get(String(r.account)) ?? '');
  const isOwner = (r: Doc) => r.account === owner;
  const ok =
    rows.length === 2 &&
    debits.length === 1 &&
    credits.length === 1 &&
    (kind === 'putIn'
      ? isCash(debits[0]) && isOwner(credits[0])
      : isOwner(debits[0]) && isCash(credits[0]));
  if (!ok)
    refuse(
      kind === 'putIn'
        ? `Money the owner puts in is one line into cash or bank and one from ${String(
            owner
          )}.`
        : `Money the owner takes out is one line from cash or bank and one to ${String(
            owner
          )}.`
    );
}
