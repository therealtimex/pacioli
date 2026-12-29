/**
 * Pacioli (#40): a Vietnamese payroll run from gross pay, by the rules in
 * regional/payroll/vnRules.ts. Pure: no ledger, no fyo; exact decimals
 * (agent-tools/decimal.ts), whole đồng.
 *
 * Issue 438: insurance goes by the month the pay is for (the rules on its last
 * day), income tax by the payroll date, the day the pay is paid. July's pay
 * paid in August has July's cap.
 *
 * Per employee (an anonymous code: never a name, personal ID or bank
 * detail):
 * - insurance bases: the insurance salary (default: gross pay), capped at
 *   20 × the base salary for BHXH and BHYT, and at 20 × the regional
 *   minimum wage for BHTN;
 * - employee contributions (BHXH 8%, BHYT 1.5%, BHTN 1%) and employer ones
 *   (BHXH 17.5%, 17.3% from February to December 2027, BHYT 3%, BHTN 1%; KPCĐ 2% of the BHXH base when the company
 *   pays it), each rounded to the đồng, half away from zero;
 * - personal income tax: taxable income (gross − tax-exempt pay) less the
 *   employee contributions and the family deductions, through the
 *   progressive brackets, rounded to the đồng;
 * - net pay = gross − employee contributions − tax.
 *
 * For a resident employee on a labour contract of three months or more;
 * a non-resident (`resident: false`, r182) pays a flat rate on the taxable
 * income, with no deduction. Not handled: the flat 10% withholding (short
 * contracts), the state-sector BHTN cap, a 0.3% occupational-accident rate
 * granted to one company, or its 0% for a new company made from a household
 * business or a cooperative.
 */
import {
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  WHOLE,
  ZERO,
} from '../decimal';
import { FieldIssue } from '../errors';
import {
  BASE_SALARY,
  Bracket,
  Effective,
  FAMILY_DEDUCTIONS,
  inForce,
  INSURANCE_RATES,
  NON_RESIDENT_PIT_RATE,
  PIT_BRACKETS,
  Region,
  REGIONAL_MINIMUM_WAGE,
  VN_PAYROLL_STATUS_NOTE,
} from 'regional/payroll/vnRules';

export interface PayrollEmployeeInput {
  /** An anonymous code, e.g. "NV001": never a name or personal ID. */
  code: string;
  grossPay: string;
  /** Salary for insurance contributions (default: grossPay). */
  insuranceSalary?: string;
  /** Pay exempt from income tax (e.g. allowances within their limits). */
  taxExemptPay?: string;
  dependants: number;
  /** Tax resident (default true); false: the non-resident flat rate. */
  resident?: boolean;
  /** The expense account the gross pay and employer costs go to. */
  expenseAccount?: string;
  /**
   * Issue 445: other pay of this person paid in the same calendar month. Its
   * tax and this one's are worked out together, less what was withheld.
   */
  paidEarlier?: PaidEarlier;
}

export interface PaidEarlier {
  taxablePay: string;
  employeeInsurance: string;
  taxWithheld: string;
  /** Counted for the same `period`: the insurance caps count once. */
  insuranceSalary?: string;
}

export interface PayrollInput {
  /** YYYY-MM. */
  period: string;
  /** The day it is paid: its tax rules (default: the period's last day). */
  payrollDate?: string;
  region: Region;
  /** The employer pays KPCĐ (2%). */
  tradeUnionFee?: boolean;
  employees: PayrollEmployeeInput[];
}

/** The run's amount columns, in the order a payroll sheet lists them. */
export const AMOUNT_KEYS = [
  'grossPay',
  'employeeBhxh',
  'employeeBhyt',
  'employeeBhtn',
  'pit',
  'netPay',
  'employerBhxh',
  'employerBhyt',
  'employerBhtn',
  'tradeUnionFee',
] as const;
export type AmountKey = typeof AMOUNT_KEYS[number];

/**
 * An employee code: letters, digits, "-" and "_", no spaces (so no name),
 * and no run of 9 or more digits (so no citizen ID, tax code or account
 * number). Verifier-2 r9 note 1. Agent r186 (ui r143): the run counts
 * across "-" or "_" between digits, so a 12-digit citizen ID written
 * 012-345-678-901 is refused too; verify2 r119 S4-1: any number of them
 * (012--345--678--901).
 */
export const EMPLOYEE_CODE_PATTERN =
  /^(?!.*\d(?:[-_]*\d){8})[A-Za-z0-9_-]{1,40}$/;
