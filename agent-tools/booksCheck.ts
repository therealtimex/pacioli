/**
 * Issue 361: whether another program changed documents, ledger or stock rows
 * in the company file: the check against Pacioli's own record of them
 * (backend/database/ledgerRecord.ts), run beside the other requests, and what
 * is told of it. The owner's acts are in ledgerRecordActs.ts.
 *
 * - It only reads. What it found is kept in the record itself.
 * - Where the record ended is noted beside the file, and compared too
 *   (ledgerEnd.ts).
 * - What was found stays open until the owner starts the record again, also
 *   when the row is as before by then.
 */
import { createHash } from 'crypto';
import { statSync } from 'fs';
import { dirname } from 'path';
import type {
  LedgerChecked,
  LedgerFinding,
  RowFinding,
} from 'backend/database/ledgerCheck';
import {
  isKnownKind,
  LedgerHistory,
  LedgerTold,
} from 'backend/database/ledgerRecord';
import { hasPrivateName, isBookTable } from 'backend/database/recordTables';
import type { Fyo } from 'fyo';
import { getPeriodLock } from 'models/closing/periodLock';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { AGENT_APPROVAL } from './approvals';
import { BASIC_KINDS, KINDS } from './basicKinds';
import { AGENT_APPROVAL_BATCH_ITEM } from './batches';
import { companyCopy } from './companyCopy';
import { AgentToolError } from './errors';
import { afterThisAct, serialized } from './writeQueue';
import { moneyToString } from './money';
import { endOf, noteEnd } from './ledgerEnd';
import { renewBooksMark } from './booksMark';
import { DOCUMENTS_NEED } from './needVersion';
import { booksFileOf, freeBytesOf } from './whatif/registry';
import type {
  BasicKind,
  BasicValues,
  BooksChanged,
  BooksCheckAct,
  BooksCheckOther,
  BooksCheckPage,
  BooksCheckView,
  ChangedAtClosing,
  ChangedOutside,
  ChangedOutsideMore,
  EndFinding,
} from './viewTypes';

/** SystemSettings: the owner's last act on the record. Unset: never on. */
export const LEDGER_RECORD = 'ledgerRecord';
/** Of the documents that are shown; the number is of all. */
const SHOWN = 50;
/** And that a check keeps, to know them again when they are as before. */
const KEPT = 1000;
/** So long at a time, then other requests go first. */
const AT_A_TIME_MS = 20;

/**
 * What a check found, as its link keeps it; a clean one is empty there, and
 * one that found the same as the last says only that (`SAME`).
 */
export interface Found {
  /** The first check that found any of it. */
  since: string;
  /** Of all, also those beyond the first `KEPT`. */
  count: number;
  /** How many of them are basics; none in what v0.4.69 or earlier kept. */
  basics?: number;
  documents: KeptOutside[];
  /** A hash of all of it as the file has it now (ledgerCheck.ts). */
  now?: string;
  months: string[];
  unnamed?: true;
  undated?: true;
  other: BooksCheckOther[];
  account?: string;
  interrupted?: true;
}
/** Why an act was done, as its link keeps it. */
export interface ActTold {
  reason: string;
  by: string;
  byKind: string;
  /** What was open then: in the file, and what its end was compared with. */
  open: Found | null;
  ends?: EndFinding[];
  /**
   * The end that was noted beside the file, which this act accepts: a stop can
   * come before that note is written anew.
   */
  end?: { link: number; hash: string };
}

/** With the rows of a basic, by which the owner is told what they held. */
interface KeptOutside extends ChangedOutside {
  at?: RowOfBasic[];
}
type RowOfBasic = Pick<RowFinding, 'what' | 'table' | 'row' | 'by'>;
/** So many of one basic. */
const ROWS_OF_ONE = 20;
const asShown = ({ at: _, ...d }: KeptOutside): ChangedOutside => d;
/** Its name here is an id: what is kept for good doesn't name a person. */
const isById = (d: ChangedOutside) =>
  !!d.name?.startsWith('#') &&
  (hasPrivateName(d.schemaName ?? '') || !isKnownKind(d.schemaName));
/** With their names; null for one whose name isn't kept any more. */
async function withNames(fyo: Fyo, of: ChangedOutside[]): Promise<void> {
  const asked = of.filter(isById);
  if (!asked.length) return;
  const names = await fyo.db.ledgerNames(
    asked.map((d) => ({ table: d.schemaName!, id: d.name! }))
  );
  asked.forEach((d, i) => (d.name = names[i]));
}

const SAME = 'same';

interface Last {
  at: string;
  found: Found | null;
  /** What was found, as the file has it. */
  text?: string | null;
}
/** The last check, for a file whose record can't keep it, and under which act. */
const lastChecks = new WeakMap<Fyo, Last & { act: string | null }>();
/** The last one that didn't get to its end. */
const failures = new WeakMap<Fyo, string>();
const histories = new WeakMap<Fyo, { stamp: number; history: LedgerHistory }>();
const running = new WeakMap<Fyo, Promise<void>>();

