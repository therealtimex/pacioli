/**
 * Pacioli (#101 part 2, tools r153; plan-101-scorp.md §1 and §3): the
 * figures the owner states for an S corporation's Form 1120-S, written on
 * the approver surface only (POST /api/approvals/settings), each recorded
 * as an approver action, as the shareholding is. Never guessed; rows are
 * never rewritten (the latest for a kind and key is in force).
 *
 * - `sCorpOpeningAAA {fiscalYear, amount}`: Schedule M-2 column (a) line 1
 *   of a tax year: the previous year's closing AAA (line 8), as filed. It
 *   is what a company that came to Pacioli as an S corporation states once;
 *   later years roll forward from Pacioli's own figures. `amount` null
 *   clears it. The AAA may be negative.
 * - `shareholderPayrollCode {party, payrollCode}`: the anonymous payroll
 *   code (#103's import) of a shareholder who works in the business, for
 *   the no-wages check. Stating it ties the code to the party inside
 *   Pacioli: the owner's choice. null clears it.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { organizationTypeOn } from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { AgentToolError, fieldError } from './errors';
import { fiscalYearOf } from './forms/fiscalYear';
import { recordApproverAction } from './selfApproval';
import { requireSCorpOn } from './shareholding';
import { setupYearStart } from './tools/shareholders';

const NOTHING = 'Nothing was changed.';
export const S_CORP_STATED_FIGURE = 'SCorpStatedFigure';
export type StatedKind = 'openingAAA' | 'payrollCode';

/** As the payroll import accepts an employee code (models/payroll/payrollRun.ts). */
const CODE = /^[A-Za-z0-9_-]{1,40}$/;
const AMOUNT = /^-?\d{1,13}(\.\d{1,2})?$/;

export interface StatedFigure {
  kind: StatedKind;
  key: string;
  value: string;
  approverId: string;
  reason: string;
  actionId: string | null;
  seq: number;
}

/** Every stated figure in force (the latest for each kind and key), cleared ones left out. */
export async function statedFigures(fyo: Fyo): Promise<StatedFigure[]> {
  const rows = (await fyo.db.getAllRaw(S_CORP_STATED_FIGURE, {
    fields: [
      'name',
      'kind',
      'key',
      'value',
      'approverId',
      'reason',
      'actionId',
    ],
  })) as Record<string, unknown>[];
  const latest = new Map<string, StatedFigure>();
  for (const r of rows) {
    const f: StatedFigure = {
      kind: String(r.kind) as StatedKind,
      key: String(r.key),
      value: String(r.value ?? ''),
      approverId: String(r.approverId ?? ''),
      reason: String(r.reason ?? ''),
      actionId: (r.actionId as string) || null,
      seq: Number(r.name),
    };
    const k = `${f.kind}\u0000${f.key}`;
    const had = latest.get(k);
    if (!had || f.seq > had.seq) latest.set(k, f);
  }
  return [...latest.values()]
    .filter((f) => f.value !== '')
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key));
}

/** The stated opening AAA for the fiscal year starting `fiscalYearStart`, in dollars, or null. */
export async function statedOpeningAAA(
  fyo: Fyo,
  fiscalYearStart: string
): Promise<StatedFigure | null> {
  return (
    (await statedFigures(fyo)).find(
      (f) => f.kind === 'openingAAA' && f.key === fiscalYearStart
    ) ?? null
  );
}

/** Each shareholder's stated payroll code. */
export async function shareholderPayrollCodes(
  fyo: Fyo
): Promise<Map<string, string>> {
  return new Map(
    (await statedFigures(fyo))
      .filter((f) => f.kind === 'payrollCode')
      .map((f) => [f.key, f.value])
  );
}

