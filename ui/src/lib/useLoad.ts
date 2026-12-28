/**
 * Loading state for a page: data, error message, loading flag, reload.
 *
 * The data shown is always the answer to the latest request: a new load
 * clears what the previous one showed (so a document that is not found never
 * leaves the last document on screen under the new name), and an answer to
 * an earlier request that arrives late is dropped.
 *
 * `load({ keep: true })` reloads the same thing after an action: what's
 * shown stays until the answer comes (tools-verify2 r72: a cleared list
 * unmounted Companies' shown key, and the focus meant for it, while the
 * list reloaded). If the reload fails, the error shows above what was there.
 *
 * #80: a till wait stays mounted while the same source is read again. A
 * page whose document can change (another session's name, say) must pass
 * `source`, its key: without one every load counts as the same source, and
 * a different document would show the previous one's wait until answered.
 * `keep` is about the data, `source` about the wait: they don't interact.
 *
 * ui r142 (verifier-2, ui-verify2 r98): a load runs only while the route is
 * the one the page was made on. Leaving a report page whose period is in
 * the address emptied the query first, so its watcher read once more, for
 * the default period: a read nobody made, in #95's read log. A page that
 * serves several routes (NewInvoice) changes route while mounted, so it
 * must not use useLoad (pinned in testUiR142). Outside a router: no guard.
 *
 * Issue 284: `again()` reads the same once more for a person who comes back
 * to the page (lib/lookAgain.ts). It gives what shows the answer, or nothing:
 * where nothing changed, `false` where Pacioli gave no answer (what is shown
 * stays, without a word), and where a load began meanwhile, which is the newer one.
 * An answer that refuses it, such as not found, is shown as a load does, and
 * what is shown as an error is asked again on the next return. On a page
 * with figures (lib/pageLook.ts) every load is read again like this; not one
 * made with `stays`, whose answer fills in a form. `figures`: on a page that
 * reads again by itself on a return, this load is the one with its figures.
 */
import {
  getCurrentInstance,
  getCurrentScope,
  inject,
  onScopeDispose,
  ref,
  watch,
} from 'vue';
import { routeLocationKey } from 'vue-router';
import type { Ref } from 'vue';
import { isRefusal } from './apiError';
import { withMarks } from './booksMark';
import type { Read } from './lookAgain';
import { justRead, usePageLook } from './pageLook';
import { session } from './session';
import { handleError } from './useApi';
import { tillWaitOf } from './tillWait';
import type { TillWait } from './tillWait';

/**
 * ui r145 (milestone-verify v0.4.8 r2, R2): the company is still being
 * loaded after a sign-in or a reload: its zone (so today), then its view
 * (so the fiscal year). A page's default period or date taken meanwhile is
 * the browser's: near New Year another year, read and then read again in
 * the company's (#95's read log).
 */
export const companyPending = () =>
  session.zoneLoading || session.companyLoading;

export function useLoad<T>(
  fn: () => Promise<T>,
  source?: () => unknown,
  { stays = false, figures = false } = {}
) {
  const data = ref<T | null>(null) as Ref<T | null>;
  const error = ref('');
  /** #79: a till's refusal (a wait, said in the till's words), else null. */
  const wait = ref<TillWait | null>(null);
  const loading = ref(false);
  let latest = 0;
  /** The marks of the books that what is shown was read at. */
  let marks: ReadonlySet<string> = new Set();
  /** The answer was that there is nothing: that is read again, too. */
  let isNothing = false;
  let previousSource: unknown;
  const route = getCurrentInstance() ? inject(routeLocationKey, null) : null;
  const ownRoute = route?.name;
  // ui r145: a load asked for while the company is pending waits, and runs
  // once when it is in, with what the page asks for then. A page whose
  // period changed as the company arrived asks again itself, first: the
  // waiting load then has nothing left to do. One read, of the company's
  // period.
  const scope = getCurrentScope();
  let waiting: { keep?: boolean } | null = null;
  let stopWait: (() => void) | null = null;
  // The page gone (its scope stopped): no load waits on for it.
  let gone = false;
  if (scope)
    onScopeDispose(() => {
      gone = true;
      stopWait?.();
      stopWait = null;
    });
  function waitForCompany(opts?: { keep?: boolean }) {
    waiting = opts?.keep === true ? { keep: true } : {};
    loading.value = true;
    if (stopWait) return;
    const make = () =>
      watch(companyPending, (pending) => {
        if (pending) return;
        stopWait?.();
        stopWait = null;
        void Promise.resolve().then(() => {
          const o = waiting;
          waiting = null;
          if (o) void load(o);
        });
      });
    stopWait = (scope ? scope.run(make) : make()) ?? null;
  }
  async function load(opts?: { keep?: boolean }) {
    if (route && route.name !== ownRoute) return;
    if (gone) return;
    if (companyPending()) return waitForCompany(opts);
    waiting = null;
    const seq = ++latest;
    const currentSource = source?.();
    loading.value = true;
    error.value = '';
    // #80: a reread keeps the alert mounted until an answer replaces it.
    // A different document must never inherit the previous one's wait.
    if (currentSource !== previousSource) wait.value = null;
    previousSource = currentSource;
    // #68: called as an event handler (onMounted(load), @click="load"), opts
    // is not ours: only a literal keep: true keeps what's shown.
    if (opts?.keep !== true) {
      data.value = null;
      marks = new Set();
      isNothing = false;
    }
    try {
      const { out, marks: read } = await withMarks(fn);
      if (seq === latest) {
        marks = read;
        isNothing = (out ?? null) === null;
        data.value = out;
        wait.value = null;
      }
    } catch (err) {
      // Always handled (a 401 signs out), shown only for the latest request.
      const message = handleError(err);
      const w = tillWaitOf(err);
      if (seq === latest) {
        wait.value = w;
        if (!w) error.value = message;
      }
    } finally {
      if (seq === latest) loading.value = false;
      justRead(seq > 1);
    }
  }
  let looks = 0;
  async function again(): ReturnType<Read> {
    if (route && route.name !== ownRoute) return;
    if (gone || companyPending() || loading.value) return;
    const [seq, look, was] = [latest, ++looks, JSON.stringify(data.value)];
    const newest = () => seq === latest && look === looks && !gone;
    try {
      const { out, marks: read } = await withMarks(fn);
      if (!error.value && JSON.stringify(out) === was) {
        if (newest()) marks = read;
        return;
      }
      return () => {
        if (!newest()) return;
        marks = read;
        isNothing = (out ?? null) === null;
        data.value = out;
        error.value = '';
        wait.value = null;
      };
    } catch (err) {
      // A 401 signs out; no answer is asked for again on the next return.
      const message = handleError(err);
      if (!isRefusal(err) || tillWaitOf(err)) return false;
      return () => {
        if (!newest()) return;
        marks = new Set();
        isNothing = false;
        data.value = null;
        error.value = message;
      };
    }
  }
  if (!stays)
    usePageLook({
      shown: () =>
        data.value ?? (error.value || (isNothing ? 'nothing' : null)),
      loading: () => loading.value,
      again,
      marks: () => marks,
      figures,
    });
  return { data, error, wait, loading, load, again };
}
