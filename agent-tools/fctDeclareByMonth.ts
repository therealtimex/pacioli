/**
 * Pacioli (#109, task vn11): the owner says whether the company declares the
 * foreign contractor tax by month, on the contractor tax return's page.
 *
 * 01/NTNN is declared for each payment, due within 10 days; a company that
 * registered declares by month instead, due on the 20th of the next
 * (Circular 89/2026 Art. 30.2(a); Decree 252/2026 Art. 10(1)-(2)). Saved
 * with POST /api/approvals/settings `fctDeclareByMonth`, the settings'
 * owner gate: one approver action per change and one FctReturnChoice row,
 * in one transaction. get_fct_return reads it for its due dates. It changes
 * dates and words, never a figure; nothing is posted or signed, and the
 * approval gate doesn't read it. The agent can't save it.
 *
 * The whole answer is saved each time: every stretch of months, so a
 * correction replaces what was wrong and an earlier stretch stays when the
 * company starts again. A month outside them keeps its own dates.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  ByMonthPeriod,
  DECLARE_BY_MONTH,
  FCT_RETURN_CHOICE,
  savedDeclareByMonth,
} from 'models/regionalModels/vn/fctReturnChoices';
import { fieldError } from './errors';
import { recordApproverAction } from './selfApproval';

export const SET_DECLARE_BY_MONTH_ACTION = 'set_fct_declare_by_month';
/** The form's first month (Circular 89/2026, in force 1 July 2026). */
const FIRST_MONTH = '2026-07';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const NOTHING = 'Nothing was saved.';
const PREFIX = 'fctDeclareByMonth.';

const words = (periods: ByMonthPeriod[]) =>
  periods.length
    ? `by month ${periods
        .map((p) => `from ${p.from}${p.stop ? ` until before ${p.stop}` : ''}`)
        .join(' and ')}`
    : 'for each payment';

export async function setFctDeclareByMonth(
  fyo: Fyo,
  input: { periods: { from: string; stop?: string | null }[] },
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  before: ByMonthPeriod[];
  after: ByMonthPeriod[];
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  if (
    fyo.singles.SystemSettings?.countryCode !== 'vn' ||
    !fyo.schemaMap[FCT_RETURN_CHOICE]
  )
    throw fieldError(
      'fctDeclareByMonth',
      `How the foreign contractor tax is declared is saved for a company in Vietnam only. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION'
    );
  // A year ahead at most: a mistyped year would otherwise change nothing,
  // and nobody would see why.
  const today = await companyToday(fyo);
  const last = `${Number(today.slice(0, 4)) + 1}${today.slice(4, 7)}`;
  const after: ByMonthPeriod[] = [];
  for (const [i, given] of input.periods.entries()) {
    const at = `${PREFIX}periods[${i}].`;
    const p = { from: given.from.trim(), stop: given.stop?.trim() || null };
    for (const field of ['from', 'stop'] as const) {
      const month = p[field];
      if (month === null) continue;
      if (!MONTH.test(month) || month < FIRST_MONTH || month > last)
        throw fieldError(
          `${at}${field}`,
          `"${month}" isn't a month from ${FIRST_MONTH} to ${last}, as YYYY-MM. ${NOTHING}`
        );
    }
    if (p.stop && p.stop <= p.from)
      throw fieldError(
        `${at}stop`,
        `Declaring by month can stop only after it started in ${p.from}. ${NOTHING}`
      );
    const before = after[after.length - 1];
    if (before && (!before.stop || p.from <= before.stop))
      throw fieldError(
        `${at}from`,
        before.stop
          ? `Declaring by month can start again only after ${before.stop}, the month it stopped. ${NOTHING}`
          : `Give the month it stopped after ${before.from} before it can start again. ${NOTHING}`
      );
    after.push(p);
  }

  const before = (await savedDeclareByMonth(fyo)).periods;
  // Never saved is "for each payment", the rule: saving that records nothing.
  if (JSON.stringify(before) === JSON.stringify(after))
    return {
      before,
      after,
      changed: false,
      actionId: null,
      words: 'Nothing changed: this is already how it is declared.',
    };
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: SET_DECLARE_BY_MONTH_ACTION,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { before, after },
    });
    await fyo.doc
      .getNewDoc(FCT_RETURN_CHOICE, {
        choice: DECLARE_BY_MONTH,
        year: (after[after.length - 1]?.from ?? today).slice(0, 4),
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
    words: `Saved: the foreign contractor tax is declared ${words(
      after
    )} (it was ${words(before)}). Recorded as ${actionId}.`,
  };
}