/** From the file: the open settings may hold what was undone since. */
async function settingOf(fyo: Fyo): Promise<string | null> {
  const [row] = await fyo.db.getSingleValues({
    fieldname: LEDGER_RECORD,
    parent: ModelNameEnum.SystemSettings,
  });
  return row?.value ? String(row.value) : null;
}

/**
 * Read again after an act (it writes there), a check, or a rollback; and when
 * another program took the record out.
 */
async function historyOf(fyo: Fyo): Promise<LedgerHistory> {
  const stamp = fyo.db.writesTo(ModelNameEnum.SystemSettings);
  const known = histories.get(fyo);
  if (
    known?.stamp === stamp &&
    (known.history.state === 'none' || (await fyo.db.hasLedgerRecord()))
  )
    return known.history;
  const history = await fyo.db.ledgerHistory();
  histories.set(fyo, { stamp, history });
  return history;
}

function parsed<T>(text: string | null): T | null {
  try {
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    // Changed by another program: its link's hash says so.
    return null;
  }
}

const areTexts = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((one) => typeof one === 'string');
const isRow = (v: unknown): v is RowOfBasic => {
  const r = (v ?? {}) as Record<keyof RowOfBasic, unknown>;
  return (
    areTexts([r.what, r.table, r.row]) &&
    isBookTable(r.table as string) &&
    (r.by === undefined || Number.isSafeInteger(r.by))
  );
};
const isDocument = (v: unknown): v is KeptOutside => {
  const d = (v ?? {}) as Record<keyof KeptOutside, unknown>;
  return (
    [d.schemaName, d.name].every((n) => n === null || typeof n === 'string') &&
    areTexts([d.date, d.first, d.since, d.now ?? '', d.without ?? '']) &&
    areTexts(d.what) &&
    areTexts(d.rows) &&
    (d.basic === undefined || KINDS.has(d.basic as BasicKind)) &&
    areTexts(d.columns ?? []) &&
    (d.at === undefined || (Array.isArray(d.at) && d.at.every(isRow)))
  );
};
const isFound = (v: unknown): v is Found => {
  const f = (v ?? {}) as Record<keyof Found, unknown>;
  return (
    typeof f.since === 'string' &&
    Number.isSafeInteger(f.count) &&
    Number.isSafeInteger(f.basics ?? 0) &&
    Array.isArray(f.documents) &&
    f.documents.every(isDocument) &&
    areTexts(f.months) &&
    areTexts(f.other)
  );
};
/** That a link was changed is a finding, and known before the next check. */
const withChanged = (found: Found | null, at: string): Found => ({
  ...{ since: at, count: 0, documents: [], months: [] },
  ...found,
  other: [...new Set([...(found?.other ?? []), 'recordChanged' as const])],
});
/**
 * What a link keeps, only as Pacioli writes it: another program can have put
 * anything there.
 */
const foundIn = (kept: unknown, at: string): Found =>
  isFound(kept) ? kept : withChanged(null, at);

/** Of an act's link; without `by` and `reason` where they are no text. */
function toldOf(act: LedgerTold): Partial<ActTold> {
  const told = parsed<Record<string, unknown>>(act.reason) ?? {};
  const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
  const open = told.open ? foundIn(told.open, act.at) : null;
  return {
    by: text(told.by),
    reason: text(told.reason),
    open: act.changed ? withChanged(open, act.at) : open,
  };
}

/* ---- what holds ---- */

/** The last check since the owner's last act; null before the first. */
function lastOf(
  fyo: Fyo,
  { checks }: LedgerHistory,
  act: string | null
): Last | null {
  const kept = lastChecks.get(fyo);
  const beside = kept?.act === act ? kept : null;
  const stored = checks[checks.length - 1];
  if (!stored || (beside && beside.at > stored.at)) return beside ?? null;
  const { at } = stored;
  // One that another program changed, or emptied, says nothing.
  const told = [...checks]
    .reverse()
    .find((c) => c.reason !== SAME && !c.changed);
  const found = told?.reason ? foundIn(parsed(told.reason), at) : null;
  const whole = told && !checks.some((c) => c.changed);
  return {
    at,
    found: whole ? found : withChanged(found, at),
    text: told?.reason,
  };
}

const lastText = async (fyo: Fyo) =>
  lastOf(fyo, await historyOf(fyo), await settingOf(fyo))?.text;

/**
 * What holds, and all that is open: `inFile` by the record itself, `ends` by
 * the note of its end.
 */
