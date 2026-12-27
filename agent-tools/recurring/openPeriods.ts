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
  Run,
  Template,
} from './recurring';
import { lastDateOf, periodsThrough, Schedule } from './schedule';
import {
  bodyOn,
  Change,
  changesOf,
  partiesInBooks,
  partyOf,
} from './templateThen';
import { causeOf, eachOf, isOwed } from './openCauses';

/** An agent may run once a day, or not on a weekend (lead: three days). */
export const GRACE_DAYS = 3;

type Row = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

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

type Open = Omit<OpenPeriod, 'maybe'>;
type Then = (o: { period: string }) => Row;

/**
 * Sales by hand that may be a period's: to whom the template was for then and
 * to whom it is for now, as it may only have been put right since; with its
 * items of then, and those of now for the one it is for now.
 */
async function maybeSales(fyo: Fyo, t: Template, open: Open[], then: Then) {
  const looks = new Map<string, { body: Row; periods: string[] }>();
  for (const o of open)
    for (const body of [
      { ...then(o), party: o.party },
      { ...then(o), party: t.body.party },
      t.body,
    ]) {
      const key = JSON.stringify([body.party, body.items]);
      const look = looks.get(key) ?? { body, periods: [] };
      looks.set(key, look);
      if (!look.periods.includes(o.period)) look.periods.push(o.period);
    }
  const out = new Map<string, OpenPeriod['maybe']>();
  for (const { body, periods } of looks.values())
    for (const [period, sales] of await salesByHand(
      fyo,
      { name: t.name, body },
      periods
    )) {
      const had = out.get(period) ?? [];
      const more = sales
        .filter((x) => !had.some((h) => h.name === x.name))
        .map((x) => ({ ...x, party: str(body.party) }));
      out.set(period, [...had, ...more]);
    }
  return out;
}

/** One period's amount; none where the open ones don't all have the same. */
function eachOne(fyo: Fyo, t: Template, open: Open[], then: Then) {
  const bodies = open.flatMap((o) =>
    // A draft may be from before or after a change of its price.
    o.document && o.why !== 'discarded' ? [then(o), t.body] : [then(o)]
  );
  const [first, ...rest] = (bodies.length ? bodies : [t.body]).map((body) =>
    eachOf(fyo, { ...t, body })
  );
  return rest.every((e) => e?.amount === first?.amount) ? first : null;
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
    const now = partyOf(t.body);
    const parties = await partiesInBooks(fyo, t.body, changes);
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
      const was = partyOf(bodyOn(t.body, changes, period));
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
    const then = (o: { period: string }) => bodyOn(t.body, changes, o.period);
    const maybe =
      t.documentType === 'SalesInvoice'
        ? await maybeSales(fyo, t, open, then)
        : new Map<string, OpenPeriod['maybe']>();
    out.push({
      template: t.name,
      documentType: t.documentType,
      party: now,
      parties: [...new Set(open.flatMap((o) => o.party ?? []))],
      each: eachOne(fyo, t, open, then),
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