export const EMPLOYEE_CODE_HINT =
  'must be an anonymous code such as "NV001": letters, digits, "-" and "_", no spaces, no run of 9 or more digits, even with "-" or "_" between them (never a name, personal ID or bank detail)';

/** The rule tables, replaceable in tests (a rule change mid-year). */
export interface PayrollRules {
  baseSalary: Effective<number>[];
  regionalMinimumWage: Effective<Record<Region, number>>[];
  insuranceRates: typeof INSURANCE_RATES;
  familyDeductions: typeof FAMILY_DEDUCTIONS;
  pitBrackets: Effective<Bracket[]>[];
  nonResidentPitRate?: Effective<number>[];
  /** Before issue 438: insurance by the payroll date as well. */
  isInsuranceByPayDate?: true;
}

export const VN_PAYROLL_RULES: PayrollRules = {
  baseSalary: BASE_SALARY,
  regionalMinimumWage: REGIONAL_MINIMUM_WAGE,
  insuranceRates: INSURANCE_RATES,
  familyDeductions: FAMILY_DEDUCTIONS,
  pitBrackets: PIT_BRACKETS,
  nonResidentPitRate: NON_RESIDENT_PIT_RATE,
};

const u = (n: number | string) => parseUnits(String(n)) as Units;
/** a × b, both at the decimal scale, rounded at the scale's last digit. */
const mul = (a: Units, b: Units) => {
  const p = a * b;
  const q = p / WHOLE;
  const r = p % WHOLE;
  const twice = (r < ZERO ? -r : r) * 2n;
  return twice >= WHOLE ? q + (p < ZERO ? -1n : 1n) : q;
};
const min = (a: Units, b: Units) => (a < b ? a : b);
const dong = (a: Units) => roundHalfAwayFromZero(a, 0);
const fmt = (a: Units) => formatUnits(a, 0);

/** Tax on `income` through the brackets, exact (not rounded). */
export function progressiveTax(income: Units, brackets: Bracket[]): Units {
  let tax = ZERO;
  let lower = ZERO;
  for (const b of brackets) {
    if (income <= lower) break;
    const upper = b.upTo === null ? income : u(b.upTo);
    tax += mul(min(income, upper) - lower, u(b.rate));
    lower = upper;
  }
  return tax;
}

