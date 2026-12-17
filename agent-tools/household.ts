/**
 * Pacioli (#112 part 1, task 112): Vietnam's household businesses (hộ kinh
 * doanh, organization type `household`).
 *
 * - **The tax status, dated** (HouseholdTaxStatus): not subject; VAT and
 *   PIT as a % of revenue; PIT on taxable income (Circular 152 Art. 4–6
 *   decide the books by it). The owner sets it, an approver action (POST
 *   /api/approvals/settings `householdTaxStatus`), recorded as
 *   `set_household_tax_status`. Each change adds a row; none is
 *   overwritten, so the rows are the history. On a day, the status is the
 *   latest row in force (effectiveFrom on or before it): a change mid-year
 *   takes effect from its own date. No agent tool sets it.
 *   hh4 follow-up 11 (task hh6, the lead's decision): a row entered by
 *   mistake is corrected by the owner (`correction: true`) only on the
 *   calendar day it was recorded (the company's zone), only while it is the
 *   latest row, with the same effective date: its own approver action
 *   (`correct_household_tax_status`), a new row naming the one it corrects
 *   (`corrects`); the old row is kept. A corrected row no longer counts for
 *   the income method's lock; a real choice, kept past its day, still does.
 *   task hh7 (#136): outside a correction, a date that already has a row
 *   keeps its status (STATUS_DATE_TAKEN): a change is recorded from a
 *   later day, where the lock judges it.
 *   task vn12 (#189): a row that starts on 2027-01-01 may be corrected
 *   through 2027-04-30, not only on the day it was recorded, as Pacioli
 *   told households to make that change (HOUSEHOLD_METHOD_TAKE_BACK). The
 *   same action and audit record; every other date keeps the rule above.
 * - **The threshold** (regional/vnHousehold.ts): revenue for the calendar
 *   year to date (the revenue accounts' credits − debits, agent-tools/books/
 *   revenue.ts) against the dated threshold; `near` from 80 % of it
 *   (Pacioli's rule), `crossed` from the first day the cumulative revenue
 *   is over it, `overAllYear` when last year's was; the e-invoice duty in
 *   words, with (#140, task hh6) the date to register by once the year
 *   crosses, and from 1 July 2026 Decree 254's other triggers. Read-only:
 *   nothing is stored or posted.
 */
import type { Fyo } from 'fyo';
import { Money } from 'pesa';
import { withDbTransaction } from 'models/dbTransaction';
import { companyTimeZone, companyToday, dateIn } from 'models/companyTimeZone';
import {
  fiscalYearStartOn,
  nextFiscalYearStartOn,
  organizationTypeOn,
  storedOrganizationType,
} from 'models/organizationType';
import {
  HOUSEHOLD_EINVOICE_DUTY,
  HOUSEHOLD_EINVOICE_OTHER_TRIGGERS,
  HOUSEHOLD_EINVOICE_REGISTRATION,
  HOUSEHOLD_ND254_FROM,
  HOUSEHOLD_NEAR_RULE,
  HOUSEHOLD_NEAR_SHARE,
  HOUSEHOLD_THRESHOLDS,
  HOUSEHOLD_THRESHOLD_CHECKED,
  householdEinvoiceRegistration,
  householdQuarterWords,
} from 'regional/vnHousehold';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import {
  HOUSEHOLD_CORRECTION_WORDS,
  HOUSEHOLD_INCOME_METHOD_YEARS,
  HOUSEHOLD_INCOME_WORDS,
  HOUSEHOLD_METHOD_TAKE_BACK,
  HOUSEHOLD_STATUS_DATE_WORDS,
  householdMethodLimitWords,
  householdMethodRule,
  householdAmountWords,
} from 'regional/vnHouseholdTax';
import { accountCodes, revenueVouchers } from './books/revenue';
import { AgentToolError, fieldError } from './errors';
import { moneyToString } from './money';
import { recordApproverAction } from './selfApproval';
import { ledgerRows } from './tools/statements';

export const HOUSEHOLD_TAX_STATUS = 'HouseholdTaxStatus';

export const HOUSEHOLD_TAX_STATUSES = [
  'notSubject',
  'revenuePercent',
  'taxableIncome',
] as const;
export type HouseholdTaxStatusValue = typeof HOUSEHOLD_TAX_STATUSES[number];

/** Each status's words, and the books Circular 152 gives it. */
export const HOUSEHOLD_TAX_STATUS_WORDS: Record<
  HouseholdTaxStatusValue,
  { en: string; vi: string; pl: string; books: string[] }
