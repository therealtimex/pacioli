/**
 * Task small75: an approval is given on the notes that this page showed. The
 * server marks them (agent-tools/notesShown.ts), takes an approval only while
 * they are the same, and the page then reads again and says what is new.
 */
import { nextTick, ref } from 'vue';
import { ApiError } from './api';

/** The server's mark; it goes back with an approval as it came. */
export interface NotesShown {
  own: string;
  /** The fields it is of. */
  fields?: string[];
  documents?: { schemaName: string; name: string; mark: string }[];
}
type Marked = { notesShown?: NotesShown } | null | undefined;

export interface NotesChanged {
  /**
   * `stopped`: an approval wasn't taken; `notRead`: likewise, and the page
   * couldn't be read again; `seen`: the page read itself again.
   */
  how: 'stopped' | 'notRead' | 'seen';
  /** The titles of the notices that weren't there, and of those that went. */
  came: string[];
  gone: string[];
  /** A batch's documents whose notes are others now. */
  documents: string[];
  /** No title came or went: a note has another text or figure. */
  inside: boolean;
}

/** The server's refusal of an approval whose notes are others by now. */
export const isNotesChanged = (err: unknown): boolean =>
  err instanceof ApiError &&
  ['NOTES_CHANGED', 'NOTES_NOT_SHOWN'].includes(
    String((err.details as { reason?: unknown } | null)?.reason)
  );

export function documentsChanged(was: Marked, is: Marked): string[] {
  const marks = (of: Marked) =>
    new Map(
      (of?.notesShown?.documents ?? []).map((d) => [
        `${d.schemaName}\0${d.name}`,
        d,
      ])
    );
  const [before, now] = [marks(was), marks(is)];
  return [...new Map([...before, ...now])]
    .filter(([k]) => before.get(k)?.mark !== now.get(k)?.mark)
    .map(([, d]) => d.name);
}

/** What the notices on the page are called, each once. */
const titles = (): string[] => [
  ...new Set(
    [...document.querySelectorAll('main .ui-notice-title')]
      .map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
  ),
];

/**
 * To the first note. A line above the decision knows where the whole of its
 * note stands, which may be a card; without one, to the first notice.
 */
export async function focusFirstNote(): Promise<void> {
  await nextTick();
  const jump = document.querySelector<HTMLElement>(
    '[data-test="notice-above-jump"]'
  );
  if (jump) return jump.click();
  const title = document.querySelector<HTMLElement>('main .ui-notice-title');
  if (!title) return;
  title.closest('.ui-notice')?.scrollIntoView({ block: 'center' });
  if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
  title.focus({ preventScroll: true });
}

/** `shown`: what the page shows. Take before it reads again, say after. */
export function useNotesChanged(shown: () => Marked) {
  const changed = ref<NotesChanged | null>(null);
  const take = () => ({ titles: titles(), read: shown() });
  /** `but`: titles that something else on the page already speaks of. */
  async function say(
    was: ReturnType<typeof take>,
    how: 'stopped' | 'seen',
    but: string[] = []
  ) {
    const is = shown();
    // Not read again: the page shows what it showed.
    if (how === 'stopped' && is === was.read) {
      changed.value = {
        how: 'notRead',
        came: [],
        gone: [],
        documents: [],
        inside: false,
      };
      return;
    }
    const documents = documentsChanged(was.read, is);
    const other =
      Boolean(was.read?.notesShown && is?.notesShown) &&
      (documents.length > 0 ||
        was.read?.notesShown?.own !== is?.notesShown?.own);
    // Read again and the same, or decided by now: nothing to say.
    if (!other && how === 'seen') return;
    await nextTick();
    const now = titles();
    const rest = (all: string[], than: string[]) =>
      all.filter((x) => !than.includes(x) && !but.includes(x));
    const [came, gone] = [rest(now, was.titles), rest(was.titles, now)];
    if (but.length && !came.length && !gone.length) return;
    const inside = other && !came.length && !gone.length;
    // Read again twice by itself: perhaps nobody has read the first line.
    const before = how === 'seen' ? changed.value : null;
    const both = (a: string[], b: string[]) => [...new Set([...a, ...b])];
    changed.value = {
      how,
      came: both(before?.came.filter((x) => now.includes(x)) ?? [], came),
      gone: both(before?.gone.filter((x) => !now.includes(x)) ?? [], gone),
      documents: both(before?.documents ?? [], documents),
      inside: inside || Boolean(before?.inside),
    };
  }
  return { changed, take, say };
}
