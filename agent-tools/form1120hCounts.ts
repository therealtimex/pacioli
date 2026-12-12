/**
 * Pacioli (#104 P5b, tools-dev; words-104-p5b and Product/UX's answer):
 * how an account counts on a homeowners' association's Form 1120-H, as the
 * owner records it from a fiscal year on. Written by the approver only
 * (POST /api/approvals/settings `form1120hCount`, recorded as an approver
 * action, as investment values); an agent reads the choices in the
 * preview and never writes one. The preview (tools/us1120h.ts) uses the
 * choice in force for its year in place of Pacioli's default by number.
 *
 * - Income: exempt function income, or other income on one of lines 1–7.
 * - Expense: for the association's property or not, and directly
 *   connected to the taxable income on a line 9–15, or not.
 * - Pacioli's default: back to the class by the account's number.
 *
 * The choice in force for a year is the row with the latest fromYear on
 * or before it; of rows with the same fromYear, the latest recorded.
 * Refused in words, with nothing saved: an account not in the chart, a
 * balance sheet account, a group, a line or choice for the other kind of
 * account, no reason, a year before the form's table, and a year the
 * company isn't an association. The same choice again changes nothing.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { organizationTypeOn } from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import {
  DEDUCTION_LINES,
  DeductionLine,
  defaultExpenseClass,
  defaultIncomeClass,
  FORM_1120H_YEARS,
  INCOME_LINES,
  IncomeLine,
} from 'regional/forms/us1120h';
import { AgentToolError, fieldError } from './errors';
import { recordApproverAction } from './selfApproval';
import { typeWords } from './shareholding';
import { fiscalYearRange } from './tools/us990';

export const HOA = 'hoa';
export const FORM_1120H_COUNT = 'Form1120HCount';
export const COUNTS_AS = [
  'default',
  'exempt',
  'other',
  'property',
  'notProperty',
] as const;
export type CountsAs = typeof COUNTS_AS[number];
/**
 * Where the owner records a choice, as its heading reads (Product/UX Q1:
 * the agent's text names the place; the page links to it).
 */
export const COUNTS_PLACE =
  "the approval page's settings, under Accounts on Form 1120-H";

const NOTHING = 'Nothing was saved.';
const FIELD = 'form1120hCount';

export interface CountRow {
  name: string;
  account: string;
  fromYear: string;
  countsAs: CountsAs;
  line: string | null;
  why: string;
  actionId: string | null;
}

export async function countRows(fyo: Fyo): Promise<CountRow[]> {
  const rows = (await fyo.db.getAllRaw(FORM_1120H_COUNT, {
    fields: [
      'name',
      'account',
      'fromYear',
      'countsAs',
      'line',
      'why',
      'actionId',
    ],
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      name: String(r.name),
      account: String(r.account),
      fromYear: String(r.fromYear),
      countsAs: String(r.countsAs) as CountsAs,
      line: (r.line as string) || null,
      why: String(r.why ?? ''),
      actionId: (r.actionId as string) || null,
    }))
    .sort((a, b) => Number(a.name) - Number(b.name));
}

/** Each account's row in force for `year` (a `default` row included). */
export function countsInForce(
  rows: readonly CountRow[],
  year: string
): Map<string, CountRow> {
  const out = new Map<string, CountRow>();
  for (const r of rows) {
    if (r.fromYear > year) continue;
    const at = out.get(r.account);
    // Recorded order: a later row with the same or a later year wins.
    if (!at || r.fromYear >= at.fromYear) out.set(r.account, r);
  }
  return out;
}

const plainLabel = (label: string) => label.replace(/ \(attach[^)]*\)$/, '');

/** "other income, line 3 (Gross rents)"; line 7 by itself. */
export function incomeLineWords(line: IncomeLine): string {
  return line === '7'
    ? 'other income, line 7'
    : `other income, line ${line} (${plainLabel(INCOME_LINES[line])})`;
}

/** The owner's choice in words, as the preview and the answer say it. */
export function choiceWords(countsAs: CountsAs, line: string | null): string {
  if (countsAs === 'exempt') return 'exempt function income';
  if (countsAs === 'other') return incomeLineWords((line ?? '7') as IncomeLine);
  const spending =
    countsAs === 'property'
      ? "spending for the association's property"
      : "spending not for the association's property";
  return line
    ? `${spending}, directly connected on line ${line} (${plainLabel(
        DEDUCTION_LINES[line as DeductionLine]
      )})`
    : spending;
}

