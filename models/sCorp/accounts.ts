/**
 * Pacioli (#101 part 1, tools r152; plan-101-scorp.md §1): an S
 * corporation's own equity account on the Standard chart, made on first
 * use (agent-dev's distribution drafts, part 3), never at setup, so a C
 * corporation that never elects S status sees nothing new.
 *
 * - **Shareholder Distributions** (Equity, a leaf beside Capital Stock and
 *   Retained Earnings): distributions to shareholders (Form 1120-S
 *   Schedule K line 16d; K-1 box 16 code D), never an expense. Dividends
 *   Paid stays the C corporation's.
 * - The AAA (Schedule M-2 column (a)) is a tax figure, not an account: the
 *   1120-S summary computes it (part 2).
 * - An account with the name is used, never duplicated; a closed one, or
 *   one that isn't an Equity leaf, is refused in words. Idempotent, in one
 *   transaction.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';

export const SHAREHOLDER_DISTRIBUTIONS = 'Shareholder Distributions';

export class SCorpAccountError extends Error {
  code: 'CHART_UNKNOWN' | 'ACCOUNT_CLOSED' | 'NOT_AN_EQUITY_ACCOUNT';
  account: string | null;
  constructor(
    code: SCorpAccountError['code'],
    message: string,
    account: string | null = null
  ) {
    super(message);
    this.name = 'SCorpAccountError';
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

export async function ensureSCorpAccounts(
  fyo: Fyo
): Promise<{ distributions: { name: string; created: boolean } }> {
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
    const have = rows.find((r) => r.name === SHAREHOLDER_DISTRIBUTIONS);
    if (have) {
      if (have.disabled)
        throw new SCorpAccountError(
          'ACCOUNT_CLOSED',
          `${have.name} is closed (disabled), so distributions can't go to it. Open it again in the chart of accounts, or ask your accountant. Nothing was made.`,
          have.name
        );
      if (have.isGroup || have.rootType !== 'Equity')
        throw new SCorpAccountError(
          'NOT_AN_EQUITY_ACCOUNT',
          `${have.name} is ${
            have.isGroup
              ? 'a group'
              : `a${/^[AEIOU]/.test(have.rootType) ? 'n' : ''} ${
                  have.rootType
                } account`
          }, not an equity account, so distributions can't go to it: they are equity, never an expense. Rename it, or ask your accountant. Nothing was made.`,
          have.name
        );
      return { distributions: { name: have.name, created: false } };
    }
    // Beside Capital Stock (the Standard chart's Equity group).
    const parent = rows.find(
      (r) =>
        r.isGroup &&
        r.rootType === 'Equity' &&
        rows.some(
          (c) => c.name === 'Capital Stock' && c.parentAccount === r.name
        )
    );
    if (!parent)
      throw new SCorpAccountError(
        'CHART_UNKNOWN',
        `${SHAREHOLDER_DISTRIBUTIONS} goes beside Capital Stock, and this company's chart has no Capital Stock in an equity group. Nothing was made.`
      );
    if (parent.disabled)
      throw new SCorpAccountError(
        'ACCOUNT_CLOSED',
        `${parent.name} is closed (disabled), so nothing can be made under it. Nothing was made.`,
        parent.name
      );
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        name: SHAREHOLDER_DISTRIBUTIONS,
        parentAccount: parent.name,
        rootType: 'Equity',
        isGroup: false,
        accountType: 'Equity',
      })
      .sync();
    return {
      distributions: { name: SHAREHOLDER_DISTRIBUTIONS, created: true },
    };
  });
}
