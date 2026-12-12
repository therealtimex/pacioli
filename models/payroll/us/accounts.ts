/**
 * Pacioli (#103 round 1, lead core-task r97; plan §2): the accounts a US
 * company's payroll taxes post to, made **on demand**: only when the company
 * takes the `us-payroll` payroll preset (agent-tools/tools/payrollImport.ts
 * calls this). Nothing runs at setup or when a company opens, so a US
 * company without payroll, and every other company, reads as before.
 *
 * - **Standard chart** (`c-corp`): a group *Payroll Liabilities* under
 *   *Current Liabilities* (not under *Duties and Taxes*, whose Tax type the
 *   sales-tax templates use), and *Payroll Tax Expense* under *Indirect
 *   Expenses*. *Payroll Payable* stays the net-pay payable.
 * - **US nonprofit chart** (#89, number-first): 2210 to 2280 beside 2200
 *   *Payroll liabilities* (still the net-pay payable). There's **no FUTA**:
 *   a 501(c)(3) organization owes none (IRC §3306(c)(8); Pub 15 §15,
 *   "Exempt organizations"). Payroll taxes are expensed per function:
 *   5110, 6110 and 7110, for Form 990 Part IX line 10.
 * - A state's or locality's account is made when it is first named.
 * - **Idempotent:** an account that exists as planned is used. One that
 *   exists with another meaning is reported in `clashes` and left alone:
 *   nothing is renamed or moved.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import {
  reportingPack,
  ReportingPack,
  US_HOA,
  US_NONPROFIT,
  usNumberedPack,
} from 'models/statements/packWords';

/**
 * core r102 (the lead's decision on agent r185 round 2, 2026-12-10): the US
 * nonprofit chart, and its payroll, are for 501(c)(3) organizations only.
 * Another 501(c) organization owes FUTA, which this chart has no account
 * for, so it waits for demand. The words every payroll answer and the
 * setup help give.
 */
export const US_NONPROFIT_NO_FUTA =
  "FUTA isn't computed: Pacioli's US nonprofit chart is for 501(c)(3) organizations, which owe no FUTA (IRC §3306(c)(8); Pub 15 §15, \"Exempt organizations\"). Another 501(c) organization owes FUTA, and Pacioli doesn't support it yet.";

/** The no-FUTA words for a company on the US nonprofit chart, else null. */
export async function usNoFutaNote(fyo: Fyo): Promise<string | null> {
  return (await reportingPack(fyo)) === US_NONPROFIT
    ? US_NONPROFIT_NO_FUTA
    : null;
}

export type PayrollAccountsCode =
  | 'NOT_US'
  | 'CHART_UNKNOWN'
  | 'BAD_STATE'
  | 'BAD_LOCALITY'
  | 'TOO_MANY';

export class PayrollAccountsError extends Error {
  constructor(readonly code: PayrollAccountsCode, message: string) {
    super(message);
    this.name = 'PayrollAccountsError';
  }
}

export interface UsPayrollAccounts {
  chart: 'standard' | 'us-nonprofit' | 'us-hoa';
  /** The net-pay payable (it exists in both charts). */
  payable: string;
  fitWithheld: string;
  ssEmployee: string;
  ssEmployer: string;
  medicareEmployee: string;
  medicareEmployer: string;
  /** Null on the nonprofit chart: a 501(c)(3) owes no FUTA. */
  futa: string | null;
  suta: Record<string, string>;
  stateWithheld: Record<string, string>;
  localWithheld: Record<string, string>;
  /**
   * Standard and the homeowners' association (#104): one; nonprofit:
   * program, administrative, fundraising.
   */
  taxExpense: string[];
}

export interface PayrollAccountClash {
  account: string;
  /** What was planned there. */
  planned: string;
  why: string;
}

export interface EnsureResult {
  created: string[];
  clashes: PayrollAccountClash[];
  accounts: UsPayrollAccounts;
}

interface Planned {
  name: string;
  parent: string;
  isGroup: boolean;
  rootType: 'Liability' | 'Expense';
  accountNumber: string | null;
}

const STATE = /^[A-Z]{2}$/;
const LOCALITY = /^[A-Za-z0-9_]{1,20}$/;

type Row = {
  name: string;
  parentAccount: string | null;
  isGroup: unknown;
  rootType: string;
  accountNumber: string | null;
};

async function accountRows(fyo: Fyo): Promise<Row[]> {
  return (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'parentAccount', 'isGroup', 'rootType', 'accountNumber'],
  })) as Row[];
}

