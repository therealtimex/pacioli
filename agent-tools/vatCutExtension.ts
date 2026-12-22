/**
 * Pacioli (#258, task vt1): the owner records that the State extended the 8 %
 * VAT rate, or cut it again: the days it applies and the legal text, so
 * nobody waits for a release. Saved with POST /api/approvals/settings
 * `vatCutExtensions`, the settings' owner gate, a Human only (the route
 * refuses a Delegate first); one approver action and one TaxFilingChoice row
 * (`vatCutEnd`, append-only), in one transaction. The whole answer is saved
 * each time, so a mistake is corrected by saving again; [] takes it back.
 * It posts nothing and changes no document. Agents read it
 * (get_vat_cut_status) and can't save it.
 */
import type { Fyo } from 'fyo';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  VAT_CUT_END_CHOICE,
  VatCutSpan,
  recordedVatCuts,
} from 'models/regionalModels/vn/vatCut';
import { TAX_FILING_CHOICE } from 'models/taxFilingChoices';
import { VN_VAT_CUT } from 'regional/vnVatCut';
import { isCalendarDateString } from 'utils/dates';
import { fieldError } from './errors';
import { recordApproverAction } from './selfApproval';
import { s } from './spec';

export const SET_VAT_CUT_ACTION = 'set_vat_cut_extensions';
const NOTHING = 'Nothing was saved.';
const KEY = 'vatCutExtensions';

export const vatCutExtensionsInput = s.object({
  cuts: s.array(
    s.object({
      from: s.optional(
        s.date(
          'The first day at 8%, YYYY-MM-DD. Default: the day after the rate ended, so with no gap.'
        )
      ),
      through: s.date('The last day at 8%, YYYY-MM-DD.'),
      basis: s.string({
        max: 300,
        description: 'The resolution or decree, with its number.',
      }),
    }),
    { max: 10 }
  ),
});

const plusDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

export async function setVatCutExtensions(
  fyo: Fyo,
  input: { cuts: { from?: string; through: string; basis: string }[] },
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  before: VatCutSpan[];
  after: VatCutSpan[];
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  if (!isVietnamCompany(fyo) || !fyo.schemaMap[TAX_FILING_CHOICE])
    throw fieldError(
      KEY,
      `The 8% VAT rate is for a company in Vietnam. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION'
    );
  // A mistyped year would silently keep 8 % for good, so both ends are near.
  const latestStart = plusDays(await companyToday(fyo), 366);
  const after: VatCutSpan[] = [];
  for (const [i, given] of input.cuts.entries()) {
    const at = (field: string) => `${KEY}.cuts[${i}].${field}`;
    const last = after[after.length - 1]?.through ?? VN_VAT_CUT.through;
    const from = given.from ?? plusDays(last, 1);
    const { through } = given;
    if (!isCalendarDateString(from) || from <= last)
      throw fieldError(
        at('from'),
        `The rate already applies to ${last}: this starts after that day, not on ${from}. ${NOTHING}`
      );
    if (from > latestStart)
      throw fieldError(
        at('from'),
        `${from} is more than a year away. Check the year. ${NOTHING}`
      );
    if (!isCalendarDateString(through) || through < from)
      throw fieldError(
        at('through'),
        `The last day is on or after ${from}, not ${through}. ${NOTHING}`
      );
    if (through > plusDays(from, 731))
      throw fieldError(
        at('through'),
        `${through} is more than two years after ${from}. Check the year. ${NOTHING}`
      );
    const basis = given.basis.trim();
    if (!/\d/.test(basis))
      throw fieldError(
        at('basis'),
        `Give the resolution or decree with its number, as in "${VN_VAT_CUT.basis}". ${NOTHING}`
      );
    after.push({ from, through, basis });
  }
  const before = await recordedVatCuts(fyo);
  if (JSON.stringify(before) === JSON.stringify(after))
    return {
      before,
      after,
      changed: false,
      actionId: null,
      words: 'Nothing changed: this is already what is recorded.',
    };
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: SET_VAT_CUT_ACTION,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { before, after },
    });
    await fyo.doc
      .getNewDoc(TAX_FILING_CHOICE, {
        choice: VAT_CUT_END_CHOICE,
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
    words: `${
      after.length
        ? `Saved: 8% VAT applies ${after
            .map((c) => `from ${c.from} to ${c.through} (${c.basis})`)
            .join(', then ')}`
        : `Saved: no extension; 8% VAT ends on ${VN_VAT_CUT.through}`
    }. Recorded as ${actionId}.`,
  };
}