> = {
  notSubject: {
    en: 'Not subject to VAT or PIT',
    vi: 'Không phải nộp thuế GTGT, thuế TNCN',
    pl: 'Niepodlegające VAT ani PIT',
    books: ['VN-S1a-HKD'],
  },
  revenuePercent: {
    en: 'VAT and PIT as a % of revenue',
    vi: 'Nộp thuế GTGT, thuế TNCN theo tỷ lệ % trên doanh thu',
    pl: 'VAT i PIT jako % przychodu',
    books: ['VN-S2a-HKD'],
  },
  taxableIncome: {
    en: 'VAT as a % of revenue, PIT on taxable income',
    vi: 'Thuế GTGT theo tỷ lệ % trên doanh thu, thuế TNCN trên thu nhập tính thuế',
    pl: 'VAT jako % przychodu, PIT od dochodu do opodatkowania',
    // r131 (#112): Art. 6's four books, S2b-HKD first (the page's).
    books: ['VN-S2b-HKD', 'VN-S2c-HKD', 'VN-S2d-HKD', 'VN-S2e-HKD'],
  },
};

/**
 * r131 (#112): Circular 152 Art. 7's book, kept on top of the status's
 * books by a household with other taxes (excise, export and import,
 * resource, environmental protection, land use), whatever its status.
 */
export const HOUSEHOLD_OTHER_TAXES_BOOKS = ['VN-S3a-HKD'];

/** Refused unless the company is a household business. */
export async function requireHousehold(fyo: Fyo, nothing = ''): Promise<void> {
  const type = await storedOrganizationType(fyo);
  if (type === 'household') return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `This company is not a household business (organizationType: ${
      type ?? 'none'
    }); this is for a Vietnamese household business (household, Circular 152/2025) only.${
      nothing ? ` ${nothing}` : ''
    }`,
    { reason: 'NOT_HOUSEHOLD', organizationType: type }
  );
}

/**
 * Refused unless the company is a household business on `asOf` (the dated
 * type, #116 116-1): a tax status is the household's own, from a day it was
 * one (core r101, as MicroTaxGroup's requireMicroOn).
 */
export async function requireHouseholdOn(
  fyo: Fyo,
  asOf: string,
  nothing = ''
): Promise<void> {
  const type = await organizationTypeOn(fyo, asOf);
  if (type === 'household') return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `This company is not a household business on ${asOf} (organizationType: ${
      type ?? 'none'
    }); the tax status is for a Vietnamese household business (household, Circular 152/2025) only, from a day it is one.${
      nothing ? ` ${nothing}` : ''
    }`,
    { reason: 'NOT_HOUSEHOLD', organizationType: type, asOf }
  );
}

/* ------------------------------------------------------------------ */
/* The tax status                                                      */
/* ------------------------------------------------------------------ */

export interface HouseholdTaxStatusRow {
  status: HouseholdTaxStatusValue;
  effectiveFrom: string;
  approverId: string;
  reason: string;
  actionId: string | null;
  /** The order it was recorded in (1, 2, …). */
  seq: number;
  /** task hh6: when it was recorded (ISO), and the row it corrects. */
  recordedAt: string | null;
  corrects: number | null;
}

const dateString = (v: unknown) =>
  v instanceof Date
    ? v.toISOString().slice(0, 10)
    : String(v ?? '').slice(0, 10);

