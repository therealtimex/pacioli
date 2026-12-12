/**
 * Pacioli (#105 piece 105-4, preview): a private foundation's excise tax on
 * net investment income (`get_form_990pf_excise_tax`), and the part of a
 * management and general expense counted as an investment expense
 * (`set_account_investment_share`, Account.form990pfInvestmentShare).
 *
 * The figures come from the trial balance for the fiscal year, closing
 * entries left out, by the foundation's accounts (models/foundation):
 * - investment income: 4910 and 4911 (and their sub-accounts);
 * - capital gains: 4941; 4950 (unrealized) never counts;
 * - investment expenses: 6500 in full; each other account under 6000 at
 *   its share (0 unless set, listed); 6600 never;
 * - payments: debits to 2600 in the year in entries that credit bank or
 *   cash (105-4b); what 2600 owed at the start (last year's tax) is
 *   settled first (Product/UX words-105-4 S3).
 * The engine is regional/forms/us990pf.ts. A preview, never a filing.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  organizationTypeHistory,
  organizationTypeOn,
  PRIVATE_FOUNDATION,
} from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { fromCents, toCents } from 'regional/forms/us990';
import {
  Amount,
  excisePreview,
  ExcisePreview,
  SharedExpense,
} from 'regional/forms/us990pf';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { AgentToolError, fieldError } from '../errors';
import { moneyToString } from '../money';
import { typeWords } from '../shareholding';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, ToolContext, WriteTool } from '../types';
import { findChartAccount } from './chart';
import { getTrialBalance } from './trialBalance';
import { fiscalYearRange } from './us990';

const ACCOUNT = ModelNameEnum.Account;
export const INVESTMENT_SHARE_FIELD = 'form990pfInvestmentShare';

/** The accounts the excise tax reads, by number (models/foundation). */
const INCOME = ['4910', '4911'];
const GAINS = ['4941'];
const FEES = '6500';
const NEVER = '6600';
const MANAGEMENT = '6000';
const PAYABLE = '2600';

interface ChartRow {
  name: string;
  accountNumber: string | null;
  parentAccount: string | null;
  rootType: string;
  isGroup: boolean;
  accountType: string | null;
  share: number;
}

async function chartRows(fyo: Fyo): Promise<ChartRow[]> {
  const rows = (await fyo.db.getAllRaw(ACCOUNT, {
    fields: [
      'name',
      'accountNumber',
      'parentAccount',
      'rootType',
      'isGroup',
      'accountType',
      INVESTMENT_SHARE_FIELD,
    ],
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    name: String(r.name),
    accountNumber: (r.accountNumber as string) || null,
    parentAccount: (r.parentAccount as string) || null,
    rootType: String(r.rootType),
    isGroup: !!r.isGroup,
    accountType: (r.accountType as string) || null,
    share: Number(r[INVESTMENT_SHARE_FIELD] ?? 0) || 0,
  }));
}

/** The account and its groups up to the root, nearest first. */
function chain(rows: ChartRow[], name: string): ChartRow[] {
  const out: ChartRow[] = [];
  let at = rows.find((r) => r.name === name);
  for (let i = 0; at && i < 20; i++) {
    out.push(at);
    at = at.parentAccount
      ? rows.find((r) => r.name === at!.parentAccount)
      : undefined;
  }
  return out;
}

/** The account's number, or its nearest numbered group's. */
function numberOf(rows: ChartRow[], name: string): string | null {
  return chain(rows, name).find((r) => r.accountNumber)?.accountNumber ?? null;
}

/**
 * 105-4b (verifier-2 r183 S3-1): the year's payments of the excise tax:
 * debits to 2600 in a voucher that credits a bank or cash account. Other
 * debits to 2600 (an accrual corrected down) aren't payments, and are
 * returned apart.
 */
async function paymentsOn2600(
  fyo: Fyo,
  rows: ChartRow[],
  range: { fromDate: string; toDate: string },
  cents: (v: unknown) => bigint
): Promise<{ paid: bigint; other: bigint }> {
  const payable = new Set(
    rows.filter((r) => under(rows, r.name, PAYABLE)).map((r) => r.name)
  );
  const cash = new Set(
    rows
      .filter((r) =>
        chain(rows, r.name).some(
          (x) => x.accountType === 'Bank' || x.accountType === 'Cash'
        )
      )
      .map((r) => r.name)
  );
  const day = (d: unknown) =>
    d instanceof Date
      ? storedCalendarDate(d) ?? ''
      : String(d ?? '').slice(0, 10);
  const ledger = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
      'date',
    ],
    filters: { reverted: false },
  })) as Record<string, unknown>[];
  const inYear = ledger.filter((l) => {
    const d = day(l.date);
    return d >= range.fromDate && d <= range.toDate;
  });
  const voucher = (l: Record<string, unknown>) =>
    `${String(l.referenceType)}\u0000${String(l.referenceName)}`;
  const paying = new Set(
    inYear
      .filter(
        (l) =>
          cash.has(String(l.account)) &&
          cents(fyo.pesa(l.credit as number)) > 0n
      )
      .map(voucher)
  );
  let paid = 0n;
  let other = 0n;
  for (const l of inYear) {
    if (!payable.has(String(l.account))) continue;
    const debit = cents(fyo.pesa(l.debit as number));
    if (debit <= 0n) continue;
    if (paying.has(voucher(l))) paid += debit;
    else other += debit;
  }
  return { paid, other };
}

