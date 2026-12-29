/**
 * Vietnam payroll (#40): calculate_vn_payroll and
 * create_draft_vn_payroll_entry.
 *
 * The rules (insurance rates and caps, family deductions, income tax
 * brackets) are effective-dated data in regional/payroll/vnRules.ts; the
 * calculation is agent-tools/payroll/vnPayroll.ts. Employees are anonymous
 * codes: no name, personal ID or bank detail enters the books. The draft
 * posts per account, not per employee, and posts nothing until approved.
 * PREVIEW until a Vietnamese accountant has reviewed the rules.
 */
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  VND_RATE,
  VND_RATE_PATTERN,
} from 'models/regionalModels/vn/vndFigures';
import { formatUnits } from '../decimal';
import { unitDecimals, vndToBooks } from '../payroll/vndPosting';
import { storedOrganizationType } from 'models/organizationType';
import {
  VN_PAYROLL_ACCOUNTS,
  vnPayrollAccountsFor,
  VN_PAYROLL_STATUS_NOTE,
} from 'regional/payroll/vnRules';
import { parseUnits, Units, ZERO } from '../decimal';
import { fieldError, FieldIssue, validationError } from '../errors';
import { householdPayrollWarnings } from '../householdOwnerMoney';
import {
  companyCurrency,
  JOURNAL_ENTRY,
  loadDoc,
  loadRaw,
  serializeJournalEntry,
} from '../helpers';
import { loadAccountIndex, resolveAccountRef } from '../imports/accounts';
import {
  calculateVnPayroll,
  EMPLOYEE_CODE_HINT,
  EMPLOYEE_CODE_PATTERN,
  PayrollInput,
  PayrollRun,
} from '../payroll/vnPayroll';
import { alreadyDrafted, monthByOlderRules } from '../payroll/olderRules';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { createDraftJournalEntry, DraftLine } from './imports';

export const employeeSpec = s.object({
  code: s.string({
    min: 1,
    max: 40,
    pattern: EMPLOYEE_CODE_PATTERN,
    patternHint: EMPLOYEE_CODE_HINT,
    description:
      'An anonymous employee code, e.g. "NV001": letters, digits, "-" and "_", no spaces, no run of 9 or more digits (even with "-" or "_" between them, so not 012-345-678-901). Never a name, personal ID or bank detail.',
  }),
  grossPay: s.money({
    description: 'Gross pay for the month, whole đồng (lương + phụ cấp).',
  }),
  insuranceSalary: s.optional(
    s.money({
      description:
        'The salary insurance is paid on (tiền lương tháng đóng BHXH), whole đồng; default grossPay. Capped by the rules.',
    })
  ),
  taxExemptPay: s.optional(
    s.money({
      description:
        'The part of grossPay exempt from income tax (e.g. a meal allowance within its limit), whole đồng; default 0.',
    })
  ),
  dependants: s.int({
    min: 0,
    max: 20,
    description: 'Registered dependants (người phụ thuộc).',
  }),
  resident: s.optional(
    s.boolean(
      'Tax resident (cá nhân cư trú); default true. false: a non-resident, taxed at the flat non-resident rate on the taxable income with no family deduction (the dependants are ignored).'
    )
  ),
});

export const runFields = {
  period: s.string({
    min: 7,
    max: 7,
    description: 'The payroll month, YYYY-MM.',
  }),
  payrollDate: s.optional(
    s.date(
      "The day the pay is paid: its income tax rules apply, and it is the draft's date; default the period's last day. Insurance goes by `period`."
    )
  ),
  region: s.enum(
    ['I', 'II', 'III', 'IV'] as const,
    "The company's minimum-wage region (vùng): the BHTN cap is 20 × its minimum wage."
  ),
  tradeUnionFee: s.optional(
    s.boolean(
      'The employer pays the trade union fee (KPCĐ, 2% of the BHXH base); default false.'
    )
  ),
};

