/**
 * Pacioli (#111 P5, core2 r185): a Vietnamese company's profit remittance
 * to a foreign investor, held until the year allows it. plan-111 P5 (agreed
 * 12-11), Product/UX PU3 (PRODUCTUX-words-111.md) and words-core2-r185.
 *
 * A journal entry is a remittance when `profitRemittanceYear` is set (the
 * fiscal year ending in that calendar year). Its date is the remittance's.
 * It is refused at submit (JournalEntry.beforeSubmit, before the posting
 * gate, so the approval isn't spent) and already at request_approval, one
 * sentence per failed condition, in this order:
 * - closed: the year's closing entries are posted (models/closing);
 * - filed: the year's CIT finalization and audited financial statements
 *   are recorded as filed (AnnualFiling, by the approver), on or before
 *   the remittance's date;
 * - losses: retained earnings (421x) stay at 0 or above after it;
 * - notice: the tax office was notified at least 7 working days (Monday to
 *   Friday; public holidays not left out) before the remittance.
 * A second remittance for the same year is a warning on the approval card
 * (remittanceNote), not a refusal. A read-only preview of the rules; the
 * accountant's list holds H4 (Circular 186 still in force, the notice's
 * form). Not the approval core: a business rule on the document.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { closingEntryNames } from 'models/closing/yearEnd';
import { companyToday } from 'models/companyTimeZone';
import { fiscalYearOf, previousFiscalYear } from 'models/fiscalYear';
import { ModelNameEnum } from 'models/types';
import { calendarDateString } from 'models/posting/postingContent';
import { byRowNumber } from 'utils/rowNumber';

export const ANNUAL_FILING = 'AnnualFiling';
export const NOTICE_WORKING_DAYS = 7;
export type FilingKind = 'citFinalization' | 'auditedStatements';
/** verifier-2 r185 S4-3: "the statements are", "the finalization is". */
export const filingIs = (k: FilingKind) =>
  k === 'auditedStatements' ? 'are' : 'is';
export const FILING_WORDS: Record<FilingKind, string> = {
  citFinalization: 'CIT finalization',
  auditedStatements: 'audited financial statements',
};
const CALENDAR =
  " This count takes Monday to Friday as working days and doesn't skip public holidays, so allow for them.";

export class RemittanceError extends ValidationError {
  code: string;
  constructor(
    code: string,
    message: string,
    more: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'RemittanceError';
    this.code = code;
    this.more = { code, ...more };
  }
}

const day = (v: unknown) => (v ? calendarDateString(v) ?? '' : '');

/** "120,000.00": the app's figures in sentences. */
export function amountWords(v: number): string {
  const [i, f] = Math.abs(v).toFixed(2).split('.');
  return `${v < 0 ? '-' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${f}`;
}

/** Working days after `from`, up to and including `to` (Monday to Friday). */
export function workingDaysBetween(from: string, to: string): number {
  let n = 0;
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  for (
    d.setUTCDate(d.getUTCDate() + 1);
    d <= end;
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}

/** The earliest day that is `count` working days after `from`. */
export function addWorkingDays(from: string, count: number): string {
  const d = new Date(`${from}T00:00:00Z`);
  let n = 0;
  while (n < count) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return d.toISOString().slice(0, 10);
}

/** The latest record of each filing for `year` (a later one corrects). */
export async function filingsOf(
  fyo: Fyo,
  year: string
): Promise<Partial<Record<FilingKind, { filedOn: string; name: string }>>> {
  if (!fyo.schemaMap[ANNUAL_FILING]) return {};
  const rows = (await fyo.db.getAllRaw(ANNUAL_FILING, {
    fields: ['name', 'filing', 'filedOn'],
    filters: { year },
  })) as Record<string, unknown>[];
  const out: Partial<Record<FilingKind, { filedOn: string; name: string }>> =
    {};
  for (const r of rows.sort(byRowNumber))
    out[r.filing as FilingKind] = {
      filedOn: day(r.filedOn),
      name: String(r.name),
    };
  return out;
}

/** The fiscal year ending in calendar year `year`. */
export async function fiscalYearEndingIn(fyo: Fyo, year: string) {
  const fy = await fiscalYearOf(fyo, `${year}-01-01`);
  return fy.end.startsWith(`${year}-`) ? fy : null;
}

async function accountNumbers(fyo: Fyo): Promise<Map<string, string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber'],
  })) as Record<string, unknown>[];
  return new Map(
    rows.map((r) => [String(r.name), String(r.accountNumber ?? '')])
  );
}

