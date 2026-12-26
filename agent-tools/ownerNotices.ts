/**
 * Issue 308: what the owner was told, so that nothing is told twice or lost.
 *
 * One `OwnerNotice` row for each thing, in the company's file, with its last
 * telling. This module knows nothing of what a thing is: a kind (the controls'
 * findings; issue 307's cash) says which things are new, and gives them here.
 *
 * - `before`: it was there when the owner asked to be told. Never told.
 * - `given`: in a report that an agent took. It isn't told until the agent
 *   confirms it, so a run that died gives it out again the next working day.
 * - `told`: confirmed.
 *
 * A kind has one report a day, by the company's day. A clock that goes back
 * gives no second one: the last report's day counts.
 */
import type { Fyo } from 'fyo';
import { companyTimeZoneSync, dateIn } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';

export const OWNER_NOTICE = 'OwnerNotice';
const NOTICE_KINDS = ['controlFinding'] as const;
export type NoticeKind = typeof NOTICE_KINDS[number];
export type NoticeState = 'before' | 'given' | 'told';
/** `first`: with its proposal or question. `counted`: only as a number. */
/** Null: remembered, and in the message as part of another thing. */
export type NoticePlace = 'first' | 'named' | 'counted' | null;

export interface NoticeThing {
  key: string;
  rule: string;
  /** What it was about when it was told: the kind's own, as JSON. */
  documents: unknown;
  figures?: unknown;
}

export interface Notice {
  name: string;
  key: string;
  rule: string;
  documents: unknown;
  state: NoticeState;
  report: string | null;
  place: string | null;
  givenAt: string | null;
  givenTo: string | null;
  toldAt: string | null;
  figures: unknown;
}

export interface LastReport {
  report: string;
  day: string;
  /** As many as its message said. */
  things: number;
  confirmed: boolean;
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const json = (v: unknown): unknown => {
  try {
    return v ? JSON.parse(String(v)) : null;
  } catch {
    // Unreadable: it names nothing, so it hides nothing.
    return null;
  }
};
const nameOf = (kind: NoticeKind, key: string) => `${kind}-${key}`;
export const dayOf = (fyo: Fyo, at: Date | string) =>
  dateIn(new Date(at), companyTimeZoneSync(fyo).timeZone);

/** A kind's rows, by their key. */
export async function noticesOf(
  fyo: Fyo,
  kind: NoticeKind
): Promise<Map<string, Notice>> {
  const rows = (await fyo.db.getAllRaw(OWNER_NOTICE, {
    fields: [
      'name',
      'key',
      'rule',
      'documents',
      'state',
      'report',
      'place',
      'givenAt',
      'givenTo',
      'toldAt',
      'figures',
    ],
    filters: { kind },
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  return new Map(
    rows.map((r) => [
      str(r.key),
      {
        name: str(r.name),
        key: str(r.key),
        rule: str(r.rule),
        documents: json(r.documents),
        state: str(r.state) as NoticeState,
        report: str(r.report) || null,
        place: str(r.place) || null,
        givenAt: str(r.givenAt) || null,
        givenTo: str(r.givenTo) || null,
        toldAt: str(r.toldAt) || null,
        figures: json(r.figures),
      },
    ])
  );
}

/** The kind's last report; none given yet: null. */
export function lastReport(
  fyo: Fyo,
  notices: Iterable<Notice>
): LastReport | null {
  const given = [...notices].filter((n) => n.report && n.givenAt);
  const last = given.reduce<Notice | null>(
    (a, b) => (a && a.givenAt! >= b.givenAt! ? a : b),
    null
  );
  if (!last) return null;
  const its = given.filter((n) => n.report === last.report);
  return {
    report: last.report!,
    day: dayOf(fyo, last.givenAt!),
    things: its.filter((n) => n.place).length,
    confirmed: its.every((n) => n.state === 'told'),
  };
}

/** Whether the day's report is out already. */
export const isGivenToday = (
  fyo: Fyo,
  last: LastReport | null,
  now: Date
): boolean => !!last && dayOf(fyo, now) <= last.day;

async function keep(
  fyo: Fyo,
  kind: NoticeKind,
  notices: Map<string, Notice>,
  thing: NoticeThing,
  telling: Record<string, unknown>
) {
  const row = {
    ...telling,
    documents: JSON.stringify(thing.documents),
    figures: thing.figures === undefined ? null : JSON.stringify(thing.figures),
  };
  const was = notices.get(thing.key);
  if (was) {
    await fyo.db.update(OWNER_NOTICE, { name: was.name, ...row } as never);
    return;
  }
  await fyo.doc
    .getNewDoc(OWNER_NOTICE, {
      name: nameOf(kind, thing.key),
      kind,
      key: thing.key,
      rule: thing.rule,
      ...row,
    })
    .sync();
}

/**
 * Gives the things out as the day's report, in one transaction. The caller has
 * the queue, and has asked `isGivenToday` in this same turn.
 */
export async function giveOut(
  fyo: Fyo,
  kind: NoticeKind,
  notices: Map<string, Notice>,
  things: (NoticeThing & { place: NoticePlace })[],
  to: { agentId: string; now: Date }
): Promise<string> {
  const report = `${kind}-${dayOf(fyo, to.now)}`;
  await withDbTransaction(fyo, async () => {
    for (const thing of things)
      await keep(fyo, kind, notices, thing, {
        state: 'given',
        report,
        place: thing.place,
        givenAt: to.now,
        givenTo: to.agentId,
        toldAt: null,
      });
  });
  return report;
}

/** What is there when the owner asks to be told, and never was: set aside. */
export async function setAside(
  fyo: Fyo,
  kind: NoticeKind,
  notices: Map<string, Notice>,
  things: NoticeThing[]
): Promise<void> {
  await withDbTransaction(fyo, async () => {
    for (const thing of things)
      await keep(fyo, kind, notices, thing, { state: 'before' });
  });
}

/**
 * The agent has handed the report to the owner. One that isn't its kind's last,
 * or is confirmed already, changes nothing and is no error.
 */
export async function confirmTold(
  fyo: Fyo,
  report: string,
  now: Date
): Promise<{
  report: string;
  confirmed: number;
  why?: 'confirmedAlready' | 'notTheLast';
  last?: string | null;
}> {
  const kind = NOTICE_KINDS.find((k) => report.startsWith(`${k}-`));
  const notices = kind ? [...(await noticesOf(fyo, kind)).values()] : [];
  const last = lastReport(fyo, notices)?.report ?? null;
  if (last !== report) return { report, confirmed: 0, why: 'notTheLast', last };
  const its = notices.filter((n) => n.report === report && n.state === 'given');
  if (!its.length) return { report, confirmed: 0, why: 'confirmedAlready' };
  await withDbTransaction(fyo, async () => {
    for (const { name } of its)
      await fyo.db.update(OWNER_NOTICE, {
        name,
        state: 'told',
        toldAt: now,
      } as never);
  });
  return { report, confirmed: its.length };
}
