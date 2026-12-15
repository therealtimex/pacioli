/**
 * Pacioli (#128, task fc1): the foreign contractor choices, saved by the
 * owner on the VAT return and CIT quarters pages (POST
 * /api/approvals/settings `fctChoices`, owner only, one approver action
 * per save) and read by get_vat_return (`fctContractors`) and
 * get_cit_quarters / get_cit_return (`fctPayments`) when the caller passes
 * none. The agent never saves one: these are the owner's tax positions.
 * Nothing here is signed, posted or read by the approval gate.
 *
 * The checks are the read's own: a contractor is an existing party; a
 * payment passes get_cit_quarters' check (paysFctOf), from the books, so a
 * saved payment is never one the read refuses.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  FCT_CHOICES,
  FCT_RETURN_CHOICE,
  FctChoice,
  savedFctChoices,
} from 'models/regionalModels/vn/fctReturnChoices';
import { fieldError } from './errors';
import { recordApproverAction } from './selfApproval';
import { CIT_ACCOUNT, fctPaymentCandidates } from './tools/citQuarters';

/** The first year the returns are read for (2026-07 on). */
export const FCT_CHOICES_FIRST_YEAR = 2026;
const NOTHING = 'Nothing was saved.';

export interface FctChoicesInput {
  year: string;
  fctContractors?: string[] | null;
  fctPayments?: string[] | null;
}

/** A list as saved: trimmed, each name once, in the order given. */
const listOf = (v: string[] | null | undefined) => [
  ...new Set((v ?? []).map((c) => c.trim()).filter(Boolean)),
];

const listWords = (v: string[] | null) =>
  v === null ? 'not saved' : v.length ? v.join(', ') : 'none';

function changeWords(
  c: FctChoice,
  year: string,
  before: string[] | null,
  after: string[]
) {
  return c === 'fctContractors'
    ? `the foreign contractors from ${year} are ${listWords(
        after
      )} (they were ${listWords(before)})`
    : `the payments of foreign contractors' CIT in ${year} are ${listWords(
        after
      )} (they were ${listWords(before)})`;
}

/**
 * The owner saves the lists given (only those; null or [] saves "none",
 * which the reads take as an empty list passed in the call). One
 * approver action for the save, its rows carrying its id, in one
 * transaction; a save that changes nothing records nothing.
 */
export async function setFctChoices(
  fyo: Fyo,
  input: FctChoicesInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  year: string;
  changed: boolean;
  actionId: string | null;
  saved: Record<FctChoice, string[] | null>;
  words: string;
}> {
  const prefix = 'fctChoices.';
  if (
    fyo.singles.SystemSettings?.countryCode !== 'vn' ||
    !fyo.schemaMap[FCT_RETURN_CHOICE]
  )
    throw fieldError(
      'fctChoices',
      `The foreign contractor choices are saved for a Vietnamese company only. ${NOTHING}`
    );
  const year = String(input.year ?? '').trim();
  if (!/^\d{4}$/.test(year) || Number(year) < FCT_CHOICES_FIRST_YEAR)
    throw fieldError(
      `${prefix}year`,
      `"${year}" isn't a year the returns are read for: give it as YYYY, ${FCT_CHOICES_FIRST_YEAR} or later. ${NOTHING}`
    );
  if (input.fctContractors === undefined && input.fctPayments === undefined)
    throw fieldError(
      'fctChoices',
      `Give fctContractors or fctPayments. ${NOTHING}`
    );

  const next = new Map<FctChoice, string[]>();
  if (input.fctContractors !== undefined) {
    const parties = listOf(input.fctContractors);
    for (const [i, party] of parties.entries())
      if (!(await fyo.db.exists('Party', party)))
        throw fieldError(
          `${prefix}fctContractors[${i}]`,
          `no party "${party}". ${NOTHING}`,
          'NOT_FOUND'
        );
    next.set('fctContractors', parties);
  }
  if (input.fctPayments !== undefined) {
    const names = listOf(input.fctPayments);
    const candidates = names.length
      ? await fctPaymentCandidates(fyo, Number(year))
      : [];
    if (candidates === null)
      throw fieldError(
        `${prefix}fctPayments`,
        `no account ${CIT_ACCOUNT} in this company's chart. ${NOTHING}`,
        'NOT_FOUND'
      );
    for (const [i, n] of names.entries())
      if (!candidates.some((d) => d.name === n))
        throw fieldError(
          `${prefix}fctPayments[${i}]`,
          `${n} is not a payment from ${CIT_ACCOUNT} for ${year} (dated ${year}-01-01 to ${
            Number(year) + 1
          }-12-31, debited against bank or cash alone, or against bank or cash and a contractor's payable). ${NOTHING}`
        );
    next.set('fctPayments', names);
  }

  // Compared with what is in force for the year (a carried list included).
  const before = await savedFctChoices(fyo, year);
  // Never saved (null) differs from a saved "none" ([]).
  const was = (c: FctChoice) => before[c]?.value ?? null;
  const changes: Partial<
    Record<FctChoice, { before: string[] | null; after: string[] }>
  > = {};
  for (const [c, after] of next)
    if (JSON.stringify(was(c)) !== JSON.stringify(after))
      changes[c] = { before: was(c), after };
  const changed = Object.keys(changes) as FctChoice[];
  const savedNow = () => {
    const out = {} as Record<FctChoice, string[] | null>;
    for (const c of FCT_CHOICES) out[c] = changes[c]?.after ?? was(c);
    return out;
  };
  if (!changed.length)
    return {
      year,
      changed: false,
      actionId: null,
      saved: savedNow(),
      words: 'Nothing changed: these are already the saved choices.',
    };

  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_fct_choices',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { year, changed: changes },
    });
    for (const c of changed)
      await fyo.doc
        .getNewDoc(FCT_RETURN_CHOICE, {
          choice: c,
          year,
          value: JSON.stringify(changes[c]?.after ?? []),
          approverId: input.approverId,
          reason: input.reason,
          actionId: id,
        })
        .sync();
    return id;
  });
  return {
    year,
    changed: true,
    actionId,
    saved: savedNow(),
    words: `Saved: ${changed
      .map((c) =>
        changeWords(
          c,
          year,
          changes[c]?.before ?? null,
          changes[c]?.after ?? []
        )
      )
      .join('; ')}. Recorded as ${actionId}.`,
  };
}
