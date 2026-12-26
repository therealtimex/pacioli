import { AsyncLocalStorage } from 'async_hooks';
import {
  assertCompanyKnown,
  CompanyContext,
  currentCompany,
  currentCompanyId,
  MAIN_COMPANY,
} from './companyContext';

/**
 * All tool executions run one at a time. fyo documents are read-modify-write
 * (e.g. an invoice's outstanding amount), so two interleaved writes could
 * both pass validation against the same stale value; reads are queued too so
 * they never observe a half-applied write.
 */
// #46 P1: one queue per company (the request's, `main` outside a request),
// so one company's writes never wait on another's; with one company there
// is one queue, as before.
const queues = new Map<string, Promise<unknown>>();

/** A place in a company's write queue, and the one that it was taken in. */
interface Place {
  company: string;
  open: boolean;
  within: Place | undefined;
  /** One that takes in what is queued within it (inOneTurn): the last. */
  last: Promise<unknown> | null;
  /**
   * The act has ended, and the server still reads its file (`actEnds`). What
   * nobody waited for and is queued only now comes after it, not within it.
   */
  isOver: boolean;
}
const held = new AsyncLocalStorage<Place>();
/** The nearest place that this code still has in such a company. */
function placeHeld(
  is: (company: string, place: Place) => boolean
): Place | undefined {
  let p = held.getStore();
  while (p && !(p.open && is(p.company, p))) p = p.within;
  return p;
}
/** And whose act still goes on: around a step that is over it may. */
const actHeld = (is: (company: string) => boolean): Place | undefined =>
  placeHeld((company, place) => !place.isOver && is(company));
/** Whether this code has the company's write queue. */
export const hasWriteQueue = (company = currentCompanyId()): boolean =>
  !!placeHeld((c) => c === company);

/** Whether this code has any company's. */
export const hasAnyWriteQueue = (): boolean => !!placeHeld(() => true);

/** Issue 303: who has a company's queue, and who has it or waits for it. */
const having = new Map<string, number>();
const inLine = new Map<string, number>();
const count = (of: Map<string, number>, company: string, by: 1 | -1) =>
  of.set(company, (of.get(company) ?? 0) + by);
const since = new Map<string, number>();
/** How long the act that has this company's queue has gone on, in ms; or 0. */
export const actTime = (company: string): number =>
  isQueueHeld(company) ? performance.now() - since.get(company)! : 0;
/** Whether anybody has this company's write queue now. */
export const isQueueHeld = (company: string): boolean =>
  (having.get(company) ?? 0) > 0;

/**
 * Waits until no act runs or is in line in any company, at most so long (ms).
 * For a stop: a small act ends properly, and a long one is cut.
 */
export async function untilActsEnd(ms: number): Promise<void> {
  const from = performance.now();
  while (
    [...inLine.values()].some((n) => n > 0) &&
    performance.now() - from < ms
  )
    await new Promise((done) => setTimeout(done, 10));
  // Its answer goes out.
  await new Promise((done) => setImmediate(done));
}

let actBegins: ((company: CompanyContext) => Promise<void>) | null = null;
/** Runs before each act, once it has its company's queue. */
export function atStartOfActs(run: typeof actBegins): void {
  actBegins = run;
}
let actEnds: ((company: CompanyContext) => Promise<void>) | null = null;
/** Runs after each act, before its company's queue goes to the next. */
export function atEndOfActs(run: typeof actEnds): void {
  actEnds = run;
}

/**
 * Issue 401: something that breaks the queue's rules, so a write could be
 * undone with another one or an act wait for ever. Tests refuse it
 * (tests/harness/isolate.ts); in use the log says so, and it goes on.
 */
export function againstTheQueue(what: string): void {
  const error = new Error(what);
  // eslint-disable-next-line no-console
  console.error('[pacioli]', error);
  const refuse = Symbol.for('pacioli.test.refuseUnqueuedWrites');
  if ((globalThis as Record<symbol, unknown>)[refuse]) throw error;
}

/**
 * Issue 360: runs `fn` in one place of the queue, together with everything
 * that it queues itself, in that order. A route's handler queues its own
 * writes; run again as part of a larger act, nothing else may come between.
 */
export function inOneTurn<T>(fn: () => Promise<T>): Promise<T> {
  return serialized(async () => {
    const place = held.getStore()!;
    place.last = Promise.resolve();
    try {
      return await fn();
    } finally {
      // What is queued while the last one ends is within it too.
      for (let last = null; last !== place.last; ) await (last = place.last);
      place.last = null;
      place.isOver = true;
    }
  });
}

/**
 * Issue 361: what goes on after the act that starts it. Its own places in the
 * queue come behind that act, not within it.
 */
export const afterThisAct = <T>(run: () => T): T => held.exit(run);

export function serialized<T>(work: () => Promise<T>): Promise<T> {
  assertCompanyKnown('A queued write');
  return queued(work);
}

/**
 * Issue 303: `serialized` for one company's act on another: it never waits.
 * Null: somebody has that queue or is in line for it.
 */
export function ifQueueIsFree<T>(work: () => Promise<T>): Promise<T> | null {
  return inLine.get(currentCompanyId()) ? null : serialized(work);
}

/** `work` in a place of its own. `isWithin`: this code already has one there. */
async function inPlace<T>(
  company: string,
  isWithin: boolean,
  work: () => Promise<T>
): Promise<T> {
  const place: Place = {
    company,
    open: true,
    within: held.getStore(),
    last: null,
    isOver: false,
  };
  if (!isQueueHeld(company)) since.set(company, performance.now());
  count(having, company, 1);
  try {
    return await held.run(place, async () => {
      const context = currentCompany();
      if (!isWithin && context) await actBegins?.(context);
      try {
        return await work();
      } finally {
        place.isOver = true;
        // What it did is done, whatever happens here.
        if (!isWithin && context)
          await actEnds?.(context).catch((error) =>
            // eslint-disable-next-line no-console
            console.error('[pacioli] after an act:', error)
          );
      }
    });
  } finally {
    place.open = false;
    count(having, company, -1);
  }
}

async function queued<T>(work: () => Promise<T>): Promise<T> {
  const company = currentCompanyId();
  const mine = actHeld((c) => c === company);
  const fn = () => inPlace(company, !!mine, work);
  if (mine?.last) {
    const next = mine.last.then(fn, fn);
    mine.last = next.catch(() => undefined);
    return await next;
  }
  if (mine) {
    // Behind itself it would wait for ever, and all that comes after it.
    againstTheQueue(`A place in ${company}'s write queue inside another one`);
    // Not `fn`: testPostingTools follows whose work it is through this call.
    return await inPlace(company, true, work);
  }
  // Only main's requests act in other companies (the owner's list of them):
  // the other way round at the same time, both would wait for ever.
  const other = actHeld((c) => c !== MAIN_COMPANY);
  if (other) {
    const what = `${other.company} has its write queue and waits for ${company}'s`;
    againstTheQueue(what);
    // Issue 303: refused in use too, since two companies' acts now do run at
    // the same time.
    throw new Error(what);
  }
  count(inLine, company, 1);
  const run = (queues.get(company) ?? Promise.resolve()).then(fn, fn);
  queues.set(
    company,
    run.catch(() => undefined)
  );
  try {
    return await run;
  } finally {
    count(inLine, company, -1);
  }
}