export async function booksState(fyo: Fyo): Promise<{
  view: BooksCheckView;
  /** `view.documents`, with their rows. */
  shown: KeptOutside[];
  open: Found | null;
  inFile: Found | null;
  ends: EndFinding[];
}> {
  const history = await historyOf(fyo);
  const { state, acts, checks } = history;
  const act = await settingOf(fyo);
  const last = lastOf(fyo, history, act);
  const start = [...acts].reverse().find((a) => a.kind === 'start');
  // By the owner, to one that had none.
  const added = acts
    .slice(start ? acts.indexOf(start) : 0)
    .find((a) => a.kind === 'documents');
  // The settings say that there is one: this is known before any check.
  const gone = !!act && state === 'none';
  const found = last?.found ?? null;
  // While it is off no row is compared: what was open then still is.
  const offWith = state === 'off' ? toldOf(acts[acts.length - 1]).open : null;
  const documents = offWith ?? found;
  const other = [
    ...new Set([
      ...(gone ? (['recordGone'] as const) : []),
      ...(offWith?.other ?? []),
      ...(found?.other ?? []),
    ]),
  ];
  const inFile: Found | null =
    documents || other.length
      ? {
          since: last?.at ?? new Date().toISOString(),
          count: 0,
          documents: [],
          months: [],
          ...documents,
          other,
        }
      : null;
  const end = endOf(fyo);
  const ends = end?.findings ?? [];
  // The rows of an older file are in order: that is no check without a finding.
  const clean = [...checks]
    .reverse()
    .find(
      (c) => !c.reason && !c.changed && (!ends.length || c.at < ends[0].seen)
    );
  const open: Found | null = ends.length
    ? {
        ...(inFile ?? {
          ...{ since: ends[0].seen, count: 0, documents: [], months: [] },
        }),
        other: [
          ...new Set([...(inFile?.other ?? []), ...ends.map((e) => e.kind)]),
        ],
      }
    : inFile;
  const shown = (open?.documents ?? []).slice(0, SHOWN).map((d) => ({ ...d }));
  const checkedAt = last?.at ?? null;
  const failed = failures.get(fyo) ?? null;
  const view: BooksCheckView = {
    state: act || state !== 'none' ? (state === 'off' ? 'off' : 'on') : 'never',
    since: state === 'on' ? start?.at ?? null : null,
    documentsSince:
      state === 'on' && history.documents ? (added ?? start)?.at ?? null : null,
    acts: actsOf(acts),
    running: running.has(fyo),
    checkedAt,
    failedAt: failed && failed > (checkedAt ?? '') ? failed : null,
    lastClean: clean?.at ?? null,
    foundAt: open?.since ?? null,
    count: open?.count ?? 0,
    basics: open?.basics ?? 0,
    unnamed: !!open?.unnamed,
    undated: !!open?.undated,
    documents: [],
    months: open?.months ?? [],
    other: open?.other ?? [],
    end: { since: end?.since ?? null, findings: inOrder(ends) },
    ...(open?.account ? { account: open.account } : {}),
    interrupted: !!open?.interrupted,
    seen: seenOf(open, ends),
  };
  await withNames(fyo, [...shown, ...view.acts.flatMap((a) => a.named)]);
  shown.sort(latestFirst);
  view.documents = shown.map(asShown);
  return { view, shown, open, inFile, ends };
}
export const booksCheck = async (fyo: Fyo): Promise<BooksCheckView> =>
  (await booksState(fyo)).view;

const ACT_IS = {
  start: 'on',
  documents: 'documents',
  accepted: 'again',
  off: 'off',
} as const;
/** One entry for each act: accepting is followed by a start. */
function actsOf(acts: LedgerHistory['acts']): BooksCheckAct[] {
  return acts
    .filter((a, i) => a.kind !== 'start' || acts[i - 1]?.kind !== 'accepted')
    .map((a) => {
      const { by = null, reason = null, open } = toldOf(a);
      return {
        what: ACT_IS[a.kind],
        at: a.at,
        by,
        reason,
        documents: open?.count ?? 0,
        named: open?.documents.slice(0, SHOWN).map(asShown) ?? [],
      } as BooksCheckAct;
    })
    .reverse();
}

function seenOf(open: Found | null, ends: EndFinding[]): string {
  const documents = open?.documents.map((d) => [
    ...[d.schemaName, d.name, d.date, d.now, d.first],
    ...[[...d.what].sort(), [...d.rows].sort()],
    ...(d.columns ? [d.columns] : []),
  ]);
  return createHash('sha256')
    .update(
      JSON.stringify([
        ...[open?.now, open?.count, documents],
        [...(open?.other ?? [])].sort(),
        ...(ends.length ? [ends] : []),
      ])
    )
    .digest('hex')
    .slice(0, 16);
}

export const isOpen = (v: Pick<BooksCheckView, 'count' | 'other'>): boolean =>
  v.count > 0 || v.other.length > 0;