/** Every row, by effectiveFrom, then the order recorded. */
export async function householdTaxStatusHistory(
  fyo: Fyo
): Promise<HouseholdTaxStatusRow[]> {
  const rows = (await fyo.db.getAllRaw(HOUSEHOLD_TAX_STATUS, {
    fields: [
      'name',
      'status',
      'effectiveFrom',
      'approverId',
      'reason',
      'actionId',
      'created',
      'corrects',
    ],
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      status: r.status as HouseholdTaxStatusValue,
      effectiveFrom: dateString(r.effectiveFrom),
      approverId: String(r.approverId ?? ''),
      reason: String(r.reason ?? ''),
      actionId: (r.actionId as string) || null,
      seq: Number(r.name),
      recordedAt: r.created
        ? new Date(r.created as string).toISOString()
        : null,
      corrects: r.corrects ? Number(r.corrects) : null,
    }))
    .sort(
      (a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.seq - b.seq
    );
}

/** The status in force on a day (the latest row from on or before it). */
export async function householdTaxStatusOn(fyo: Fyo, asOf: string) {
  const history = await householdTaxStatusHistory(fyo);
  const inForce = history.filter((h) => h.effectiveFrom <= asOf).pop() ?? null;
  return { asOf, inForce, history };
}

/**
 * Task 112b: fromDate..toDate cut where the status in force changes, in
 * date order: each span's first and last day and its status (null before
 * any). A row that keeps the status in force (the same status again) does
 * not cut it; one span when nothing changes inside the period.
 */
export function householdStatusSpans(
  history: Pick<HouseholdTaxStatusRow, 'status' | 'effectiveFrom'>[],
  fromDate: string,
  toDate: string
): { from: string; to: string; status: HouseholdTaxStatusValue | null }[] {
  const sorted = [...history].sort((a, b) =>
    a.effectiveFrom.localeCompare(b.effectiveFrom)
  );
  // Rows are in force in order, so the last of a day wins (as
  // householdTaxStatusOn reads them).
  const on = (d: string) =>
    sorted.filter((h) => h.effectiveFrom <= d).pop()?.status ?? null;
  const days = [
    ...new Set(
      sorted
        .map((h) => h.effectiveFrom)
        .filter((d) => d > fromDate && d <= toDate)
    ),
  ];
  const spans: {
    from: string;
    to: string;
    status: HouseholdTaxStatusValue | null;
  }[] = [{ from: fromDate, to: toDate, status: on(fromDate) }];
  for (const d of days) {
    const status = on(d);
    const last = spans[spans.length - 1];
    if (status === last.status) continue;
    last.to = dayBefore(d);
    spans.push({ from: d, to: toDate, status });
  }
  return spans;
}

/**
 * core2 r131b (Product/UX S2-1, S3): the HKD books a household keeps in the
 * fiscal year that contains `day`, by the tax statuses in force in it, and
 * the days a status's book is kept on: that status's last span in the year
 * (a book read over the whole year would mix days under other statuses: a
 * status from 12-01 has its PIT base, S2c-HKD's line 3, from 12-01 only).
 * S3a-HKD (Art. 7, other taxes) is kept on top of any status, all year
 * (`days` null). A status book no status in the year keeps: not kept,
 * `days` null.
 */
export async function householdBooksInYear(
  fyo: Fyo,
  day: string
): Promise<
  Map<string, { kept: boolean; days: { from: string; to: string } | null }>
> {
  const from = await fiscalYearStartOn(fyo, day);
  const to = dayBefore(await nextFiscalYearStartOn(fyo, from));
  const spans = householdStatusSpans(
    await householdTaxStatusHistory(fyo),
    from,
    to
  );
  const out = new Map<
    string,
    { kept: boolean; days: { from: string; to: string } | null }
  >();
  for (const status of HOUSEHOLD_TAX_STATUSES) {
    for (const book of HOUSEHOLD_TAX_STATUS_WORDS[status].books) {
      const last = spans.filter((sp) => sp.status === status).pop();
      out.set(book, {
        kept: !!last,
        days: last ? { from: last.from, to: last.to } : null,
      });
    }
  }
  for (const book of HOUSEHOLD_OTHER_TAXES_BOOKS)
    out.set(book, { kept: true, days: null });
  return out;
}

function dayBefore(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}

export async function setHouseholdTaxStatus(
  fyo: Fyo,
  input: {
    status: string;
    effectiveFrom: string;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
    /** task hh6: corrects the latest row, entered by mistake today. */
    correction?: boolean;
    /** The company's day (default: today in its zone). */
    today?: string;
  }
): Promise<{
  status: HouseholdTaxStatusValue;
  effectiveFrom: string;
  changed: boolean;
  actionId: string | null;
  corrects?: number;
}> {
  await requireHouseholdOn(fyo, input.effectiveFrom, 'Nothing was changed.');
  if (!(HOUSEHOLD_TAX_STATUSES as readonly string[]).includes(input.status))
    throw fieldError(
      'householdTaxStatus.status',
      `"${input.status}" is not a tax status (${HOUSEHOLD_TAX_STATUSES.join(
        ', '
      )}). Nothing was changed.`
    );
  const status = input.status as HouseholdTaxStatusValue;
  if (input.correction)
    return correctHouseholdTaxStatus(fyo, { ...input, status });
  const { inForce } = await householdTaxStatusOn(fyo, input.effectiveFrom);
  // The same status already in force from that very day: nothing to add.
  if (
    inForce?.status === status &&
    inForce.effectiveFrom === input.effectiveFrom
  )
    return {
      status,
      effectiveFrom: input.effectiveFrom,
      changed: false,
      actionId: null,
    };
  if (status === 'revenuePercent')
    try {
      await requireRevenueMethodAllowed(fyo, input.effectiveFrom);
    } catch (e) {
      // Task vn12 (the verifier, v12 S4): the lock's row may itself still be
      // corrected; say so. Settings says it in the page's language, so
      // `words` stay the lock's own.
      const way = await householdTaxStatusCorrectable(
        fyo,
        undefined,
        input.today
      );
      if (
        e instanceof AgentToolError &&
        (e.details as { reason?: string }).reason === 'INCOME_METHOD_LOCKED' &&
        way?.effectiveFrom === input.effectiveFrom &&
        way.to.includes(status)
      )
        throw new AgentToolError(
          'BUSINESS_RULE_VIOLATION',
          `${e.message} The entry from ${way.effectiveFrom} can still be ${
            way.until
              ? `taken back by the owner until ${way.until} (correction: true), as long as no 2027 return has been filed with it.`
              : 'corrected by the owner today, if it was a mistake (correction: true).'
          }`,
          { ...e.details, correctable: true }
        );
      throw e;
    }
  // task hh7 (#136, the lead's fix (a)): a recorded status stands. Another
  // status from the very day a row already starts on would replace it (the
  // newest row on a day is in force), which is a correction by definition,
  // with its own rules; on this path it is refused. After the lock, so a
  // change to PIT on revenue keeps the lock's own refusal.
  if (inForce && inForce.effectiveFrom === input.effectiveFrom)
    await refuseStatusDateTaken(fyo, inForce, status, input.today);
  // Its own transaction (a savepoint inside the settings route's), so a
  // direct caller never keeps the action without its row (core-dev v1 S4-1).
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_household_tax_status',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        status,
        effectiveFrom: input.effectiveFrom,
        before: inForce
          ? { status: inForce.status, effectiveFrom: inForce.effectiveFrom }
          : null,
      },
    });
    await fyo.doc
      .getNewDoc(HOUSEHOLD_TAX_STATUS, {
        status,
        effectiveFrom: input.effectiveFrom,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  return {
    status,
    effectiveFrom: input.effectiveFrom,
    changed: true,
    actionId,
  };
}

/** dd/mm/yyyy, as the words write a day. */
const ddmmyyyy = (d: string) =>
  `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/**
 * task hh7: STATUS_DATE_TAKEN, naming the way out: the correction when the
 * row may still be corrected today, otherwise a later day.
 */
async function refuseStatusDateTaken(
  fyo: Fyo,
  existing: HouseholdTaxStatusRow,
  status: HouseholdTaxStatusValue,
  today?: string
): Promise<never> {
  const way = await householdTaxStatusCorrectable(fyo, undefined, today);
  const correctable = way?.seq === existing.seq && way.to.includes(status);
  const until = correctable ? way.until : null;
  const day = ddmmyyyy(existing.effectiveFrom);
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `A tax status from ${existing.effectiveFrom} is already recorded (${
      existing.status
    }); a second one for the same day isn't added. ${
      until
        ? `Until ${until} the owner can take it back (correction: true), as long as no 2027 return has been filed with it.`
        : correctable
        ? 'If that entry was a mistake, correct it today (correction: true); otherwise record the new status from a later day.'
        : 'Record the new status from a later day; the usual rules then apply.'
    } Nothing was changed.`,
    {
      reason: 'STATUS_DATE_TAKEN',
      field: 'householdTaxStatus.effectiveFrom',
      existing: {
        seq: existing.seq,
        status: existing.status,
        effectiveFrom: existing.effectiveFrom,
      },
      correctable,
      words: fillReturnWords(
        HOUSEHOLD_STATUS_DATE_WORDS[
          until ? 'takenTakeBack' : correctable ? 'takenToday' : 'taken'
        ],
        {
          day,
          status: HOUSEHOLD_TAX_STATUS_WORDS[existing.status],
          ...(until ? { until: ddmmyyyy(until) } : {}),
        }
      ),
    }
  );
}

/**
 * task hh6 (hh4 follow-up 11, the lead's Q-1 answer A): what a correction
 * may replace now: the latest row, if it was recorded today in the
 * company's zone; null when there is nothing to correct today. Task vn12
 * (#189): or a row from 2027-01-01, through `until`. `to`: the statuses the
 * correction would take now, by its own check (follow-up 4: an income method
 * that already ran before isn't offered back, its 2 years hold); null when
 * none would do.
 */
export async function householdTaxStatusCorrectable(
  fyo: Fyo,
  history?: HouseholdTaxStatusRow[],
  today?: string
): Promise<
  | (HouseholdTaxStatusRow & {
      until: string | null;
      to: HouseholdTaxStatusValue[];
    })
  | null
> {
  const rows = history ?? (await householdTaxStatusHistory(fyo));
  const latest = latestRow(rows);
  if (!latest) return null;
  const day = today ?? (await companyToday(fyo));
  let until: string | null = null;
  if (takeBackOpen(latest.effectiveFrom, day))
    until = HOUSEHOLD_METHOD_TAKE_BACK.through;
  else {
    if (!latest.recordedAt) return null;
    const { timeZone } = await companyTimeZone(fyo);
    if (dateIn(new Date(latest.recordedAt), timeZone) !== day) return null;
  }
  const to: HouseholdTaxStatusValue[] = [];
  for (const status of HOUSEHOLD_TAX_STATUSES)
    if (
      status !== latest.status &&
      (await correctionAllowed(fyo, latest, status))
    )
      to.push(status);
  return to.length ? { ...latest, until, to } : null;
}

/** Whether `status` may replace the row: the correction's own method check. */
async function correctionAllowed(
  fyo: Fyo,
  row: HouseholdTaxStatusRow,
  status: HouseholdTaxStatusValue
): Promise<boolean> {
  if (status !== 'revenuePercent') return true;
  try {
    await requireRevenueMethodAllowed(fyo, row.effectiveFrom, row.seq);
    return true;
  } catch (e) {
    if (e instanceof AgentToolError) return false;
    throw e;
  }
}

/** Task vn12 (#189): the one start date, and the days it can be taken back. */
const takeBackOpen = (effectiveFrom: string, today: string) =>
  effectiveFrom === HOUSEHOLD_METHOD_TAKE_BACK.effectiveFrom &&
  today <= HOUSEHOLD_METHOD_TAKE_BACK.through;

/** The latest row: by effective date, then the order recorded. */
function latestRow(history: HouseholdTaxStatusRow[]) {
  return [...history]
    .sort(
      (a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.seq - b.seq
    )
    .pop();
}

async function correctHouseholdTaxStatus(
  fyo: Fyo,
  input: {
    status: HouseholdTaxStatusValue;
    effectiveFrom: string;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
    today?: string;
  }
) {
  const { status, effectiveFrom } = input;
  const history = await householdTaxStatusHistory(fyo);
  const latest = latestRow(history);
  const refuse = (
    reason: string,
    message: string,
    words: keyof typeof HOUSEHOLD_CORRECTION_WORDS,
    vars: Record<string, string> = {}
  ) =>
    new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
      reason,
      field: 'householdTaxStatus.correction',
      ...(latest
        ? {
            latest: {
              seq: latest.seq,
              status: latest.status,
              effectiveFrom: latest.effectiveFrom,
            },
          }
        : {}),
      words: fillReturnWords(HOUSEHOLD_CORRECTION_WORDS[words], vars),
    });
  if (!latest || latest.effectiveFrom !== effectiveFrom)
    throw refuse(
      'CORRECTION_NOT_LATEST',
      latest
        ? `A correction replaces the latest tax status row, from ${latest.effectiveFrom}, on its own day; ${effectiveFrom} isn't its day. Nothing was changed.`
        : 'There is no tax status row to correct. Nothing was changed.',
      latest ? 'notLatest' : 'nothing',
      latest ? { day: ddmmyyyy(latest.effectiveFrom) } : {}
    );
  if (latest.status === status)
    throw refuse(
      'CORRECTION_SAME_STATUS',
      `The row from ${effectiveFrom} already says ${status}; a correction changes the status. Nothing was changed.`,
      'sameStatus',
      { day: ddmmyyyy(effectiveFrom) }
    );
  const { timeZone } = await companyTimeZone(fyo);
  const recordedOn = latest.recordedAt
    ? dateIn(new Date(latest.recordedAt), timeZone)
    : null;
  const today = input.today ?? (await companyToday(fyo));
  const takeBack = HOUSEHOLD_METHOD_TAKE_BACK;
  if (takeBackOpen(effectiveFrom, today)) {
    // Task vn12 (#189): no day-of-entry rule for this date.
  } else if (recordedOn !== today && effectiveFrom === takeBack.effectiveFrom)
    throw refuse(
      'CORRECTION_TOO_LATE',
      `The row from ${effectiveFrom} could be taken back until ${takeBack.through}; today is ${today}. Record a change of method instead, under the usual rules. Nothing was changed.`,
      'takeBackEnded',
      { day: ddmmyyyy(effectiveFrom), until: ddmmyyyy(takeBack.through) }
    );
  else if (!recordedOn || recordedOn !== today)
    throw refuse(
      'CORRECTION_TOO_LATE',
      `The row from ${effectiveFrom} was recorded on ${
        recordedOn ?? 'an unknown day'
      }; a correction is only possible on the day it was entered. Record a change of method instead, under the usual rules. Nothing was changed.`,
      'tooLate',
      {
        day: ddmmyyyy(effectiveFrom),
        recorded: recordedOn ? ddmmyyyy(recordedOn) : '?',
      }
    );
  // The lock without the row corrected: an earlier real run still locks.
  if (status === 'revenuePercent')
    await requireRevenueMethodAllowed(fyo, effectiveFrom, latest.seq);
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'correct_household_tax_status',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        status,
        effectiveFrom,
        corrects: {
          seq: latest.seq,
          status: latest.status,
          effectiveFrom: latest.effectiveFrom,
        },
      },
    });
    await fyo.doc
      .getNewDoc(HOUSEHOLD_TAX_STATUS, {
        status,
        effectiveFrom,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
        corrects: latest.seq,
      })
      .sync();
    return id;
  });
  return {
    status,
    effectiveFrom,
    changed: true,
    actionId,
    corrects: latest.seq,
  };
}