export interface RemittanceRefusal {
  reason:
    | 'REMITTANCE_YEAR_INVALID'
    | 'REMITTANCE_NOT_FROM_RETAINED'
    | 'REMITTANCE_YEAR_NOT_CLOSED'
    | 'REMITTANCE_NOT_FILED'
    | 'REMITTANCE_LEAVES_LOSSES'
    | 'REMITTANCE_NO_NOTICE'
    | 'REMITTANCE_NOTICE_TOO_LATE';
  sentence: string;
  /** For a paid one's warning: what wasn't met, and the way out. */
  condition?: string;
  /** The condition as the paid-early warning says it ("…, after it"). */
  paidCondition?: string;
  /** The earliest payment day this condition allows, when it can tell. */
  payOn?: string;
  wayOut?: string;
  details?: Record<string, unknown>;
}

function refusal(
  reason: RemittanceRefusal['reason'],
  yet: boolean,
  condition: string,
  wayOut: string,
  details?: Record<string, unknown>
): RemittanceRefusal {
  return {
    reason,
    sentence: `This remittance can't be posted${
      yet ? ' yet' : ''
    }: ${condition}. ${wayOut}`,
    condition,
    wayOut,
    ...(details ? { details } : {}),
  };
}

const isRemittance = (doc: Doc) =>
  doc.schemaName === ModelNameEnum.JournalEntry &&
  doc.fyo.singles.SystemSettings?.countryCode === 'vn' &&
  !!String(doc.get('profitRemittanceYear') ?? '').trim();

