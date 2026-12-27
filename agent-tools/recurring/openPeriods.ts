/**
 * The periods of recurring documents that nobody billed or booked, for a
 * person: Home, the Recurring documents page and the morning report (issue
 * 308). Until now only the agent heard of a skipped one, and of one that was
 * never drafted nobody did.
 *
 * Read from what is stored, on each read; nothing is written here. An agent
 * can't quiet it: a template switched off, or whose end was brought forward,
 * keeps the periods it had open until then, as each change left an AuditRecord
 * with the template as it was. A draft that was discarded opens its period
 * again. Only a draft that posts, or a person's word
 * (controls/recurringAnswers.ts), closes one.
 */
import type { Fyo } from 'fyo';
import {
  companyTimeZoneSync,
  companyTodaySync,
  dateIn,
} from 'models/companyTimeZone';
import { configAuditsFor } from '../auditLog';
import { salesByHand } from '../billedTwice';
import {
  latestAnswers,
  periodKey,
  stoppedKey,
} from '../controls/recurringAnswers';
import { addDays, inParts } from '../salesAcrossPeriods';
import type {
  RecurringAnswerView as PeriodAnswer,
  RecurringOpenPeriod as OpenPeriod,
  RecurringOpenTemplate as OpenTemplate,
  RecurringOpenWhy as OpenWhy,
  RecurringStopped as Stopped,
} from '../viewTypes';
import {
  lastRuns,
  listTemplates,
  loadTemplate,
  RECURRING_TEMPLATE,
  Run,
  Template,
} from './recurring';
import { lastDateOf, periodsThrough, Schedule } from './schedule';
import { causeOf, eachOf, isOwed } from './openCauses';

/** An agent may run once a day, or not on a weekend (lead: three days). */
export const GRACE_DAYS = 3;

type Row = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

interface Change {
  auditRecord: string;
  day: string;
  note: string | null;
  before: Shape | null;
  after: Shape | null;
}
interface Shape {
  schedule: Schedule;
  disabled: boolean;
  body?: Row;
}

