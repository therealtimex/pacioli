/**
 * Pacioli (#100 P1, core r115; team/core-dev/plan-100-partnership.md §2,
 * the lead's L-1): a partnership's own accounts on the Standard chart, made
 * on first use (the owner's first record of partners), never at setup.
 *
 * - **Partners' Capital** and **Partners' Drawings** (Equity leaves beside
 *   Capital Stock): one each for all partners, each row naming its
 *   partner (models/baseModels/JournalEntry/journalParty.ts), so the ledger
 *   by partner shows each partner's own balance.
 * - **Guaranteed Payments to Partners** (an Expense group under Indirect
 *   Expenses) with **Guaranteed Payments for Services** and **Guaranteed
 *   Payments for Capital** under it: what the partnership pays a partner
 *   for work or for the use of their capital, whatever the profit (Form
 *   1065 (2025) page 1 line 10; Schedule K-1 boxes 4a and 4b).
 * - An account with the name is used, never duplicated; one that is closed,
 *   or of another kind, is refused in words. Idempotent, in one
 *   transaction.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';

export const PARTNERS_CAPITAL = "Partners' Capital";
export const PARTNERS_DRAWINGS = "Partners' Drawings";
export const GUARANTEED_PAYMENTS = 'Guaranteed Payments to Partners';
export const GUARANTEED_SERVICES = 'Guaranteed Payments for Services';
export const GUARANTEED_CAPITAL = 'Guaranteed Payments for Capital';

/** What a partner account is for: the journal rule reads it. */
export type PartnerAccountKind = 'capital' | 'drawings' | 'guaranteed';

export class PartnershipAccountError extends Error {
  code: 'CHART_UNKNOWN' | 'ACCOUNT_CLOSED' | 'PARTNER_ACCOUNT_CONFLICT';
  account: string | null;
  constructor(
    code: PartnershipAccountError['code'],
    message: string,
    account: string | null = null
  ) {
    super(message);
    this.name = 'PartnershipAccountError';
    this.code = code;
    this.account = account;
  }
}

interface Row {
  name: string;
  parentAccount: string | null;
  rootType: string;
  isGroup: boolean;
  disabled: boolean;
}

const NOTHING = 'Nothing was changed.';

const article = (w: string) => (/^[AEIOU]/.test(w) ? 'an' : 'a');

/** The account's kind in words: "a group", "an Asset account". */
function kindWords(r: Row): string {
  return r.isGroup ? 'a group' : `${article(r.rootType)} ${r.rootType} account`;
}

/**
 * The partner account an account is, by its name or its parent (an account
 * under Guaranteed Payments to Partners is a guaranteed payment); null for
 * any other.
 */
export async function partnerAccountKind(
  fyo: Fyo,
  account: string
): Promise<PartnerAccountKind | null> {
  if (account === PARTNERS_CAPITAL) return 'capital';
  if (account === PARTNERS_DRAWINGS) return 'drawings';
  if (
    account === GUARANTEED_PAYMENTS ||
    account === GUARANTEED_SERVICES ||
    account === GUARANTEED_CAPITAL
  )
    return 'guaranteed';
  const parent = (await fyo.getValue(
    ModelNameEnum.Account,
    account,
    'parentAccount'
  )) as string | undefined;
  return parent === GUARANTEED_PAYMENTS ? 'guaranteed' : null;
}