/** The account is the one numbered `code`, or under it. */
const under = (rows: ChartRow[], name: string, code: string) =>
  chain(rows, name).some((r) => r.accountNumber === code);

/** The group just below the root ("5000 - Program services"), or null. */
function topGroup(rows: ChartRow[], name: string): ChartRow | null {
  const c = chain(rows, name);
  return c.length >= 2 ? c[c.length - 2] : null;
}

/** Hundredths of a percent from the stored percent (12.5 → 1250). */
const hundredths = (pct: number) => BigInt(Math.round(pct * 100));

/* ------------------------------------------------------------ read */

const exciseInput = s.object({
  fiscalYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
    description:
      'The fiscal year, by the calendar year it begins in (a calendar-year foundation: the year).',
  }),
});

/** Product/UX words-105-4 §5: "a nonprofit", else the type's words. */
const typeSaid = (t: string | null) =>
  t === 'nonprofit' ? 'a nonprofit' : typeWords(t);

async function assertFoundationYear(
  fyo: Fyo,
  year: string,
  range: { fromDate: string; toDate: string }
) {
  const first = await organizationTypeOn(fyo, range.fromDate);
  const last = await organizationTypeOn(fyo, range.toDate);
  if (first === PRIVATE_FOUNDATION && last === PRIVATE_FOUNDATION) return;
  if (first !== PRIVATE_FOUNDATION && last !== PRIVATE_FOUNDATION)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `The excise tax is for a private foundation's year, and this company is ${typeSaid(
        first
      )} for all of ${year}, so there's nothing to figure.`,
      { reason: 'EXCISE_NOT_A_FOUNDATION_YEAR', organizationType: first }
    );
  // A year that is a foundation's for part of it only.
  const change = (await organizationTypeHistory(fyo))
    .map((h) => h.effectiveFrom)
    .filter((d) => d > range.fromDate && d <= range.toDate)
    .sort()[0];
  let words: string;
  if (first === PRIVATE_FOUNDATION) {
    const until = new Date(`${change}T00:00:00Z`);
    until.setUTCDate(until.getUTCDate() - 1);
    words = `In ${year} this company is a private foundation only until ${until
      .toISOString()
      .slice(0, 10)}. Ask your US preparer about a part year.`;
  } else
    words = `In ${year} this company is a private foundation only from ${change}. Ask your US preparer about a part year.`;
  throw new AgentToolError('BUSINESS_RULE_VIOLATION', words, {
    reason: 'EXCISE_PART_YEAR',
    organizationType: { [range.fromDate]: first, [range.toDate]: last },
  });
}

export async function exciseTaxOf(
  ctx: ToolContext,
  fiscalYear: string,
  // #105-5: the minimum distribution's year (a short first year too).
  given?: { fromDate: string; toDate: string }
): Promise<
  ExcisePreview & {
    unmapped: { account: string; amount: string }[];
    otherDebitsOn2600: string;
  }