const calcInput = s.object({
  ...runFields,
  employees: s.array(employeeSpec, { min: 1, max: 1000 }),
});
type CalcArgs = InferShape<typeof calcInput.shape>;

/**
 * Vietnamese books only: the rules are in VND. core2 r175 (Product/UX
 * words-core2-r175 Q2): a return names itself (`subject`, as its page
 * does); payroll keeps its own sentence.
 */
export async function requireVietnam(
  fyo: Fyo,
  subject?: string,
  allowForeign = false
) {
  const country = (await fyo.getValue('AccountingSettings', 'country')) as
    | string
    | undefined;
  const currency = companyCurrency(fyo);
  if (country !== 'Vietnam' || (!allowForeign && currency !== 'VND')) {
    throw fieldError(
      'region',
      !subject
        ? `Vietnamese payroll needs a company in Vietnam keeping its books in VND; this one is ${
            country ?? 'unknown'
          }, ${currency}`
        : country !== 'Vietnam'
        ? `${subject} is for a company in Vietnam; this company is in ${
            country ?? 'an unknown country'
          }.`
        : `${subject} is in VND, and this company keeps its books in ${currency}. Pacioli doesn't prepare it from ${currency} books yet: that needs each document's amount in VND.`,
      'BUSINESS_RULE_VIOLATION'
    );
  }
}

function calculate(args: PayrollInput): PayrollRun {
  const out = calculateVnPayroll(args);
  if (!out.ok) throw validationError(out.issues);
  return out.run;
}

export const calculateVnPayrollTool: ReadTool = {
  name: 'calculate_vn_payroll',
  kind: 'read',
  description:
    "PREVIEW (rules not yet reviewed by a Vietnamese accountant; every result says so). A Vietnamese payroll run from each employee's gross pay, insurance salary and dependants, insurance by the rules on the period's last day, income tax by those on the payroll date: BHXH 8% / BHYT 1.5% / BHTN 1% from the employee and 17.5% (17.3% from February to December 2027) / 3% / 1% from the employer (KPCĐ 2% when tradeUnionFee), BHXH and BHYT capped at 20 × the base salary, BHTN at 20 × the region's minimum wage; personal income tax on gross − exempt pay − employee insurance − family deductions (personal + per dependant), through the progressive brackets; net pay. Every amount is whole đồng, rounded half away from zero per amount. Returns per employee code the bases, the amounts and warnings (below the regional minimum, capped, negative net), the totals by column, and each rule applied with its legal source. Issue 438: Pacioli before v0.4.82 used rules that had ended, for pay above 46.8 million since July 2026: `rulesChanged` then names that month's entry and what is missing; tell the Human, and never change a posted entry. Posts nothing; create_draft_vn_payroll_entry drafts the entry. Employees are anonymous codes: never send a name, personal ID or bank detail.",
  input: calcInput,
  async run(ctx, args: CalcArgs) {
    await requireVietnam(ctx.fyo, undefined, true);
    const run = calculate(args);
    const { rulesChanged } = await monthByOlderRules(ctx.fyo, args);
    return rulesChanged ? { ...run, rulesChanged } : run;
  },
};

const accountOverrides = s.object({
  payable: s.optional(s.string({ max: 200, description: 'Default 3341.' })),
  bhxh: s.optional(s.string({ max: 200, description: 'Default 3383.' })),
  bhyt: s.optional(s.string({ max: 200, description: 'Default 3384.' })),
  bhtn: s.optional(
    s.string({
      max: 200,
      description: 'Default 3385 (3386 on a Circular 99 company, tt99).',
    })
  ),
  tradeUnion: s.optional(s.string({ max: 200, description: 'Default 3382.' })),
  pit: s.optional(s.string({ max: 200, description: 'Default 3335.' })),
});

