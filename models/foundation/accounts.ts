/**
 * Pacioli (#105-1, tools-dev; plan-105.md §1): a US private foundation's
 * own accounts on the nonprofit chart (#89), made when the company becomes
 * one (at setup, or by the approver's type change), never for a public
 * charity. Number-first, as the pack names its accounts ("1410 - …").
 *
 * - 1400 Investments (a group): 1410 at cost, 1490 the fair value
 *   adjustment (Form 990-PF Part II lines 10–13; Part IX line 1a at fair
 *   value, #105-3).
 * - 2500 Grants payable (Part II line 18), 2600 Excise tax payable (Part V).
 * - 4911 Dividends and interest from securities (Part I line 4), 4941
 *   Realized gains and losses (line 6a, Part IV), 4950 Unrealized gains and
 *   losses (column (a) only: not investment income).
 * - 5500 Grants to organizations and individuals (Part I line 25).
 * - 6500 Investment management fees (column (b)), 6600 Excise tax on
 *   investment income (line 18, column (a) only).
 *
 * An account with the number is used, never duplicated, when it is the
 * same kind (root, group or not) and open; otherwise it is refused in
 * words. Idempotent, in one transaction.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';

/**
 * 105-1b (Product/UX Q2 on b2e54aab): `lead` is what is wrong and the way
 * out, without its ending; the type change ends it ("…, then change the
 * type again. Nothing was changed: …"), anyone else with "Nothing was made."
 */
/**
 * 105-4 (Product/UX on ui-dev's words-r181, Q1): what clashed, so a page
 * can say the refusal in its own language. `kind`:
 * - "number-root": `account` has the number under another root;
 * - "number-kind": the same root, but a group where an account is needed
 *   (or the reverse: `accountIs`, `needsIs`);
 * - "name": an account named `needs` is there with another number;
 * - "closed": `account` (the needed one, or the group it goes under) is
 *   disabled;
 * - "chart": the group it goes under (`needsParent`, a number; null for a
 *   root) isn't in the chart.
 * Groups are named as the chart shows them ("Expenses", "Liabilities").
 */
export interface FoundationClash {
  kind: 'number-root' | 'number-kind' | 'name' | 'closed' | 'chart';
  account: string | null;
  accountUnder: string | null;
  accountIs: 'group' | 'account' | null;
  number: string;
  needs: string;
  needsUnder: string;
  needsIs: 'group' | 'account';
  needsParent: string | null;
}

export class FoundationAccountError extends Error {
  code: 'CHART_UNKNOWN' | 'ACCOUNT_CLOSED' | 'ACCOUNT_CONFLICT';
  account: string | null;
  lead: string;
  clash: FoundationClash | null;
  constructor(
    code: FoundationAccountError['code'],
    lead: string,
    account: string | null = null,
    clash: FoundationClash | null = null
  ) {
    super(`${lead}. Nothing was made.`);
    this.name = 'FoundationAccountError';
    this.code = code;
    this.account = account;
    this.lead = lead;
    this.clash = clash;
  }
}

type Root = 'Asset' | 'Liability' | 'Income' | 'Expense';

interface Planned {
  code: string;
  label: string;
  rootType: Root;
  isGroup: boolean;
  /** The parent's number, or null: the root of `rootType`. */
  parent: string | null;
}

/** In the order they are made (a group before its accounts). */
export const FOUNDATION_ACCOUNTS: readonly Planned[] = [
  {
    code: '1400',
    label: 'Investments',
    rootType: 'Asset',
    isGroup: true,
    parent: null,
  },
  {
    code: '1410',
    label: 'Investments at cost',
    rootType: 'Asset',
    isGroup: false,
    parent: '1400',
  },
  {
    code: '1490',
    label: 'Investments: fair value adjustment',
    rootType: 'Asset',
    isGroup: false,
    parent: '1400',
  },
  {
    code: '2500',
    label: 'Grants payable',
    rootType: 'Liability',
    isGroup: false,
    parent: null,
  },
  {
    code: '2600',
    label: 'Excise tax payable',
    rootType: 'Liability',
    isGroup: false,
    parent: null,
  },
  {
    code: '4911',
    label: 'Dividends and interest from securities',
    rootType: 'Income',
    isGroup: false,
    parent: '4900',
  },
  {
    code: '4941',
    label: 'Realized gains and losses on investments',
    rootType: 'Income',
    isGroup: false,
    parent: '4900',
  },
  {
    code: '4950',
    label: 'Unrealized gains and losses on investments',
    rootType: 'Income',
    isGroup: false,
    parent: '4900',
  },
  {
    code: '5500',
    label: 'Grants to organizations and individuals',
    rootType: 'Expense',
    isGroup: false,
    parent: '5000',
  },
  {
    code: '6500',
    label: 'Investment management fees',
    rootType: 'Expense',
    isGroup: false,
    parent: '6000',
  },
  {
    code: '6600',
    label: 'Excise tax on investment income',
    rootType: 'Expense',
    isGroup: false,
    parent: '6000',
  },
];

/** "1410 - Investments at cost": the name, as the pack's accounts have it. */
export const foundationAccountName = (p: Pick<Planned, 'code' | 'label'>) =>
  `${p.code} - ${p.label}`;

interface Row {
  name: string;
  accountNumber: string | null;
  parentAccount: string | null;
  rootType: string;
  isGroup: boolean;
  disabled: boolean;
}

