/**
 * Issue 284: with its figures an answer brings the mark of the books that they
 * were read at (agent-tools/booksMark.ts), "posted.all". Who loads a page
 * keeps the marks that came with its own answers.
 */
export const known = {
  /** The newest mark there is. */
  latest: '',
  /** How many came with an answer. */
  seen: 0,
};
type Marks = Set<string>;
const listening = new Set<Marks>();
/** Whose request it is that starts now. */
let asking: Marks | null = null;

/**
 * Called as a request starts (lib/api.ts); what it gives is told of the mark
 * that the answer brings. A request that a load makes only after another one
 * was answered can't be told apart: it counts for every load that is waiting,
 * so a page is then read once too often, never too seldom.
 */
export function markFor(): (mark: string | null | undefined) => void {
  const mine = asking;
  return (mark) => {
    if (!mark) return;
    known.latest = mark;
    known.seen++;
    for (const marks of mine ? [mine] : listening) marks.add(mark);
  };
}

/** `ask`, with the marks that its answers brought. */
export async function withMarks<T>(
  ask: () => Promise<T>
): Promise<{ out: T; marks: ReadonlySet<string> }> {
  const marks: Marks = new Set();
  listening.add(marks);
  try {
    asking = marks;
    let answer: Promise<T>;
    try {
      answer = ask();
    } finally {
      asking = null;
    }
    return { out: await answer, marks };
  } finally {
    listening.delete(marks);
  }
}

/** `drafts`: the page shows documents that aren't posted, too. */
export const isOther = (a: string, b: string, drafts: boolean): boolean =>
  drafts ? a !== b : a.split('.')[0] !== b.split('.')[0];