/**
 * "exempt function income from 2026"; a choice with a comma of its own
 * takes one before the year (Product/UX: "line 3 (Gross rents), from").
 */
export const fromWords = (choice: string, year: string) =>
  `${choice}${choice.includes(',') ? ',' : ''} from ${year}`;

/** Pacioli's default for an account, by its number, in a few words. */
export function defaultWords(
  rootType: 'Income' | 'Expense',
  accountNumber: string
): string {
  if (rootType === 'Income') {
    const c = defaultIncomeClass(accountNumber);
    return c.class === 'exempt'
      ? 'exempt function income'
      : incomeLineWords(c.line ?? '7');
  }
  return defaultExpenseClass(accountNumber).property
    ? "spending for the association's property"
    : "spending not for the association's property";
}

/**
 * The type the company is in `year` when it isn't an association on both
 * its first and last days; null when it is one all year.
 */
export async function notAnAssociationIn(
  fyo: Fyo,
  range: { fromDate: string; toDate: string }
): Promise<{ type: string | null } | null> {
  const first = await organizationTypeOn(fyo, range.fromDate);
  const last = await organizationTypeOn(fyo, range.toDate);
  if (first === HOA && last === HOA) return null;
  return { type: first === HOA ? last : first };
}

export const typeSaid = (t: string | null) =>
  t === 'nonprofit' ? 'a nonprofit' : typeWords(t);

interface ChartAccount {
  name: string;
  accountNumber: string | null;
  parentAccount: string | null;
  rootType: string;
  isGroup: boolean;
}

async function chart(fyo: Fyo): Promise<ChartAccount[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'parentAccount', 'rootType', 'isGroup'],
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    name: String(r.name),
    accountNumber: (r.accountNumber as string) || null,
    parentAccount: (r.parentAccount as string) || null,
    rootType: String(r.rootType),
    isGroup: !!r.isGroup,
  }));
}

/** The account's own number, or its nearest numbered group's. */
export function numberIn(
  rows: readonly {
    name: string;
    accountNumber: string | null;
    parentAccount: string | null;
  }[],
  name: string
): string | null {
  let at = rows.find((r) => r.name === name);
  for (let i = 0; at && i < 20; i++) {
    if (at.accountNumber) return at.accountNumber;
    const parent = at.parentAccount;
    at = parent ? rows.find((r) => r.name === parent) : undefined;
  }
  return null;
}

export interface Form1120HCountInput {
  account: string;
  fromYear: string;
  countsAs: CountsAs;
  line?: string | null;
  why: string;
}