/** Every condition the remittance fails, in Product/UX's order. */
export async function remittanceRefusals(
  doc: Doc
): Promise<RemittanceRefusal[]> {
  if (!isRemittance(doc)) return [];
  const fyo = doc.fyo;
  const year = String(doc.get('profitRemittanceYear')).trim();
  const date = day(doc.get('date'));
  const fy = /^\d{4}$/.test(year) ? await fiscalYearEndingIn(fyo, year) : null;
  if (!fy)
    return [
      {
        reason: 'REMITTANCE_YEAR_INVALID',
        sentence: /^\d{4}$/.test(year)
          ? `No fiscal year of this company ends in ${year}. Give the year a closed fiscal year ends in, such as ${
              Number(date.slice(0, 4)) - 1
            }.`
          : `"${year}" isn't a year: give it as YYYY, e.g. 2026.`,
        details: { field: 'profitRemittanceYear' },
      },
    ];
  // A year not ended by the remittance's date: its profit isn't known yet.
  if (fy.end >= date) {
    const last = await previousFiscalYear(fyo, await fiscalYearOf(fyo, date));
    return [
      {
        reason: 'REMITTANCE_YEAR_INVALID',
        sentence: `${year} hadn't ended by the remittance on ${date}: a year's profit is remitted after the year ends. Give the year a closed fiscal year ends in, such as ${last.end.slice(
          0,
          4
        )}.`,
        details: { field: 'profitRemittanceYear', yearEnd: fy.end },
      },
    ];
  }

  // The 421x side of this entry: what it takes from retained earnings.
  const numbers = await accountNumbers(fyo);
  const lines = (doc.get('accounts') as Doc[] | undefined) ?? [];
  let taken = 0;
  for (const l of lines) {
    if (!(numbers.get(String(l.get('account'))) ?? '').startsWith('421'))
      continue;
    const side = (f: string) =>
      (l.get(f) as { float: number } | undefined)?.float ?? 0;
    taken += side('debit') - side('credit');
  }
  if (taken <= 0)
    return [
      {
        reason: 'REMITTANCE_NOT_FROM_RETAINED',
        sentence: `This entry is marked as remitting ${year}'s profit but takes nothing from retained earnings (4211 or 4212). Clear “Profit remittance for”, or debit 4211 or 4212.`,
        details: { field: 'profitRemittanceYear' },
      },
    ];

  const out: RemittanceRefusal[] = [];
  const closed = (await closingEntryNames(fyo, { date: fy.end })).length > 0;
  if (!closed)
    out.push(
      refusal(
        'REMITTANCE_YEAR_NOT_CLOSED',
        true,
        `the ${year} accounts aren't closed`,
        `Close ${year} first.`,
        { yearEnd: fy.end }
      )
    );

  const filed = await filingsOf(fyo, year);
  const missing = (['citFinalization', 'auditedStatements'] as FilingKind[])
    .filter((k) => !filed[k])
    .map((k) => FILING_WORDS[k]);
  if (missing.length)
    out.push(
      refusal(
        'REMITTANCE_NOT_FILED',
        true,
        `the ${year} ${missing.join(' and the ')} ${
          missing.length > 1 || missing[0] === FILING_WORDS.auditedStatements
            ? "aren't"
            : "isn't"
        } recorded as filed`,
        `Record ${
          missing.length > 1 ? 'their filing dates' : 'its filing date'
        } first, in the approval page's settings, under Filings.`,
        { missing }
      )
    );
  const late = (['citFinalization', 'auditedStatements'] as FilingKind[])
    .filter((k) => filed[k] && filed[k]!.filedOn > date)
    .map((k) => ({ k, on: filed[k]!.filedOn }));
  for (const { k, on } of late)
    out.push(
      refusal(
        'REMITTANCE_NOT_FILED',
        true,
        `the ${year} ${FILING_WORDS[k]} ${filingIs(
          k
        )} recorded as filed on ${on}, after the remittance on ${date}`,
        `Pay on ${on} or later; if the filing date is wrong, correct it first.`,
        { filing: k, filedOn: on }
      )
    );
  for (const r of out.filter((x) => x.details?.filedOn)) {
    const k = r.details!.filing as FilingKind;
    const on = r.details!.filedOn as string;
    r.paidCondition = `the ${year} ${FILING_WORDS[k]} ${filingIs(
      k
    )} recorded as filed on ${on}, after it`;
    r.payOn = on;
  }

  // Retained earnings at the remittance's date, posted entries only.
  const names = [...numbers]
    .filter(([, n]) => n.startsWith('421'))
    .map(([a]) => a);
  let retained = 0;
  if (names.length) {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['date', 'debit', 'credit', 'referenceType', 'referenceName'],
      filters: { account: ['in', names], reverted: false },
    })) as Record<string, unknown>[];
    for (const r of rows) {
      if (day(r.date) > date) continue;
      if (
        r.referenceType === ModelNameEnum.JournalEntry &&
        r.referenceName === doc.name
      )
        continue;
      retained +=
        fyo.pesa(r.credit as string).float - fyo.pesa(r.debit as string).float;
    }
  }
  // Until the year is closed its profit isn't in 421x: not judged yet.
  const after = retained - taken;
  if (closed && after < -0.005)
    out.push(
      refusal(
        'REMITTANCE_LEAVES_LOSSES',
        false,
        `it would leave accumulated losses of ${amountWords(-after)}`,
        retained > 0
          ? `Remit ${amountWords(retained)} or less.`
          : 'There is no retained profit to remit.',
        { retained: retained.toFixed(2), remit: taken.toFixed(2) }
      )
    );

  const notice = day(doc.get('remittanceNoticeDate'));
  if (!notice)
    out.push(
      refusal(
        'REMITTANCE_NO_NOTICE',
        true,
        'no date is recorded for notifying the tax office',
        'Fill in “Tax office notified on”.',
        { field: 'remittanceNoticeDate' }
      )
    );
  else {
    const n = workingDaysBetween(notice, date);
    if (n < NOTICE_WORKING_DAYS) {
      const earliest = addWorkingDays(notice, NOTICE_WORKING_DAYS);
      out.push(
        refusal(
          'REMITTANCE_NOTICE_TOO_LATE',
          false,
          `the tax office was notified on ${notice}, ${n} working day${
            n === 1 ? '' : 's'
          } before the payment on ${date}, and at least ${NOTICE_WORKING_DAYS} are needed`,
          `Pay on ${earliest} or later.${CALENDAR}`,
          { notice, workingDays: n, earliest }
        )
      );
      out[
        out.length - 1
      ].paidCondition = `the tax office was notified on ${notice}, ${n} working day${
        n === 1 ? '' : 's'
      } before it, and at least ${NOTICE_WORKING_DAYS} are needed`;
      out[out.length - 1].payOn = earliest;
    }
  }
  return out;
}

