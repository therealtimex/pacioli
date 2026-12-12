/**
 * Pacioli (#113 C1, core r139; words-c1 C1-4): a cooperative's own accounts
 * on TT133's chart, made on first use, never at setup:
 * - **Members' capital**, "Vốn góp của thành viên", beside 4111 (with the
 *   first member);
 * - **Payable to members**, "Phải trả thành viên", beside 3388 (with the
 *   first member);
 * - **each charter fund**, under its own name, beside 418 (with the charter
 *   that names it). Whether a fund that isn't equity goes beside 353
 *   instead is an accountant's question (Q-113-C3); until it's answered,
 *   every fund is equity.
 *
 * **Beside, not under:** TT133's 4111, 418 and 3388 are leaves that a
 * company may have posted to, and other parts of Pacioli post to them by
 * number (3388: claims), so they are never made groups. Each new account
 * sits under the leaf's own group with the leaf's number and a detail
 * suffix, `4111-01`, `418-01`, `418-02`, `3388-01` (as card clearing's
 * `1128-02`). The statements read them as the leaf's (by number prefix).
 * Named in Vietnamese, as TT133's accounts are.
 *
 * **Idempotent:** an account with the planned name in the leaf's family is
 * used, never duplicated; a closed one is refused in words.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

export const MEMBERS_CAPITAL_LABEL = 'Vốn góp của thành viên';
export const PAYABLE_TO_MEMBERS_LABEL = 'Phải trả thành viên';
export const MEMBERS_CAPITAL_LEAF = '4111';
export const PAYABLE_TO_MEMBERS_LEAF = '3388';
export const FUND_LEAF = '418';

export class CooperativeAccountError extends Error {
  code: 'CHART_UNKNOWN' | 'ACCOUNT_CLOSED';
  /** task g113 (k113 FU 2): the account or TT133 leaf, for a page's words. */
  facts: { account?: string; leaf?: string };
  constructor(
    code: CooperativeAccountError['code'],
    message: string,
    facts: CooperativeAccountError['facts'] = {}
  ) {
    super(message);
    this.name = 'CooperativeAccountError';
    this.code = code;
    this.facts = facts;
  }
}

export interface CoopAccount {
  name: string;
  accountNumber: string;
  created: boolean;
  /** What it is for, in words: "members' capital". */
  what: string;
}

interface Row {
  name: string;
  accountNumber: string;
  parentAccount: string | null;
  rootType: string;
  disabled: boolean;
}

async function accountRows(fyo: Fyo): Promise<Row[]> {
  const raw = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'parentAccount', 'rootType', 'disabled'],
  })) as Record<string, unknown>[];
  return raw.map((r) => ({
    name: String(r.name),
    accountNumber: String(r.accountNumber ?? ''),
    parentAccount: (r.parentAccount as string) || null,
    rootType: String(r.rootType ?? ''),
    disabled: Boolean(r.disabled),
  }));
}

/** The account `label` beside TT133's `leaf`, made when it isn't there. */
export async function ensureBesideLeaf(
  fyo: Fyo,
  leaf: string,
  label: string,
  what: string
): Promise<CoopAccount> {
  const rows = await accountRows(fyo);
  const own = rows.find(
    (r) =>
      r.accountNumber.startsWith(`${leaf}-`) && r.name.endsWith(` - ${label}`)
  );
  if (own) {
    if (own.disabled)
      throw new CooperativeAccountError(
        'ACCOUNT_CLOSED',
        `The account for ${what}, ${own.name}, is closed. Open it again in the chart of accounts first. Nothing was saved.`,
        { account: own.name }
      );
    return {
      name: own.name,
      accountNumber: own.accountNumber,
      created: false,
      what,
    };
  }
  const base = rows.find((r) => r.accountNumber === leaf);
  if (!base?.parentAccount)
    throw new CooperativeAccountError(
      'CHART_UNKNOWN',
      `A cooperative's account for ${what} goes beside TT133's ${leaf}, and this company has no account ${leaf}. Nothing was saved.`,
      { leaf }
    );
  let code = '';
  for (let i = 1; i < 100 && !code; i++) {
    const c = `${leaf}-${String(i).padStart(2, '0')}`;
    if (!rows.some((r) => r.accountNumber === c)) code = c;
  }
  const name = `${code} - ${label}`;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name,
      parentAccount: base.parentAccount,
      rootType: base.rootType,
      accountType: '',
      isGroup: false,
      accountNumber: code,
    })
    .sync();
  return { name, accountNumber: code, created: true, what };
}

/**
 * The members' accounts (with the first member), stored in
 * CooperativeSettings; the stored ones are used while they exist.
 */
export async function ensureMemberAccounts(
  fyo: Fyo
): Promise<{ capital: CoopAccount; payable: CoopAccount }> {
  const capital = await ensureBesideLeaf(
    fyo,
    MEMBERS_CAPITAL_LEAF,
    MEMBERS_CAPITAL_LABEL,
    "members' capital"
  );
  const payable = await ensureBesideLeaf(
    fyo,
    PAYABLE_TO_MEMBERS_LEAF,
    PAYABLE_TO_MEMBERS_LABEL,
    'amounts payable to members'
  );
  const settings = await fyo.doc.getDoc(ModelNameEnum.CooperativeSettings);
  if (
    settings.membersCapitalAccount !== capital.name ||
    settings.payableToMembersAccount !== payable.name
  )
    await settings.setAndSync({
      membersCapitalAccount: capital.name,
      payableToMembersAccount: payable.name,
    });
  return { capital, payable };
}

/** A charter fund's account, beside 418 (Q-113-C3). */
export const ensureFundAccount = (fyo: Fyo, fundName: string) =>
  ensureBesideLeaf(fyo, FUND_LEAF, fundName, `the fund ${fundName}`);
