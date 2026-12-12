/**
 * Pacioli (#74 C1, tools r151; plan team/agent-dev/plan-74-card-clearing.md
 * §3, with the lead's decisions): the accounts card takings wait on, and
 * the "Card" payment method, made **on first use**, when the owner turns
 * card clearing on (agent-dev's A1 wires the switch). Nothing runs at setup
 * or when a company opens, as ensureUsPayrollAccounts does for payroll.
 *
 * Per chart (a Bank-type clearing account, so the till, the bank tools and
 * reconciliation take it as they take a payment app's):
 * - **VN, Circular 99** (vn-tt99): a leaf **1131 "Tiền thẻ đang chuyển"**
 *   under 113 Tiền đang chuyển, type Bank. 113 keeps its own type (the
 *   chart gives it none); as a leaf with no postings it becomes the group
 *   1131 sits under (createSubAccount). A company that typed 113 Bank
 *   itself has its clearing account already: 113 is used.
 * - **VN, Circular 133** (vn; micro and household read the same ledger): a
 *   detail account **1128 "Tiền thẻ đang chuyển"** under 112.
 * - **US nonprofit**: **1030 "Card clearing"** under 1000, and **6210
 *   "Merchant fees"** beside 6200 Professional fees.
 * - **The Standard chart** (US, India, and every country without its own
 *   chart): **"Card Clearing"** under Bank Accounts and **"Merchant Fees"**
 *   under Indirect Expenses.
 * - **VN fees:** the chart's own account (Circular 99: 6417 Chi phí dịch vụ
 *   mua ngoài, selling; Circular 133: 6421 Chi phí bán hàng); nothing is
 *   made. Q-74-1 (the fee account) and Q-74-2 (1128/1131, or 113 itself)
 *   are an accountant's questions; they stay out of what the owner reads
 *   (agent r198).
 *
 * **Idempotent:** an account with the planned number, or the planned name,
 * is used, never duplicated. One that can't hold card takings (a group, not
 * Bank, not on the planned side, or closed) is refused in words, and so is
 * a closed parent or a leaf parent with postings of its own (it can't hold
 * a sub-account). Everything is one transaction: a refusal makes nothing.
 *
 * **The method:** a PaymentMethod named `method` ("Card" by default; a
 * second processor is a second method, "Card (Processor B)", with its own
 * clearing account), type Bank, account the clearing account. One that
 * exists is left as it is: when it posts elsewhere, `method.onClearing` is
 * false and re-pointing it is the switch's (A1, where a till session that
 * holds drafts with it is checked first).
 */