/**
 * #136 (task hh4): Decree 68/2026 Art. 4(5)(d). PIT on revenue from
 * `effectiveFrom` is refused
 * - while the income method's latest run on or before that day is inside
 *   its 2 years in a row, even with "not subject" after it (sentence 1;
 *   the lead's L-3: it locks leaving the income method only):
 *   INCOME_METHOD_LOCKED, free from 1 January of the third year counted
 *   from the run's first year;
 * - in a year after one whose revenue was over the year's limit (sentence
 *   2, "phải chuyển"; the lead's L-4): REVENUE_METHOD_ENDED. 3 billion for
 *   2026; from 2027 only over 10 billion (#189: between the two the law may
 *   leave the choice, so Pacioli refuses nothing there).
 * Not subject and the income method are never refused here.
 */
export async function requireRevenueMethodAllowed(
  fyo: Fyo,
  effectiveFrom: string,
  /** task hh6: the row a correction replaces, left out of the lock. */
  without?: number
): Promise<void> {
  // task hh6: a corrected row never locks; while a correction is being
  // made, the row it replaces is left out here (`without`).
  // task hh7: rows a correction replaced are left out outright. A pair stored before
  // hh7 (one day, the income method and another status, neither correcting
  // the other: the normal path took it) still holds a real choice, so for
  // the lock an income-method row is in force on its own day: put last
  // among its day's rows (the sort is stable). What's shown is unchanged.
  const all = await householdTaxStatusHistory(fyo);
  const corrected = new Set(all.map((h) => h.corrects).filter((n) => n));
  const history = all
    .filter((h) => h.seq !== without && !corrected.has(h.seq))
    .sort(
      (a, b) =>
        a.effectiveFrom.localeCompare(b.effectiveFrom) ||
        Number(a.status === 'taxableIncome') -
          Number(b.status === 'taxableIncome') ||
        a.seq - b.seq
    );
  if (history.length) {
    const spans = householdStatusSpans(
      history,
      history[0].effectiveFrom < effectiveFrom
        ? history[0].effectiveFrom
        : effectiveFrom,
      effectiveFrom
    );
    // Verifier v3 S3-1: the latest run of the income method on or before
    // the day, whatever came after it. A "not subject" row inside the two
    // years doesn't end them (Art. 4(5)(d) counts from the first year the
    // method is applied), so it can't be used to step around the lock.
    const last = spans.filter((x) => x.status === 'taxableIncome').pop();
    if (last) {
      const startYear = Number(last.from.slice(0, 4));
      const free = startYear + HOUSEHOLD_INCOME_METHOD_YEARS;
      if (effectiveFrom < `${free}-01-01`)
        throw new AgentToolError(
          'BUSINESS_RULE_VIOLATION',
          `PIT on taxable income started on ${last.from} and stays for ${HOUSEHOLD_INCOME_METHOD_YEARS} years in a row (Decree 68/2026 Art. 4(5)(d)): it can change to PIT on revenue from ${free}-01-01 at the earliest, not from ${effectiveFrom}. Nothing was changed.`,
          {
            reason: 'INCOME_METHOD_LOCKED',
            field: 'householdTaxStatus.effectiveFrom',
            since: last.from,
            freeFrom: `${free}-01-01`,
            basis: 'Decree 68/2026 Art. 4(5)(d)',
            words: fillReturnWords(HOUSEHOLD_INCOME_WORDS.incomeMethodLocked, {
              year: String(startYear),
              free: String(free),
            }),
          }
        );
    }
  }
  const year = Number(effectiveFrom.slice(0, 4));
  let prev = fyo.pesa(0);
  for (const v of await revenueVouchers(
    fyo,
    `${year - 1}-01-01`,
    `${year - 1}-12-31`
  ))
    prev = prev.add(v.net);
  const { limit, basis } = householdMethodLimitWords(year);
  if (householdMethodRule(year, prev.float) === 'income')
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${year - 1}'s revenue was ${moneyToString(prev)} đồng, over ${
        limit.en
      }, so from ${year} PIT must be on taxable income (${
        basis.en
      }); PIT on revenue can't be set from ${effectiveFrom}. Nothing was changed.`,
      {
        reason: 'REVENUE_METHOD_ENDED',
        field: 'householdTaxStatus.status',
        year: year - 1,
        revenue: moneyToString(prev),
        basis: basis.en,
        words: fillReturnWords(HOUSEHOLD_INCOME_WORDS.revenueMethodEnded, {
          prev: String(year - 1),
          year: String(year),
          revenue: householdAmountWords(moneyToString(prev)),
          limit,
          basis,
        }),
      }
    );
}

