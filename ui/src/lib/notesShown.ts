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
  documents?: { schemaName: string; name: string; mark: string }[];
}
type Marked = { notesShown?: NotesShown } | null | undefined;

export interface NotesChanged {
  /** `stopped`: an approval wasn't taken; `seen`: the page read again. */
  how: 'stopped' | 'seen';
  /** The titles of the notices that weren't there, and of those that went. */
  came: string[];
  gone: string[];
  /** A batch's documents whose notes are others now. */
  documents: string[];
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

/** `shown`: what the page shows. Take before it reads again, say after. */
export function useNotesChanged(shown: () => Marked) {
  const changed = ref<NotesChanged | null>(null);
  const take = () => ({ titles: titles(), read: shown() });
  /** `but`: titles that something else on the page already speaks of. */
  async function say(
    was: ReturnType<typeof take>,
    how: NotesChanged['how'],
    but: string[] = []
  ) {
    const is = shown();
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
    changed.value = { how, came, gone, documents };
  }
  return { changed, take, say };
}