/** The data mistakes: refused whatever the date. */
const ALWAYS: RemittanceRefusal['reason'][] = [
  'REMITTANCE_YEAR_INVALID',
  'REMITTANCE_NOT_FROM_RETAINED',
];

export interface RemittancePaidEarly {
  paidOn: string;
  /** The earliest payment day, when every failed condition tells one. */
  payOn?: string;
  reasons: RemittanceRefusal['reason'][];
  conditions: string[];
  /** The owner's warning (the lead's policy, 12-12): it posts. */
  sentence: string;
}

/**
 * The lead's policy (12-12): a remittance dated on or before the company's
 * today was already paid. The books record what happened, so it posts, and
 * its unmet conditions are a warning on the approval for the accountant.
 * One dated later isn't paid yet, and is refused (W1 etc.).
 */
export async function remittanceCheck(doc: Doc): Promise<{
  refusals: RemittanceRefusal[];
  paidEarly: RemittancePaidEarly | null;
}> {
  const all = await remittanceRefusals(doc);
  if (!all.length) return { refusals: [], paidEarly: null };
  const always = all.filter((r) => ALWAYS.includes(r.reason));
  if (always.length) return { refusals: always, paidEarly: null };
  const date = day(doc.get('date'));
  if (date > (await companyToday(doc.fyo)))
    return { refusals: all, paidEarly: null };
  const conditions = all.map(
    (r) => r.paidCondition ?? r.condition ?? r.sentence
  );
  // Product/UX's S2 on A1: Pacioli takes the date as the payment's; the
  // approver's branch, and the earliest day only when every failed
  // condition tells one.
  const days = all.map((r) => r.payOn);
  const payOn = days.every(Boolean) ? (days as string[]).sort().at(-1)! : null;
  return {
    refusals: [],
    paidEarly: {
      paidOn: date,
      reasons: all.map((r) => r.reason),
      conditions,
      ...(payOn ? { payOn } : {}),
      sentence: `This remittance is dated ${date}, before its conditions were met: ${conditions.join(
        '; '
      )}. Pacioli takes the date as the day it was paid, so approving posts it as paid; talk to your accountant about what to do. If a recorded date is wrong, correct it first. If it hasn't been paid yet, reject it, and ${
        payOn ? `pay on ${payOn} or later` : 'pay once the conditions are met'
      }.`,
    },
  };
}

/** JournalEntry.beforeSubmit: refused, every failed condition named. */
export async function assertRemittancePostable(doc: Doc): Promise<void> {
  const { refusals } = await remittanceCheck(doc);
  if (!refusals.length) return;
  throw new RemittanceError(
    refusals[0].reason,
    refusals.map((r) => r.sentence).join(' '),
    {
      reasons: refusals.map((r) => r.reason),
      ...refusals.reduce<Record<string, unknown>>(
        (all, r) => ({ ...all, ...(r.details ?? {}) }),
        {}
      ),
    }
  );
}

/** The once-a-year warning (Product/UX PU3), for the approval card. */
export async function remittanceNote(doc: Doc): Promise<string | null> {
  if (!isRemittance(doc) || doc.submitted) return null;
  const year = String(doc.get('profitRemittanceYear')).trim();
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'submitted', 'cancelled'],
    filters: { profitRemittanceYear: year },
  })) as Record<string, unknown>[];
  const done = rows
    .filter((r) => r.submitted && !r.cancelled && r.name !== doc.name)
    .map((r) => day(r.date))
    .sort();
  if (!done.length) return null;
  return `${year}'s profit was already remitted on ${done[0]}. Circular 186 allows one remittance a year; check with your accountant before a second.`;
}