> {
  const { fyo } = ctx;
  const range = given ?? (await fiscalYearRange(fyo, Number(fiscalYear)));
  await assertFoundationYear(fyo, fiscalYear, range);
  const rows = await chartRows(fyo);
  const tb = (await getTrialBalance.run(ctx, {
    ...range,
    excludeClosingEntries: true,
  })) as {
    accounts: {
      account: string;
      rootType: string;
      openingDebit: unknown;
      openingCredit: unknown;
      debit: unknown;
      credit: unknown;
    }[];
  };
  const cents = (v: unknown) =>
    toCents(typeof v === 'string' ? v : moneyToString(v as never));
  const income: Amount[] = [];
  const gains: Amount[] = [];
  const fees: Amount[] = [];
  const shared: SharedExpense[] = [];
  const unmapped: { account: string; amount: string }[] = [];
  const payments = await paymentsOn2600(fyo, rows, range, cents);
  const paidInYear = payments.paid;
  let owedAtStart = 0n;
  for (const r of tb.accounts) {
    const debit = cents(r.debit);
    const credit = cents(r.credit);
    if (under(rows, r.account, PAYABLE)) {
      owedAtStart += cents(r.openingCredit) - cents(r.openingDebit);
      continue;
    }
    if (r.rootType === 'Income') {
      const amount = credit - debit;
      if (INCOME.some((c) => under(rows, r.account, c)))
        income.push({ account: r.account, amount });
      else if (GAINS.some((c) => under(rows, r.account, c)))
        gains.push({ account: r.account, amount });
      // 105-4b (verifier-2 r183 S3-2): any 49xx by number, in the 4900
      // group or not.
      else if (
        /^49/.test(numberOf(rows, r.account) ?? '') &&
        !['4920', '4930', '4950'].some((c) => under(rows, r.account, c)) &&
        amount !== 0n
      )
        unmapped.push({ account: r.account, amount: fromCents(amount) });
      continue;
    }
    if (r.rootType !== 'Expense') continue;
    const amount = debit - credit;
    if (under(rows, r.account, NEVER)) continue;
    if (under(rows, r.account, FEES)) {
      fees.push({ account: r.account, amount });
      continue;
    }
    if (under(rows, r.account, MANAGEMENT) && amount !== 0n) {
      const own = rows.find((x) => x.name === r.account);
      shared.push({
        account: r.account,
        amount,
        shareHundredths: hundredths(own?.share ?? 0),
      });
    }
  }
  return {
    ...excisePreview({
      fiscalYear,
      ...range,
      income,
      gains,
      fees,
      shared,
      paidInYear,
      owedAtStart,
    }),
    unmapped,
    // 105-4b: debits to 2600 that aren't payments (no bank or cash
    // credited in the same entry), not counted as paid.
    otherDebitsOn2600: fromCents(payments.other),
  };
}

export const getForm990pfExciseTax: ReadTool = {
  name: 'get_form_990pf_excise_tax',
  kind: 'read',
  description:
    "#105 (US private foundations, preview): the excise tax on net investment income for a fiscal year (Form 990-PF Part I column (b), Part IV, Part V). Only for a year the company is a private foundation on its first and last days (BUSINESS_RULE_VIOLATION, details.reason EXCISE_NOT_A_FOUNDATION_YEAR, or EXCISE_PART_YEAR for a year that is one only in part). From the trial balance for the year, closing entries left out: `investmentIncome` (4910 and 4911, dividends and interest), `capitalGain` (4941; a net loss counts as 0, isn't carried, `lossNote`), `investmentExpenses` (6500 in full; each other account under 6000 at the part counted as an investment expense, set by set_account_investment_share, 0 unless set and listed, `noShareNote`; 6600 never), `netInvestmentIncome` (never below 0), `tax` at the dated `rate` (1.39% for tax years beginning after 2019-12-20; an earlier year is refused as a RangeError, VALIDATION_ERROR), payments: `paidInYear` (debits to 2600 in entries that credit a bank or cash account; other debits to 2600, such as an accrual corrected down, are `otherDebitsOn2600`, not paid), `owedAtStart` (2600's opening credit, last year's tax), `settledPrior` (settled first), `estimatedPaid`, `leftToPay`, and `leftIsFloor` (true when 2600 owed nothing at the start, so a payment of last year's tax can't be told apart: \"at least\"). `unmapped`: other income accounts numbered 49xx (in the 4900 group or not) with a movement, not counted. Words: `headline`, `lines`, `paymentNote`, `unrealizedNote`, `notCovered`. Estimated tax is required when the tax is 500.00 or more; any underpayment penalty is figured on Form 2220 by the preparer. Amounts are decimal strings in dollars. Preview: review with a US preparer; never a filing.",
  input: exciseInput,
  async run(ctx, input: InferShape<typeof exciseInput.shape>) {
    try {
      return await exciseTaxOf(ctx, input.fiscalYear);
    } catch (e) {
      if (e instanceof RangeError)
        throw new AgentToolError('VALIDATION_ERROR', e.message, {
          field: 'fiscalYear',
          reason: 'EXCISE_RATE_NOT_ON_RECORD',
        });
      throw e;
    }
  },
};

/* ------------------------------------------------------------- set */

const shareInput = s.object({
  ...writeFields,
  account: s.string({
    max: 200,
    description:
      'The account, by name or code: under 6000 - Management and general.',
  }),
  investmentShare: s.string({
    pattern: /^\d{1,3}(\.\d{1,2})?$/,
    patternHint: 'a percent, e.g. 40 or 12.5',
    description:
      'The percent of the account counted as an investment expense (Form 990-PF Part I column (b)), 0 to 100, to the hundredth. 0: none (the default).',
  }),
});