/**
 * Makes the US payroll accounts the company lacks, for `states` (two
 * capital letters, e.g. CA) and `localities` (a code such as NYC), and
 * returns them by role. Refused for a company that isn't in the US, or
 * whose chart is none of the Standard chart, the US nonprofit chart and
 * the homeowners' association chart (#104).
 */
export async function ensureUsPayrollAccounts(
  fyo: Fyo,
  opts: { states?: string[]; localities?: string[] } = {}
): Promise<EnsureResult> {
  const states = [...new Set(opts.states ?? [])];
  const localities = [...new Set(opts.localities ?? [])];
  for (const s of states)
    if (!STATE.test(s))
      throw new PayrollAccountsError(
        'BAD_STATE',
        `states: "${s}" isn't a state code: two capital letters, e.g. CA. Nothing was made.`
      );
  for (const l of localities)
    if (!LOCALITY.test(l))
      throw new PayrollAccountsError(
        'BAD_LOCALITY',
        `localities: "${l}" isn't a locality code: letters, digits and "_", at most 20, e.g. NYC. Nothing was made.`
      );
  if (fyo.singles.SystemSettings?.countryCode !== 'us')
    throw new PayrollAccountsError(
      'NOT_US',
      "US payroll accounts are for a company in the United States; this company isn't. Nothing was made."
    );

  const pack = await reportingPack(fyo);
  return withDbTransaction(fyo, async () => {
    const rows = await accountRows(fyo);
    const byName = new Map(rows.map((r) => [r.name, r]));
    return usNumberedPack(pack)
      ? ensureNumbered(fyo, rows, byName, states, localities, pack)
      : ensureStandard(fyo, byName, states, localities);
  });
}

async function make(
  fyo: Fyo,
  byName: Map<string, Row>,
  p: Planned,
  out: { created: string[]; clashes: PayrollAccountClash[] },
  rows?: Row[]
): Promise<string | null> {
  const have = byName.get(p.name);
  if (have) {
    if (have.parentAccount === p.parent && Boolean(have.isGroup) === p.isGroup)
      return p.name;
    out.clashes.push({
      account: p.name,
      planned: `${p.isGroup ? 'a group' : 'an account'} under ${p.parent}`,
      why: `it exists ${have.isGroup ? 'as a group' : 'as an account'} under ${
        have.parentAccount ?? 'no parent'
      }; it was left as it is`,
    });
    return null;
  }
  if (p.accountNumber && rows) {
    const same = rows.find((r) => r.accountNumber === p.accountNumber);
    if (same) {
      out.clashes.push({
        account: same.name,
        planned: p.name,
        why: `account number ${p.accountNumber} is taken by "${same.name}"; it was left as it is`,
      });
      return null;
    }
  }
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: p.name,
      parentAccount: p.parent,
      isGroup: p.isGroup,
      rootType: p.rootType,
      accountType: '',
      accountNumber: p.accountNumber,
    })
    .sync();
  const row: Row = {
    name: p.name,
    parentAccount: p.parent,
    isGroup: p.isGroup,
    rootType: p.rootType,
    accountNumber: p.accountNumber,
  };
  byName.set(p.name, row);
  rows?.push(row);
  out.created.push(p.name);
  return p.name;
}

function requireGroup(
  byName: Map<string, Row>,
  name: string,
  chart: string
): string {
  const g = byName.get(name);
  if (!g || !g.isGroup)
    throw new PayrollAccountsError(
      'CHART_UNKNOWN',
      `The ${chart} has no group "${name}" here, so Pacioli can't tell where payroll accounts go. Nothing was made.`
    );
  return name;
}

