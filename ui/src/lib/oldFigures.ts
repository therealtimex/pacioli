/**
 * Issue 284: the agent posts while somebody looks at a page with figures. The
 * page asks now and then whether the books are still those that its figures
 * were read from, and says so if they aren't. No figure moves by itself, as
 * somebody may be copying it: the person reads the page again when they like.
 *
 * Only the tab in front asks, and nobody is told what changed or by whom.
 * Whoever has just read again isn't told anew for two minutes. While a large
 * batch posts, one line stays, and is said once more when the batch has ended.
 */
import { nextTick, reactive, ref } from 'vue';
import { isRefusal } from './apiError';
import { isOther, known } from './booksMark';
import { focusAfter } from './focusHeading';
import { hasTyped, openMarks, pageOpened, readNow } from './pageLook';
import { t } from './session';
import { api, token } from './useApi';

export const ASK_MS = 30_000;
export const NOT_AGAIN_MS = 120_000;
const WAIT_MS = 10_000;

export const oldFigures = reactive({
  shown: false,
  reading: false,
  /** Pacioli gave no answer when it was read again: the figures stayed. */
  failed: false,
  /** The question before typed answers are dropped. */
  asks: false,
  /** The page is scrolled past the line: OldFiguresCue says it too. */
  outOfView: false,
  /** For a screen reader. */
  said: '',
});
/** Another number: the page is made anew (App.vue), so nothing typed stays. */
export const pageRound = ref(0);

/** A large batch was posting when the page was read again. */
let isPosting = false;
let notBefore = 0;
/** A part of the page has been loading since then. */
let waitsSince = 0;
let hasEnded = false;
/** The marks that the figures had when Pacioli gave no answer. */
let failedAt = '';
let page: unknown = null;
let sayRead = false;
/** The page that comes next is this one, made anew. */
let isAnew = false;

const isOld = () => {
  const { marks, drafts } = openMarks();
  return (
    !!known.latest && marks.some((mark) => isOther(mark, known.latest, drafts))
  );
};
const marksNow = () => String(openMarks().marks);
async function say(words: string) {
  oldFigures.said = '';
  await nextTick();
  oldFigures.said = words;
}

/** The line comes, or goes: after each read of the page and each asking. */
export function decide(): void {
  if (oldFigures.reading) {
    waitsSince = 0;
    return;
  }
  // Of loads that are read again side by side, the last one to end decides;
  // one that gets no answer doesn't keep the others from saying it for long.
  if (openMarks().loading) {
    waitsSince ||= Date.now();
    if (Date.now() - waitsSince < WAIT_MS) return;
  } else waitsSince = 0;
  const old = isOld();
  if (sayRead && openMarks().marks.length) {
    sayRead = false;
    void say(t('oldFigures.read'));
  }
  if (oldFigures.shown) {
    if (!old && !isPosting) oldFigures.shown = oldFigures.failed = false;
    else if (oldFigures.failed && failedAt !== marksNow()) {
      // Read since, on a return: they aren't as they were.
      oldFigures.failed = false;
      void say(t('oldFigures.line'));
    }
  } else if (old && Date.now() >= notBefore) {
    oldFigures.shown = true;
    void say(t('oldFigures.line'));
  }
}

async function ask(): Promise<void> {
  const { seen } = known;
  const { mark } = await api.booksMark(token());
  // An answer with figures came meanwhile: its mark is the newer one.
  if (seen === known.seen) known.latest = mark;
}
const isBusy = async () =>
  (await api.health().catch(() => null))?.busy === true;

/** Every half a minute (`watchOldFigures`), while such a page is there. */
export async function tick(): Promise<void> {
  if (document.visibilityState !== 'visible') return;
  if (oldFigures.reading || hasEnded || !openMarks().marks.length) return;
  if (oldFigures.shown && !isPosting) return;
  try {
    const wasPosting = isPosting;
    if (wasPosting && (await isBusy())) return;
    await ask();
    isPosting = false;
    if (wasPosting && isOld()) void say(t('oldFigures.line'));
    decide();
  } catch (error) {
    // A sign-in that ended: the next thing the person does says so.
    hasEnded = isRefusal(error);
  }
}

/** From the app's start (main.ts). */
export const watchOldFigures = () =>
  void setInterval(() => void tick(), ASK_MS);

/** The page is on screen. Another one than before starts afresh. */
export function begin(): void {
  if (page === pageOpened()) return;
  page = pageOpened();
  if (isAnew) return void (isAnew = false);
  Object.assign(oldFigures, {
    shown: false,
    reading: false,
    failed: false,
    asks: false,
    outOfView: false,
    said: '',
  });
  isPosting = hasEnded = sayRead = false;
  notBefore = waitsSince = 0;
}

async function wasRead() {
  isPosting = await isBusy();
  notBefore = Date.now() + NOT_AGAIN_MS;
}

/** The person wants the figures of now; `stays`: where they have scrolled. */
export async function readAgain(stays = false): Promise<void> {
  if (oldFigures.reading) return;
  if (hasTyped()) {
    oldFigures.asks = true;
    return;
  }
  const at = page;
  let old = false;
  oldFigures.reading = true;
  try {
    const answered = await readNow();
    if (at !== page) return;
    old = isOld();
    oldFigures.failed = old && !answered;
    failedAt = marksNow();
    if (!old) await wasRead();
  } finally {
    if (at === page) oldFigures.reading = false;
  }
  if (at !== page) return;
  // Also read, and something was posted between two of its answers; or they
  // typed meanwhile, and what they typed stayed.
  if (old)
    return void say(
      t(oldFigures.failed ? 'oldFigures.failed' : 'oldFigures.line')
    );
  oldFigures.shown = isPosting;
  void say(t('oldFigures.read'));
  if (!stays) void focusAfter('main h1');
}

/** What was typed goes: the page is made and read anew. */
export async function discardAndRead(): Promise<void> {
  oldFigures.asks = false;
  await wasRead();
  oldFigures.shown = isPosting;
  sayRead = isAnew = true;
  pageRound.value++;
  void focusAfter('main h1');
}