interface Who {
  idempotencyKey: string;
  agentId: string;
  reason: string;
}

async function shareState(fyo: Fyo, name: string) {
  const own = (await chartRows(fyo)).find((r) => r.name === name);
  return { investmentShare: String(own?.share ?? 0) };
}

export const setAccountInvestmentShareTool: WriteTool = {
  name: 'set_account_investment_share',
  kind: 'write',
  description:
    "#105 (US private foundations, preview): the percent of a management and general expense (an account under 6000) counted as an investment expense in get_form_990pf_excise_tax (Account.form990pfInvestmentShare; 0 unless set). Not dated: every year's excise tax preview reads it. Master data: a recorded configuration change, no approval, posts nothing. Refused (VALIDATION_ERROR on account) on an account not under 6000, and on 6500 (always counts in full) and 6600 (never counts); on investmentShare over 100 (VALIDATION_ERROR on investmentShare). The same setting again: changed false, no record. Leaves an AuditRecord (AccountInvestmentShareChanged). Returns the account, before, after and the auditRecord, with `words`.",
  input: shareInput,
  async run(ctx, input: InferShape<typeof shareInput.shape> & Who, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === ACCOUNT &&
      (await fyo.db.exists(ACCOUNT, call.reference.name))
    ) {
      const auditRecord = configAuditName(call.key, call.reference.name);
      const changed = await fyo.db.exists(
        ModelNameEnum.AuditRecord,
        auditRecord
      );
      const now = await shareState(fyo, call.reference.name);
      return {
        result: {
          account: call.reference.name,
          before: now,
          after: now,
          changed,
          auditRecord: changed ? auditRecord : null,
        },
        reference: call.reference,
      };
    }
    const account = await findChartAccount(fyo, input.account, 'account');
    const rows = await chartRows(fyo);
    // Product/UX words-105-4 §3: answer only the account asked about.
    if (under(rows, account.name, FEES))
      throw fieldError(
        'account',
        `${account.name} always counts in full; its part can't be set. Nothing was changed.`
      );
    if (under(rows, account.name, NEVER))
      throw fieldError(
        'account',
        `${account.name} never counts; its part can't be set. Nothing was changed.`
      );
    if (
      !under(rows, account.name, MANAGEMENT) ||
      account.rootType !== 'Expense'
    ) {
      const management =
        rows.find((r) => r.accountNumber === MANAGEMENT)?.name ??
        '6000 - Management and general';
      const top = topGroup(rows, account.name);
      throw fieldError(
        'account',
        `Only an account under ${management} can have part counted as an investment expense; ${
          account.name
        } is under ${
          top && top.name !== account.name
            ? top.name
            : chain(rows, account.name).pop()?.name ?? account.rootType
        }. Nothing was changed.`
      );
    }
    if (account.isGroup)
      throw fieldError(
        'account',
        `${account.name} is a group; set the part on each account under it. Nothing was changed.`
      );
    const pct = Number(input.investmentShare);
    if (!(pct >= 0 && pct <= 100))
      throw fieldError(
        'investmentShare',
        `${input.investmentShare} isn't a percent from 0 to 100. Nothing was changed.`
      );
    const reference = { schemaName: ACCOUNT, name: account.name };
    const before = await shareState(fyo, account.name);
    const said = String(pct);
    if (Number(before.investmentShare) === pct)
      return {
        result: {
          account: account.name,
          before,
          after: before,
          changed: false,
          auditRecord: null,
          words: `Nothing changed: ${account.name} already counts ${said}% as an investment expense.`,
        },
        reference,
      };
    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc = await fyo.doc.getDoc(ACCOUNT, account.name, {
        skipDocumentCache: true,
      });
      await doc.setAndSync(INVESTMENT_SHARE_FIELD, pct);
      const record = await recordConfigAudit(fyo, {
        tool: 'set_account_investment_share',
        kind: 'AccountInvestmentShareChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: ACCOUNT,
        targetName: account.name,
        before,
        after: await shareState(fyo, account.name),
      });
      await call.attach(ACCOUNT, account.name);
      return record;
    });
    return {
      result: {
        account: account.name,
        before,
        after: await shareState(fyo, account.name),
        changed: true,
        auditRecord,
        // The setting isn't dated: every year's preview reads it (the
        // as-built note to Product/UX says so).
        words: `${account.name}: ${said}% now counts as an investment expense, in the excise tax preview of every year.`,
      },
      reference,
    };
  },
};