const draftInput = s.object({
  ...writeFields,
  ...runFields,
  vndRate: s.optional(
    s.string({
      max: 19,
      pattern: VND_RATE_PATTERN,
      description:
        'For books kept in another currency: VND for one unit of that currency on the payroll date. Required with vndRateSource.',
    })
  ),
  vndRateSource: s.optional(
    s.string({
      max: 200,
      description:
        'Where that payroll entry’s VND rate comes from, as the owner or accountant chooses.',
    })
  ),
  expenseAccount: s.string({
    max: 200,
    description:
      'The expense account for gross pay and employer contributions, by TT133 code or name; a leaf, e.g. "6422" or a sub-account such as "64221" (management) or "64211" (sales).',
  }),
  employees: s.array(
    s.object({
      ...employeeSpec.shape,
      expenseAccount: s.optional(
        s.string({
          max: 200,
          description: "This employee's expense account, instead of the run's.",
        })
      ),
    }),
    { min: 1, max: 1000 }
  ),
  accounts: s.optional(accountOverrides),
  referenceNumber: s.optional(
    s.string({
      max: 140,
      description: 'The payroll voucher, e.g. "BL-2026-07".',
    })
  ),
  userRemark: s.optional(
    s.string({
      max: 2000,
      description: 'Default "Lương tháng MM/YYYY (bảng tính bản xem trước)".',
    })
  ),
});
type DraftArgs = InferShape<typeof draftInput.shape>;

/** The draft's lines, grouped per account (never per employee). */
export function payrollLines(
  run: PayrollRun,
  expense: (row: PayrollRun['rows'][number]) => string,
  acc: Record<keyof typeof VN_PAYROLL_ACCOUNTS, string>
): DraftLine[] {
  const lines: DraftLine[] = [];
  const add = (account: string, amount: Units) => {
    if (amount !== ZERO) lines.push({ account, amount });
  };
  const amt = (v: string) => parseUnits(v) as Units;
  const byExpense = new Map<string, { gross: Units; employer: Units }>();
  for (const row of run.rows) {
    const key = expense(row);
    const sums = byExpense.get(key) ?? { gross: ZERO, employer: ZERO };
    const a = row.amounts;
    sums.gross += amt(a.grossPay);
    sums.employer +=
      amt(a.employerBhxh) +
      amt(a.employerBhyt) +
      amt(a.employerBhtn) +
      amt(a.tradeUnionFee);
    byExpense.set(key, sums);
  }
  const t = Object.fromEntries(
    Object.entries(run.totals).map(([k, v]) => [k, amt(v)])
  ) as Record<keyof PayrollRun['totals'], Units>;

  // 1. Gross pay: Dr expense / Cr 3341.
  for (const [account, sums] of byExpense) add(account, sums.gross);
  add(acc.payable, -t.grossPay);
  // 2. Employer contributions: Dr expense / Cr 3383, 3384, 3385, 3382.
  for (const [account, sums] of byExpense) add(account, sums.employer);
  add(acc.bhxh, -t.employerBhxh);
  add(acc.bhyt, -t.employerBhyt);
  add(acc.bhtn, -t.employerBhtn);
  add(acc.tradeUnion, -t.tradeUnionFee);
  // 3. Employee contributions withheld: Dr 3341 / Cr 3383, 3384, 3385.
  add(acc.payable, t.employeeBhxh + t.employeeBhyt + t.employeeBhtn);
  add(acc.bhxh, -t.employeeBhxh);
  add(acc.bhyt, -t.employeeBhyt);
  add(acc.bhtn, -t.employeeBhtn);
  // 4. Income tax withheld: Dr 3341 / Cr 3335.
  add(acc.payable, t.pit);
  add(acc.pit, -t.pit);
  return lines;
}

const periodLabel = (period: string) =>
  `${period.slice(5, 7)}/${period.slice(0, 4)}`;