/** Makes the partnership's accounts that are missing; checks the others. */
export async function ensurePartnershipAccounts(
  fyo: Fyo
): Promise<{ name: string; created: boolean }[]> {
  return withDbTransaction(fyo, async () => {
    const rows = (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'parentAccount', 'rootType', 'isGroup', 'disabled'],
      })) as Record<string, unknown>[]
    ).map(
      (r): Row => ({
        name: String(r.name),
        parentAccount: (r.parentAccount as string) || null,
        rootType: String(r.rootType ?? ''),
        isGroup: Boolean(r.isGroup),
        disabled: Boolean(r.disabled),
      })
    );
    const groupHolding = (child: string, rootType: string) =>
      rows.find(
        (r) =>
          r.isGroup &&
          r.rootType === rootType &&
          rows.some((c) => c.name === child && c.parentAccount === r.name)
      );
    const equity = groupHolding('Capital Stock', 'Equity');
    const expenses = rows.find(
      (r) =>
        r.name === 'Indirect Expenses' && r.isGroup && r.rootType === 'Expense'
    );

    const wanted: {
      name: string;
      rootType: 'Equity' | 'Expense';
      isGroup: boolean;
      parent: () => Row | undefined;
      where: string;
      for: string;
    }[] = [
      {
        name: PARTNERS_CAPITAL,
        rootType: 'Equity',
        isGroup: false,
        parent: () => equity,
        where: 'beside Capital Stock, in an equity group',
        for: 'the partners’ capital',
      },
      {
        name: PARTNERS_DRAWINGS,
        rootType: 'Equity',
        isGroup: false,
        parent: () => equity,
        where: 'beside Capital Stock, in an equity group',
        for: 'the partners’ drawings',
      },
      {
        name: GUARANTEED_PAYMENTS,
        rootType: 'Expense',
        isGroup: true,
        parent: () => expenses,
        where: 'under Indirect Expenses',
        for: 'guaranteed payments to partners',
      },
      {
        name: GUARANTEED_SERVICES,
        rootType: 'Expense',
        isGroup: false,
        parent: () => rows.find((r) => r.name === GUARANTEED_PAYMENTS),
        where: `under ${GUARANTEED_PAYMENTS}`,
        for: 'guaranteed payments for services',
      },
      {
        name: GUARANTEED_CAPITAL,
        rootType: 'Expense',
        isGroup: false,
        parent: () => rows.find((r) => r.name === GUARANTEED_PAYMENTS),
        where: `under ${GUARANTEED_PAYMENTS}`,
        for: 'guaranteed payments for capital',
      },
    ];

    const out: { name: string; created: boolean }[] = [];
    for (const w of wanted) {
      const have = rows.find((r) => r.name === w.name);
      if (have) {
        if (have.disabled)
          throw new PartnershipAccountError(
            'ACCOUNT_CLOSED',
            `The account “${have.name}” exists but is closed. Open it again, or rename it. ${NOTHING}`,
            have.name
          );
        if (have.rootType !== w.rootType || have.isGroup !== w.isGroup)
          throw new PartnershipAccountError(
            'PARTNER_ACCOUNT_CONFLICT',
            `The account “${have.name}” exists but is ${kindWords(have)}, not ${
              w.isGroup
                ? `a group of ${w.rootType} accounts`
                : `${article(w.rootType)} ${w.rootType} account`
            }, so Pacioli can’t use it for ${
              w.for
            }. Rename that account, or move it under ${
              w.rootType === 'Equity' ? 'Equity' : 'Expenses'
            }. ${NOTHING}`,
            have.name
          );
        out.push({ name: have.name, created: false });
        continue;
      }
      const parent = w.parent();
      if (!parent)
        throw new PartnershipAccountError(
          'CHART_UNKNOWN',
          `${w.name} goes ${w.where}, and this company’s chart has no such place. ${NOTHING}`
        );
      if (parent.disabled)
        throw new PartnershipAccountError(
          'ACCOUNT_CLOSED',
          `The account “${parent.name}” is closed, so nothing can be made under it. Open it again. ${NOTHING}`,
          parent.name
        );
      await fyo.doc
        .getNewDoc(ModelNameEnum.Account, {
          name: w.name,
          parentAccount: parent.name,
          rootType: w.rootType,
          isGroup: w.isGroup,
          ...(w.rootType === 'Equity' ? { accountType: 'Equity' } : {}),
        })
        .sync();
      rows.push({
        name: w.name,
        parentAccount: parent.name,
        rootType: w.rootType,
        isGroup: w.isGroup,
        disabled: false,
      });
      out.push({ name: w.name, created: true });
    }
    return out;
  });
}