async function changesOf(fyo: Fyo, template: string): Promise<Change[]> {
  const { timeZone } = companyTimeZoneSync(fyo);
  const audits = await configAuditsFor(fyo, RECURRING_TEMPLATE, template, {
    withTime: true,
  });
  const shape = (v: unknown): Change['before'] => {
    const x = v as Change['before'];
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

/** Every date it had to draft: by its schedule now, and by each one before. */
function datesDue(t: Template, changes: Change[], today: string): string[] {
  const dates = new Set(t.disabled ? [] : periodsThrough(t, today));
  for (const { before, day } of changes)
    if (before && !before.disabled)
      for (const d of periodsThrough(
        before.schedule,
        day < today ? day : today
      ))
        dates.add(d);
  return [...dates].sort();
}

/**
 * Whom it was for at the end of a day: a template that got another customer
 * keeps the periods from before then, and those were the first one's.
 */
function partyOn(t: Template, changes: Change[], day: string): string | null {
  const next = changes.find((c) => c.before && c.day > day);
  return str((next ? next.before!.body : t.body)?.party) || null;
}

/** Which of those it was ever for are in the books by that name. */
async function partiesOf(fyo: Fyo, t: Template, changes: Change[]) {
  const all = [t.body, ...changes.map((c) => c.before?.body)];
  const names = new Set(all.flatMap((b) => str(b?.party) || []));
  if (names.size < 2) return names;
  const rows = await inParts(fyo, 'Party', ['name'], 'name', names);
  return new Set(rows.map((r) => str(r.name)));
}

/** Later than any date that is typed: a schedule without an end. */
const NO_END = '\uffff';
const endOf = (s: Schedule) => lastDateOf(s) ?? NO_END;

/**
 * The latest change that brought its end forward, if it ends today before the
 * furthest end it had since a person last said yes to one. Lengthening only a
 * part of what was cut doesn't make up for the cut.
 */
function cutBy(
  t: Template,
  changes: Change[],
  saidYes: (c: Change) => boolean
): Change | null {
  const isCut = ({ before, after }: Change) =>
    !!before && !!after && endOf(after.schedule) < endOf(before.schedule);
  const cuts = changes.filter(isCut);
  const last = cuts[cuts.length - 1];
  if (!last) return null;
  let furthest = '';
  for (const c of changes) {
    // The last one's yes is the caller's to look up: it is listed then.
    if (c !== last && cuts.includes(c) && saidYes(c)) furthest = '';
    else if (c.before && endOf(c.before.schedule) > furthest)
      furthest = endOf(c.before.schedule);
    if (c.after && endOf(c.after.schedule) > furthest)
      furthest = endOf(c.after.schedule);
  }
  return endOf(t) < furthest ? last : null;
}

/** `<tool> by <agent>: <reason>`, as recordConfigAudit writes it. */
function saidIn(note: string | null) {
  const m = /^\S+ by ([^:]*): ?([\s\S]*)$/.exec(note ?? '');
  return { agent: m?.[1] || null, reason: m?.[2] || null };
}

/** The change that ended it, while it still holds. */
function stoppedBy(
  t: Template,
  changes: Change[],
  saidYes: (c: Change) => boolean
): Stopped | null {
  const c = t.disabled
    ? [...changes]
        .reverse()
        .find((x) => x.before && !x.before.disabled && x.after?.disabled)
    : cutBy(t, changes, saidYes);
  return c
    ? {
        how: t.disabled ? 'switchedOff' : 'endedEarlier',
        day: c.day,
        ...saidIn(c.note),
        auditRecord: c.auditRecord,
        lastDate: t.disabled ? null : lastDateOf(t),
      }
    : null;
}

interface Drafted {
  state: 'draft' | 'done';
  party: string | null;
}
/** What became of the drafts, all asked at once. */
async function documentsOf(fyo: Fyo, templates: Template[]) {
  const names = new Map<string, Set<string>>();
  for (const t of templates)
    for (const r of lastRuns(t).values())
      if (r.outcome === 'drafted' && r.document) {
        const schemaName = r.schemaName ?? t.documentType;
        const of = names.get(schemaName) ?? new Set();
        names.set(schemaName, of.add(r.document));
      }
  const out = new Map<string, Drafted>();
  for (const [schemaName, of] of names)
    for (const r of (await inParts(
      fyo,
      schemaName,
      schemaName === 'JournalEntry'
        ? ['name', 'submitted']
        : ['name', 'submitted', 'party'],
      'name',
      of
    )) as Row[])
      out.set(`${schemaName} ${str(r.name)}`, {
        // Also a cancelled one, which was posted: a person approved that.
        state: Number(r.submitted) ? 'done' : 'draft',
        party: str(r.party) || null,
      });
  return out;
}

/** Why a draft waits; null: a request for it does, and a person sees that. */
async function whyWaits(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<OpenWhy | null> {
  // In use only here: both read recurring documents themselves.
  const { discardCovers } = await import('../lapse');
  const { approvals, batches } = await discardCovers(fyo, schemaName, name);
  const holds = [...approvals, ...batches];
  if (holds.some((a) => a.status === 'pending')) return null;
  if (holds.length) return 'notPosted';
  const { rejectionsOf } = await import('../lastDecision');
  const said = await rejectionsOf(fyo, { schemaName, name, action: 'submit' });
  return said.length ? 'declined' : 'notAsked';
}

async function openOf(
  fyo: Fyo,
  t: Template,
  period: string,
  madeOn: string,
  today: string,
  documents: Map<string, Drafted>,
  /** Of the template then. */
  party: string | null
): Promise<Omit<OpenPeriod, 'maybe'> | null> {
  const isOld = (day: string) => addDays(day, GRACE_DAYS) < today;
  const run: Run | undefined = lastRuns(t).get(period);
  if (!run)
    return isOld(period > madeOn ? period : madeOn)
      ? { period, party, why: 'notRun', cause: null, document: null }
      : null;
  if (run.outcome === 'skipped')
    return {
      ...{ period, party, why: 'skipped', document: null },
      cause: await causeOf(fyo, t, run),
    };
  const { document } = run;
  const schemaName = run.schemaName ?? t.documentType;
  const its = documents.get(`${schemaName} ${str(document)}`);
  if (its?.state === 'done') return null;
  if (!its || !document)
    return { period, party, why: 'discarded', cause: null, document };
  const { timeZone } = companyTimeZoneSync(fyo);
  if (run.at && !isOld(dateIn(new Date(run.at), timeZone))) return null;
  const why = await whyWaits(fyo, schemaName, document);
  return why && { period, party: its.party, why, cause: null, document };
}

/**
 * Every template with an open period, or that an agent ended and nobody said
 * yes to; and with `all` the others that a person gave an answer on. Those
 * with an open period first: what may be owed to the State or to staff, as nothing else names its day;
 * then sales, purchases, entries; within each the oldest open one first
 * (finance-architect).
 */
export async function openPeriods(
  fyo: Fyo,
  { all }: { all?: boolean } = {}
): Promise<OpenTemplate[]> {
  const today = companyTodaySync(fyo);
  const templates: Template[] = [];
  for (const name of await listTemplates(fyo)) {
    const t = await loadTemplate(fyo, name);
    if (t) templates.push(t);
  }
  if (!templates.length) return [];
  const documents = await documentsOf(fyo, templates);
  const answers = await latestAnswers(fyo);
  const out: OpenTemplate[] = [];
  for (const t of templates) {
    const changes = await changesOf(fyo, t.name);
    const now = str(t.body.party) || null;
    const parties = await partiesOf(fyo, t, changes);
    const madeOn = changes[0]?.day ?? t.startDate;
    const open: Omit<OpenPeriod, 'maybe'>[] = [];
    const answered: PeriodAnswer[] = [];
    const closedBy = (key: string) => {
      const a = answers.get(key);
      if (a?.answer !== 'dismissed') return false;
      answered.push(a);
      return true;
    };
    for (const period of datesDue(t, changes, today)) {
      if (closedBy(periodKey(t.name, period))) continue;
      const was = partyOn(t, changes, period);
      const o = await openOf(
        ...([fyo, t, period, madeOn, today, documents] as const),
        // One that isn't in the books by that name now can't be told to anyone.
        was && parties.has(was) ? was : now
      );
      if (o) open.push(o);
    }
    const ended = stoppedBy(
      t,
      changes,
      (c) =>
        answers.get(stoppedKey(t.name, c.auditRecord))?.answer === 'dismissed'
    );
    const stopped =
      ended && !closedBy(stoppedKey(t.name, ended.auditRecord)) ? ended : null;
    if (!open.length && !stopped && !(all && answered.length)) continue;
    const maybe = new Map<string, OpenPeriod['maybe']>();
    const itsParties = [...new Set(open.flatMap((o) => o.party ?? []))];
    if (t.documentType === 'SalesInvoice')
      for (const party of itsParties)
        for (const [period, sales] of await salesByHand(
          fyo,
          { name: t.name, body: { ...t.body, party } },
          open.filter((o) => o.party === party).map((o) => o.period)
        ))
          maybe.set(period, sales);
    out.push({
      template: t.name,
      documentType: t.documentType,
      party: now,
      parties: itsParties,
      each: eachOf(fyo, t),
      isOwed: await isOwed(fyo, t),
      open: open.map((o) => ({ ...o, maybe: maybe.get(o.period) ?? [] })),
      stopped,
      answered: answered.sort((a, b) => (a.at < b.at ? 1 : -1)),
    });
  }
  const order = ['SalesInvoice', 'PurchaseInvoice', 'JournalEntry'];
  const first = (o: OpenTemplate) => o.open[0]?.period ?? '9999';
  return out.sort(
    (a, b) =>
      // Only ended, nothing missing: last.
      Number(!a.open.length) - Number(!b.open.length) ||
      Number(b.isOwed) - Number(a.isOwed) ||
      order.indexOf(a.documentType) - order.indexOf(b.documentType) ||
      first(a).localeCompare(first(b)) ||
      a.template.localeCompare(b.template)
  );
}