/** The settings' answer for a household (nothing for any other company). */
export async function householdTaxStatusSettings(fyo: Fyo, asOf: string) {
  // Another company's settings stay as they were, without the key.
  if ((await storedOrganizationType(fyo)) !== 'household') return {};
  const { inForce, history } = await householdTaxStatusOn(fyo, asOf);
  return {
    householdTaxStatus: {
      asOf,
      status: inForce?.status ?? null,
      effectiveFrom: inForce?.effectiveFrom ?? null,
      statuses: HOUSEHOLD_TAX_STATUSES.map((value) => ({
        value,
        ...HOUSEHOLD_TAX_STATUS_WORDS[value],
      })),
      history,
      // task hh6: the row the owner may correct today, if any.
      correctable: await (async () => {
        const c = await householdTaxStatusCorrectable(fyo, history);
        return c
          ? {
              seq: c.seq,
              status: c.status,
              effectiveFrom: c.effectiveFrom,
              until: c.until,
              to: c.to,
            }
          : null;
      })(),
    },
  };
}

/* ------------------------------------------------------------------ */
/* The threshold                                                       */
/* ------------------------------------------------------------------ */

export type ThresholdStatus = 'under' | 'near' | 'crossed' | 'overAllYear';

export async function householdThreshold(fyo: Fyo, asOf: string) {
  await requireHousehold(fyo);
  const checked = HOUSEHOLD_THRESHOLD_CHECKED;
  if (asOf < checked.from || asOf > checked.through)
    throw fieldError(
      'asOf',
      `${asOf.slice(
        0,
        4
      )} is not in the household threshold table, which is checked from ${
        checked.from
      } through ${checked.through}; Pacioli refuses a year the table lacks.`,
      'VALIDATION_ERROR',
      { reason: 'YEAR_NOT_IN_TABLE', checked }
    );
  const row = HOUSEHOLD_THRESHOLDS.filter(
    (r) => r.inForce && r.from <= asOf
  ).pop()!;
  const money = (v: Money) => moneyToString(v);
  const year = Number(asOf.slice(0, 4));
  const yearStart = `${year}-01-01`;
  const threshold = fyo.pesa(row.amount);
  const nearAt = fyo.pesa(row.amount * HOUSEHOLD_NEAR_SHARE);

  const vouchers = await revenueVouchers(fyo, `${year - 1}-01-01`, asOf);
  let prior = fyo.pesa(0);
  let ytd = fyo.pesa(0);
  let crossedOn: string | null = null;
  const byMonth = new Map<string, Money>();
  for (const v of vouchers) {
    if (v.date < yearStart) {
      prior = prior.add(v.net);
      continue;
    }
    ytd = ytd.add(v.net);
    // The first day the cumulative revenue is over it (a later return
    // bringing it back under does not undo the crossing).
    if (!crossedOn && ytd.gt(threshold)) crossedOn = v.date;
    const m = v.date.slice(0, 7);
    byMonth.set(m, (byMonth.get(m) ?? fyo.pesa(0)).add(v.net));
  }
  const priorOver = prior.gt(threshold);
  const status: ThresholdStatus = priorOver
    ? 'overAllYear'
    : crossedOn
    ? 'crossed'
    : ytd.gte(nearAt)
    ? 'near'
    : 'under';
  let cumulative = fyo.pesa(0);
  const months = [...byMonth.keys()].sort().map((month) => {
    cumulative = cumulative.add(byMonth.get(month)!);
    return {
      month,
      revenue: money(byMonth.get(month)!),
      cumulative: money(cumulative),
    };
  });
  const remaining = threshold.sub(ytd);
  // #140 (task hh6): crossing this year (last year at 1 billion or less)
  // gives the date to register for e-invoices by; over all year doesn't
  // (the duty runs from 1 January).
  const reg =
    status === 'crossed' && crossedOn
      ? householdEinvoiceRegistration(crossedOn)
      : null;
  const ddmmyyyy = (d: string) =>
    `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const quarter = reg
    ? householdQuarterWords(
        Number(reg.period.key.slice(0, 4)),
        Number(reg.period.key.slice(6))
      )
    : null;
  // The page writes the date its own way (period.words, by); the filled
  // words are for agents.
  const registration =
    reg && quarter
      ? {
          ...reg,
          period: { ...reg.period, words: quarter },
          words: fillReturnWords(HOUSEHOLD_EINVOICE_REGISTRATION, {
            by: ddmmyyyy(reg.by),
            quarter,
          }),
        }
      : null;
  return {
    asOf,
    year,
    currency: 'VND',
    revenueToDate: money(ytd),
    threshold: {
      amount: money(threshold),
      from: row.from,
      basis: row.basis,
      basisWords: row.basisWords,
      url: row.url,
      note: row.note,
    },
    table: HOUSEHOLD_THRESHOLDS.map((r) => ({
      amount: money(fyo.pesa(r.amount)),
      from: r.from,
      inForce: r.inForce,
      basis: r.basis,
      basisWords: r.basisWords,
      url: r.url,
      note: r.note,
    })),
    checked,
    remaining: money(remaining.isNegative() ? fyo.pesa(0) : remaining),
    percentOfThreshold: Number(((ytd.float / row.amount) * 100).toFixed(1)),
    nearAt: money(nearAt),
    status,
    crossedOn,
    priorYear: { year: year - 1, revenue: money(prior), over: priorOver },
    months,
    rule: HOUSEHOLD_NEAR_RULE,
    duty: {
      applies: status === 'crossed' || status === 'overAllYear',
      words: HOUSEHOLD_EINVOICE_DUTY,
      registration,
      // Decree 254 Art. 6(1)(c)–(d), in force from 1 July 2026, whatever
      // the revenue: in words, null before.
      otherTriggers:
        asOf >= HOUSEHOLD_ND254_FROM ? HOUSEHOLD_EINVOICE_OTHER_TRIGGERS : null,
    },
    preview: true,
    note: "Revenue is the revenue accounts' (511) credits − debits for the calendar year, a return reducing it. Read-only preview: Pacioli files nothing. The tax (VAT and PIT as a % of revenue, a preview) is get_household_tax's (#134).",
  };
}

/* ------------------------------------------------------------------ */
/* The owner's page: money in and out                                  */
/* ------------------------------------------------------------------ */

/**
 * Money in and out (tiền vào, tiền ra) of fromDate..toDate: the cash and
 * bank accounts' (111, 112) movements, netted per document, so money moved
 * between them (the till's cash banked) is neither: a document that brings
 * money in is in, one that takes it out is out.
 */
export async function householdCashInOut(
  fyo: Fyo,
  fromDate: string,
  toDate: string
) {
  const code = await accountCodes(fyo);
  const net = new Map<string, Money>();
  for (const e of await ledgerRows(fyo, {}, undefined, toDate)) {
    const d = e.date!.toISOString().slice(0, 10);
    if (d < fromDate) continue;
    const c = code(e.account);
    if (!c || !(c.startsWith('111') || c.startsWith('112'))) continue;
    const k = `${d}\u0000${e.referenceType}\u0000${e.referenceName}`;
    net.set(
      k,
      (net.get(k) ?? fyo.pesa(0)).add(e.debit ?? 0).sub(e.credit ?? 0)
    );
  }
  let moneyIn = fyo.pesa(0);
  let moneyOut = fyo.pesa(0);
  for (const v of net.values())
    if (v.isNegative()) moneyOut = moneyOut.sub(v);
    else moneyIn = moneyIn.add(v);
  return {
    fromDate,
    toDate,
    in: moneyToString(moneyIn),
    out: moneyToString(moneyOut),
    net: moneyToString(moneyIn.sub(moneyOut)),
    note: 'Cash and bank (111, 112), per document; money moved between them is left out.',
  };
}