/** Closed, out of balance, and where its approved rows are. */
export async function booksCheckPage(fyo: Fyo): Promise<BooksCheckPage> {
  const view = await booksCheck(fyo);
  const { lockDate } = await getPeriodLock(fyo);
  const documents: ChangedOutsideMore[] = [];
  for (const d of view.documents)
    documents.push({
      ...d,
      closed: !!lockDate && d.first <= lockDate,
      outOfBalance: await outOfBalance(fyo, d),
      ...(await approvalOf(fyo, d)),
    });
  const { readOnly } = await companyCopy(fyo);
  return {
    ...view,
    documents,
    lockDate,
    ...(readOnly ? { readOnlyCopy: true } : {}),
    needs: DOCUMENTS_NEED,
    ...(view.documentsSince ? {} : { space: spaceFor(fyo) }),
  };
}

/**
 * The page with what each basic held and holds. **Only for the owner's own
 * route:** the agent has `booksCheckPage`, which says no more than which
 * columns differ.
 */
export async function booksCheckForOwner(fyo: Fyo): Promise<BooksCheckPage> {
  const page = await booksCheckPage(fyo);
  const { view, shown } = await booksState(fyo);
  // Between the two another check can have ended.
  const same = view.seen === page.seen;
  const documents: ChangedOutsideMore[] = [];
  for (const [i, d] of page.documents.entries()) {
    const kept = shown[i];
    const values: BasicValues[] = [];
    if (same && d.basic)
      for (const { what, table, row, by } of kept.at ?? []) {
        const { notKept, ...is } = await fyo.db.ledgerValues({
          ...{ table, row, by },
        });
        values.push({
          ...{ table, what, ...is },
          ...(notKept.length ? { notKept } : {}),
        });
      }
    const [party] =
      d.basic === 'party' && d.name
        ? await fyo.db.getAllRaw(ModelNameEnum.Party, {
            ...{ fields: ['role'], filters: { name: d.name } },
          })
        : [];
    // One that was a supplier until then is asked about all the same.
    const only =
      party?.role === 'Customer' &&
      !values.some((v) => v.was && 'role' in v.was);
    documents.push({
      ...d,
      ...(values.length ? { values } : {}),
      ...(only ? { customerOnly: true as const } : {}),
    });
  }
  return { ...page, documents };
}

/**
 * Only where it may be too little: the rows' first entries take up to half as
 * much as the file, and as much again until they are in it.
 */
function spaceFor(fyo: Fyo): BooksCheckPage['space'] {
  try {
    const file = booksFileOf(fyo);
    const more = Math.ceil(statSync(file).size / 2);
    const free = freeBytesOf(dirname(file));
    return free < 3 * more ? { more, free } : undefined;
  } catch {
    // Not in a file, or this system doesn't say.
    return undefined;
  }
}

async function outOfBalance(
  fyo: Fyo,
  d: ChangedOutside
): Promise<string | null> {
  if (!d.name || d.basic) return null;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { referenceType: d.schemaName, referenceName: d.name },
  })) as { debit: unknown; credit: unknown }[];
  try {
    const sum = rows.reduce(
      (all, r) =>
        all
          .add(fyo.pesa(String(r.debit ?? 0)))
          .sub(fyo.pesa(String(r.credit ?? 0))),
      fyo.pesa(0)
    );
    return sum.isZero() ? null : moneyToString(sum);
  } catch {
    // Another program can store what is no amount.
    return 'unreadable';
  }
}

async function approvalOf(
  fyo: Fyo,
  d: ChangedOutside
): Promise<{ approval: string | null; batch: string | null }> {
  const none = { approval: null, batch: null };
  if (!d.name || d.basic) return none;
  const of = { referenceType: d.schemaName, referenceName: d.name };
  const newest = { orderBy: 'created', order: 'desc', limit: 1 } as const;
  const [one] = (await fyo.db.getAllRaw(AGENT_APPROVAL, {
    fields: ['name'],
    filters: { ...of, status: 'approved', action: 'submit' },
    ...newest,
  })) as { name: string }[];
  if (one) return { ...none, approval: one.name };
  const [item] = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ['batch'],
    filters: of,
    ...newest,
  })) as { batch: string }[];
  return item ? { ...none, batch: item.batch } : none;
}

/* ---- the check ---- */

const pause = (ms: number) =>
  new Promise<void>((done) => (ms ? setTimeout(done, ms) : setImmediate(done)));

/** Raised when the server stops: a check that runs beside it ends there. */
let stops = 0;
export function stopBooksCheck(): void {
  stops++;
}
class Stopped extends Error {}

/**
 * `wait`: beside the other requests, in the company's queue for one piece
 * after the other, so that no act runs meanwhile and none waits long. Without
 * it: for an act that has the queue until it ends.
 */