async function accountRows(fyo: Fyo): Promise<Row[]> {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: [
        'name',
        'accountNumber',
        'parentAccount',
        'rootType',
        'isGroup',
        'disabled',
      ],
    })) as Record<string, unknown>[]
  ).map((r) => ({
    name: String(r.name),
    accountNumber: (r.accountNumber as string) || null,
    parentAccount: (r.parentAccount as string) || null,
    rootType: String(r.rootType ?? ''),
    isGroup: Boolean(r.isGroup),
    disabled: Boolean(r.disabled),
  }));
}

/** The root (top-level group) an account is under, by its name in the chart. */
function rootOf(rows: Row[], row: Row): string {
  let at = row;
  for (let i = 0; i < 20 && at.parentAccount; i++) {
    const up = rows.find((r) => r.name === at.parentAccount);
    if (!up) break;
    at = up;
  }
  return at.name;
}

function clashOf(
  rows: Row[],
  kind: FoundationClash['kind'],
  p: Planned,
  have: Row | null
): FoundationClash {
  return {
    kind,
    account: have?.name ?? null,
    accountUnder: have ? rootOf(rows, have) : null,
    accountIs: have ? (have.isGroup ? 'group' : 'account') : null,
    number: p.code,
    needs: foundationAccountName(p),
    needsUnder: rootNamed(rows, p.rootType),
    needsIs: p.isGroup ? 'group' : 'account',
    needsParent: p.parent ?? null,
  };
}

/** The chart's root group for a root type ("Liabilities"), else the type. */
const rootNamed = (rows: Row[], rootType: string) =>
  rows.find((r) => r.isGroup && !r.parentAccount && r.rootType === rootType)
    ?.name ?? rootType;

export async function ensureFoundationAccounts(fyo: Fyo): Promise<{
  accounts: { name: string; accountNumber: string; created: boolean }[];
}> {
  return withDbTransaction(fyo, async () => {
    const rows = await accountRows(fyo);
    const out: { name: string; accountNumber: string; created: boolean }[] = [];
    for (const p of FOUNDATION_ACCOUNTS) {
      const have = rows.find((r) => r.accountNumber === p.code);
      if (have) {
        if (have.disabled)
          throw new FoundationAccountError(
            'ACCOUNT_CLOSED',
            `${
              have.name
            } is closed (disabled), and a private foundation needs ${
              p.code
            } open for ${p.label.toLowerCase()}. Open it again in the chart of accounts (or ask your accountant)`,
            have.name,
            clashOf(rows, 'closed', p, have)
          );
        if (have.isGroup !== p.isGroup || have.rootType !== p.rootType)
          throw new FoundationAccountError(
            'ACCOUNT_CONFLICT',
            have.rootType !== p.rootType
              ? `${have.name} is under ${rootOf(
                  rows,
                  have
                )}, and a private foundation needs the number ${
                  p.code
                } for "${foundationAccountName(p)}", under ${rootNamed(
                  rows,
                  p.rootType
                )}. Give ${
                  have.name
                } another number in the chart of accounts (or ask your accountant)`
              : `${have.name} is ${
                  have.isGroup ? 'a group' : 'an account'
                } under ${rootOf(
                  rows,
                  have
                )}, and a private foundation needs the number ${
                  p.code
                } for "${foundationAccountName(p)}", ${
                  p.isGroup ? 'a group' : 'an account'
                }. Give ${
                  have.name
                } another number in the chart of accounts (or ask your accountant)`,
            have.name,
            clashOf(
              rows,
              have.rootType !== p.rootType ? 'number-root' : 'number-kind',
              p,
              have
            )
          );
        out.push({ name: have.name, accountNumber: p.code, created: false });
        continue;
      }
      const parent = p.parent
        ? rows.find((r) => r.accountNumber === p.parent)
        : rows.find(
            (r) => r.isGroup && !r.parentAccount && r.rootType === p.rootType
          );
      if (!parent || !parent.isGroup)
        throw new FoundationAccountError(
          'CHART_UNKNOWN',
          `A private foundation's ${foundationAccountName(p)} goes ${
            p.parent ? `under the group ${p.parent}` : `under ${p.rootType}`
          }, and this company's chart has no such group: it needs the US nonprofit chart`,
          null,
          clashOf(rows, 'chart', p, null)
        );
      if (parent.disabled)
        throw new FoundationAccountError(
          'ACCOUNT_CLOSED',
          `${parent.name} is closed (disabled), so ${foundationAccountName(
            p
          )} can't be made under it. Open it again in the chart of accounts (or ask your accountant)`,
          parent.name,
          clashOf(rows, 'closed', p, parent)
        );
      const name = foundationAccountName(p);
      if (rows.some((r) => r.name === name))
        throw new FoundationAccountError(
          'ACCOUNT_CONFLICT',
          `An account named "${name}" is there with another number. Give it its number back, or rename it, in the chart of accounts`,
          name,
          clashOf(rows, 'name', p, rows.find((r) => r.name === name) ?? null)
        );
      await fyo.doc
        .getNewDoc(ModelNameEnum.Account, {
          name,
          accountNumber: p.code,
          parentAccount: parent.name,
          rootType: p.rootType,
          isGroup: p.isGroup,
        })
        .sync();
      rows.push({
        name,
        accountNumber: p.code,
        parentAccount: parent.name,
        rootType: p.rootType,
        isGroup: p.isGroup,
        disabled: false,
      });
      out.push({ name, accountNumber: p.code, created: true });
    }
    return { accounts: out };
  });
}
