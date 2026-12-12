/**
 * Payroll import (#39): `set_payroll_mapping`, `get_payroll_mappings` and
 * `import_payroll_run`.
 *
 * A company sets its mapping once: which sheet column is gross pay, which
 * are deductions withheld and employer contributions (and to which
 * accounts), which is net pay. A payroll run (from a provider, a
 * spreadsheet, or calculate_vn_payroll) is then imported as CSV: one row per
 * anonymous employee code. The import drafts the payroll journal entry, per
 * account and never per employee, and the net pay transfer; both wait for
 * approval like any draft. The same run imported again creates nothing.
 *
 * What the sheet may hold is checked as the request is read (see
 * agent-tools/payroll/sheet.ts), so no name, ID or bank detail reaches a
 * document, a view or the tool-call log.
 */
import { createHash } from 'crypto';
import { Doc } from 'fyo/model/doc';
import { Fyo } from 'fyo';
import { storedOrganizationType } from 'models/organizationType';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import {
  EMPLOYEE_TOTAL_COLUMN,
  EmployeeTotals,
  payrollRunDecimals,
  recordPayrollRun,
} from 'models/payroll/payrollRun';
import {
  ensureUsPayrollAccounts,
  PayrollAccountsError,
  UsPayrollAccounts,
} from 'models/payroll/us/accounts';
import { usRunChecks } from 'models/payroll/us/checks';
import { reportingPack, US_NONPROFIT } from 'models/statements/packWords';
import {
  VN_PAYROLL_ACCOUNTS,
  vnPayrollAccountsFor,
} from 'regional/payroll/vnRules';
import {
  configAuditName,
  configAuditsFor,
  recordConfigAudit,
} from '../auditLog';
import { formatUnits, Units } from '../decimal';
import {
  AgentToolError,
  fieldError,
  FieldIssue,
  validationError,
} from '../errors';
import {
  companyCurrency,
  JOURNAL_ENTRY,
  loadDoc,
  serializeJournalEntry,
} from '../helpers';
import { findImportRecord, writeImportRecord } from '../imports/records';
import {
  COLUMN_KINDS,
  COLUMN_NAME,
  COLUMN_NAME_HINT,
  CODE_COLUMN,
  EntryLine,
  EXPENSE_COLUMN,
  Mapping,
  MappingColumn,
  parsePayrollSheet,
  PayrollSheet,
  payrollEntry,
  PayrollEntry,
  PayrollSheetSpec,
  personalColumn,
  sheetHash,
  SheetRow,
} from '../payroll/sheet';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { ChartAccount, findChartAccount } from './chart';
import { companyDecimals, createDraftJournalEntry } from './imports';
import { remarkMonth, remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

export const PAYROLL_MAPPING = 'PayrollMapping';
const PAYROLL_MAPPING_COLUMN = 'PayrollMappingColumn';
const SOURCE_RUN = 'payroll-run';
const SOURCE_LABEL = 'payroll-run-label';
const SOURCE_NET = 'payroll-net-pay';

type Who = { agentId: string; reason: string };

/* ------------------------------------------------------------------ */
/* Reading a mapping                                                   */
/* ------------------------------------------------------------------ */

export interface MappingOut extends Mapping {
  /** The header import_payroll_run expects. */
  sheetHeader: string[];
}

function toMapping(doc: Record<string, unknown>): MappingOut {
  const columns = ((doc.columns as Record<string, unknown>[]) ?? [])
    .slice()
    .sort((a, b) => ((a.idx as number) ?? 0) - ((b.idx as number) ?? 0))
    .map(
      (c): MappingColumn => ({
        column: c.column as string,
        kind: c.kind as MappingColumn['kind'],
        account: (c.account as string) || null,
        expenseAccount: (c.expenseAccount as string) || null,
      })
    );
  return {
    name: doc.name as string,
    payableAccount: doc.payableAccount as string,
    expenseAccount: doc.expenseAccount as string,
    bankAccount: (doc.bankAccount as string) || null,
    preset: (doc.preset as string) || null,
    columns,
    keepEmployeeTotals: Boolean(doc.keepEmployeeTotals),
    sheetHeader: [CODE_COLUMN, ...columns.map((c) => c.column)],
  };
}

export async function getPayrollMapping(
  fyo: Fyo,
  name: string
): Promise<MappingOut | null> {
  const [doc] = (await fyo.db.getAllRaw(PAYROLL_MAPPING, {
    fields: [
      'name',
      'payableAccount',
      'expenseAccount',
      'bankAccount',
      'preset',
      'keepEmployeeTotals',
    ],
    filters: { name },
  })) as Record<string, unknown>[];
  if (!doc) return null;
  const columns = (await fyo.db.getAllRaw(PAYROLL_MAPPING_COLUMN, {
    fields: ['column', 'kind', 'account', 'expenseAccount', 'idx'],
    filters: { parent: name },
  })) as Record<string, unknown>[];
  return toMapping({ ...doc, columns });
}

async function allMappings(fyo: Fyo): Promise<MappingOut[]> {
  const names = (
    (await fyo.db.getAllRaw(PAYROLL_MAPPING, {
      fields: ['name'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map((r) => r.name);
  const out: MappingOut[] = [];
  for (const n of names) out.push((await getPayrollMapping(fyo, n))!);
  return out;
}

export function payrollMappingHistory(fyo: Fyo, name: string) {
  return configAuditsFor(fyo, PAYROLL_MAPPING, name);
}

/* ------------------------------------------------------------------ */
/* Account checks                                                      */
/* ------------------------------------------------------------------ */

type AccountRole = 'expense' | 'liability' | 'bank';

async function checkAccount(
  fyo: Fyo,
  value: string,
  field: string,
  role: AccountRole
): Promise<ChartAccount> {
  const a = await findChartAccount(fyo, value, field);
  const currency = companyCurrency(fyo);
  const problem = a.isGroup
    ? 'is a group; payroll posts to a leaf account'
    : a.disabled
    ? 'is disabled'
    : a.currency && a.currency !== currency
    ? `is in ${a.currency}; payroll posts in the company currency (${currency})`
    : role === 'expense' && a.rootType !== 'Expense'
    ? `is an ${a.rootType.toLowerCase()} account; pay and employer costs go to an expense account`
    : role === 'liability' && a.rootType !== 'Liability'
    ? `is an ${a.rootType.toLowerCase()} account; pay owed and amounts withheld are liabilities`
    : role === 'bank' && !['Bank', 'Cash'].includes(a.accountType ?? '')
    ? 'is not a bank or cash account; net pay is paid from one'
    : null;
  if (problem) throw fieldError(field, `"${a.name}" ${problem}`);
  return a;
}

/* ------------------------------------------------------------------ */
/* set_payroll_mapping                                                 */
/* ------------------------------------------------------------------ */

const PRESETS = ['vn-tt133', 'us-payroll'] as const;
type Preset = typeof PRESETS[number];

const columnInput = s.object({
  column: s.string({
    min: 1,
    max: 40,
    pattern: COLUMN_NAME,
    patternHint: COLUMN_NAME_HINT,
    description: 'The sheet column, as its header says, e.g. "grossPay".',
  }),
  kind: s.enum(
    COLUMN_KINDS,
    'gross: pay earned (Dr expense / Cr payable). deduction: withheld from pay (Dr payable / Cr account), e.g. employee insurance or income tax. employer: the employer’s cost on top (Dr expense / Cr account). net: what is paid out; one column, checked as gross − deductions on every row. basis: a wage base the provider reports (e.g. Social Security wages), totalled for the run’s checks and never posted; takes no account.'
  ),
  account: s.optional(
    s.string({
      max: 200,
      description:
        'deduction and employer: the liability credited (required), e.g. "3383" or "Payroll Taxes Payable". gross: an expense account for this column (optional; else the row’s expenseAccount, else the mapping’s). net: not taken.',
    })
  ),
  expenseAccount: s.optional(
    s.string({
      max: 200,
      description:
        'employer only: the expense account debited (optional; else the row’s expenseAccount, else the mapping’s).',
    })
  ),
});

const setInput = s.object({
  ...writeFields,
  name: s.string({
    min: 1,
    max: 60,
    description:
      'The mapping’s name, e.g. "Default" or the payroll provider’s. Setting a name that exists replaces that mapping.',
  }),
  preset: s.optional(
    s.enum(
      PRESETS,
      'vn-tt133: the columns calculate_vn_payroll returns, on the TT133 accounts create_draft_vn_payroll_entry uses (3341; 3383, 3384, 3385 for BHXH, BHYT, BHTN; 3335 for income tax; 3382 for KPCĐ). us-payroll (#103, a US company): a US provider’s columns (gross_pay; fit_withheld, ss_employee, medicare_employee, state_withheld_ST, local_withheld_CODE; ss_employer, medicare_employer, futa, suta_ST; net_pay; and the wage bases fit_wages, ss_wages, ss_tips, medicare_wages, addl_medicare_wages, addl_medicare, futa_wages, suta_wages_ST, state_wages_ST, local_wages_CODE), on payroll accounts it makes when missing (named in the audit record). No futa columns on the US nonprofit chart: FUTA isn’t computed, because that chart is for 501(c)(3) organizations, which owe none (another 501(c) organization owes FUTA and isn’t supported yet). Its runs are dated on the pay date. Instead of `columns`.'
    )
  ),
  states: s.optional(
    s.array(
      s.string({
        max: 2,
        description: 'A state code, two capital letters, e.g. "CA".',
      }),
      {
        max: 20,
        description:
          'us-payroll only: the states the company withholds income tax and pays unemployment tax in; each gets its columns (state_withheld_ST, suta_ST, state_wages_ST, suta_wages_ST) and accounts.',
      }
    )
  ),
  localities: s.optional(
    s.array(
      s.string({
        max: 20,
        description: 'A locality code, e.g. "NYC".',
      }),
      {
        max: 20,
        description:
          'us-payroll only: local income tax codes; each gets local_withheld_CODE and local_wages_CODE and an account.',
      }
    )
  ),
  keepEmployeeTotals: s.optional(
    s.boolean(
      "us-payroll only (#103): keep each anonymous employee code's W-2 totals (the wage bases and the taxes withheld, never a name or ID) on every run imported from now on, for get_w2_totals' W-2 per code and the per-employee checks. Default false: runs keep totals only. Runs imported before keep none. Recorded in the audit record."
    )
  ),
  payrollTaxExpenseAccount: s.optional(
    s.string({
      max: 200,
      description:
        'us-payroll only: the expense account debited for the employer’s taxes (ss_employer, medicare_employer, futa, suta_ST). Standard chart: default "Payroll Tax Expense". US nonprofit chart: required, the company’s choice of 5110 (program), 6110 (administrative) or 7110 (fundraising).',
    })
  ),
  extraColumns: s.optional(
    s.array(columnInput, {
      max: 20,
      description:
        'With `preset`: the company’s own further columns, e.g. a 401(k) deduction, under the same rules as `columns`. Added after the preset’s.',
    })
  ),
  payableAccount: s.optional(
    s.string({
      max: 200,
      description:
        'The liability the pay is owed on until paid, e.g. "3341" or "Salaries Payable". Required unless `preset`, which gives 3341.',
    })
  ),
  expenseAccount: s.string({
    max: 200,
    description:
      'The expense account for gross pay and employer costs when neither the column nor the row names one, e.g. "6422" or "Salaries".',
  }),
  bankAccount: s.optional(
    s.nullable(
      s.string({
        max: 200,
        description:
          'The bank or cash account net pay is paid from, for the net pay draft; null clears it.',
      })
    )
  ),
  columns: s.optional(
    s.array(columnInput, {
      min: 2,
      max: 40,
      description:
        'Every amount column of the sheet: at least one gross, exactly one net. Instead of `preset`.',
    })
  ),
});
type SetArgs = InferShape<typeof setInput.shape> & Who;

type ColumnIn = InferShape<typeof columnInput.shape>;

/** agent r187: on the company's chart (tt99: 3386 for BHTN). */
function vnColumns(
  a: Record<keyof typeof VN_PAYROLL_ACCOUNTS, string>
): ColumnIn[] {
  return [
    { column: 'grossPay', kind: 'gross' },
    { column: 'employeeBhxh', kind: 'deduction', account: a.bhxh },
    { column: 'employeeBhyt', kind: 'deduction', account: a.bhyt },
    { column: 'employeeBhtn', kind: 'deduction', account: a.bhtn },
    { column: 'pit', kind: 'deduction', account: a.pit },
    { column: 'netPay', kind: 'net' },
    { column: 'employerBhxh', kind: 'employer', account: a.bhxh },
    { column: 'employerBhyt', kind: 'employer', account: a.bhyt },
    { column: 'employerBhtn', kind: 'employer', account: a.bhtn },
    { column: 'tradeUnionFee', kind: 'employer', account: a.tradeUnion },
  ];
}

/**
 * #103 F: the us-payroll preset's columns (contract r97, "The preset"), on
 * the accounts ensureUsPayrollAccounts gave. `taxExpense` is the employer
 * taxes' expense account. No futa columns where `accounts.futa` is null
 * (the nonprofit chart).
 */
function usColumns(
  accounts: UsPayrollAccounts,
  taxExpense: string,
  states: string[],
  localities: string[]
): ColumnIn[] {
  const er = (column: string, account: string): ColumnIn => ({
    column,
    kind: 'employer',
    account,
    expenseAccount: taxExpense,
  });
  const basis = (column: string): ColumnIn => ({ column, kind: 'basis' });
  return [
    { column: 'gross_pay', kind: 'gross' },
    {
      column: 'fit_withheld',
      kind: 'deduction',
      account: accounts.fitWithheld,
    },
    { column: 'ss_employee', kind: 'deduction', account: accounts.ssEmployee },
    {
      column: 'medicare_employee',
      kind: 'deduction',
      account: accounts.medicareEmployee,
    },
    ...states.map(
      (st): ColumnIn => ({
        column: `state_withheld_${st}`,
        kind: 'deduction',
        account: accounts.stateWithheld[st],
      })
    ),
    ...localities.map(
      (code): ColumnIn => ({
        column: `local_withheld_${code}`,
        kind: 'deduction',
        account: accounts.localWithheld[code],
      })
    ),
    er('ss_employer', accounts.ssEmployer),
    er('medicare_employer', accounts.medicareEmployer),
    ...(accounts.futa ? [er('futa', accounts.futa)] : []),
    ...states.map((st) => er(`suta_${st}`, accounts.suta[st])),
    { column: 'net_pay', kind: 'net' },
    basis('fit_wages'),
    basis('ss_wages'),
    basis('ss_tips'),
    basis('medicare_wages'),
    basis('addl_medicare_wages'),
    basis('addl_medicare'),
    ...(accounts.futa ? [basis('futa_wages')] : []),
    ...states.map((st) => basis(`suta_wages_${st}`)),
    ...states.map((st) => basis(`state_wages_${st}`)),
    ...localities.map((code) => basis(`local_wages_${code}`)),
  ];
}

/** What a preset gives resolveMapping: its columns and payable. */
interface PresetParts {
  preset: Preset;
  columns: ColumnIn[];
  payable: string;
}

/** The input checks that need no account read (before any write). */
function checkSetShape(input: SetArgs) {
  if (input.preset && input.columns)
    throw fieldError('columns', 'give `preset` or `columns`, not both');
  if (!input.preset && !input.columns)
    throw fieldError('columns', 'is required (or give `preset`)');
  if (input.extraColumns && !input.preset)
    throw fieldError(
      'extraColumns',
      'goes with `preset`; without one, give every column in `columns`'
    );
  if (input.preset !== 'us-payroll')
    for (const f of [
      'states',
      'localities',
      'payrollTaxExpenseAccount',
      'keepEmployeeTotals',
    ] as const)
      if (input[f] !== undefined)
        throw fieldError(f, 'is for `preset: "us-payroll"` only');
}

async function resolveMapping(
  fyo: Fyo,
  input: SetArgs,
  parts: PresetParts | null
): Promise<Mapping> {
  const presetCount = parts?.columns.length ?? 0;
  const columnsIn = parts
    ? [...parts.columns, ...(input.extraColumns ?? [])]
    : input.columns!;
  const payableIn = input.payableAccount ?? parts?.payable;
  if (!payableIn) throw fieldError('payableAccount', 'is required');

  const payable = await checkAccount(
    fyo,
    payableIn,
    'payableAccount',
    'liability'
  );
  const expense = await checkAccount(
    fyo,
    input.expenseAccount,
    'expenseAccount',
    'expense'
  );
  const bank = input.bankAccount
    ? await checkAccount(fyo, input.bankAccount, 'bankAccount', 'bank')
    : null;

  const field = (i: number, f: string) =>
    input.columns
      ? `columns[${i}].${f}`
      : i < presetCount
      ? 'preset'
      : `extraColumns[${i - presetCount}].${f}`;
  const columns: MappingColumn[] = [];
  const seen = new Map<string, number>();
  for (const [i, c] of columnsIn.entries()) {
    const lower = c.column.toLowerCase();
    if (seen.has(lower))
      throw fieldError(
        field(i, 'column'),
        `"${c.column}" is also columns[${String(seen.get(lower))}]`
      );
    seen.set(lower, i);
    if (c.column === CODE_COLUMN || c.column === EXPENSE_COLUMN)
      throw fieldError(
        field(i, 'column'),
        `"${c.column}" is the sheet's ${
          c.column === CODE_COLUMN ? 'employee code' : 'row expense account'
        } column, not an amount`
      );
    if (personalColumn(c.column))
      throw fieldError(
        field(i, 'column'),
        `"${c.column}" looks like personal data (a name, ID, bank detail or contact); the books never hold it`
      );
    let account: string | null = null;
    let expenseAccount: string | null = null;
    if (c.kind === 'net') {
      if (c.account || c.expenseAccount)
        throw fieldError(
          field(i, c.account ? 'account' : 'expenseAccount'),
          'net pay takes no account: it stays on the payable account until paid'
        );
    } else if (c.kind === 'basis') {
      if (c.account || c.expenseAccount)
        throw fieldError(
          field(i, c.account ? 'account' : 'expenseAccount'),
          'a basis column is a wage base, never posted: it takes no account'
        );
    } else if (c.kind === 'gross') {
      if (c.expenseAccount)
        throw fieldError(
          field(i, 'expenseAccount'),
          'a gross column names its expense account in `account`'
        );
      if (c.account)
        account = (
          await checkAccount(fyo, c.account, field(i, 'account'), 'expense')
        ).name;
    } else {
      if (!c.account)
        throw fieldError(
          field(i, 'account'),
          `is required: the liability a${
            c.kind === 'employer' ? 'n employer contribution' : ' deduction'
          } is credited to`
        );
      account = (
        await checkAccount(fyo, c.account, field(i, 'account'), 'liability')
      ).name;
      if (account === payable.name)
        throw fieldError(
          field(i, 'account'),
          `is the payable account; ${c.kind} amounts go to their own liability`
        );
      if (c.kind === 'deduction' && c.expenseAccount)
        throw fieldError(
          field(i, 'expenseAccount'),
          'a deduction is withheld from pay: it takes no expense account'
        );
      if (c.expenseAccount)
        expenseAccount = (
          await checkAccount(
            fyo,
            c.expenseAccount,
            field(i, 'expenseAccount'),
            'expense'
          )
        ).name;
    }
    columns.push({ column: c.column, kind: c.kind, account, expenseAccount });
  }
  const nets = columns.filter((c) => c.kind === 'net').length;
  if (nets !== 1)
    throw fieldError(
      'columns',
      `needs exactly one net column, has ${nets}: every row is checked as gross − deductions = net`
    );
  if (!columns.some((c) => c.kind === 'gross'))
    throw fieldError('columns', 'needs at least one gross column');
  return {
    name: input.name.trim(),
    payableAccount: payable.name,
    expenseAccount: expense.name,
    bankAccount: bank?.name ?? null,
    preset: parts?.preset ?? null,
    columns,
    keepEmployeeTotals: input.keepEmployeeTotals ?? false,
  };
}

const ACCOUNTS_FIELD: Record<string, string> = {
  NOT_US: 'preset',
  CHART_UNKNOWN: 'preset',
  BAD_STATE: 'states',
  BAD_LOCALITY: 'localities',
  TOO_MANY: 'states',
};

/**
 * #103 F: the us-payroll preset's parts. Makes the missing payroll accounts
 * (core's ensureUsPayrollAccounts, inside the caller's transaction, so a
 * later refusal rolls them back with the mapping). Refused while a planned
 * account clashes with one of another meaning, naming each, so a mapping
 * never points at it.
 */
async function usPreset(
  fyo: Fyo,
  input: SetArgs
): Promise<{ parts: PresetParts; created: string[] }> {
  const states = [...new Set(input.states ?? [])];
  const localities = [...new Set(input.localities ?? [])];
  let made: Awaited<ReturnType<typeof ensureUsPayrollAccounts>>;
  try {
    made = await ensureUsPayrollAccounts(fyo, { states, localities });
  } catch (e) {
    if (!(e instanceof PayrollAccountsError)) throw e;
    // The core's words name their own field ("states: …"); keep one.
    throw fieldError(
      ACCOUNTS_FIELD[e.code] ?? 'preset',
      e.message.replace(/^(states|localities): /, '')
    );
  }
  if (made.clashes.length)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `preset: the us-payroll accounts can't be set: ${made.clashes
        .map((c) => `"${c.account}" (planned as ${c.planned}) ${c.why}`)
        .join(
          '; '
        )}. Rename or move that account, then set the mapping again. Nothing was made.`,
      {
        field: 'preset',
        reason: 'PAYROLL_ACCOUNT_CLASH',
        clashes: made.clashes,
      }
    );
  const a = made.accounts;
  const given =
    input.payrollTaxExpenseAccount ??
    // #104 P0: a chart with one payroll tax expense (Standard, the
    // homeowners' association's) takes it; the nonprofit's has three.
    (a.taxExpense.length === 1 ? a.taxExpense[0] : undefined);
  if (!given)
    throw fieldError(
      'payrollTaxExpenseAccount',
      `is required on the US nonprofit chart: the employer's payroll taxes go to ${a.taxExpense
        .map((t) => `"${t}"`)
        .join(', ')} by function, and which is the company's choice`
    );
  const taxExpense = (
    await checkAccount(fyo, given, 'payrollTaxExpenseAccount', 'expense')
  ).name;
  return {
    parts: {
      preset: 'us-payroll',
      columns: usColumns(a, taxExpense, states, localities),
      payable: a.payable,
    },
    created: made.created,
  };
}

const forAudit = (m: Mapping) => ({
  preset: m.preset,
  payableAccount: m.payableAccount,
  expenseAccount: m.expenseAccount,
  bankAccount: m.bankAccount,
  columns: m.columns,
  // #103 §1d: said only when chosen, so mappings without it read as before.
  ...(m.keepEmployeeTotals ? { keepEmployeeTotals: true } : {}),
});
const same = (a: Mapping, b: Mapping) =>
  JSON.stringify(forAudit(a)) === JSON.stringify(forAudit(b));

export const setPayrollMappingTool: WriteTool = {
  name: 'set_payroll_mapping',
  kind: 'write',
  description:
    "Set a company's payroll mapping (#39), once: which payroll sheet column is gross pay, which are deductions withheld and employer contributions and the liability each is credited to, which is net pay, plus the payable, default expense and (optional) bank account. A recorded configuration change, no approval: it posts nothing. Imports post per account, never per employee (no employee enters the ledger). `preset: \"vn-tt133\"` gives calculate_vn_payroll's columns on the TT133 accounts. `preset: \"us-payroll\"` (#103, a US company, with `states` and `localities`) gives a US provider's columns, makes the payroll accounts it lacks (listed in `accountsCreated` and the audit record) and dates its runs on the pay date; refused (PAYROLL_ACCOUNT_CLASH, naming each) while an account it plans exists with another meaning, and then nothing is made. `extraColumns` adds the company's own columns to a preset's (e.g. a 401(k) deduction). basis columns are wage bases, totalled for the run's checks, never posted. A name that exists is replaced (only later imports read it). Refused: no net column or two, no gross column, a deduction or employer column without its liability, the payable account as a column's account, a column named code/expenseAccount or like personal data, an account on a basis column, and accounts that are groups, disabled, in another currency or of the wrong kind (expense, liability, bank/cash); each refusal names the field. Leaves an AuditRecord (PayrollMappingAdded / PayrollMappingChanged). The same mapping again: changed false.",
  input: setInput,
  async run(ctx, input: SetArgs, call) {
    const { fyo } = ctx;
    const name = input.name.trim();
    if (
      call.reference?.schemaName === PAYROLL_MAPPING &&
      call.reference.name === name
    ) {
      const done = await fyo.db.exists(
        ModelNameEnum.AuditRecord,
        configAuditName(call.key, name)
      );
      return {
        result: {
          mapping: await getPayrollMapping(fyo, name),
          changed: done,
          auditRecord: done ? configAuditName(call.key, name) : null,
        },
        reference: call.reference,
      };
    }
    checkSetShape(input);
    // One transaction: the us-payroll accounts, the mapping and its audit
    // record are kept together, and any refusal leaves none of them.
    const outcome = await withDbTransaction(fyo, async () => {
      let parts: PresetParts | null = null;
      let created: string[] = [];
      if (input.preset === 'vn-tt133')
        parts = {
          preset: 'vn-tt133',
          columns: vnColumns(
            vnPayrollAccountsFor(await storedOrganizationType(fyo))
          ),
          payable: VN_PAYROLL_ACCOUNTS.payable,
        };
      else if (input.preset === 'us-payroll')
        ({ parts, created } = await usPreset(fyo, input));
      const mapping = await resolveMapping(fyo, input, parts);
      const before = await getPayrollMapping(fyo, name);
      if (before && same(before, mapping) && !created.length)
        return { before, auditRecord: null };
      const values = {
        payableAccount: mapping.payableAccount,
        expenseAccount: mapping.expenseAccount,
        bankAccount: mapping.bankAccount,
        preset: mapping.preset,
        keepEmployeeTotals: mapping.keepEmployeeTotals,
      };
      const rows = mapping.columns.map((c) => ({ ...c }));
      let doc: Doc;
      if (before) {
        doc = await fyo.doc.getDoc(PAYROLL_MAPPING, name, {
          skipDocumentCache: true,
        });
        // Doc.set appends to a table; empty it first so the rows are
        // replaced.
        doc.columns = [];
        await doc.set({ ...values, columns: rows });
      } else {
        doc = fyo.doc.getNewDoc(PAYROLL_MAPPING, {
          name,
          ...values,
          columns: rows,
        });
      }
      await doc.sync();
      const record = await recordConfigAudit(fyo, {
        tool: 'set_payroll_mapping',
        kind: before ? 'PayrollMappingChanged' : 'PayrollMappingAdded',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: PAYROLL_MAPPING,
        targetName: name,
        before: before ? forAudit(before) : null,
        // #103 F (contract r97): the accounts made for the preset, by name
        // (the core writes no audit record of its own).
        after: {
          ...forAudit(mapping),
          ...(input.preset === 'us-payroll'
            ? { accountsCreated: created }
            : {}),
        },
      });
      await call.attach(PAYROLL_MAPPING, name);
      return { before: null, auditRecord: record, created };
    });
    if (!outcome.auditRecord)
      return {
        result: { mapping: outcome.before, changed: false, auditRecord: null },
        reference: { schemaName: PAYROLL_MAPPING, name },
      };
    const auditRecord = outcome.auditRecord;
    return {
      result: {
        mapping: await getPayrollMapping(fyo, name),
        changed: true,
        auditRecord,
        ...(input.preset === 'us-payroll'
          ? { accountsCreated: outcome.created ?? [] }
          : {}),
      },
      reference: { schemaName: PAYROLL_MAPPING, name },
    };
  },
};

/* ------------------------------------------------------------------ */
/* get_payroll_mappings                                                */
/* ------------------------------------------------------------------ */

const getInput = s.object({
  name: s.optional(
    s.string({ max: 60, description: 'One mapping, by name; default all.' })
  ),
});

export const getPayrollMappingsTool: ReadTool = {
  name: 'get_payroll_mappings',
  kind: 'read',
  description:
    'The payroll mappings (#39): for each, the payable, default expense and bank account, every column with its kind and account, and `sheetHeader`, the header import_payroll_run expects (plus an optional expenseAccount column). Unknown name NOT_FOUND on name.',
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    const { fyo } = ctx;
    if (input.name !== undefined) {
      const one = await getPayrollMapping(fyo, input.name.trim());
      if (!one)
        throw fieldError(
          'name',
          `payroll mapping "${input.name}" does not exist (set_payroll_mapping)`,
          'NOT_FOUND'
        );
      return { mappings: [one] };
    }
    return { mappings: await allMappings(fyo) };
  },
};

/* ------------------------------------------------------------------ */
/* import_payroll_run                                                  */
/* ------------------------------------------------------------------ */

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
/**
 * verifier-2 r13: the run label and the voucher go into the log and the
 * entries, so they are checked as the request is read, like an employee
 * code: no spaces (so no name or memo), no run of 9 or more digits (so no
 * ID or account number).
 */
const RUN_LABEL = /^(?!.*\d{9})[A-Za-z][A-Za-z0-9_]{0,39}$/;
const VOUCHER = /^(?!.*\d{9})[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$/;

const importInput = s.object({
  ...writeFields,
  mapping: s.string({
    min: 1,
    max: 60,
    description:
      'The payroll mapping to read the sheet with (set_payroll_mapping).',
  }),
  period: s.string({
    min: 7,
    max: 7,
    pattern: PERIOD,
    patternHint: 'must be a month, YYYY-MM',
    description: 'The payroll month, YYYY-MM.',
  }),
  content: new PayrollSheetSpec(
    'The payroll sheet as CSV text (comma, semicolon or tab), header first: `code` (an anonymous employee code such as "NV001": never a name, ID or bank detail), optionally `expenseAccount` (an account code for that row’s cost), then every column of the mapping (get_payroll_mappings, `sheetHeader`). Amounts are plain digits with "." for decimals: no thousands separators, no leading zero, not negative; an empty cell is 0. Nothing else: remove names, IDs, bank details and any column the mapping does not have. An .xlsx converts with `yarn xlsx:csv`.'
  ),
  date: s.optional(
    s.date("The payroll entry's date; default the period's last day.")
  ),
  runLabel: s.optional(
    s.string({
      min: 1,
      max: 40,
      pattern: RUN_LABEL,
      patternHint:
        'must be a short label of letters, digits and "_", e.g. "bonus", with no run of 9 or more digits (never a name, ID or account number)',
      description:
        'A second run in the same period (e.g. "bonus"); default "main". A different sheet under the same mapping, period and label is refused as a conflict.',
    })
  ),
  referenceNumber: s.optional(
    s.string({
      max: 40,
      pattern: VOUCHER,
      patternHint:
        'must be a voucher number such as "BL-2026-07": letters, digits, "-", "_", "/" and ".", no spaces and no run of 9 or more digits (never a transfer memo, a name, an ID or an account number)',
      description:
        'The payroll voucher, e.g. "BL-2026-07". It goes on both drafts, so it is checked like an employee code: no spaces, no run of 9+ digits.',
    })
  ),
  netPayment: s.optional(
    s.boolean(
      'Also draft the net pay transfer (Dr payable / Cr bank); default true. false when the bank statement line will book it.'
    )
  ),
  bankAccount: s.optional(
    s.string({
      max: 200,
      description:
        "The bank or cash account net pay is paid from; default the mapping's.",
    })
  ),
  paymentDate: s.optional(
    s.date("The net pay transfer's date; default the entry's date.")
  ),
  dryRun: s.optional(
    s.boolean('Check the sheet and return the entry without drafting anything.')
  ),
});
type ImportArgs = InferShape<typeof importInput.shape> & Who;

function lastDay(period: string): string {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${period}-${String(d).padStart(2, '0')}`;
}

const show = (u: Units, decimals: number) => formatUnits(u, decimals);

function entryOut(entry: PayrollEntry, decimals: number) {
  return {
    employees: entry.employees,
    columns: entry.columns.map((c) => ({
      column: c.column,
      kind: c.kind,
      account: c.account,
      expenseAccount: c.expenseAccount,
      total: show(c.total, decimals),
    })),
    totals: {
      gross: show(entry.totals.gross, decimals),
      deductions: show(entry.totals.deductions, decimals),
      employer: show(entry.totals.employer, decimals),
      net: show(entry.totals.net, decimals),
    },
  };
}

function linesOut(lines: EntryLine[], decimals: number) {
  return lines.map((l) => ({
    account: l.account,
    debit: l.amount > 0n ? show(l.amount, decimals) : null,
    credit: l.amount < 0n ? show(-l.amount, decimals) : null,
  }));
}

async function existing(fyo: Fyo, source: string, key: string) {
  const rec = await findImportRecord(fyo, source, key);
  if (!rec || !(await fyo.db.exists(rec.schemaName, rec.name))) return null;
  return rec;
}

async function documentsOut(fyo: Fyo, names: (string | null)[]) {
  const out: Record<string, unknown>[] = [];
  const drafts: { schemaName: string; name: string }[] = [];
  for (const name of names) {
    if (!name) {
      out.push({});
      continue;
    }
    const doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'mapping');
    out.push(await serializeJournalEntry(fyo, doc));
    if (!doc.submitted && !doc.cancelled)
      drafts.push({ schemaName: JOURNAL_ENTRY, name });
  }
  return { out, drafts };
}

/**
 * verifier-2 r13: the tool-call log keeps the sheet as its SHA-256 with its
 * size, never its text, so nothing in it (a column the mapping refuses
 * later, a number the parse cannot tell from an amount) is recorded.
 */
function logPayrollRequest(input: Record<string, unknown>) {
  const content = String(input.content ?? '');
  const parsed = parsePayrollSheet(content);
  return {
    ...input,
    content: {
      sha256: createHash('sha256').update(content).digest('hex'),
      characters: content.length,
      rows: parsed.ok ? parsed.sheet.rows.length : null,
      columns: parsed.ok ? parsed.sheet.columns.length : null,
    },
  };
}

/**
 * PayrollRun keeps totals at cents, or at the company currency's own minor
 * unit when that is finer (KWD three decimals; core's payrollRunDecimals,
 * core r101), so a run is recorded for a KWD company too; finer than that,
 * the import says so (`payrollRun: null`). Its drafts are unchanged.
 */
const runRecordable = (fyo: Fyo, decimals: number) =>
  decimals <= payrollRunDecimals(fyo);

/**
 * #103 (plan §1d, core r104): each anonymous code's totals of the W-2
 * columns (EMPLOYEE_TOTAL_COLUMN), when the mapping keeps them. A code on
 * several rows is added up; other columns aren't kept.
 */
function employeeTotalsOf(
  sheet: PayrollSheet,
  decimals: number
): EmployeeTotals {
  const by = new Map<string, Map<string, Units>>();
  for (const row of sheet.rows) {
    const m = by.get(row.code) ?? new Map<string, Units>();
    for (const [c, v] of Object.entries(row.amounts))
      if (EMPLOYEE_TOTAL_COLUMN.test(c)) m.set(c, (m.get(c) ?? 0n) + v);
    by.set(row.code, m);
  }
  return Object.fromEntries(
    [...by.entries()].map(([code, m]) => [
      code,
      Object.fromEntries(
        [...m.entries()].map(([c, v]) => [c, show(v, decimals)])
      ),
    ])
  );
}

/** A dry run's checks, as recordPayrollRun would store them. */
async function previewChecks(
  fyo: Fyo,
  payDate: string,
  employees: number,
  columns: {
    column: string;
    kind: string;
    account: string | null;
    total: string;
  }[]
) {
  if (fyo.singles.SystemSettings?.countryCode !== 'us') return [];
  return usRunChecks({
    payDate,
    employees,
    columns,
    nonprofit: (await reportingPack(fyo)) === US_NONPROFIT,
  });
}

/** The run recorded with this accrual (a duplicate import's answer). */
async function runOf(fyo: Fyo, journalEntry: string) {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.PayrollRun, {
    fields: ['name', 'checks'],
    filters: { journalEntry },
    orderBy: 'created',
    order: 'desc',
  })) as { name: string; checks: string | null }[];
  if (!row) return null;
  return {
    name: row.name,
    checks: JSON.parse(row.checks || '[]') as unknown[],
  };
}

export const importPayrollRunTool: WriteTool = {
  name: 'import_payroll_run',
  kind: 'write',
  logRequest: logPayrollRequest,
  description:
    "Import a payroll run (#39) from a CSV sheet, one row per anonymous employee code, read with a payroll mapping (set_payroll_mapping), and DRAFT its journal entry per account, never per employee (per-employee posting is not offered: it would put employees in the ledger): Dr expense / Cr payable the gross pay; Dr expense / Cr each liability the employer contributions; Dr payable / Cr each liability the deductions withheld. The payable is left with the net pay, and a second DRAFT journal entry pays it (Dr payable / Cr bank) unless netPayment is false. Every row must add up (gross − deductions = net); the rows that do not are refused by line and code. The entry equals the run's totals by column (returned). The same sheet again creates nothing (duplicate true, the same drafts, and `optionsIgnored` naming any date, referenceNumber, netPayment, paymentDate or bankAccount that differs from the first import), whatever the idempotency key; a different sheet for the same mapping, period and runLabel is a CONFLICT (PAYROLL_RUN_CONFLICT) while the first draft exists. Names, IDs and bank details are refused before anything is recorded, as is a code shaped like a US Social Security, taxpayer or employer number (123-45-6789, 12-3456789), and the tool-call log keeps the sheet only as its SHA-256. basis columns are totalled and never posted. A us-payroll mapping's entry is dated on the pay date (paymentDate; a different date is refused). The run's totals by column are recorded as a PayrollRun beside the drafts (`payrollRun`: its name and, for a US company, its checks against the year's rates, listed and never refused; a dry run returns the checks with name null; null for a three-decimal currency). Employee codes are payroll codes such as NV001, never names. Posts nothing: request_batch_approval for the drafts, then submit_document.",
  input: importInput,
  async run(ctx, input: ImportArgs, call) {
    const { fyo } = ctx;
    const decimals = companyDecimals(fyo);
    const mapping = await getPayrollMapping(fyo, input.mapping.trim());
    if (!mapping)
      throw fieldError(
        'mapping',
        `payroll mapping "${input.mapping}" does not exist (set_payroll_mapping)`,
        'NOT_FOUND'
      );
    const parsed = parsePayrollSheet(input.content);
    if (!parsed.ok) throw validationError(parsed.issues);
    const sheet = parsed.sheet;

    // A row's own expense account, by code.
    const issues: FieldIssue[] = [];
    const rowAccounts = new Map<string, string>();
    for (const row of sheet.rows) {
      if (!row.expenseAccount || rowAccounts.has(row.expenseAccount)) continue;
      try {
        const a = await checkAccount(
          fyo,
          row.expenseAccount,
          'content',
          'expense'
        );
        rowAccounts.set(row.expenseAccount, a.name);
      } catch (err) {
        issues.push({
          field: 'content',
          message: `line ${row.line} (${row.code}), ${EXPENSE_COLUMN}: ${(
            err as Error
          ).message.replace(/^content: /, '')}`,
        });
      }
    }
    if (issues.length) throw validationError(issues);
    const built = payrollEntry(sheet, mapping, decimals, (row: SheetRow) =>
      row.expenseAccount ? rowAccounts.get(row.expenseAccount)! : null
    );
    if (!built.ok) throw validationError(built.issues);
    const entry = built.entry;

    // #103 F (contract r97 §C): a us-payroll run's accrual is dated on its
    // pay date, as the 941 counts wages when paid. Other mappings keep the
    // period's last day.
    const payDated = mapping.preset === 'us-payroll';
    if (
      payDated &&
      input.date &&
      input.paymentDate &&
      input.date !== input.paymentDate
    )
      throw fieldError(
        'date',
        `mapping "${mapping.name}" is a us-payroll mapping: its entry is dated on the pay date (${input.paymentDate}), as wages count when paid; give paymentDate only, or the same day`
      );
    const date = payDated
      ? input.paymentDate ?? input.date ?? lastDay(input.period)
      : input.date ?? lastDay(input.period);
    const paymentDate = input.paymentDate ?? date;
    const wantsNet = input.netPayment !== false && entry.totals.net > 0n;
    let bank: string | null = null;
    if (wantsNet) {
      const given = input.bankAccount ?? mapping.bankAccount;
      if (!given)
        throw fieldError(
          'bankAccount',
          `is required to draft the net pay transfer (mapping "${mapping.name}" names none); or set netPayment false`
        );
      bank = (
        await checkAccount(
          fyo,
          given,
          input.bankAccount ? 'bankAccount' : 'mapping',
          'bank'
        )
      ).name;
    }
    const netLines: EntryLine[] = bank
      ? [
          { account: mapping.payableAccount, amount: entry.totals.net },
          { account: bank, amount: -entry.totals.net },
        ]
      : [];

    const label = input.runLabel ?? 'main';
    const hash = sheetHash(sheet, mapping.name, input.period);
    const labelKey = `${mapping.name}\u0000${input.period}\u0000${label}`;
    const summary = {
      mapping: mapping.name,
      period: input.period,
      runLabel: label,
      date,
      ...entryOut(entry, decimals),
    };
    const runColumns = entry.columns.map((c) => ({
      column: c.column,
      kind: c.kind,
      account: c.account,
      total: show(c.total, decimals),
    }));

    const done = await existing(fyo, SOURCE_RUN, hash);
    if (done) {
      const net = await existing(fyo, SOURCE_NET, hash);
      const docs = await documentsOut(fyo, [done.name, net?.name ?? null]);
      // verifier-2 r13 note 1: what this call asked for differently from
      // the first import is said, not silently dropped.
      const first = docs.out[0] as {
        date?: string;
        referenceNumber?: string | null;
      };
      const firstNet = docs.out[1] as {
        date?: string;
        accounts?: { account: string }[];
      };
      const optionsIgnored: string[] = [];
      if (input.date && input.date !== first.date) optionsIgnored.push('date');
      if (
        input.referenceNumber !== undefined &&
        input.referenceNumber !== (first.referenceNumber ?? null)
      )
        optionsIgnored.push('referenceNumber');
      if (Boolean(net) !== wantsNet) optionsIgnored.push('netPayment');
      if (net && input.paymentDate && input.paymentDate !== firstNet.date)
        optionsIgnored.push('paymentDate');
      if (
        net &&
        bank &&
        input.bankAccount &&
        !(firstNet.accounts ?? []).some((a) => a.account === bank)
      )
        optionsIgnored.push('bankAccount');
      return {
        result: {
          ...summary,
          date: first.date ?? summary.date,
          journalEntry: docs.out[0],
          netPayment: net ? docs.out[1] : null,
          payrollRun: await runOf(fyo, done.name),
          drafts: docs.drafts,
          created: false,
          duplicate: true,
          optionsIgnored,
        },
        reference: { schemaName: JOURNAL_ENTRY, name: done.name },
      };
    }
    const other = await existing(fyo, SOURCE_LABEL, labelKey);
    if (other) {
      throw new AgentToolError(
        'CONFLICT',
        `content: mapping "${mapping.name}" already has a different ${input.period} run labelled "${label}" (${other.name}); discard that draft first, or give this run another runLabel (e.g. "bonus")`,
        {
          field: 'content',
          issues: [
            { field: 'content', message: 'conflicts with an earlier run' },
          ],
          payrollCode: 'PAYROLL_RUN_CONFLICT',
          existing: { schemaName: JOURNAL_ENTRY, name: other.name },
        }
      );
    }

    if (input.dryRun) {
      return {
        result: {
          ...summary,
          dryRun: true,
          lines: linesOut(entry.lines, decimals),
          netPaymentLines: linesOut(netLines, decimals),
          payrollRun: runRecordable(fyo, decimals)
            ? {
                name: null,
                checks: await previewChecks(
                  fyo,
                  paymentDate,
                  entry.employees,
                  runColumns
                ),
              }
            : null,
          drafts: [],
          created: false,
          duplicate: false,
        },
      };
    }

    const what = `${mapping.name}${label === 'main' ? '' : `, ${label}`}`;
    // Task lr1: the remarks in the company's language; en1: with their
    // English copies.
    const names = await withDbTransaction(fyo, async () => {
      const accrual = await createDraftJournalEntry(fyo, {
        date,
        referenceNumber: input.referenceNumber ?? null,
        referenceDate: null,
        ...remarkPair(fyo, (language) =>
          language === 'en'
            ? `Payroll ${input.period} (${what}): ${entry.employees} employee(s)`
            : REMARK_WORDS.payrollImport[language](
                remarkMonth(language, input.period),
                what,
                entry.employees
              )
        ),
        lines: entry.lines,
      });
      const record = {
        schemaName: JOURNAL_ENTRY,
        agentId: input.agentId,
        key: call.key,
      };
      await writeImportRecord(fyo, {
        ...record,
        source: SOURCE_RUN,
        sourceKey: hash,
        name: accrual,
      });
      await writeImportRecord(fyo, {
        ...record,
        source: SOURCE_LABEL,
        sourceKey: labelKey,
        name: accrual,
      });
      let net: string | null = null;
      if (netLines.length) {
        net = await createDraftJournalEntry(fyo, {
          date: paymentDate,
          referenceNumber: input.referenceNumber ?? null,
          referenceDate: null,
          ...remarkPair(fyo, (language) =>
            language === 'en'
              ? `Net pay ${input.period} (${what})`
              : REMARK_WORDS.netPay[language](
                  remarkMonth(language, input.period),
                  what
                )
          ),
          lines: netLines,
        });
        await writeImportRecord(fyo, {
          ...record,
          source: SOURCE_NET,
          sourceKey: hash,
          name: net,
        });
      }
      // #103 F (contract r97 §C): the run's totals by column, beside its
      // drafts, in this transaction. Its journal entry stays the truth.
      const run = runRecordable(fyo, decimals)
        ? await recordPayrollRun(fyo, {
            mapping: mapping.name,
            period: input.period,
            runLabel: label,
            payDate: paymentDate,
            employees: entry.employees,
            columns: runColumns,
            journalEntry: accrual,
            netPayment: net,
            sheetSha256: hash,
            // #103 §1d: each code's W-2 columns, only by the company's choice.
            employeeTotals: mapping.keepEmployeeTotals
              ? employeeTotalsOf(sheet, decimals)
              : null,
          })
        : null;
      await call.attach(JOURNAL_ENTRY, accrual);
      return { accrual, net, run };
    });
    const docs = await documentsOut(fyo, [names.accrual, names.net]);
    return {
      result: {
        ...summary,
        journalEntry: docs.out[0],
        netPayment: names.net ? docs.out[1] : null,
        payrollRun: names.run ?? null,
        drafts: docs.drafts,
        created: true,
        duplicate: false,
      },
      reference: { schemaName: JOURNAL_ENTRY, name: names.accrual },
    };
  },
};

export const PAYROLL_IMPORT_TOOLS = [
  setPayrollMappingTool,
  getPayrollMappingsTool,
  importPayrollRunTool,
];
