/**
 * Issue 303: the database answers without ever letting go of the process, so
 * thousands of documents would be one piece of work, and nobody else would be
 * answered until its end. An act that has a company's write queue therefore
 * gives the others a moment now and then: before a statement
 * (server/oneQueue.ts), and where much is worked out without one.
 *
 * One moment for all who ask meanwhile, so what was asked for together goes on
 * in the same order. Only a server switches it on.
 */
let every = Infinity;
let last = 0;
let next: Promise<void> | null = null;
let without = 0;
let meanwhile: (() => Promise<void>) | null = null;

/**
 * How long others may wait at most, in ms; nothing: no moments. For a spec:
 * what to do in each one, before it ends.
 */
export function giveMoments(ms = Infinity, during = meanwhile): void {
  every = ms;
  meanwhile = during;
}

/**
 * A short piece that nobody comes in between, for the end of an act only
 * (readAgain): it takes the moments from every company's act.
 */
export async function inOnePiece<T>(run: () => Promise<T>): Promise<T> {
  without++;
  try {
    return await run();
  } finally {
    without--;
  }
}

/** To wait for, or undefined: go on. */
export function moment(): Promise<void> | undefined {
  if (without) return undefined;
  if (next) return next;
  if (performance.now() - last < every) return undefined;
  next = new Promise((done) => {
    setImmediate(() => {
      const end = () => {
        next = null;
        last = performance.now();
        done();
      };
      if (meanwhile) void meanwhile().finally(end);
      else end();
    });
  });
  return next;
}

/**
 * One after another, in their order. Started all at once, they would wait for
 * one moment and then all go on together.
 */
export async function oneByOne<I, O>(
  items: readonly I[],
  run: (item: I) => Promise<O>
): Promise<O[]> {
  const out: O[] = [];
  for (const item of items) {
    const wait = moment();
    if (wait) await wait;
    out.push(await run(item));
  }
  return out;
}

/** All its steps in one go. */
export function atOnce<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** Work without the database, step by step, with a moment where it is due. */
export async function withMoments<T>(steps: Generator<void, T>): Promise<T> {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    const wait = moment();
    if (wait) await wait;
  }
}
