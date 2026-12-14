/**
 * Pacioli (#123, task p123; team/task/p123/plan.md): how a partnership's
 * Form 1065 preview splits a year in which the partners' shares change,
 * as the owner records it for that year.
 *
 * - **interim-closing** (the default, with nothing recorded): under 26 CFR
 *   §1.706-4(a)(3)(iii) and (f), the year is split at each change and each
 *   part's results go by the shares in that part.
 * - **proration**: by days, only on the partners' dated written selection
 *   (§1.706-4(f)), made by the return's due date with extensions.
 *
 * Written by the approver only (POST /api/approvals/settings
 * `partnershipAllocation`, recorded as an approver action, as Form 1120-H
 * choices); an agent reads it in the preview and never writes it. Rows are
 * never rewritten: for a year, the latest recorded is in force. Only the
 * Form 1065 preview reads it: the books' year-end close still splits the
 * books' result by days.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  companyCountryCode,
  organizationTypeOn,
} from 'models/organizationType';
import { FORM_1065_YEARS } from 'regional/forms/usForm1065';
import { storedCalendarDate } from 'utils/dates';
import { AgentToolError, fieldError } from './errors';
import { recordApproverAction } from './selfApproval';
import { typeWords } from './shareholding';
import { fiscalYearRange } from './tools/us990';

export const PARTNERSHIP_ALLOCATION = 'PartnershipAllocation';
export const ALLOCATION_METHODS = ['interim-closing', 'proration'] as const;
export type AllocationMethod = typeof ALLOCATION_METHODS[number];
/**
 * Where the owner records it, as the preview's words name the place: task
 * u126 (p123 follow-up 6), the Partners card's own section in Settings;
 * task sw1 (issue 151): its own Settings row since set5, by its label.
 */
export const ALLOCATION_PLACE =
  'Settings, "Splitting a year when shares change"';

const NOTHING = 'Nothing was saved.';
const FIELD = 'partnershipAllocation';

export interface AllocationRow {
  name: string;
  taxYear: string;
  method: AllocationMethod;
  selectedOn: string | null;
  why: string;
  approverId: string;
  actionId: string | null;
}

/** The year's method in force: recorded, or the default. */
export interface AllocationInForce {
  taxYear: string;
  method: AllocationMethod;
  /** False: nothing recorded for the year, so the default. */
  recorded: boolean;
  selectedOn: string | null;
  why: string | null;
  recordedBy: string | null;
  actionId: string | null;
  words: string;
}

const isoOf = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  return v instanceof Date
    ? storedCalendarDate(v) ?? null
    : String(v).slice(0, 10);
};

export async function allocationRows(fyo: Fyo): Promise<AllocationRow[]> {
  if (!fyo.schemaMap[PARTNERSHIP_ALLOCATION]) return [];
  const rows = (await fyo.db.getAllRaw(PARTNERSHIP_ALLOCATION, {
    fields: [
      'name',
      'taxYear',
      'method',
      'selectedOn',
      'why',
      'approverId',
      'actionId',
    ],
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      name: String(r.name),
      taxYear: String(r.taxYear),
      method: String(r.method) as AllocationMethod,
      selectedOn: isoOf(r.selectedOn),
      why: String(r.why ?? ''),
      approverId: String(r.approverId ?? ''),
      actionId: (r.actionId as string) || null,
    }))
    .sort((a, b) => Number(a.name) - Number(b.name));
}

/** "an interim closing of the books"; "proration by days, selected in writing on 2026-02-10". */
export function methodWords(
  method: AllocationMethod,
  selectedOn: string | null
): string {
  return method === 'proration'
    ? `proration by days, selected in writing on ${selectedOn ?? ''}`
    : 'an interim closing of the books';
}

/** The method in force for `taxYear`: the latest row recorded, else interim closing. */
export async function allocationFor(
  fyo: Fyo,
  taxYear: string
): Promise<AllocationInForce> {
  const row = (await allocationRows(fyo))
    .filter((r) => r.taxYear === taxYear)
    .pop();
  if (!row)
    return {
      taxYear,
      method: 'interim-closing',
      recorded: false,
      selectedOn: null,
      why: null,
      recordedBy: null,
      actionId: null,
      words: `${taxYear}: an interim closing of the books, the default when no proration is recorded.`,
    };
  return {
    taxYear,
    method: row.method,
    recorded: true,
    selectedOn: row.selectedOn,
    why: row.why,
    recordedBy: row.approverId,
    actionId: row.actionId,
    words: `${taxYear}: ${methodWords(
      row.method,
      row.selectedOn
    )}, recorded by ${row.approverId}: '${row.why}'.`,
  };
}

