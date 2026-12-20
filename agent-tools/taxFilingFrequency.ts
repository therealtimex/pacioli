/**
 * Pacioli (#235 round 4, task vn12): the owner saves how often the company
 * files, on the return's page: Vietnam's VAT monthly or quarterly (the VAT
 * return page), Singapore's GST accounting period of 1, 3 or 6 months (the
 * GST F5 page). Saved with POST /api/approvals/settings
 * `taxFilingFrequency`, the settings' owner gate: one approver action per
 * change and one TaxFilingChoice row, in one transaction. get_tax_calendar
 * reads it to date VAT and GST when the caller passes no frequency. It
 * moves due dates, never a figure; nothing is posted or signed. The agent
 * can't save it.
 *
 * The whole answer is saved each time: every stretch, each a period length
 * and the month it starts, running until the next starts (Product/UX r4
 * S3-2). A stretch starts where a period of the one before ends, so no
 * period is cut in two; Vietnam's quarters are calendar quarters (as the
 * VAT return page's); Singapore's periods line up with the financial year
 * end.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import { statedFiscalYear } from 'models/fiscalYear';
import {
  filingChoiceOf,
  FilingStretch,
  monthsBetween,
  plusMonths,
  savedFiling,
  TAX_FILING_CHOICE,
} from 'models/taxFilingChoices';
import { fieldError } from './errors';
import { recordApproverAction } from './selfApproval';

export const SET_TAX_FILING_ACTION = 'set_tax_filing_frequency';
const FIRST_MONTH = '2020-01';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const NOTHING = 'Nothing was saved.';
const PREFIX = 'taxFilingFrequency.stretches';

/** "Monthly from 2026-07", "3-month periods from 2026-04"; none: "not saved". */
export function filingWords(
  choice: 'vatFrequency' | 'gstPeriod',
  stretches: FilingStretch[]
): string {
  if (!stretches.length) return 'not saved';
  return stretches
    .map((s) =>
      choice === 'vatFrequency'
        ? `${s.months === 1 ? 'monthly' : 'quarterly'} from ${s.from}`
        : `${s.months}-month periods from ${s.from}`
    )
    .join(', then ');
}

/** A period start lines up: Vietnam's calendar quarters; SG's year end. */
function alignedStarts(
  choice: 'vatFrequency' | 'gstPeriod',
  months: number,
  fyEndMonth: number
) {
  return (m: string) => {
    const mm = +m.slice(5, 7);
    return choice === 'vatFrequency'
      ? (mm - 1) % months === 0
      : (((mm - 1 - fyEndMonth) % months) + months) % months === 0;
  };
}

export async function setTaxFilingFrequency(
  fyo: Fyo,
  input: { stretches: { from: string; months: number }[] },
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  before: FilingStretch[];
  after: FilingStretch[];
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  const choice = filingChoiceOf(fyo);
  if (!choice)
    throw fieldError(
      'taxFilingFrequency',
      `How often the company files is saved for a company in Vietnam (VAT) or Singapore (GST) only. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION'
    );
  const allowed = choice === 'vatFrequency' ? [1, 3] : [1, 3, 6];
  let fyEndMonth = 12;
  if (choice === 'gstPeriod') {
    const fy = await statedFiscalYear(fyo);
    if (!fy)
      throw fieldError(
        'taxFilingFrequency',
        `GST periods line up with the financial year end, and the company has none set: set it in the company settings first. ${NOTHING}`
      );
    fyEndMonth = +fy.end.slice(5, 7);
  }
  const yearEnd = new Date(Date.UTC(2000, fyEndMonth - 1, 1)).toLocaleString(
    'en-GB',
    { month: 'long', timeZone: 'UTC' }
  );
  // A year ahead at most: a mistyped year would otherwise change nothing,
  // and nobody would see why.
  const today = await companyToday(fyo);
  const last = plusMonths(today.slice(0, 7), 12);
  const after: FilingStretch[] = [];
  for (const [i, given] of input.stretches.entries()) {
    const at = `${PREFIX}[${i}].`;
    const from = String(given.from ?? '').trim();
    const months = Number(given.months);
    if (!allowed.includes(months))
      throw fieldError(
        `${at}months`,
        `${
          choice === 'vatFrequency'
            ? 'VAT is filed monthly (1) or quarterly (3)'
            : 'A GST accounting period is 1, 3 or 6 months'
        }, not ${String(given.months)}. ${NOTHING}`
      );
    if (!MONTH.test(from) || from < FIRST_MONTH || from > last)
      throw fieldError(
        `${at}from`,
        `"${from}" isn't a month from ${FIRST_MONTH} to ${last}, as YYYY-MM. ${NOTHING}`
      );
    const lines = alignedStarts(choice, months, fyEndMonth);
    if (!lines(from)) {
      let before = from;
      while (!lines(before)) before = plusMonths(before, -1);
      let next = from;
      while (!lines(next)) next = plusMonths(next, 1);
      throw fieldError(
        `${at}from`,
        choice === 'vatFrequency'
          ? `Quarterly VAT starts on a quarter (January, April, July or October), not ${from}: ${before} or ${next}. ${NOTHING}`
          : `${months}-month GST periods line up with the financial year ending in ${yearEnd}: they start in ${before} or ${next}, not ${from}. ${NOTHING}`
      );
    }
    const prev = after[after.length - 1];
    if (prev) {
      if (from <= prev.from)
        throw fieldError(
          `${at}from`,
          `Each stretch starts after the one before (${prev.from}). ${NOTHING}`
        );
      if (months === prev.months)
        throw fieldError(
          `${at}months`,
          `The stretch from ${prev.from} already files that way: a new stretch changes how often. ${NOTHING}`
        );
      if (monthsBetween(prev.from, from) % prev.months !== 0)
        throw fieldError(
          `${at}from`,
          `${from} falls inside a ${prev.months}-month period of the stretch from ${prev.from}: start it where one ends, so no period is cut in two. ${NOTHING}`
        );
    }
    after.push({ from, months: months as FilingStretch['months'] });
  }

  const saved = await savedFiling(fyo);
  const before = saved.stretches;
  if (JSON.stringify(before) === JSON.stringify(after))
    return {
      before,
      after,
      changed: false,
      actionId: null,
      words: 'Nothing changed: this is already how the company files.',
    };
  const what = choice === 'vatFrequency' ? 'VAT' : 'GST';
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: SET_TAX_FILING_ACTION,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { choice, before, after },
    });
    await fyo.doc
      .getNewDoc(TAX_FILING_CHOICE, {
        choice,
        value: JSON.stringify(after),
        approverId: who.approverId,
        reason: who.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  return {
    before,
    after,
    changed: true,
    actionId,
    words: `Saved: ${what} is filed ${filingWords(
      choice,
      after
    )} (it was ${filingWords(choice, before)}). Recorded as ${actionId}.`,
  };
}
