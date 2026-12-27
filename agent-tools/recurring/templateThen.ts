/**
 * Issue 308: a recurring document as it was on an earlier day. Each change of
 * a template left an AuditRecord with the template before and after it.
 */
import type { Fyo } from 'fyo';
import {
  companyTimeZoneSync,
  companyTodaySync,
  dateIn,
} from 'models/companyTimeZone';
import { configAuditsFor } from '../auditLog';
import { inParts } from '../salesAcrossPeriods';
import type { Schedule } from './schedule';

export const RECURRING_TEMPLATE = 'RecurringTemplate';

type Row = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

interface Shape {
  schedule: Schedule;
  disabled: boolean;
  body?: Row;
}
export interface Change {
  auditRecord: string;
  day: string;
  note: string | null;
  before: Shape | null;
  after: Shape | null;
}

export async function changesOf(fyo: Fyo, template: string): Promise<Change[]> {
  const { timeZone } = companyTimeZoneSync(fyo);
  const audits = await configAuditsFor(fyo, RECURRING_TEMPLATE, template, {
    withTime: true,
  });
  const shape = (v: unknown): Shape | null => {
    const x = v as Shape | null;
    return x?.schedule?.startDate ? x : null;
  };
  return audits.map((a) => ({
    auditRecord: a.auditRecord,
    day: a.at ? dateIn(new Date(a.at), timeZone) : companyTodaySync(fyo),
    note: a.note,
    before: shape(a.before),
    after: shape(a.after),
  }));
}

/**
 * What it drafted when a day began. One that was changed on the day itself
 * was still the earlier customer's that morning, and many bill on the 1st for
 * the month before (finance-architect).
 */
export const bodyOn = (body: Row, changes: Change[], day: string): Row =>
  changes.find((c) => c.before && c.day >= day)?.before?.body ?? body;

export const partyOf = (body: Row): string | null => str(body.party) || null;

/**
 * Which customers or suppliers it ever had are in the books by that name. One
 * that isn't was renamed: nobody can be billed under it.
 */
export async function partiesInBooks(
  fyo: Fyo,
  body: Row,
  changes: Change[]
): Promise<Set<string>> {
  const all = [body, ...changes.map((c) => c.before?.body ?? {})];
  const names = new Set(all.flatMap((b) => partyOf(b) ?? []));
  if (names.size < 2) return names;
  const rows = await inParts(fyo, 'Party', ['name'], 'name', names);
  return new Set(rows.map((r) => str(r.name)));
}

/**
 * For the agent, on a draft of a period that was another's: to whom it goes
 * is settled by drafting it, and its owner was told that they'd be asked.
 */
export async function wasAnothersNote(
  fyo: Fyo,
  t: { name: string; documentType: string; body: Row },
  period: string
): Promise<{ message: string } | null> {
  const now = partyOf(t.body);
  if (!now) return null;
  const changes = await changesOf(fyo, t.name);
  const was = partyOf(bodyOn(t.body, changes, period));
  if (!was || was === now) return null;
  if (!(await partiesInBooks(fyo, t.body, changes)).has(was)) return null;
  const [separately, it] =
    t.documentType === 'PurchaseInvoice'
      ? [
          "enter their bill separately (create_draft_purchase_invoice, with the bill's own number and date)",
          'bill',
        ]
      : [
          `draft a separate invoice for them (create_draft_sales_invoice, dated ${period}, with what was agreed with them)`,
          'invoice',
        ];
  return {
    message: [
      `This was due on ${period}, when the template was for ${was}, and it is drafted for ${now}.`,
      'Ask the Human whose it is before request_approval.',
      `If it is ${was}'s, discard this draft and ${separately}.`,
      `Then don't draft the period again: redraft_recurring_period would draft it for ${now}.`,
      // Answered, it is off the list for good: so not before it is posted.
      `It stays open on Home until the Human chooses "Entered another way" for it there: once that ${it} is posted, tell them its number and ask them to.`,
    ].join(' '),
  };
}