import type { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import {
  companyCountryCode,
  typeOfCompanyChart,
} from 'models/organizationType';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';

export const CARD_METHOD = 'Card';

export type CardClearingChart =
  | 'vn-tt99'
  | 'vn-tt133'
  | 'us-nonprofit'
  | 'us-hoa'
  | 'standard';

export type CardClearingCode =
  | 'BAD_METHOD'
  | 'CHART_UNKNOWN'
  | 'ACCOUNT_CLOSED'
  | 'NOT_A_CLEARING_ACCOUNT'
  | 'NOT_A_FEE_ACCOUNT'
  | 'PARENT_HAS_POSTINGS'
  | 'PARENT_IS_CLEARING';

export class CardClearingError extends Error {
  constructor(
    readonly code: CardClearingCode,
    message: string,
    /** The account the refusal is about, when there is one. */
    readonly account?: string
  ) {
    super(message);
    this.name = 'CardClearingError';
  }
}

export interface CardClearingAccount {
  name: string;
  accountNumber: string | null;
  /** Made by this call; false: it was there and is used. */
  created: boolean;
}

export interface CardClearingResult {
  chart: CardClearingChart;
  clearing: CardClearingAccount & {
    /** TT99: 113 was a leaf and is now the group 1131 sits under. */
    parentMadeGroup?: string;
  };
  fees: CardClearingAccount;
  method: {
    name: string;
    /** The account it posts to, as it is after this call. */
    account: string | null;
    created: boolean;
    /** It posts to the clearing account. */
    onClearing: boolean;
  };
}

interface Row {
  name: string;
  accountNumber: string | null;
  parentAccount: string | null;
  isGroup: boolean;
  rootType: string;
  accountType: string | null;
  disabled: boolean;
}

/** Where an account is planned: by number (number-first charts) or by name. */
interface Planned {
  /** The number, or null on the Standard chart (names only). */
  code: string | null;
  label: string;
  /** The parent: its number, or its name on the Standard chart. */
  parent: string;
  /**
   * agent r205 (Product/UX r157 S4): the label a second processor's
   * account was made with before, "Card Clearing (Card (Processor B))".
   * Still found, never renamed.
   */
  before?: string;
}

interface ChartPlan {
  chart: CardClearingChart;
  clearing: Planned;
  /** Circular 99: 113, used as the clearing account when typed Bank. */
  clearingAlso?: string;
  /** Planned, or (Vietnam) the chart's own account by number. */
  fees: Planned | { use: string };
}

const VN_CLEARING_LABEL = 'Tiền thẻ đang chuyển';

async function plan(fyo: Fyo, rows: Row[]): Promise<ChartPlan> {
  const country = await companyCountryCode(fyo);
  const type = await typeOfCompanyChart(fyo);
  if (country === 'vn' && type === 'tt99')
    return {
      chart: 'vn-tt99',
      clearing: { code: '1131', label: VN_CLEARING_LABEL, parent: '113' },
      clearingAlso: '113',
      // Q-74-1: 6417 (selling, outside services); 6427 or 635 are the others.
      fees: { use: '6417' },
    };
  if (country === 'vn' && type === 'tt133')
    return {
      chart: 'vn-tt133',
      clearing: { code: '1128', label: VN_CLEARING_LABEL, parent: '112' },
      // Q-74-1: 6421 (selling); 635 is the other.
      fees: { use: '6421' },
    };
  // #104 P0: the homeowners' association chart is numbered as the
  // nonprofit's here (1000 cash, 6200 Professional fees).
  if (country === 'us' && (type === 'nonprofit' || type === 'hoa')) {
    const professional = rows.find((r) => r.accountNumber === '6200');
    const parent = professional?.parentAccount
      ? rows.find((r) => r.name === professional.parentAccount)
      : undefined;
    if (!parent?.accountNumber && !parent?.name)
      throw new CardClearingError(
        'CHART_UNKNOWN',
        `Card clearing needs the US ${
          type === 'hoa' ? "homeowners' association" : 'nonprofit'
        } chart's 6200 Professional fees to place 6210 Merchant fees beside it, and this company has no 6200. Nothing was made.`
      );
    return {
      chart: type === 'hoa' ? 'us-hoa' : 'us-nonprofit',
      clearing: { code: '1030', label: 'Card clearing', parent: '1000' },
      fees: {
        code: '6210',
        label: 'Merchant fees',
        parent: parent.accountNumber || parent.name,
      },
    };
  }
  const bank = rows.find((r) => r.name === 'Bank Accounts' && r.isGroup);
  const indirect = rows.find(
    (r) => r.name === 'Indirect Expenses' && r.isGroup
  );
  if (!bank || !indirect)
    throw new CardClearingError(
      'CHART_UNKNOWN',
      `Card clearing places its accounts under the chart's Bank Accounts and Indirect Expenses groups, and this company's chart has no ${
        !bank ? 'Bank Accounts' : 'Indirect Expenses'
      } group. Nothing was made.`
    );
  return {
    chart: 'standard',
    clearing: { code: null, label: 'Card Clearing', parent: 'Bank Accounts' },
    fees: { code: null, label: 'Merchant Fees', parent: 'Indirect Expenses' },
  };
}

async function accountRows(fyo: Fyo): Promise<Row[]> {
  const raw = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: [
      'name',
      'accountNumber',
      'parentAccount',
      'isGroup',
      'rootType',
      'accountType',
      'disabled',
    ],
  })) as Record<string, unknown>[];
  return raw.map((r) => ({
    name: r.name as string,
    accountNumber: (r.accountNumber as string) || null,
    parentAccount: (r.parentAccount as string) || null,
    isGroup: !!r.isGroup,
    rootType: r.rootType as string,
    accountType: (r.accountType as string) || null,
    disabled: !!r.disabled,
  }));
}

const plannedName = (p: Planned) =>
  p.code ? `${p.code} - ${p.label}` : p.label;

/**
 * A second processor's account: its method's name after the label, with
 * no brackets inside brackets (agent r205, Product/UX r157 S4): "Card
 * (Processor B)" makes "Card Clearing: Processor B", any other method M
 * "Card Clearing: M". An account made before with "Card Clearing (M)" is
 * still found and kept as it is named.
 */