async function ensureStandard(
  fyo: Fyo,
  byName: Map<string, Row>,
  states: string[],
  localities: string[]
): Promise<EnsureResult> {
  const chart = 'Standard chart';
  const current = requireGroup(byName, 'Current Liabilities', chart);
  const indirect = requireGroup(byName, 'Indirect Expenses', chart);
  if (!byName.get('Payroll Payable'))
    throw new PayrollAccountsError(
      'CHART_UNKNOWN',
      'The Standard chart has no "Payroll Payable" here (the net-pay payable). Nothing was made.'
    );
  const out = { created: [] as string[], clashes: [] as PayrollAccountClash[] };
  const L = (name: string, parent: string, isGroup = false): Planned => ({
    name,
    parent,
    isGroup,
    rootType: 'Liability',
    accountNumber: null,
  });
  const m = (p: Planned) => make(fyo, byName, p, out);

  const group = await m(L('Payroll Liabilities', current, true));
  const under = group ?? current;
  const leaf = async (name: string) => (await m(L(name, under))) ?? name;
  const perPlace = async (groupName: string, keys: string[]) => {
    const res: Record<string, string> = {};
    if (!keys.length) return res;
    const g = (await m(L(groupName, under, true))) ?? under;
    for (const k of keys)
      res[k] = (await m(L(`${groupName} - ${k}`, g))) ?? `${groupName} - ${k}`;
    return res;
  };
  const accounts: UsPayrollAccounts = {
    chart: 'standard',
    payable: 'Payroll Payable',
    fitWithheld: await leaf('Federal Income Tax Withheld'),
    ssEmployee: await leaf('Social Security Payable - Employee'),
    ssEmployer: await leaf('Social Security Payable - Employer'),
    medicareEmployee: await leaf('Medicare Payable - Employee'),
    medicareEmployer: await leaf('Medicare Payable - Employer'),
    futa: await leaf('FUTA Payable'),
    suta: await perPlace('SUTA Payable', states),
    stateWithheld: await perPlace('State Income Tax Withheld', states),
    localWithheld: await perPlace('Local Income Tax Withheld', localities),
    taxExpense: [
      (await m({
        name: 'Payroll Tax Expense',
        parent: indirect,
        isGroup: false,
        rootType: 'Expense',
        accountNumber: null,
      })) ?? 'Payroll Tax Expense',
    ],
  };
  return { ...out, accounts };
}

/**
 * The payroll accounts of a chart numbered as the US nonprofit chart is
 * (22xx liabilities). The nonprofit's: no FUTA (a 501(c)(3)), and payroll
 * taxes by function (5110, 6110, 7110). #104 P0, the homeowners'
 * association's: FUTA on 2290 (an association owes it), and one payroll
 * tax expense, 6110 under its operating expenses (6000).
 */
async function ensureNumbered(
  fyo: Fyo,
  rows: Row[],
  byName: Map<string, Row>,
  states: string[],
  localities: string[],
  pack: ReportingPack
): Promise<EnsureResult> {
  const hoa = pack === US_HOA;
  const num = (n: string) => rows.find((r) => r.accountNumber === n);
  const payable = num('2200');
  const groups = (hoa ? ['6000'] : ['5000', '6000', '7000']).map(num);
  if (!payable?.parentAccount || groups.some((g) => !g || !g.isGroup))
    throw new PayrollAccountsError(
      'CHART_UNKNOWN',
      hoa
        ? "The US homeowners' association chart here lacks 2200 (payroll liabilities) or 6000 (operating expenses). Nothing was made."
        : 'The US nonprofit chart here lacks 2200 (payroll liabilities) or a function group (5000, 6000, 7000). Nothing was made.'
    );
  const liabilities = payable.parentAccount;
  const out = { created: [] as string[], clashes: [] as PayrollAccountClash[] };
  const n = (number: string, label: string) => `${number} - ${label}`;
  const m = (p: Planned) => make(fyo, byName, p, out, rows);
  const L = (number: string, label: string, parent: string, isGroup = false) =>
    ({
      name: n(number, label),
      parent,
      isGroup,
      rootType: 'Liability',
      accountNumber: number,
    } as Planned);
  const leaf = async (number: string, label: string) =>
    (await m(L(number, label, liabilities))) ?? n(number, label);
  const perPlace = async (hundred: string, label: string, keys: string[]) => {
    const res: Record<string, string> = {};
    if (!keys.length) return res;
    const g = (await m(L(hundred, label, liabilities, true))) ?? liabilities;
    for (const k of keys) {
      const name = `${label} - ${k}`;
      const existing = rows.find(
        (r) => r.parentAccount === g && r.name.endsWith(` - ${name}`)
      );
      if (existing) {
        res[k] = existing.name;
        continue;
      }
      const base = Number(hundred);
      let free: string | null = null;
      for (let i = 1; i <= 9 && !free; i++)
        if (!num(String(base + i))) free = String(base + i);
      if (!free)
        throw new PayrollAccountsError(
          'TOO_MANY',
          `${n(hundred, label)} has no free number left for ${k} (${
            base + 1
          } to ${base + 9} are taken). Nothing was made.`
        );
      res[k] = (await m(L(free, name, g))) ?? n(free, name);
    }
    return res;
  };
  const expense = async (number: string, label: string, parent: string) =>
    (await m({
      name: n(number, label),
      parent,
      isGroup: false,
      rootType: 'Expense',
      accountNumber: number,
    })) ?? n(number, label);

  const accounts: UsPayrollAccounts = {
    chart: hoa ? 'us-hoa' : 'us-nonprofit',
    payable: payable.name,
    fitWithheld: await leaf('2210', 'Federal income tax withheld'),
    ssEmployee: await leaf('2220', 'Social Security payable - employee'),
    ssEmployer: await leaf('2230', 'Social Security payable - employer'),
    medicareEmployee: await leaf('2240', 'Medicare payable - employee'),
    medicareEmployer: await leaf('2250', 'Medicare payable - employer'),
    futa: hoa ? await leaf('2290', 'FUTA payable') : null,
    suta: await perPlace('2260', 'State unemployment payable', states),
    stateWithheld: await perPlace('2270', 'State income tax withheld', states),
    localWithheld: await perPlace(
      '2280',
      'Local income tax withheld',
      localities
    ),
    taxExpense: hoa
      ? [await expense('6110', 'Payroll taxes', groups[0]!.name)]
      : [
          await expense('5110', 'Program payroll taxes', groups[0]!.name),
          await expense(
            '6110',
            'Administrative payroll taxes',
            groups[1]!.name
          ),
          await expense('7110', 'Fundraising payroll taxes', groups[2]!.name),
        ],
  };
  return { ...out, accounts };
}