export async function setForm1120HCount(
  fyo: Fyo,
  input: Form1120HCountInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  account: string;
  fromYear: string;
  countsAs: CountsAs;
  line: string | null;
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  // The year first: for a company that isn't an association, that's the
  // answer whatever the account.
  const first = FORM_1120H_YEARS[0].effectiveFrom.slice(0, 4);
  if (input.fromYear < first)
    throw fieldError(
      `${FIELD}.fromYear`,
      `Pacioli's Form 1120-H preview starts with ${first}, so a choice can be recorded from ${first} on. ${NOTHING}`
    );
  const off = await notAnAssociationIn(
    fyo,
    await fiscalYearRange(fyo, Number(input.fromYear))
  );
  if (off)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Form 1120-H is for a homeowners' or condo association, and this company is ${typeSaid(
        off.type
      )} in ${input.fromYear}, so there's nothing to sort. ${NOTHING}`,
      {
        reason: 'FORM_1120H_NOT_AN_ASSOCIATION',
        field: `${FIELD}.fromYear`,
        organizationType: off.type,
      }
    );

  const rows = await chart(fyo);
  const asked = input.account.trim();
  const account =
    rows.find((r) => r.name === asked) ??
    rows.find((r) => r.accountNumber === asked);
  if (!account)
    throw fieldError(
      `${FIELD}.account`,
      `${asked} isn't an account in this company's chart. ${NOTHING}`
    );
  const income = account.rootType === 'Income';
  if (!income && account.rootType !== 'Expense')
    throw fieldError(
      `${FIELD}.account`,
      `${account.name} is a balance sheet account, so it doesn't count on Form 1120-H's income or expense lines. Capital spending (15xx) and transfers (39xx) count by their numbers. ${NOTHING}`
    );
  if (account.isGroup)
    throw fieldError(
      `${FIELD}.account`,
      `${account.name} is a group. Choose for each account in it instead. ${NOTHING}`
    );
  const line = (input.line ?? '').trim() || null;
  const countsAs = input.countsAs;
  if (income && (countsAs === 'property' || countsAs === 'notProperty'))
    throw fieldError(
      `${FIELD}.countsAs`,
      `${account.name} is an income account. Choose exempt function income, or other income on one of lines 1–7. ${NOTHING}`
    );
  if (!income && (countsAs === 'exempt' || countsAs === 'other'))
    throw fieldError(
      `${FIELD}.countsAs`,
      `${account.name} is an expense account. Choose for the association's property or not, and one of lines 9–15 if it's directly connected. ${NOTHING}`
    );
  if (line !== null) {
    if (line in DEDUCTION_LINES && income)
      throw fieldError(
        `${FIELD}.line`,
        `Line ${line} is a deduction line, and ${account.name} is an income account. Choose line 1–7, or exempt function income. ${NOTHING}`
      );
    if (line in INCOME_LINES && !income)
      throw fieldError(
        `${FIELD}.line`,
        `Line ${line} is an income line, and ${account.name} is an expense account. Choose line 9–15 if it's directly connected, or no line. ${NOTHING}`
      );
    if (!(line in INCOME_LINES) && !(line in DEDUCTION_LINES)) {
      // Product/UX on P5b as built: say why the line is refused.
      const lines = income ? '1–7' : '9–15';
      const why =
        line === '8' || line === '16'
          ? `Line ${line} is a total, so no account goes on it.`
          : ['17', '18', '19', '20'].includes(line)
          ? `Line ${line} is worked out on the form, so no account goes on it.`
          : `Form 1120-H has no line ${line}.`;
      throw fieldError(
        `${FIELD}.line`,
        `${why} Choose one of lines ${lines}. ${NOTHING}`
      );
    }
    if (countsAs === 'exempt')
      throw fieldError(
        `${FIELD}.line`,
        `Exempt function income isn't taxed, so it goes on no line. Choose it without a line. ${NOTHING}`
      );
    if (countsAs === 'default')
      throw fieldError(
        `${FIELD}.line`,
        `Pacioli's default sets its own line. Choose the default without a line. ${NOTHING}`
      );
  }
  const why = (input.why ?? '').trim();
  if (!why)
    throw fieldError(
      `${FIELD}.why`,
      `Say why, for example your preparer's advice, so the choice can be checked later. ${NOTHING}`
    );
  const stored = countsAs === 'other' ? line ?? '7' : line;
  const said = choiceWords(countsAs, stored);
  const fallback = defaultWords(
    income ? 'Income' : 'Expense',
    numberIn(rows, account.name) ?? ''
  );
  const inForce =
    countsInForce(await countRows(fyo), input.fromYear).get(account.name) ??
    null;
  const owned = inForce && inForce.countsAs !== 'default' ? inForce : null;
  const unchanged = (words: string) => ({
    account: account.name,
    fromYear: input.fromYear,
    countsAs,
    line: stored,
    changed: false,
    actionId: null,
    words,
  });
  if (countsAs === 'default' && !owned)
    return unchanged(
      `${account.name} already follows Pacioli's default in ${input.fromYear}: ${fallback}. Nothing changed.`
    );
  if (owned && owned.countsAs === countsAs && owned.line === stored)
    return unchanged(
      `${account.name} already counts as ${fromWords(
        said,
        owned.fromYear
      )}. Nothing changed.`
    );

  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_form_1120h_count',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        account: account.name,
        fromYear: input.fromYear,
        countsAs,
        line: stored,
        why,
        before: owned
          ? {
              countsAs: owned.countsAs,
              line: owned.line,
              fromYear: owned.fromYear,
            }
          : null,
      },
    });
    await fyo.doc
      .getNewDoc(FORM_1120H_COUNT, {
        account: account.name,
        fromYear: input.fromYear,
        countsAs,
        line: stored,
        why,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  const words =
    countsAs === 'default'
      ? `${account.name} goes back to Pacioli's default from ${input.fromYear}: ${fallback}. Recorded as ${actionId}.`
      : owned
      ? `${account.name} now counts as ${fromWords(
          said,
          input.fromYear
        )}. It counted as ${choiceWords(
          owned.countsAs,
          owned.line
        )}. Reason: '${why}'. Recorded as ${actionId}.`
      : `${account.name} counts as ${fromWords(
          said,
          input.fromYear
        )}, as you recorded: '${why}'. Recorded as ${actionId}.`;
  return {
    account: account.name,
    fromYear: input.fromYear,
    countsAs,
    line: stored,
    changed: true,
    actionId,
    words,
  };
}