export async function compareBooks(
  fyo: Fyo,
  wait: boolean
): Promise<{ state: LedgerChecked['state']; found: Found | null }> {
  const now = stops;
  const piece = async <T>(work: () => Promise<T>): Promise<T> => {
    if (!wait) return await work();
    if (now !== stops) throw new Stopped();
    return await serialized(work);
  };
  const steps = await piece(async () => {
    const { readOnly } = await companyCopy(fyo);
    return fyo.db.ledgerSteps(wait, !readOnly);
  });
  let end: LedgerChecked | null = null;
  while (!end) {
    let halfDone = false;
    // eslint-disable-next-line @typescript-eslint/require-await
    end = await piece(async () => {
      const from = Date.now();
      while (!halfDone && Date.now() - from < AT_A_TIME_MS) {
        const step = steps.next();
        if (step.done) return step.value;
        halfDone = step.value;
      }
      return null;
    });
    if (!end) await pause(halfDone ? 50 : 0);
  }
  let damaged = false;
  if (end.state !== 'none')
    for (const table of await piece(() => fyo.db.tablesOfFile())) {
      damaged ||= !!(await piece(() => fyo.db.quickCheck(table)));
      await pause(0);
    }
  const checked = end;
  const gathered = await gather(checked.findings);
  const found = await piece(() => whatIsOpen(fyo, checked, gathered, damaged));
  return { state: checked.state, found };
}

async function whatIsOpen(
  fyo: Fyo,
  { interrupted, now }: LedgerChecked,
  gathered: Gathered,
  damaged: boolean
): Promise<Found | null> {
  const at = new Date().toISOString();
  const last = lastOf(fyo, await historyOf(fyo), await settingOf(fyo));
  const found = foundOf(gathered, last, at, damaged);
  if (!found) return null;
  const account = await oneAccount(fyo, gathered.perhapsOneAccount);
  return {
    ...found,
    now,
    ...(account ? { account } : {}),
    ...(interrupted ? { interrupted: true as const } : {}),
  };
}

const OTHER = {
  emptied: 'recordGone',
  link: 'recordChanged',
  act: 'notByOwner',
  triggers: 'triggers',
  tables: 'tables',
} as const;

/** A day that a period can be compared with; else empty. */
const dayOf = (date: string): string => {
  const [day] = /^\d{4}-\d{2}-\d{2}$/.exec(date) ?? [''];
  const at = new Date(`${day}T00:00:00Z`);
  return !isNaN(+at) && at.toISOString().startsWith(day) ? day : '';
};
/** Empty is before every day. */
const earliest = (days: string[]): string => [...days].sort()[0];

const nameOf = (d: Pick<ChangedOutside, 'schemaName' | 'name'>) =>
  JSON.stringify([d.schemaName, d.name]);

type RowFound = Extract<LedgerFinding, { row: string }>;
/** One document's rows, or those that name none. */
interface FoundOfOne {
  name: string | null;
  basic?: BasicKind;
  /** The day that Pacioli wrote; of rows only another program wrote, theirs. */
  date: string;
  rows: RowFound[];
}
interface Gathered {
  of: Map<string, FoundOfOne>;
  /** The latest first. */
  sorted: FoundOfOne[];
  other: Set<BooksCheckOther>;
  days: Set<string>;
  /** Some of the ledger rows, where one renamed account may explain all. */
  perhapsOneAccount: string[] | null;
}

const less = (a: string, b: string) => (a < b ? -1 : Number(a > b));
type Sorted = Pick<ChangedOutside, 'date' | 'name' | 'basic'>;
/** The basics before them: they can move every figure, and have no date. */
const latestFirst = (a: Sorted, b: Sorted) =>
  Number(!a.basic) - Number(!b.basic) ||
  less(b.date, a.date) ||
  less(a.name ?? '', b.name ?? '');
/** What Pacioli wrote; of rows that only another program wrote, what they say. */
const daysOf = (rows: RowFound[]) => {
  const written = rows.filter((f) => f.what !== 'added');
  return (written.length ? written : rows).map((f) => dayOf(f.date));
};

/** So many documents, and one account: it was perhaps only renamed. */
const MANY = 5;

/**
 * By document. Another program can have changed every row there is, so this
 * lets the others go first too; it reads nothing.
 */
async function gather(findings: LedgerFinding[]): Promise<Gathered> {
  let from = Date.now();
  const breathe = async () => {
    if (Date.now() - from < AT_A_TIME_MS) return;
    await pause(0);
    from = Date.now();
  };
  const of: Gathered['of'] = new Map();
  const other: Gathered['other'] = new Set();
  const days: Gathered['days'] = new Set();
  const changed: string[] = [];
  let onlyChanged = true;
  for (const f of findings) {
    await breathe();
    if (!('row' in f)) {
      other.add(OTHER[f.what]);
      continue;
    }
    const key = nameOf(f);
    const one: FoundOfOne = of.get(key) ?? {
      ...{ name: f.name, date: '', rows: [] },
      ...(isBookTable(f.table) ? { basic: BASIC_KINDS[f.table] } : {}),
    };
    one.rows.push(f);
    of.set(key, one);
    days.add(dayOf(f.date)).add(dayOf(f.now ?? f.date));
    onlyChanged &&= f.what === 'changed' && f.table === 'AccountingLedgerEntry';
    if (onlyChanged) changed.push(f.row);
  }
  for (const one of of.values()) {
    await breathe();
    one.date = earliest(daysOf(one.rows));
  }
  const nth = Math.ceil(changed.length / 500);
  return {
    ...{ of, other, days },
    sorted: [...of.values()].sort(latestFirst),
    perhapsOneAccount:
      onlyChanged && of.size >= MANY
        ? changed.filter((_, i) => i % nth === 0)
        : null,
  };
}

