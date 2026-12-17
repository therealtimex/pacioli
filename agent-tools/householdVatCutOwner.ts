/**
 * Pacioli (#188, task vn12): the owner enters the revenue invoiced with the
 * temporary VAT cut, for one return period (`POST /api/approvals/settings`
 * `householdVatCut`, the settings' owner gate; agents have no tool for it).
 *
 * One approver action and one HouseholdVatCut row per save; nothing is
 * overwritten, nothing is posted. No amounts: taken back, the full rate.
 * `seen` is the row the page showed for the period: one entered meanwhile
 * refuses the save and is named (as the VND rates page).
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import {
  HOUSEHOLD_VAT_CUT,
  HOUSEHOLD_VAT_CUT_REFUSALS,
  HouseholdSectorGroup,
  HouseholdWords,
} from 'regional/vnHouseholdTax';
import { AgentToolError, fieldError } from './errors';
import { requireHousehold } from './household';
import { filingKind } from './householdReturns';
import {
  amountText,
  householdGroupRevenue,
  requireTaxYear,
  sectorGroupRow,
  vatCutPeriodWords,
} from './householdTax';
import {
  HOUSEHOLD_VAT_CUT_ROW,
  VAT_CUT_GROUPS,
  vatCutPeriod,
  vatCutRows,
} from './householdVatCut';
import { moneyToString } from './money';
import { recordApproverAction } from './selfApproval';
import { InferShape, s } from './spec';

export const SET_HOUSEHOLD_VAT_CUT_ACTION = 'set_household_vat_cut';

export const householdVatCutSpec = s.object({
  period: s.string({
    max: 7,
    description:
      'The return’s period: a quarter "2026-Q4", or a month "2026-12" when the household files monthly. To 31/12/2026 (Decree 174/2025 Art. 2(1)).',
  }),
  seen: s.nullable(
    s.string({ max: 40 }),
    'The entry the page showed for the period (its `seen`); null for none.'
  ),
  lines: s.array(
    s.object({
      sectorGroup: s.string({ max: 40 }),
      revenue: s.money({
        description:
          'Revenue invoiced with the cut, before the cut ("Thành tiền"); at most the group’s revenue in the books.',
      }),
    }),
    { max: 7 }
  ),
});
export type HouseholdVatCutInput = InferShape<typeof householdVatCutSpec.shape>;

type Refusal = keyof typeof HOUSEHOLD_VAT_CUT_REFUSALS;

export async function setHouseholdVatCut(
  fyo: Fyo,
  input: HouseholdVatCutInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
    today?: string;
  }
): Promise<{ period: string; changed: boolean; actionId: string | null }> {
  await requireHousehold(fyo, 'Nothing was changed.');
  const today = input.today ?? (await companyToday(fyo));
  const refuse = (
    field: string,
    reason: Refusal,
    vars: Record<string, string | HouseholdWords> = {},
    more: Record<string, unknown> = {},
    code: 'VALIDATION_ERROR' | 'CONFLICT' = 'VALIDATION_ERROR'
  ) => {
    const words = fillReturnWords(HOUSEHOLD_VAT_CUT_REFUSALS[reason], vars);
    return code === 'CONFLICT'
      ? new AgentToolError(code, words.en, { field, reason, words, ...more })
      : fieldError(field, words.en, code, { reason, words, ...more });
  };
  const at = 'householdVatCut';
  const period = vatCutPeriod(input.period);
  if (!period)
    throw refuse(`${at}.period`, 'VAT_CUT_NOT_A_PERIOD', {
      period: input.period,
    });
  const name = vatCutPeriodWords(period.key);
  if (period.to > HOUSEHOLD_VAT_CUT.through)
    throw refuse(`${at}.period`, 'VAT_CUT_ENDED', { period: name });
  const year = requireTaxYear(`${at}.period`, period.from, period.to);
  if (period.from > today)
    throw refuse(`${at}.period`, 'VAT_CUT_NOT_STARTED', { period: name });
  const given = new Map<HouseholdSectorGroup, string>();
  input.lines.forEach((l, i) => {
    const g = l.sectorGroup as HouseholdSectorGroup;
    const field = `${at}.lines[${i}]`;
    if (!VAT_CUT_GROUPS.includes(g))
      throw refuse(`${field}.sectorGroup`, 'VAT_CUT_GROUP', {
        group: l.sectorGroup,
      });
    if (given.has(g))
      throw refuse(`${field}.sectorGroup`, 'VAT_CUT_GROUP_TWICE', {
        group: sectorGroupRow(g).words,
      });
    if (!/^\d+(\.0+)?$/.test(l.revenue))
      throw refuse(`${field}.revenue`, 'VAT_CUT_AMOUNT', {
        amount: l.revenue,
      });
    given.set(g, l.revenue);
  });
  const lines = [...given]
    .map(([sectorGroup, r]) => ({ sectorGroup, revenue: fyo.pesa(r) }))
    .filter((l) => !l.revenue.isZero());

  return await withDbTransaction(fyo, async () => {
    const rows = await vatCutRows(fyo, year);
    const before = rows.get(period.key) ?? null;
    const same = (a: { sectorGroup: string; revenue: string }[]) =>
      JSON.stringify(
        a
          .map((l) => [l.sectorGroup, Number(l.revenue)])
          .sort((x, y) => String(x[0]).localeCompare(String(y[0])))
      );
    const asked = lines.map((l) => ({
      sectorGroup: l.sectorGroup,
      revenue: moneyToString(l.revenue),
    }));
    if (same(before?.lines ?? []) === same(asked))
      return { period: period.key, changed: false, actionId: null };
    if ((before?.name ?? null) !== input.seen)
      throw refuse(
        `${at}.seen`,
        'VAT_CUT_ENTERED_MEANWHILE',
        {
          period: name,
          who: before?.approverId ?? '',
          list: before?.lines.length
            ? (Object.fromEntries(
                (['en', 'vi', 'pl'] as const).map((l) => [
                  l,
                  before.lines
                    .map(
                      (x) =>
                        `${sectorGroupRow(x.sectorGroup).words[l]} ${
                          amountText(fyo.pesa(x.revenue))[l]
                        }`
                    )
                    .join('; '),
                ])
              ) as HouseholdWords)
            : HOUSEHOLD_VAT_CUT_REFUSALS.nothing,
        },
        { entered: before },
        'CONFLICT'
      );
    // Taking an amount back is open whatever the household files now.
    if (lines.length) {
      const { kind } = await filingKind(fyo, year);
      if (kind !== period.kind)
        throw refuse(
          `${at}.period`,
          kind === 'month'
            ? 'VAT_CUT_FILES_MONTHLY'
            : 'VAT_CUT_FILES_QUARTERLY',
          { period: name }
        );
    }
    const revenue = await householdGroupRevenue(
      fyo,
      year,
      period.from,
      period.to < today ? period.to : today
    );
    for (const l of lines) {
      const has = revenue.get(l.sectorGroup) ?? fyo.pesa(0);
      if (l.revenue.gt(has))
        throw refuse(
          `${at}.lines`,
          has.isPositive() ? 'VAT_CUT_OVER_REVENUE' : 'VAT_CUT_NO_REVENUE',
          {
            group: sectorGroupRow(l.sectorGroup).words,
            period: name,
            entered: amountText(l.revenue),
            revenue: amountText(has),
          },
          {
            sectorGroup: l.sectorGroup,
            entered: moneyToString(l.revenue),
            revenue: moneyToString(has),
          }
        );
    }
    const actionId = await recordApproverAction(fyo, {
      action: SET_HOUSEHOLD_VAT_CUT_ACTION,
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        period: period.key,
        lines: asked,
        before: before ? { row: before.name, lines: before.lines } : null,
      },
    });
    const doc = fyo.doc.getNewDoc(HOUSEHOLD_VAT_CUT_ROW, {
      period: period.key,
      approverId: input.approverId,
      reason: input.reason,
      actionId,
    });
    for (const l of lines) await doc.append('lines', l);
    await doc.sync();
    return { period: period.key, changed: true, actionId };
  });
}