/** The payroll accounts a company has, by role; read only (nothing made). */
export interface FoundPayrollAccounts {
  chart: 'standard' | 'us-nonprofit' | 'us-hoa';
  fitWithheld: string | null;
  ssEmployee: string | null;
  ssEmployer: string | null;
  medicareEmployee: string | null;
  medicareEmployer: string | null;
  futa: string | null;
  suta: Record<string, string>;
  stateWithheld: Record<string, string>;
  localWithheld: Record<string, string>;
}

/**
 * The US payroll accounts `ensureUsPayrollAccounts` made, by role, found
 * by their names (Standard) or numbers (nonprofit). Reads only. An account
 * that exists with another meaning (a clash) isn't taken: a leaf must be a
 * liability and not a group. Refused (NOT_US) outside the US.
 */
export async function usPayrollAccountsOf(
  fyo: Fyo
): Promise<FoundPayrollAccounts> {
  if (fyo.singles.SystemSettings?.countryCode !== 'us')
    throw new PayrollAccountsError(
      'NOT_US',
      "US payroll is for a company in the United States; this company isn't."
    );
  const rows = await accountRows(fyo);
  const leafOk = (r: Row | undefined) =>
    r && !r.isGroup && r.rootType === 'Liability' ? r.name : null;
  const childrenOf = (group: string | undefined, label: string) => {
    const res: Record<string, string> = {};
    if (!group) return res;
    for (const r of rows) {
      if (r.parentAccount !== group || r.isGroup || r.rootType !== 'Liability')
        continue;
      const k = r.name.split(`${label} - `)[1];
      if (k && (STATE.test(k) || LOCALITY.test(k))) res[k] = r.name;
    }
    return res;
  };
  const pack = await reportingPack(fyo);
  if (usNumberedPack(pack)) {
    const num = (n: string) => rows.find((r) => r.accountNumber === n);
    const group = (n: string) => {
      const g = num(n);
      return g?.isGroup ? g.name : undefined;
    };
    return {
      chart: pack === US_HOA ? 'us-hoa' : 'us-nonprofit',
      fitWithheld: leafOk(num('2210')),
      ssEmployee: leafOk(num('2220')),
      ssEmployer: leafOk(num('2230')),
      medicareEmployee: leafOk(num('2240')),
      medicareEmployer: leafOk(num('2250')),
      // #104 P0: an association owes FUTA; a 501(c)(3) doesn't.
      futa: pack === US_HOA ? leafOk(num('2290')) : null,
      suta: childrenOf(group('2260'), 'State unemployment payable'),
      stateWithheld: childrenOf(group('2270'), 'State income tax withheld'),
      localWithheld: childrenOf(group('2280'), 'Local income tax withheld'),
    };
  }
  const byName = new Map(rows.map((r) => [r.name, r]));
  const leaf = (n: string) => leafOk(byName.get(n));
  const group = (n: string) => (byName.get(n)?.isGroup ? n : undefined);
  return {
    chart: 'standard',
    fitWithheld: leaf('Federal Income Tax Withheld'),
    ssEmployee: leaf('Social Security Payable - Employee'),
    ssEmployer: leaf('Social Security Payable - Employer'),
    medicareEmployee: leaf('Medicare Payable - Employee'),
    medicareEmployer: leaf('Medicare Payable - Employer'),
    futa: leaf('FUTA Payable'),
    suta: childrenOf(group('SUTA Payable'), 'SUTA Payable'),
    stateWithheld: childrenOf(
      group('State Income Tax Withheld'),
      'State Income Tax Withheld'
    ),
    localWithheld: childrenOf(
      group('Local Income Tax Withheld'),
      'Local Income Tax Withheld'
    ),
  };
}