/** Each recorded year's method in force, latest year first (for settings). */
export async function allocationsRecorded(
  fyo: Fyo
): Promise<AllocationInForce[]> {
  const years = [...new Set((await allocationRows(fyo)).map((r) => r.taxYear))]
    .sort()
    .reverse();
  const out: AllocationInForce[] = [];
  for (const y of years) out.push(await allocationFor(fyo, y));
  return out;
}

/**
 * The return's due date with extensions: the 15th day of the 9th month
 * after the year ends (March 15 plus six months for a calendar year).
 */
export function dueDateWithExtensions(yearEnd: string): string {
  const y = Number(yearEnd.slice(0, 4));
  const m = Number(yearEnd.slice(5, 7)) + 9;
  const yy = y + Math.floor((m - 1) / 12);
  const mm = ((m - 1) % 12) + 1;
  return `${yy}-${String(mm).padStart(2, '0')}-15`;
}

export interface PartnershipAllocationInput {
  taxYear: string;
  method: AllocationMethod;
  selectedOn?: string | null;
  why: string;
}

export async function setPartnershipAllocation(
  fyo: Fyo,
  input: PartnershipAllocationInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  taxYear: string;
  method: AllocationMethod;
  selectedOn: string | null;
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  const year = input.taxYear;
  const first = String(FORM_1065_YEARS[0].year);
  if (year < first)
    throw fieldError(
      `${FIELD}.taxYear`,
      `Pacioli's Form 1065 preview starts with ${first}, so a method can be recorded from ${first} on. ${NOTHING}`
    );
  const span = await fiscalYearRange(fyo, Number(year));
  const country = await companyCountryCode(fyo);
  for (const day of [span.fromDate, span.toDate]) {
    const type = await organizationTypeOn(fyo, day);
    if (country === 'us' && type === 'partnership') continue;
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `This company is ${
        country === 'us' ? typeWords(type) : 'not a US company'
      } on ${day}, not a US partnership for all of ${year}, so there's no Form 1065 allocation to choose. ${NOTHING}`,
      {
        reason: 'PARTNERSHIP_ALLOCATION_NOT_A_PARTNERSHIP',
        field: `${FIELD}.taxYear`,
        organizationType: type,
        countryCode: country,
        day,
      }
    );
  }
  const method = input.method;
  const selectedOn = (input.selectedOn ?? '').trim() || null;
  if (method === 'proration' && !selectedOn)
    throw fieldError(
      `${FIELD}.selectedOn`,
      `Proration needs the date of the partners' written selection (selectedOn). Without one, ${year} uses an interim closing of the books. ${NOTHING}`
    );
  if (method === 'interim-closing' && selectedOn)
    throw fieldError(
      `${FIELD}.selectedOn`,
      `An interim closing is the default and needs no selection date. Leave selectedOn out. ${NOTHING}`
    );
  if (selectedOn) {
    const due = dueDateWithExtensions(span.toDate);
    if (selectedOn > due)
      throw fieldError(
        `${FIELD}.selectedOn`,
        `A selection for ${year} must be made by the return's due date with extensions, ${due}. One dated ${selectedOn} is too late, so ${year} stays on an interim closing of the books. ${NOTHING}`
      );
    if (selectedOn < span.fromDate)
      throw fieldError(
        `${FIELD}.selectedOn`,
        `A selection for ${year} is made in that year or after it; ${selectedOn} is before it starts on ${span.fromDate}. ${NOTHING}`
      );
  }
  const why = (input.why ?? '').trim();
  if (!why)
    throw fieldError(
      `${FIELD}.why`,
      `Say where the written selection is kept, or why, so it can be checked later. ${NOTHING}`
    );

  const now = await allocationFor(fyo, year);
  if (now.method === method && now.selectedOn === selectedOn)
    return {
      taxYear: year,
      method,
      selectedOn,
      changed: false,
      actionId: null,
      words: `${year} already uses ${methodWords(
        method,
        selectedOn
      )}. Nothing changed.`,
    };

  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_partnership_allocation',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        taxYear: year,
        method,
        selectedOn,
        why,
        before: {
          method: now.method,
          selectedOn: now.selectedOn,
          recorded: now.recorded,
        },
      },
    });
    await fyo.doc
      .getNewDoc(PARTNERSHIP_ALLOCATION, {
        taxYear: year,
        method,
        selectedOn,
        why,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  return {
    taxYear: year,
    method,
    selectedOn,
    changed: true,
    actionId,
    words: `${year}'s Form 1065 now uses ${methodWords(
      method,
      selectedOn
    )}, as you recorded: '${why}'. It used ${methodWords(
      now.method,
      now.selectedOn
    )}. Recorded as ${actionId}.`,
  };
}
