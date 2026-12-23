/**
 * The micro-enterprise's tax group on a day (Circular 58/2026), read only:
 * agent-tools/micro.ts sets it and says how. Here because a purchase's
 * posting asks it (issue 287: models/baseModels/Invoice/vatInCost.ts).
 */
import type { Fyo } from 'fyo';
import {
  fiscalYearStartOn,
  nextFiscalYearStartOn,
  organizationTypeOn,
  typeStretchStartOn,
} from 'models/organizationType';
import {
  MicroCitMethod,
  microGroupOf,
  MicroGroupRow,
  MicroVatMethod,
  TT58_FIRST_FISCAL_YEAR_START,
} from 'regional/vnMicro';
import { booksStartDate } from 'reports/statements/ledger';
import { toCalendarDate } from 'utils/dates';

export const MICRO_TAX_GROUP = 'MicroTaxGroup';

export interface MicroTaxGroupRow {
  group: MicroGroupRow['group'];
  vat: MicroVatMethod;
  cit: MicroCitMethod;
  /** The day it was recorded from (the log's; never rewritten). */
  effectiveFrom: string;
  /**
   * tools r147c (the lead's call): the day it applies from, the later of
   * effectiveFrom and the first day a group may apply
   * (microGroupEarliestFrom). A row recorded from an earlier day (before
   * r147 refused it, e.g. in a Circular 132 year) applies from then.
   */
  appliesFrom: string;
  approverId: string;
  reason: string;
  actionId: string | null;
  /** The order it was recorded in (1, 2, …). */
  seq: number;
}

const dateString = (v: unknown) =>
  toCalendarDate(v as Date | string) ?? String(v ?? '').slice(0, 10);

/** Every row, by effectiveFrom, then the order recorded. */
export async function microTaxGroupHistory(
  fyo: Fyo
): Promise<MicroTaxGroupRow[]> {
  const rows = (await fyo.db.getAllRaw(MICRO_TAX_GROUP, {
    fields: [
      'name',
      'vat',
      'cit',
      'effectiveFrom',
      'approverId',
      'reason',
      'actionId',
    ],
  })) as Record<string, unknown>[];
  const earliest = rows.length ? (await microGroupEarliestFrom(fyo)).from : '';
  return rows
    .map((r) => {
      const vat = r.vat as MicroVatMethod;
      const cit = r.cit as MicroCitMethod;
      const effectiveFrom = dateString(r.effectiveFrom);
      return {
        group: microGroupOf(vat, cit).group,
        vat,
        cit,
        effectiveFrom,
        appliesFrom: effectiveFrom < earliest ? earliest : effectiveFrom,
        approverId: String(r.approverId ?? ''),
        reason: String(r.reason ?? ''),
        actionId: (r.actionId as string) || null,
        seq: Number(r.name),
      };
    })
    .sort(
      (a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.seq - b.seq
    );
}

/**
 * The group in force on a day: the latest row applying on or before it
 * (tools r147c: by appliesFrom, so none before the first day a group may
 * apply) within the day's micro stretch (`stretchFrom`, the day the company last became
 * micro; null when it has been micro since before every type change).
 * None on a day the company is not micro (core-dev's reading S3-2), and a
 * row set in an earlier micro stretch doesn't carry into a later one (the
 * lead's call on verifier-2 r101 S3 2, tools r143).
 */
export async function microTaxGroupOn(fyo: Fyo, asOf: string) {
  const history = await microTaxGroupHistory(fyo);
  const micro = (await organizationTypeOn(fyo, asOf)) === 'micro';
  const stretchFrom = micro ? await typeStretchStartOn(fyo, asOf) : null;
  const inForce = micro
    ? history
        .filter(
          (h) =>
            h.appliesFrom <= asOf &&
            (stretchFrom === null || h.effectiveFrom >= stretchFrom)
        )
        .pop() ?? null
    : null;
  return {
    asOf,
    stretchFrom,
    inForce,
    group: inForce ? microGroupOf(inForce.vat, inForce.cit) : null,
    history,
  };
}

/**
 * The start of the books: the first day of the fiscal year that holds the
 * earlier of the first live ledger row and the year the company was set up for.
 */
export async function booksFromDay(
  fyo: Fyo,
  /** With no year set up. */
  otherwise: string = TT58_FIRST_FISCAL_YEAR_START
): Promise<string> {
  const setup =
    toCalendarDate(
      (await fyo.getValue('AccountingSettings', 'fiscalYearStart')) as
        | Date
        | string
    ) ?? otherwise;
  const posted = await booksStartDate(fyo);
  return await fiscalYearStartOn(
    fyo,
    posted !== null && posted < setup ? posted : setup
  );
}

/**
 * tools r147 (lead, on verifier-2's r146 probe): the first day a tax group
 * may apply from, and why. Circular 58's groups apply from the company's
 * first fiscal year under it (one starting on or after 2026-07-01; before,
 * the year is Circular 132's), and not before its books: the start of the
 * fiscal year that holds the earlier of its first live ledger row and the
 * fiscal year it was set up for (a group from that year's first day keeps
 * a mid-year start's months, as the Settings card offers).
 */
export async function microGroupEarliestFrom(fyo: Fyo): Promise<{
  from: string;
  tt58From: string;
  booksFrom: string;
}> {
  const holding = await fiscalYearStartOn(fyo, TT58_FIRST_FISCAL_YEAR_START);
  const tt58From =
    holding < TT58_FIRST_FISCAL_YEAR_START
      ? await nextFiscalYearStartOn(fyo, holding)
      : holding;
  const booksFrom = await booksFromDay(fyo, tt58From);
  return {
    from: booksFrom > tt58From ? booksFrom : tt58From,
    tt58From,
    booksFrom,
  };
}
