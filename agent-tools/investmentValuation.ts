/**
 * Pacioli (#105 piece 105-3a; plan-105 §3, the lead's §9 (2)): a private
 * foundation's investment value at a month end, written by the approver
 * only (POST /api/approvals/settings `investmentValuation`, recorded as an
 * approver action, as shareholding). The agent reads the custodian's
 * statement and fills the card; it never writes a value. Nothing posts.
 *
 * Refused in words, with nothing saved (words-105-3a §2): an account that
 * isn't under 1400 - Investments, 1490, a group, a day that isn't a
 * month's last, a month not ended, no source, a value below 0, and a day
 * the company isn't a private foundation. The same value again changes
 * nothing; another value for a month already recorded is a correction,
 * a later row (the earlier stays in the history).
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  organizationTypeHistory,
  organizationTypeOn,
  PRIVATE_FOUNDATION,
} from 'models/organizationType';
import {
  accountRows,
  FAIR_VALUE_ADJUSTMENT,
  INVESTMENT_VALUATION,
  INVESTMENTS_GROUP,
  isMonthEnd,
  isUnder,
  latestValues,
  valuationRows,
} from 'models/foundation/valuations';
import { formatOwnerAmount, toCents } from 'regional/forms/us990';
import { toCalendarDate } from 'utils/dates';
import { AgentToolError, fieldError } from './errors';
import { recordApproverAction } from './selfApproval';
import { typeWords } from './shareholding';

const NOTHING = 'Nothing was saved.';
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const monthWords = (day: string) =>
  `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

export interface InvestmentValuationInput {
  account: string;
  asOf: string;
  fairValue: string;
  source: string;
}

export async function setInvestmentValuation(
  fyo: Fyo,
  input: InvestmentValuationInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  account: string;
  asOf: string;
  fairValue: string;
  before: string | null;
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  const rows = await accountRows(fyo);
  const asked = input.account.trim();
  const account =
    rows.find((r) => r.name === asked) ??
    rows.find((r) => r.accountNumber === asked);
  const group =
    rows.find((r) => r.accountNumber === INVESTMENTS_GROUP)?.name ??
    '1400 - Investments';
  if (!account || !isUnder(rows, account.name, INVESTMENTS_GROUP))
    throw fieldError(
      'investmentValuation.account',
      `${
        account?.name ?? asked
      } isn't an investment account. Values are recorded for the accounts under ${group}. ${NOTHING}`
    );
  if (isUnder(rows, account.name, FAIR_VALUE_ADJUSTMENT)) {
    const example =
      rows.find(
        (r) =>
          !r.isGroup &&
          isUnder(rows, r.name, INVESTMENTS_GROUP) &&
          !isUnder(rows, r.name, FAIR_VALUE_ADJUSTMENT)
      )?.name ?? '1410 - Investments at cost';
    throw fieldError(
      'investmentValuation.account',
      `${account.name} holds the difference between cost and value, so it takes no value of its own. Record the value on the investment account, for example ${example}. ${NOTHING}`
    );
  }
  if (account.isGroup)
    throw fieldError(
      'investmentValuation.account',
      `${account.name} is a group; record a value for each account under it. ${NOTHING}`
    );
  if (!isMonthEnd(input.asOf)) {
    const end = /^\d{4}-\d{2}-\d{2}$/.test(input.asOf)
      ? (() => {
          const d = new Date(`${input.asOf.slice(0, 7)}-01T00:00:00Z`);
          d.setUTCMonth(d.getUTCMonth() + 1);
          d.setUTCDate(0);
          return d.toISOString().slice(0, 10);
        })()
      : null;
    throw fieldError(
      'investmentValuation.asOf',
      `A value is recorded for a month's last day${
        end ? `: ${end}, not ${input.asOf}` : ''
      }. ${NOTHING}`
    );
  }
  // Sweep 12-12 (verifier-2 r185 S4-2; Product/UX words-sweep-1212 #2):
  // not before the fiscal year the books were set up in.
  const booksFrom = toCalendarDate(
    (await fyo.getValue('AccountingSettings', 'fiscalYearStart')) as
      | Date
      | string
      | undefined
  );
  if (booksFrom && input.asOf < booksFrom) {
    const firstEnd = (() => {
      const d = new Date(`${booksFrom.slice(0, 7)}-01T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + 1);
      d.setUTCDate(0);
      return d.toISOString().slice(0, 10);
    })();
    throw fieldError(
      'investmentValuation.asOf',
      `${input.asOf} is before this company's books start (the fiscal year from ${booksFrom}), so no value is needed for it. Record values from ${firstEnd} on. ${NOTHING}`
    );
  }
  const today = await companyToday(fyo);
  if (input.asOf > today)
    throw fieldError(
      'investmentValuation.asOf',
      `${monthWords(
        input.asOf
      )} hasn't ended yet, so its value can't be recorded. Record it on or after ${
        input.asOf
      }. ${NOTHING}`
    );
  const source = (input.source ?? '').trim();
  if (!source)
    throw fieldError(
      'investmentValuation.source',
      `Say where the value comes from, for example 'Custodian A statement, ${monthWords(
        input.asOf
      )}'. ${NOTHING}`
    );
  let cents: bigint;
  try {
    cents = toCents(input.fairValue);
  } catch {
    throw fieldError(
      'investmentValuation.fairValue',
      `${input.fairValue} isn't an amount, for example 412000.00. ${NOTHING}`
    );
  }
  if (cents < 0n)
    throw fieldError(
      'investmentValuation.fairValue',
      `A value can't be below 0.00. ${NOTHING}`
    );
  const type = await organizationTypeOn(fyo, input.asOf);
  if (type !== PRIVATE_FOUNDATION) {
    // Product/UX words-105-3a S4: the foundation's start, when one is known.
    const from = (await organizationTypeHistory(fyo))
      .filter(
        (h) => h.toType === PRIVATE_FOUNDATION && h.effectiveFrom > input.asOf
      )
      .map((h) => h.effectiveFrom)
      .sort()[0];
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `On ${input.asOf} this company is ${
        type === 'nonprofit' ? 'a nonprofit' : typeWords(type)
      }, not a private foundation, so no investment value is recorded for that day.${
        from ? ` It's a private foundation from ${from}.` : ''
      } ${NOTHING}`,
      {
        reason: 'VALUATION_NOT_A_FOUNDATION',
        field: 'investmentValuation.asOf',
        organizationType: type,
        ...(from ? { foundationFrom: from } : {}),
      }
    );
  }
  const fairValue = fyo.pesa(input.fairValue).round(2);
  const said = formatOwnerAmount(cents);
  const prev =
    latestValues(await valuationRows(fyo)).get(
      `${account.name}\u0000${input.asOf}`
    ) ?? null;
  if (prev && toCents(prev.fairValue) === cents)
    return {
      account: account.name,
      asOf: input.asOf,
      fairValue,
      before: prev.fairValue,
      changed: false,
      actionId: null,
      words: `Nothing changed: ${account.name} is already ${said} for ${input.asOf}.`,
    };
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_investment_valuation',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        account: account.name,
        asOf: input.asOf,
        fairValue,
        source,
        before: prev?.fairValue ?? null,
      },
    });
    await fyo.doc
      .getNewDoc(INVESTMENT_VALUATION, {
        account: account.name,
        asOf: input.asOf,
        fairValue: fyo.pesa(fairValue),
        source,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  return {
    account: account.name,
    asOf: input.asOf,
    fairValue,
    before: prev?.fairValue ?? null,
    changed: true,
    actionId,
    words: prev
      ? `Recorded again for ${input.asOf}: ${
          account.name
        } is now ${said} (it was ${formatOwnerAmount(
          toCents(prev.fairValue)
        )}), from '${source}'. Recorded as ${actionId}.`
      : `Recorded for ${input.asOf}: ${account.name}, ${said}, from '${source}'. Recorded as ${actionId}.`,
  };
}