async function write(
  fyo: Fyo,
  row: { kind: StatedKind; key: string; value: string },
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  },
  detail: Record<string, unknown>
): Promise<string> {
  return withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action:
        row.kind === 'openingAAA'
          ? 'set_s_corp_opening_aaa'
          : 'set_shareholder_payroll_code',
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail,
    });
    await fyo.doc
      .getNewDoc(S_CORP_STATED_FIGURE, {
        ...row,
        approverId: who.approverId,
        reason: who.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
}

type Who = {
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
};

export interface StatedResult {
  changed: boolean;
  actionId: string | null;
  words: string;
}

/**
 * The opening AAA of the fiscal year that begins in `fiscalYear`: its
 * start day comes from `fiscalYearStartOf` (the company's year). The
 * company must be an S corporation on that day.
 */
export async function setOpeningAAA(
  fyo: Fyo,
  input: { fiscalYear: string; amount: string | null } & Who,
  fiscalYearStartOf: (year: number) => Promise<string> = (y) =>
    fiscalYearStartIn(fyo, y)
): Promise<StatedResult & { fiscalYearStart: string }> {
  if (!/^\d{4}$/.test(input.fiscalYear))
    throw fieldError(
      'sCorpOpeningAAA.fiscalYear',
      `"${input.fiscalYear}" is not a year: give the calendar year the fiscal year begins in, e.g. 2025. ${NOTHING}`
    );
  const start = await fiscalYearStartOf(Number(input.fiscalYear));
  // Product/UX r153 S3-2: a year before the books is refused, as
  // get_shareholders does (SHAREHOLDERS_BEFORE_THE_BOOKS).
  const books = await setupYearStart(fyo);
  if (books && start < books) {
    const first = Number(books.slice(0, 4));
    throw fieldError(
      'sCorpOpeningAAA.fiscalYear',
      `Fiscal year ${
        input.fiscalYear
      } began (${start}) before this company's books begin, on ${books}. The opening AAA is stated for a year in the books: state ${
        first - 1
      }'s closing AAA as the opening for fiscal year ${first} (0 if ${first} is the company's first year). ${NOTHING}`,
      'VALIDATION_ERROR',
      { reason: 'OPENING_AAA_BEFORE_THE_BOOKS', booksFrom: books }
    );
  }
  if (input.amount !== null && !AMOUNT.test(input.amount))
    throw fieldError(
      'sCorpOpeningAAA.amount',
      `"${input.amount}" is not an amount: give dollars and cents as a decimal, e.g. 12500.00 or -300.00 (the AAA may be negative), or null to clear it. ${NOTHING}`
    );
  await requireSCorpOn(fyo, start, NOTHING);
  // Up to 15 digits: exact as a double; toFixed gives the stored form.
  const normal = input.amount === null ? '' : Number(input.amount).toFixed(2);
  const now = await statedOpeningAAA(fyo, start);
  if ((now?.value ?? '') === normal)
    return {
      changed: false,
      actionId: null,
      fiscalYearStart: start,
      words:
        normal === ''
          ? `Nothing changed: no opening AAA is stated for the year from ${start}.`
          : `Nothing changed: the opening AAA for the year from ${start} is already ${normal}.`,
    };
  const actionId = await write(
    fyo,
    { kind: 'openingAAA', key: start, value: normal },
    input,
    {
      fiscalYear: input.fiscalYear,
      fiscalYearStart: start,
      before: now?.value ?? null,
      after: normal || null,
    }
  );
  return {
    changed: true,
    actionId,
    fiscalYearStart: start,
    words:
      normal === ''
        ? `The stated opening AAA for the year from ${start} is cleared: Pacioli works it out again where it can.`
        : `Recorded: the AAA at the start of the year from ${start} is ${normal}, as stated (the previous year's closing figure, Schedule M-2 line 8 column (a)).`,
  };
}

/** The start of the company's fiscal year that begins in `year` (refused when none does). */
export async function fiscalYearStartIn(fyo: Fyo, year: number) {
  const fy = await fiscalYearOf(fyo, `${year}-12-31`);
  if (fy.start.slice(0, 4) !== String(year))
    throw fieldError(
      'sCorpOpeningAAA.fiscalYear',
      `No fiscal year of this company begins in ${year}: the one holding ${year}-12-31 runs ${fy.start} to ${fy.end}. ${NOTHING}`
    );
  return fy.start;
}

/** GET /api/approvals/settings: the figures stated for Form 1120-S. */
export async function sCorpFiguresSettings(
  fyo: Fyo,
  today: string
): Promise<{ sCorpStatedFigures?: Record<string, unknown> }> {
  const all = await statedFigures(fyo);
  // As the shareholding: only for an S corporation, or one with figures.
  if (!all.length && (await organizationTypeOn(fyo, today)) !== 's-corp')
    return {};
  return {
    sCorpStatedFigures: {
      openingAAA: all
        .filter((f) => f.kind === 'openingAAA')
        .map((f) => ({
          fiscalYearStart: f.key,
          amount: f.value,
          approverId: f.approverId,
          actionId: f.actionId,
        })),
      payrollCodes: all
        .filter((f) => f.kind === 'payrollCode')
        .map((f) => ({
          party: f.key,
          payrollCode: f.value,
          approverId: f.approverId,
          actionId: f.actionId,
        })),
    },
  };
}

/** A shareholder's anonymous payroll code (null clears it). */
export async function setShareholderPayrollCode(
  fyo: Fyo,
  input: { party: string; payrollCode: string | null } & Who
): Promise<StatedResult> {
  if (!(await fyo.db.exists(ModelNameEnum.Party, input.party)))
    throw fieldError(
      'shareholderPayrollCode.party',
      `"${input.party}" is not a party in this company. ${NOTHING}`,
      'NOT_FOUND'
    );
  if (input.payrollCode !== null && !CODE.test(input.payrollCode))
    throw fieldError(
      'shareholderPayrollCode.payrollCode',
      `"${input.payrollCode}" is not a payroll code: use the anonymous code from the payroll sheet (letters, digits, - and _, at most 40), never a name or ID. ${NOTHING}`
    );
  const codes = await shareholderPayrollCodes(fyo);
  const before = codes.get(input.party) ?? null;
  const after = input.payrollCode;
  if (before === after)
    return {
      changed: false,
      actionId: null,
      words: after
        ? `Nothing changed: ${input.party}'s payroll code is already ${after}.`
        : `Nothing changed: ${input.party} has no payroll code stated.`,
    };
  if (after) {
    const other = [...codes].find(([p, c]) => c === after && p !== input.party);
    if (other)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `Payroll code ${after} is already stated for ${other[0]}: one code is one employee. ${NOTHING}`,
        { reason: 'PAYROLL_CODE_TAKEN', party: other[0] }
      );
  }
  const actionId = await write(
    fyo,
    { kind: 'payrollCode', key: input.party, value: after ?? '' },
    input,
    { party: input.party, before, after }
  );
  return {
    changed: true,
    actionId,
    words: after
      ? `Recorded: ${input.party} is paid through payroll as ${after}; the no-wages check reads that code's W-2 wages.`
      : `${input.party}'s payroll code is cleared: the no-wages check says it can't tell.`,
  };
}