function forMethod(p: Planned, method: string, rows: Row[]): Planned {
  if (method === CARD_METHOD) return p;
  const processor = /^Card \((.+)\)$/.exec(method)?.[1]?.trim() || method;
  const label = `${p.label}: ${processor}`;
  const before = `${p.label} (${method})`;
  if (!p.code) return { ...p, label, before };
  const base = p.code;
  // Numbered charts: the method's own account, else the next free
  // detail code after the default's (1128-02, 1128-03, …).
  const own = rows.find(
    (r) =>
      (r.name.endsWith(` - ${label}`) || r.name.endsWith(` - ${before}`)) &&
      !!r.accountNumber?.startsWith(`${base}-`)
  );
  if (own)
    return {
      ...p,
      code: own.accountNumber,
      label: own.name.endsWith(` - ${before}`) ? before : label,
    };
  for (let i = 2; i < 100; i++) {
    const code = `${base}-${String(i).padStart(2, '0')}`;
    if (!rows.some((r) => r.accountNumber === code))
      return { ...p, code, label };
  }
  throw new CardClearingError(
    'BAD_METHOD',
    `There is no free account number under ${p.code} for "${method}". Nothing was made.`
  );
}

const closed = (r: Row) =>
  new CardClearingError(
    'ACCOUNT_CLOSED',
    `${r.name} is closed (disabled). Card takings can't wait on it, or on an account under it: open it again in the chart of accounts, or close card clearing. Nothing was made.`,
    r.name
  );

/** The planned account as it is, by number then by name; undefined: none. */
function existing(rows: Row[], p: Planned): Row | undefined {
  return (
    (p.code ? rows.find((r) => r.accountNumber === p.code) : undefined) ??
    rows.find((r) => r.name === plannedName(p)) ??
    (p.before
      ? rows.find((r) => r.name === plannedName({ ...p, label: p.before! }))
      : undefined)
  );
}

function checkClearing(r: Row): Row {
  if (r.disabled) throw closed(r);
  if (r.isGroup || r.rootType !== 'Asset' || r.accountType !== 'Bank')
    throw new CardClearingError(
      'NOT_A_CLEARING_ACCOUNT',
      `${
        r.name
      } is there, but card takings can't wait on it: a clearing account is an Asset account of type Bank that isn't a group (it is ${
        r.isGroup ? 'a group' : `${r.rootType}, type ${r.accountType ?? 'none'}`
      }). Change it in the chart of accounts, or ask your accountant. Nothing was made.`,
      r.name
    );
  return r;
}

function checkFees(r: Row): Row {
  if (r.disabled) throw closed(r);
  if (r.isGroup || r.rootType !== 'Expense')
    throw new CardClearingError(
      'NOT_A_FEE_ACCOUNT',
      `${
        r.name
      } is there, but card fees can't post to it: a fee account is an Expense account that isn't a group (it is ${
        r.isGroup ? 'a group' : r.rootType
      }). Change it in the chart of accounts, or ask your accountant. Nothing was made.`,
      r.name
    );
  return r;
}

/** Makes `p` (none of its number or name exists yet) under its parent. */
async function make(
  fyo: Fyo,
  rows: Row[],
  p: Planned,
  accountType: 'Bank' | null,
  /** Card on Circular 99: typing 113 Bank keeps card takings on it. */
  typeBankHint = false
): Promise<{ name: string; parentMadeGroup?: string }> {
  const parent = p.code
    ? rows.find((r) => r.accountNumber === p.parent) ??
      rows.find((r) => r.name === p.parent)
    : rows.find((r) => r.name === p.parent);
  if (!parent)
    throw new CardClearingError(
      'CHART_UNKNOWN',
      `Card clearing places ${plannedName(p)} under ${
        p.parent
      }, and this company's chart has no ${p.parent}. Nothing was made.`
    );
  if (parent.disabled) throw closed(parent);
  if (!parent.isGroup) {
    const [posted] = (await fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      { fields: ['name'], filters: { account: parent.name }, limit: 1 }
    )) as { name: string }[];
    if (posted)
      throw new CardClearingError(
        'PARENT_HAS_POSTINGS',
        `${plannedName(p)} goes under ${
          parent.name
        }, which has postings of its own, so it can't hold a sub-account. ${
          typeBankHint
            ? `Give ${parent.name} the type Bank in the chart of accounts to keep card takings on it, or ask your accountant.`
            : 'Ask your accountant where these card takings should go.'
        } Nothing was made.`,
        parent.name
      );
  }
  if (p.code) {
    // A number-first chart: `<code> - <label>`; a leaf parent with no
    // postings becomes a group (accountCode.ts), and what named it moves.
    const made = await createSubAccount(fyo, {
      parent: parent.name,
      code: p.code,
      name: p.label,
    });
    if (accountType && parent.accountType !== accountType) {
      // Through the document, so its cache holds the type too (an empty
      // account type can still be set: Account.readOnly).
      const doc = await fyo.doc.getDoc(ModelNameEnum.Account, made.name);
      await doc.setAndSync('accountType', accountType);
    }
    return {
      name: made.name,
      ...(made.parentMadeGroup ? { parentMadeGroup: parent.name } : {}),
    };
  }
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: p.label,
      parentAccount: parent.name,
      rootType: parent.rootType,
      isGroup: false,
      accountType: accountType ?? '',
    })
    .sync();
  return { name: p.label };
}