/** Which part of its document a row is. */
function partOf({ table, schemaName }: RowFound): ChangedOutside['rows'][0] {
  if (table === 'AccountingLedgerEntry') return 'ledger';
  if (table === 'StockLedgerEntry') return 'stock';
  if (table === 'TaxSummary') return 'tax';
  return table === schemaName ? 'document' : 'lines';
}

/** One document of all its rows that were found. */
function documentOf(
  { rows, date, basic }: FoundOfOne,
  at: string,
  last: Last | null,
  known: KeptOutside | undefined
): KeptOutside {
  const [{ schemaName, name }] = rows;
  const was = daysOf(rows);
  const is = rows
    .map((f) => dayOf(f.now ?? f.date))
    .filter((d) => !was.includes(d));
  const columns = rows.flatMap((f) =>
    (f.columns ?? []).map((c) => `${f.table}.${c}`)
  );
  return {
    ...{ schemaName, name, date },
    ...(basic
      ? {
          basic,
          columns: [...new Set(columns)].sort(),
          at: rows
            .slice(0, ROWS_OF_ONE)
            .map(({ what, table, row, by }) => ({ what, table, row, by })),
        }
      : {}),
    ...(is.length ? { now: earliest(is) } : {}),
    // Also a day that an earlier check found it on: it isn't explained yet.
    first: earliest([...was, ...is, ...(known ? [known.first] : [])]),
    what: [...new Set(rows.map((f) => f.what))],
    rows: [...new Set(rows.map((f) => partOf(f)))],
    since: known?.since ?? at,
    ...(known
      ? known.without && { without: known.without }
      : last && { without: last.at }),
  };
}

function foundOf(
  { of, sorted, other: found, days }: Gathered,
  last: Last | null,
  at: string,
  damaged: boolean
): Found | null {
  const before = last?.found ?? null;
  const other = new Set<BooksCheckOther>([...(before?.other ?? []), ...found]);
  if (damaged) other.add('damaged');
  const known = new Map(before?.documents.map((d) => [nameOf(d), d]));
  // Open until the owner explains it, also when it is as before by now.
  const back = [...known.entries()]
    .filter(([key]) => !of.has(key))
    .map(([, d]): KeptOutside => {
      // The day that it stood on for a time stays in `first`.
      const { now: _, at: _at, columns: _columns, ...asWritten } = d;
      return { ...asWritten, what: ['backAgain'] };
    });
  const count = sorted.length + back.length;
  if (!count && !other.size) return null;
  const documents = [...sorted.slice(0, KEPT), ...back]
    .sort(latestFirst)
    .slice(0, KEPT)
    .map((d) =>
      'since' in d ? d : documentOf(d, at, last, known.get(nameOf(d.rows[0])))
    );
  const basics = [...sorted, ...back].filter((d) => d.basic).length;
  const months = [...days].filter(Boolean).map((d) => d.slice(0, 7));
  return {
    since: before?.since ?? at,
    // Those beyond the first can't be told from new ones: never fewer.
    count: Math.max(count, before?.count ?? 0),
    ...(basics || before?.basics
      ? { basics: Math.max(basics, before?.basics ?? 0) }
      : {}),
    documents,
    months: [...new Set([...months, ...(before?.months ?? [])])].sort(),
    ...(before?.unnamed || [...of.values(), ...back].some((d) => !d.name)
      ? { unnamed: true as const }
      : {}),
    ...(before?.undated || days.has('') ? { undated: true as const } : {}),
    other: [...other],
  };
}

async function oneAccount(
  fyo: Fyo,
  rows: string[] | null
): Promise<string | null> {
  if (!rows) return null;
  const now = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account'],
    filters: { name: ['in', rows] },
  })) as { account: string | null }[];
  const accounts = new Set(now.map((r) => r.account));
  return accounts.size === 1 ? [...accounts][0] : null;
}

/**
 * Of the request's company. One at a time; who asks meanwhile gets the one
 * that runs. Never await it in a request: it takes its places in the queue
 * after that request, not within it.
 */
export function runBooksCheck(fyo: Fyo): Promise<void> {
  const now = running.get(fyo);
  if (now) return now;
  const run = afterThisAct(() => check(fyo))
    .catch(async (error: Error) => {
      if (error instanceof Stopped) return;
      // The company was closed in the middle of it.
      await pause(50);
      if (!fyo.db.isConnected) return;
      // Said on the page too: it isn't the same as nothing found.
      failures.set(fyo, new Date().toISOString());
      // eslint-disable-next-line no-console
      console.error('[pacioli] the check of the ledger did not end:', error);
    })
    .finally(() => running.delete(fyo));
  running.set(fyo, run);
  return run;
}