export const lastDayOf = (period: string) => {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

function wholeDong(
  value: string | undefined,
  field: string,
  issues: FieldIssue[]
): Units | null {
  if (value === undefined) return null;
  const v = parseUnits(value);
  if (v === null || v < ZERO) {
    issues.push({ field, message: 'must be a non-negative amount' });
    return null;
  }
  if (dong(v) !== v) {
    issues.push({ field, message: 'must be whole đồng' });
    return null;
  }
  return v;
}

export type PayrollCalculation =
  | { ok: true; run: PayrollRun }
  | { ok: false; issues: FieldIssue[] };

export interface PayrollRow {
  code: string;
  resident: boolean;
  dependants: number;
  expenseAccount: string | null;
  bases: { bhxhBhyt: string; bhtn: string };
  taxableIncome: string;
  employeeInsurance: string;
  familyDeduction: string;
  assessableIncome: string;
  amounts: Record<AmountKey, string>;
  warnings: string[];
}

export interface PayrollRun {
  status: 'preview';
  statusNote: string;
  country: 'VN';
  currency: 'VND';
  period: string;
  payrollDate: string;
  /** Issue 438: the days whose rules were taken. */
  rulesOf: { insurance: string; incomeTax: string };
  region: Region;
  tradeUnionFee: boolean;
  /** The rule rows applied, each with its legal source and review note. */
  rules: Record<string, unknown>;
  columns: readonly AmountKey[];
  rows: PayrollRow[];
  totals: Record<AmountKey, string>;
  /** Every row: grossPay − employee contributions − pit = netPay. */
  check: { rowsBalance: true };
}

/**
 * The run, or the input problems (field paths as the tools take them).
 * Every amount is a whole-đồng decimal string.
 */
export function calculateVnPayroll(
  input: PayrollInput,
  rules: PayrollRules = VN_PAYROLL_RULES
): PayrollCalculation {
  const issues: FieldIssue[] = [];
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period)) {
    issues.push({ field: 'period', message: 'must be YYYY-MM' });
    return { ok: false, issues };
  }
  const date = input.payrollDate ?? lastDayOf(input.period);
  const insured = rules.isInsuranceByPayDate ? date : lastDayOf(input.period);
  const pick = <T>(table: Effective<T>[], what: string, on = date) => {
    const row = inForce(table, on);
    if (!row)
      issues.push({
        field: input.payrollDate && on === date ? 'payrollDate' : 'period',
        message: `no ${what} rule in force on ${on}`,
      });
    return row;
  };
  const base = pick(rules.baseSalary, 'base salary', insured);
  const regional = pick(
    rules.regionalMinimumWage,
    'regional minimum wage',
    insured
  );
  const rates = pick(rules.insuranceRates, 'insurance rate', insured);
  const deductions = pick(rules.familyDeductions, 'family deduction');
  const brackets = pick(rules.pitBrackets, 'income tax bracket');
  const anyNonResident = input.employees.some((e) => e.resident === false);
  const nonResident = anyNonResident
    ? pick(rules.nonResidentPitRate ?? [], 'non-resident income tax rate')
    : undefined;
  if (
    !base ||
    !regional ||
    !rates ||
    !deductions ||
    !brackets ||
    (anyNonResident && !nonResident)
  ) {
    return { ok: false, issues };
  }

  const r = rates.value;
  const regionalWage = u(regional.value[input.region]);
  const capBhxh = u(base.value) * BigInt(r.capMultiple);
  const capBhtn = regionalWage * BigInt(r.capMultiple);

  const seen = new Map<string, number>();
  const rows: PayrollRow[] = [];
  const totals = Object.fromEntries(
    AMOUNT_KEYS.map((k) => [k, ZERO])
  ) as Record<AmountKey, Units>;
  for (const [i, e] of input.employees.entries()) {
    const path = `employees[${i}]`;
    const code = e.code.trim();
    if (!EMPLOYEE_CODE_PATTERN.test(code)) {
      issues.push({ field: `${path}.code`, message: EMPLOYEE_CODE_HINT });
      continue;
    }
    if (seen.has(code)) {
      issues.push({
        field: `${path}.code`,
        message: `${code} is also employees[${String(seen.get(code))}]`,
      });
      continue;
    }
    seen.set(code, i);
    const before = issues.length;
    const gross = wholeDong(e.grossPay, `${path}.grossPay`, issues);
    const insuranceSalary =
      wholeDong(e.insuranceSalary, `${path}.insuranceSalary`, issues) ?? gross;
    const exempt =
      wholeDong(e.taxExemptPay, `${path}.taxExemptPay`, issues) ?? ZERO;
    if (gross === null || insuranceSalary === null || issues.length > before)
      continue;
    if (exempt > gross) {
      issues.push({
        field: `${path}.taxExemptPay`,
        message: `${fmt(exempt)} is more than the gross pay ${fmt(gross)}`,
      });
      continue;
    }

    const given = e.paidEarlier;
    const at = `${path}.paidEarlier`;
    const earlier = {
      taxable: wholeDong(given?.taxablePay, `${at}.taxablePay`, issues) ?? ZERO,
      insurance:
        wholeDong(
          given?.employeeInsurance,
          `${at}.employeeInsurance`,
          issues
        ) ?? ZERO,
      tax: wholeDong(given?.taxWithheld, `${at}.taxWithheld`, issues) ?? ZERO,
      insured:
        wholeDong(given?.insuranceSalary, `${at}.insuranceSalary`, issues) ??
        ZERO,
    };
    // Not by default: a bonus on its own mostly has none.
    if (given && e.insuranceSalary === undefined)
      issues.push({
        field: `${path}.insuranceSalary`,
        message:
          'give it together with paidEarlier: the part of this pay that insurance is paid on, 0 for a bonus on its own',
      });
    if (issues.length > before) continue;
    // What is left of a cap once the same period's earlier pay took its part.
    const baseUpTo = (cap: Units) =>
      min(earlier.insured + insuranceSalary, cap) - min(earlier.insured, cap);
    const bhxhBase = baseUpTo(capBhxh);
    const bhtnBase = baseUpTo(capBhtn);
    const amounts = {
      grossPay: gross,
      employeeBhxh: dong(mul(bhxhBase, u(r.employee.bhxh))),
      employeeBhyt: dong(mul(bhxhBase, u(r.employee.bhyt))),
      employeeBhtn: dong(mul(bhtnBase, u(r.employee.bhtn))),
      pit: ZERO,
      netPay: ZERO,
      employerBhxh: dong(mul(bhxhBase, u(r.employer.bhxh))),
      employerBhyt: dong(mul(bhxhBase, u(r.employer.bhyt))),
      employerBhtn: dong(mul(bhtnBase, u(r.employer.bhtn))),
      tradeUnionFee: input.tradeUnionFee
        ? dong(mul(bhxhBase, u(r.tradeUnionFee)))
        : ZERO,
    } as Record<AmountKey, Units>;
    const employeeInsurance =
      amounts.employeeBhxh + amounts.employeeBhyt + amounts.employeeBhtn;
    const taxable = gross - exempt;
    const resident = e.resident !== false;
    // A non-resident: the flat rate on the taxable income, no deduction.
    const familyDeduction = resident
      ? u(deductions.value.personal) +
        u(deductions.value.perDependant) * BigInt(e.dependants)
      : ZERO;
    const aboveZero = (a: Units) => (a > ZERO ? a : ZERO);
    // The month's earlier pay took the deductions and its share of the rates.
    const beforeThis = resident
      ? aboveZero(earlier.taxable - earlier.insurance - familyDeduction)
      : ZERO;
    const together = resident
      ? aboveZero(
          earlier.taxable -
            earlier.insurance +
            taxable -
            employeeInsurance -
            familyDeduction
        )
      : taxable;
    const assessable = together - beforeThis;
    const due = resident
      ? dong(progressiveTax(together, brackets.value)) - earlier.tax
      : dong(mul(together, u(nonResident!.value)));
    amounts.pit = aboveZero(due);
    amounts.netPay = gross - employeeInsurance - amounts.pit;

    const warnings: string[] = [];
    if (due < ZERO)
      warnings.push(
        `${fmt(
          -due
        )} more tax was withheld earlier in the month than all of its pay needs, so nothing is withheld here`
      );
    if (
      insuranceSalary > ZERO &&
      earlier.insured + insuranceSalary < regionalWage
    )
      warnings.push(
        `the insurance salary ${fmt(insuranceSalary)} is below region ${
          input.region
        }'s minimum wage ${fmt(regionalWage)}`
      );
    if (earlier.insured + insuranceSalary > capBhxh)
      warnings.push(
        `BHXH and BHYT are capped at ${fmt(capBhxh)} (${
          r.capMultiple
        } × the base salary)`
      );
    if (earlier.insured + insuranceSalary > capBhtn)
      warnings.push(
        `BHTN is capped at ${fmt(capBhtn)} (${r.capMultiple} × region ${
          input.region
        }'s minimum wage)`
      );
    if (amounts.netPay < ZERO)
      warnings.push(
        'the net pay is negative: check the gross and insurance salary'
      );

    for (const k of AMOUNT_KEYS) totals[k] += amounts[k];
    rows.push({
      code,
      resident,
      dependants: e.dependants,
      expenseAccount: e.expenseAccount?.trim() || null,
      bases: { bhxhBhyt: fmt(bhxhBase), bhtn: fmt(bhtnBase) },
      taxableIncome: fmt(taxable),
      employeeInsurance: fmt(employeeInsurance),
      // Once for a month: the run with the earlier pay has it.
      familyDeduction: fmt(given ? ZERO : familyDeduction),
      assessableIncome: fmt(assessable),
      amounts: Object.fromEntries(
        AMOUNT_KEYS.map((k) => [k, fmt(amounts[k])])
      ) as Record<AmountKey, string>,
      warnings,
    });
  }
  if (issues.length) return { ok: false, issues };

  const ruleRow = <T>(row: Effective<T>, value: unknown = row.value) => ({
    from: row.from,
    value,
    source: row.source,
    pendingReview: row.pendingReview ?? null,
  });
  return {
    ok: true,
    run: {
      status: 'preview',
      statusNote: VN_PAYROLL_STATUS_NOTE,
      country: 'VN',
      currency: 'VND',
      period: input.period,
      payrollDate: date,
      rulesOf: { insurance: insured, incomeTax: date },
      region: input.region,
      tradeUnionFee: !!input.tradeUnionFee,
      rules: {
        baseSalary: ruleRow(base),
        regionalMinimumWage: ruleRow(regional, regional.value[input.region]),
        insuranceRates: ruleRow(rates),
        familyDeductions: ruleRow(deductions),
        incomeTaxBrackets: ruleRow(brackets),
        ...(nonResident
          ? { nonResidentIncomeTaxRate: ruleRow(nonResident) }
          : {}),
        caps: { bhxhBhyt: fmt(capBhxh), bhtn: fmt(capBhtn) },
      },
      columns: AMOUNT_KEYS,
      rows,
      totals: Object.fromEntries(
        AMOUNT_KEYS.map((k) => [k, fmt(totals[k])])
      ) as Record<AmountKey, string>,
      check: { rowsBalance: true },
    },
  };
}