/**
 * Makes the card clearing account, the fee account and the payment method
 * `method` (default "Card") the company lacks, and returns them, each with
 * whether this call made it. Refused (CardClearingError, nothing made) for
 * a chart it has no place for, or an account it can't use.
 */
export async function ensureCardClearingAccounts(
  fyo: Fyo,
  method: string = CARD_METHOD
): Promise<CardClearingResult> {
  const name = (method ?? '').trim();
  if (!name || name.length > 60)
    throw new CardClearingError(
      'BAD_METHOD',
      `method: "${method}" isn't a payment method's name: give 1 to 60 characters, e.g. "${CARD_METHOD}" or "${CARD_METHOD} (Processor B)". Nothing was made.`
    );
  return withDbTransaction(fyo, async () => {
    let rows = await accountRows(fyo);
    const chart = await plan(fyo, rows);

    // The clearing account.
    const want = forMethod(chart.clearing, name, rows);
    let clearing: CardClearingResult['clearing'];
    const also =
      name === CARD_METHOD && chart.clearingAlso
        ? rows.find((r) => r.accountNumber === chart.clearingAlso)
        : undefined;
    const have = existing(rows, want);
    if (have) {
      checkClearing(have);
      clearing = {
        name: have.name,
        accountNumber: have.accountNumber,
        created: false,
      };
    } else if (also && !also.isGroup && also.accountType === 'Bank') {
      // A Circular 99 company that typed 113 Bank itself.
      checkClearing(also);
      clearing = {
        name: also.name,
        accountNumber: also.accountNumber,
        created: false,
      };
    } else {
      // tools r151b (verify2 r151 S3-1): a Circular 99 113 kept as one
      // Bank account (Card's clearing account, as above) can't take a
      // second processor's under it: it would become a group, and
      // createSubAccount would move what named it (Card's method too) to
      // the new account.
      const leaf113 = chart.clearingAlso
        ? rows.find((r) => r.accountNumber === chart.clearingAlso)
        : undefined;
      if (
        name !== CARD_METHOD &&
        leaf113 &&
        !leaf113.isGroup &&
        leaf113.accountType === 'Bank'
      )
        throw new CardClearingError(
          'PARENT_IS_CLEARING',
          `${
            leaf113.name
          } is kept as one account of type Bank, where card takings go, so ${plannedName(
            want
          )} for "${name}" can't go under it. Ask your accountant where a second processor's card takings should go. Nothing was made.`,
          leaf113.name
        );
      const made = await make(
        fyo,
        rows,
        want,
        'Bank',
        name === CARD_METHOD && !!chart.clearingAlso
      );
      clearing = { name: made.name, accountNumber: want.code, created: true };
      if (made.parentMadeGroup) clearing.parentMadeGroup = made.parentMadeGroup;
      rows = await accountRows(fyo);
    }

    // The fee account (one for every method).
    let fees: CardClearingAccount;
    if ('use' in chart.fees) {
      const code = chart.fees.use;
      const row = rows.find((r) => r.accountNumber === code);
      if (!row)
        throw new CardClearingError(
          'CHART_UNKNOWN',
          `Card fees post to ${code}, and this company's chart has no ${code}. Nothing was made.`
        );
      checkFees(row);
      fees = { name: row.name, accountNumber: code, created: false };
    } else {
      const haveFees = existing(rows, chart.fees);
      if (haveFees) {
        checkFees(haveFees);
        fees = {
          name: haveFees.name,
          accountNumber: haveFees.accountNumber,
          created: false,
        };
      } else {
        const made = await make(fyo, rows, chart.fees, null);
        fees = {
          name: made.name,
          accountNumber: chart.fees.code,
          created: true,
        };
      }
    }

    // The method.
    const current = (await fyo.db.getAllRaw(ModelNameEnum.PaymentMethod, {
      fields: ['name', 'account'],
      filters: { name },
    })) as { name: string; account: string | null }[];
    let methodOut: CardClearingResult['method'];
    if (current.length) {
      const account = current[0].account || null;
      methodOut = {
        name,
        account,
        created: false,
        onClearing: account === clearing.name,
      };
    } else {
      await fyo.doc
        .getNewDoc(ModelNameEnum.PaymentMethod, {
          name,
          type: 'Bank',
          account: clearing.name,
        })
        .sync();
      methodOut = {
        name,
        account: clearing.name,
        created: true,
        onClearing: true,
      };
    }
    return { chart: chart.chart, clearing, fees, method: methodOut };
  });
}