async function check(fyo: Fyo): Promise<void> {
  await pause(0);
  const act = await serialized(async () => {
    await noteEnd(fyo, { now: true });
    return settingOf(fyo);
  });
  const { state, found } = await compareBooks(fyo, true);
  // While it is off no row was compared: that is no check without a finding.
  if (state !== 'on' && !found) return;
  await serialized(async () => {
    // The owner turned it off or started it again meanwhile.
    if ((await settingOf(fyo)) !== act) return;
    await keep(fyo, found);
  });
}

/** In the write queue. */
export async function keep(fyo: Fyo, found: Found | null): Promise<void> {
  const text = found ? JSON.stringify(found) : '';
  const same = found && (await lastText(fyo)) === text;
  // Another program changed rows: what a page shows may be old (issue 284).
  if (found && !same) renewBooksMark(fyo);
  try {
    // Nothing is written into a copy that is only read, and no link into a
    // record that is gone.
    const { state } = await historyOf(fyo);
    if (state === 'on' && !(await companyCopy(fyo)).readOnly) {
      await withDbTransaction(fyo, () =>
        fyo.db.ledgerChecked(same ? SAME : text)
      );
      lastChecks.delete(fyo);
      histories.delete(fyo);
      return;
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[pacioli] the check was not kept in the file:', error);
  }
  const at = new Date().toISOString();
  lastChecks.set(fyo, { act: await settingOf(fyo), at, found });
  histories.delete(fyo);
}

/**
 * Before the books are closed up to a day, in the write queue: compares once
 * more, and gives what is open up to that day, to be kept with the closing.
 * `seen`: what whoever closes was shown. The owner decides; but not unseen.
 */
export async function openAtClosing(
  fyo: Fyo,
  upTo: string,
  seen: unknown,
  by: 'human' | 'delegate'
): Promise<ChangedAtClosing | null> {
  await noteEnd(fyo, { now: true });
  if ((await booksCheck(fyo)).state === 'on')
    await keep(fyo, (await compareBooks(fyo, false)).found);
  const { view, open, ends } = await booksState(fyo);
  if (!open) return null;
  const documents = open.documents.filter((d) => d.first <= upTo);
  const months = open.months.filter((m) => m <= upTo.slice(0, 7));
  const more = open.count > open.documents.length;
  // Beyond those that are kept by name, only the months are known.
  const beyond = more && !!(months.length || open.undated);
  if (!documents.length && !beyond && !open.other.length) return null;
  const basics = documents.filter((d) => d.basic).length;
  const kept: ChangedAtClosing = {
    // One in these months, and not among those that are kept by name.
    count: documents.length || Number(beyond),
    ...(basics ? { basics } : {}),
    ...(more ? { atLeast: true as const } : {}),
    unnamed: documents.some((d) => !d.name),
    // For good, in the approver log: without who a customer is.
    documents: documents
      .slice(0, SHOWN)
      .map(asShown)
      .map((d) => (isById(d) ? { ...d, name: null } : d)),
    months,
    other: open.other,
    ...(ends.length ? { ends } : {}),
  };
  const refuse = (then: string, details: object) =>
    new AgentToolError(
      'CONFLICT',
      `${changedWords(kept)} ${then} Nothing was changed.`,
      { ...details, count: kept.count, months }
    );
  if (by !== 'human')
    throw refuse(
      'Only the owner closes a period while that is open: they look at the page Changes outside Pacioli first.',
      { reason: 'OWNER_CLOSES' }
    );
  if (seen !== view.seen)
    throw refuse(
      "The period isn't closed: look at the page Changes outside Pacioli first, then decide.",
      { reason: 'BOOKS_CHANGED', seen: view.seen }
    );
  return kept;
}

/* ---- what the agent is told ---- */

/** Said with every result, also with an empty one. */
export const notProven = (withDocuments: boolean): string[] => [
  withDocuments
    ? "It looks at documents (invoices, bills, payments, journal entries, goods received and sent, stock movements, with their lines and tax), at their ledger and stock rows, and at what figures are read by: accounts, tax rates, customers and suppliers, addresses, items, bank lines, the owner's decisions about taxes, until when the books are closed, and the settings that returns use. Drafts, attached files, orders, quotes, price lists, approvals and rules, and sign-ins aren't compared. It doesn't show that a return is right: a document that was entered wrongly is no finding."
    : 'It looks at ledger and stock rows only. Invoices, bills and entries themselves are not checked: their dates, lines, tax and what is still owed. The VAT return uses them, so a check without a finding does not show that a return is right. The owner can have them recorded as well, on the page Changes outside Pacioli.',
  withDocuments
    ? 'A supplier’s bank account is compared only where it stands in an address or in a document, not in a file.'
    : 'Nor are accounts, tax rates, customers, suppliers, bank lines, the period lock and the settings, or a supplier’s bank account kept in an address, a note or a file.',
  "It doesn't notice when the whole data folder was put back from a backup, a company file that was changed on another computer, somebody who can write in Pacioli's data folder, or somebody who knows how the record is made and adds an entry to both.",
];

const at = (iso: string | null) =>
  iso ? `${iso.slice(0, 16).replace('T', ' ')} UTC` : 'a time not known';
/**
 * As they are told, earliest first. Only a note that can't be read comes last
 * where the newer file is there again: it says what else may be missing.
 */
function inOrder(ends: EndFinding[]): EndFinding[] {
  const isNote = (e: EndFinding) => e.kind === 'noteUnreadable';
  return ends.some((e) => e.back)
    ? [...ends.filter((e) => !isNote(e)), ...ends.filter(isNote)]
    : ends;
}
/**
 * What the note of the record's end found, in one or two sentences; `all` that
 * it found, as one may add to another.
 */
export function endWords(e: EndFinding, all: EndFinding[]): string {
  const { kind, from, until, seen, back } = e;
  // The newer file is there again: nothing of what the finding says is lacking.
  if (back)
    return `On ${at(
      seen
    )} Pacioli noticed that the company file wasn't the one it last wrote. Since ${at(
      back
    )} the newer one is there again. What was entered only in the older one in between isn't in it: that is to be entered again before the owner accepts.`;
  const words = {
    lastMissing: `The company file lacks what Pacioli wrote from ${at(
      from
    )} to ${at(
      until
    )}. An older copy may have been put in its place, or its last entries were taken out. What is missing can have earlier dates, so any month can be concerned.`,
    otherWay: `This isn't the company file that Pacioli last wrote on ${at(
      until
    )}. An older copy may have been put in its place and worked in, or its entries were changed. Something posted before ${at(
      until
    )} may be missing.`,
    beforeRecord: `This company file has nothing of the record that Pacioli last wrote on ${at(
      until
    )}. It is probably a copy from before the record was turned on. What was posted since that copy is missing.`,
    noteUnreadable: all.some((x) => x.back)
      ? "Pacioli also can't read what it noted beside the company file about the last entry, as can happen after a power cut. So other entries may be missing as well: compare the last entries with your documents before the owner accepts."
      : "Pacioli can't read what it noted beside the company file about the last entry. That can happen after a power cut. Whether something is missing isn't known: compare the last entries with your documents.",
  };
  return words[kind];
}

/** Of documents only when each of them is one. */
export function manyChanged(v: {
  count: number;
  basics?: number;
  unnamed: boolean;
  atLeast?: true;
}): string {
  const { basics = 0 } = v;
  const least = v.atLeast ? 'At least ' : '';
  const ofBasics = `${basics} of the entries that figures are read by (accounts, tax rates, customers, settings and the like) ${
    basics === 1 ? 'was' : 'were'
  } changed`;
  if (basics && basics >= v.count) return `${least}${ofBasics}`;
  if (basics)
    return `${manyChanged({
      ...v,
      basics: 0,
      count: v.count - basics,
    })}, and ${ofBasics}`;
  const one = v.count === 1;
  const what = v.unnamed
    ? one
      ? 'finding: a row was'
      : 'findings: rows were'
    : one
    ? 'document was'
    : 'documents were';
  return `${least}${v.count} ${what} changed`;
}

function changedWords(
  v: Parameters<typeof manyChanged>[0] & {
    months: string[];
    other: BooksCheckOther[];
    ends?: EndFinding[];
  }
): string {
  const ends = v.ends ?? [];
  const isElse =
    v.count > 0 || v.other.some((o) => !ends.some((e) => e.kind === o));
  return [
    ...(isElse ? [rowWords(v)] : []),
    ...ends.map((e) => endWords(e, ends)),
  ].join(' ');
}
function rowWords(
  v: Parameters<typeof manyChanged>[0] & { months: string[] }
): string {
  const which = v.months.length ? ` (${v.months.slice(-6).join(', ')})` : '';
  const what = v.count ? manyChanged(v) : 'Something was changed';
  return `${what} in the company file outside Pacioli${which}.`;
}

export async function booksChanged(fyo: Fyo): Promise<BooksChanged | null> {
  const v = await booksCheck(fyo);
  if (!isOpen(v)) return null;
  return {
    documents: v.count - v.basics,
    ...(v.basics ? { basics: v.basics } : {}),
    months: v.months,
    ...(v.undated ? { undated: true as const } : {}),
    say: `${changedWords({
      ...v,
      ends: v.end.findings,
    })} Call get_books_check, tell the owner, and say it with any figure that you take from these books.`,
  };
}