export const createDraftVnPayrollEntryTool: WriteTool = {
  name: 'create_draft_vn_payroll_entry',
  kind: 'write',
  description:
    'PREVIEW (rules not yet reviewed by a Vietnamese accountant). Calculate a Vietnamese payroll run on the server (as calculate_vn_payroll, from the same inputs; amounts are never taken from the caller) and create its DRAFT journal entry, per account and never per employee: Dr expense / Cr 3341 the gross pay; Dr expense / Cr 3383, 3384, 3385 (and 3382 KPCĐ) the employer contributions; Dr 3341 / Cr 3383, 3384, 3385 the employee contributions; Dr 3341 / Cr 3335 the income tax withheld. 3341 is left with the net pay, which the bank transfer clears (Dr 3341 / Cr 1121-xx, through the bank line or create_draft_journal_entry). Accounts are TT133 leaves (on a Circular 99 company, tt99, unemployment insurance is 3386 instead of 3385); `accounts` replaces any of the defaults (e.g. a sub-account 3383-01). Returns the run (with status "preview") and the draft. Posts nothing: request_approval (or request_batch_approval), then submit_document. On foreign-currency books give vndRate and vndRateSource; calculated payroll remains VND, the draft is converted by account to the books currency, and any minor-unit residual is disclosed on the existing rounding account. The draft and immutable rate are saved together. Issue 438: `warnings` names the payroll entries that the month has already: this is a whole payroll, not a difference; ask the Human whether it is a bonus or another group of staff. Employees are anonymous codes.',
  input: draftInput,
  async run(ctx, args: DraftArgs, call) {
    const { fyo } = ctx;
    await requireVietnam(fyo, undefined, true);
    const foreign = companyCurrency(fyo) !== 'VND';
    const rate = args.vndRate?.trim();
    const source = args.vndRateSource?.trim();
    if (
      foreign &&
      (!rate || !VND_RATE_PATTERN.test(rate) || !(Number(rate) > 0))
    )
      throw fieldError(
        'vndRate',
        `The payroll entry is in ${companyCurrency(
          fyo
        )}: give vndRate, the VND for one ${companyCurrency(
          fyo
        )} on the pay date.`
      );
    if (foreign && !source)
      throw fieldError(
        'vndRateSource',
        'Say where the payroll entry’s VND rate comes from.'
      );
    if (!foreign && (rate || source))
      throw fieldError(
        'vndRate',
        'These books are in VND; the payroll entry needs no VND rate.'
      );
    const saveRate = async (name: string) => {
      if (!foreign) return;
      const existing = (await fyo.db.getAllRaw(VND_RATE, {
        fields: ['name'],
        filters: { callKey: call.key },
        limit: 1,
      })) as unknown[];
      if (!existing.length)
        await fyo.doc
          .getNewDoc(VND_RATE, {
            referenceType: JOURNAL_ENTRY,
            referenceName: name,
            rate: rate!,
            source: source!,
            recordedBy: args.agentId || 'agent',
            recordedAt: new Date(),
            reason: args.reason || null,
            callKey: call.key,
          })
          .sync();
    };
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name))
    ) {
      const doc = await loadDoc(
        fyo,
        JOURNAL_ENTRY,
        call.reference.name,
        'idempotencyKey'
      );
      await saveRate(call.reference.name);
      const { rulesChanged } = await monthByOlderRules(fyo, args);
      return {
        result: {
          run: calculate(args),
          ...(rulesChanged ? { rulesChanged } : {}),
          journalEntry: await serializeJournalEntry(fyo, doc),
          ...(foreign
            ? {
                vndRate: { rate, source },
                resumed: true,
                statusNote: VN_PAYROLL_STATUS_NOTE,
              }
            : {}),
          drafts: doc.submitted
            ? []
            : [{ schemaName: JOURNAL_ENTRY, name: doc.name as string }],
        },
        reference: call.reference,
      };
    }

    await requireVietnam(fyo, undefined, true);
    const run = calculate(args);
    const month = await monthByOlderRules(fyo, args);

    const index = await loadAccountIndex(fyo);
    const issues: FieldIssue[] = [];
    const resolve = async (value: string, field: string) => {
      const found = await resolveAccountRef(fyo, value, index);
      if (!found.ok) {
        issues.push({ field, message: found.message });
        return '';
      }
      return found.name;
    };
    // agent r187: the defaults on the company's chart (tt99: 3386 BHTN).
    const defaults = vnPayrollAccountsFor(await storedOrganizationType(fyo));
    const acc = {} as Record<keyof typeof VN_PAYROLL_ACCOUNTS, string>;
    for (const key of Object.keys(VN_PAYROLL_ACCOUNTS) as Array<
      keyof typeof VN_PAYROLL_ACCOUNTS
    >) {
      const given = args.accounts?.[key]?.trim();
      acc[key] = await resolve(
        given || defaults[key],
        given ? `accounts.${key}` : 'accounts'
      );
    }
    const defaultExpense = await resolve(args.expenseAccount, 'expenseAccount');
    const expenseOf = new Map<string, string>();
    for (const [i, e] of args.employees.entries()) {
      const own = e.expenseAccount?.trim();
      expenseOf.set(
        e.code.trim(),
        own
          ? await resolve(own, `employees[${i}].expenseAccount`)
          : defaultExpense
      );
    }
    if (issues.length) throw validationError(issues);

    let lines = payrollLines(
      run,
      (row) => expenseOf.get(row.code) as string,
      acc
    );
    let roundingAdjustment: {
      amount: string;
      currency: string;
      account: string;
    } | null = null;
    if (foreign) {
      const grouped = new Map<string, Units>();
      for (const line of lines)
        grouped.set(
          line.account,
          (grouped.get(line.account) ?? ZERO) + line.amount
        );
      lines = [...grouped]
        .map(([account, amount]) => ({
          account,
          amount: vndToBooks(amount, rate!, unitDecimals(fyo)),
        }))
        .filter((l) => l.amount !== ZERO);
      const residual = lines.reduce((n, l) => n + l.amount, ZERO);
      if (residual !== ZERO) {
        const account = String(
          fyo.singles.AccountingSettings?.roundOffAccount ?? ''
        );
        if (!account)
          throw fieldError(
            'vndRate',
            'Set a rounding account before drafting this payroll: its converted accounts differ by a minor unit.'
          );
        lines.push({ account, amount: -residual });
        roundingAdjustment = {
          account,
          amount: formatUnits(-residual),
          currency: companyCurrency(fyo),
        };
      }
    }
    return withDbTransaction(fyo, async () => {
      const name = await createDraftJournalEntry(fyo, {
        date: run.payrollDate,
        referenceNumber: args.referenceNumber ?? null,
        referenceDate: null,
        userRemark:
          args.userRemark ??
          `Lương tháng ${periodLabel(run.period)} (bảng tính bản xem trước)`,
        lines,
      });
      await call.attach(JOURNAL_ENTRY, name);
      await saveRate(name);
      const doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey');
      // Issue 138 (task vn9): a household owner's pay isn't a cost.
      const warnings = [
        ...(await householdPayrollWarnings(fyo, run.payrollDate)),
        // Issue 438: the month asked again would be a second payroll.
        ...alreadyDrafted(month.entries, run.period),
      ];
      return {
        result: {
          run,
          ...(warnings.length ? { warnings } : {}),
          ...(month.rulesChanged ? { rulesChanged: month.rulesChanged } : {}),
          journalEntry: await serializeJournalEntry(fyo, doc),
          drafts: [{ schemaName: JOURNAL_ENTRY, name }],
          statusNote: VN_PAYROLL_STATUS_NOTE,
          ...(foreign ? { vndRate: { rate, source }, roundingAdjustment } : {}),
        },
        reference: { schemaName: JOURNAL_ENTRY, name },
      };
    });
  },
};
