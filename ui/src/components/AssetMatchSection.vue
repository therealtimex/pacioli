<script setup lang="ts">
/**
 * Task fa2b (issue 246 round 2b): one accumulated depreciation account's
 * section on the Fixed asset register page, below the tie table
 * (Product/UX fa2 answer 1): its state, the lapsed matches, the posted
 * entries naming no asset with Pacioli's suggestion, the review (the
 * owner or a named approver records a match) or read-only details, the
 * matched entries with Take back, and every earlier decision.
 *
 * - The review is a full-width detail row after its entry (a block after
 *   the card at 390), never a form inside a labelled table cell. One open
 *   at a time, page-wide (`open`).
 * - What the review was read from is kept (fingerprint, remaining,
 *   matchability); a fresh read that differs is a conflict, said, with the
 *   fresh facts shown and the note and rows kept (lead's amendments 2, 3).
 * - Task fa6: a Take back names the match its form was opened on. A refusal
 *   that proves the page is old rereads both lists and stays in view (at
 *   the top of the section once its row or review is gone) until the person
 *   acts. No answer is never worded as "nothing was recorded".
 * - Money is exact (lib/fixedAssetMatches.ts).
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import {
  checkReview,
  duplicateWarning,
  fitWords,
  freshness,
  impact,
  ineligibleKey,
  keptRows,
  lapsedNow,
  matchBody,
  matchKey,
  matchedDetails,
  monthOf,
  nextUnresolved,
  noAnswer,
  partialOf,
  provesOld,
  prefill,
  readAmount,
  readMark,
  refusalOf,
  requireDecision,
  reviewKey,
  servedWords,
  sortedHistory,
  stillSuggested,
  summary,
  MIN_NOTE,
  type AccountMatchesView,
  type AllocationRow,
  type CandidateView,
  type Held,
  type Issue,
  type LapsedView,
  type MatchedDetail,
  type ReadMark,
  type ReconciliationState,
  type Refusal,
  type SentAnswer,
} from '../lib/fixedAssetMatches';
import type { FixedAssetRegister } from '../lib/assets';
import { monthWords } from '../lib/controlFindings';
import { session, t, tn } from '../lib/session';
import { amt, day, decimalsFor, when } from '../lib/format';
import { api, token } from '../lib/useApi';
import { ApiError } from '../lib/apiError';
import { focusAfter, focusAfterIfStill } from '../lib/focusHeading';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Input from './ui/Input.vue';
import Notice from './ui/Notice.vue';
import Select from './ui/Select.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  account: string;
  /** Null for an account the register doesn't list (fa2b v2). */
  state: ReconciliationState | null;
  view: AccountMatchesView;
  register: FixedAssetRegister;
  /** The page's date: accumulated depreciation is as at it. */
  asOf: string;
  sectionId: string;
  /** The state sentence (the banner's line for this account). */
  line: string;
  why: { text: string; lang: 'en' | 'vi' | 'pl' } | null;
  canDecide: boolean;
  /** The period lock (approvers only); null when none or not read. */
  lockDate: string | null;
  /** The review open on the page (its key), one at a time. */
  open: string | null;
  reload: () => Promise<void>;
  /**
   * fa2b v3: after a Take back the page places focus (a match-only account,
   * whose section the reread may remove).
   */
  pageFocusAfterBack?: boolean;
  /**
   * fa2b v5 (Product/UX answer 6 S2): the matches read failed and these rows
   * are kept from an earlier one: never said to be current.
   */
  stale?: boolean;
  /**
   * fa2b v6 (the lead's v6 answer): one Match or Take back is sent at a
   * time on the page. `beginSend` gives a send its token (null: another is
   * being sent, and the press does nothing); `answered` reports the answer
   * (null: it failed) and says whether the action still owns the page's
   * status and focus; `isCurrent` asks again after the reread. `sendBusy`:
   * a send is running somewhere, so send buttons are busy.
   */
  sendBusy?: boolean;
  beginSend?: () => number | null;
  answered?: (token: number, sent: SentAnswer | null) => boolean;
  isCurrent?: (token: number) => boolean;
  /**
   * Task fa6: what the page still says of the last send here. The page
   * keeps it (and this section) through rereads, until the person opens or
   * closes a form here (`acted`), sends, refreshes or changes the date.
   */
  held?: Held | null;
  hold?: (h: Omit<Held, 'account'>) => void;
  /** A refused Take back proved this match is gone: drop it, read again. */
  matchGone?: (id: string) => void;
  /**
   * A send got no answer. A Take back's match (else null): the page says so
   * if a read shows it gone.
   */
  unsure?: (b: { id: string; entry: string } | null) => void;
  /**
   * Confirms with no answer yet, or none that came, by review key. The
   * page's, not the form's or the section's: a review opened again, or the
   * section made anew for another date, must not say "nothing was recorded".
   */
  unanswered?: Set<string>;
  /**
   * Task ac1: matches the server recorded from here, by review key, with the
   * line that says so. The page's, for the same reason: a review of the same
   * entry opened before the answer must not close with "nothing was recorded".
   */
  recorded?: Map<string, { id: string; text: string }>;
  /** Goes up when a Refresh or Try again has read both lists. */
  looked?: number;
  /** Where that shows what became of the send: brought into view. */
  found?: (sel: string) => void;
}>();
const emit = defineEmits<{
  (e: 'update:open', key: string | null): void;
  (e: 'acted'): void;
}>();
/**
 * fa2b v6 (the lead's await rule): after any await, read again whether an
 * action's token still owns the page; never use a value from before it.
 */
const owns = (tok: number) => (props.isCurrent ? props.isCurrent(tok) : true);
/** fa2b v3: a section a reread removed doesn't take focus back. */
let alive = true;
onBeforeUnmount(() => (alive = false));

const decimals = computed(() => decimalsFor(session.company?.currency ?? null));
const names = computed(
  () => new Map(props.register.assets.map((a) => [a.asset, a.name]))
);
const nameOf = (a: string) => names.value.get(a) ?? a;
const lineOf = (a: string) => props.register.assets.find((x) => x.asset === a);
const month = (d: string) => monthWords(monthOf(d), session.lang);
const key = (entry: string) => reviewKey(props.account, entry);
const byEntry = (entry: string) =>
  props.view.entries.find((e) => e.entry === entry);
const assetsWords = (list: { asset: string; amount?: string }[]) =>
  list
    .map((a) =>
      a.amount !== undefined
        ? `${nameOf(a.asset)} (${amt(a.amount)})`
        : nameOf(a.asset)
    )
    .join(', ');

/* ---------------------------------------------------------- the review */
interface Form {
  entry: string;
  /** fa2b v6: its conflict's reread is running; that continuation decides. */
  rereading?: boolean;
  key: string;
  mark: ReadMark;
  rows: AllocationRow[];
  suggested: boolean;
  note: string;
  ack: boolean;
  issues: Issue[];
  /** `then`: the duplicate month's next step, by what the page shows. */
  refusal: { text: string; field: string | null; then?: 'tick' } | null;
  /** The entry changed since it was opened (a conflict, said). */
  changed: boolean;
  /**
   * The person ticked that they checked the fresh facts (lead's amendment
   * 2): required before Confirm while `changed`.
   */
  rechecked: boolean;
  saving: boolean;
}
const form = ref<Form | null>(null);
const said = ref('');
/** `said` is what became of a Confirm that got no answer. */
let saidUnsure = false;
watch(said, () => (saidUnsure = false), { flush: 'sync' });
const unanswered = props.unanswered ?? new Set<string>();
const isUnsure = (entry: string) => unanswered.has(key(entry));
const recorded =
  props.recorded ?? new Map<string, { id: string; text: string }>();
/**
 * Task ac1: what a review that closes by itself says of the entry. A match
 * recorded from here is said while it stands in this view; one taken back or
 * lapsed since was recorded too, but is never said as standing.
 */
function closedWords(entry: string, how: 'gone' | 'notNow') {
  const r = recorded.get(key(entry));
  if (r)
    return props.view.matched.some((m) => m.id === r.id)
      ? r.text
      : t(`assets.match.recorded.${how}`, { entry });
  return t(
    isUnsure(entry)
      ? `assets.match.noAnswer.${how}`
      : `assets.match.said.${how}`,
    { entry }
  );
}
const cand = computed(() => (form.value ? byEntry(form.value.entry) : undefined));
/** Who may open a review on an entry (else Details). */
const reviewable = (c: CandidateView) =>
  props.canDecide && c.matchable && c.eligible.length > 0;
const isOpen = (c: CandidateView) => props.open === key(c.entry);

function openEntry(c: CandidateView) {
  const k = key(c.entry);
  if (props.open === k) return closeEntry(c);
  said.value = '';
  emit('acted');
  // This view already knows what became of an earlier match from here.
  const r = recorded.get(k);
  if (r && props.view.history.some((h) => h.id === r.id)) recorded.delete(k);
  if (reviewable(c)) {
    const p = prefill(c, decimals.value);
    form.value = {
      entry: c.entry,
      key: k,
      mark: readMark(c),
      rows: p.rows,
      suggested: p.suggested,
      note: '',
      ack: false,
      issues: [],
      refusal: null,
      changed: false,
      rechecked: false,
      saving: false,
    };
  } else form.value = null;
  emit('update:open', k);
  void focusAfter(`#${k}-title`);
}
function closeEntry(c: CandidateView) {
  const k = key(c.entry);
  form.value = null;
  emit('acted');
  emit('update:open', null);
  void focusAfter(`#${k}-btn`);
}
// Another section opened a review: this one's closes.
watch(
  () => props.open,
  (o) => {
    if (form.value && o !== form.value.key) form.value = null;
  }
);

const dup = computed(() =>
  form.value && cand.value
    ? duplicateWarning(cand.value, form.value.rows, decimals.value)
    : { assets: [], signature: '' }
);
// Lead's amendment 4: the tick is for the warning shown; a change resets it.
watch(
  () => dup.value.signature,
  () => {
    if (form.value) form.value.ack = false;
  }
);
/** The rows are labelled Pacioli's suggestion only while they still are. */
const suggestedNow = computed(
  () =>
    !!form.value &&
    !!cand.value &&
    form.value.suggested &&
    stillSuggested(cand.value, form.value.rows, decimals.value)
);
const sum = computed(() =>
  form.value && cand.value
    ? summary(cand.value, form.value.rows, decimals.value)
    : null
);
const noLonger = computed(() =>
  form.value && cand.value ? keptRows(form.value.rows, cand.value).noLonger : []
);
const closed = computed(
  () =>
    !!form.value &&
    !!cand.value &&
    !!props.lockDate &&
    cand.value.date <= props.lockDate
);
const impacts = computed(() => {
  if (!form.value || !cand.value) return [];
  const c = cand.value;
  return form.value.rows.flatMap((r) => {
    const e = c.eligible.find((x) => x.asset === r.asset);
    const a = readAmount(r.amount, decimals.value);
    return e && a.ok ? [impact(e, a.value)] : [];
  });
});
/** The assets a row's select offers: eligible, not chosen in another row. */
function options(i: number) {
  const c = cand.value;
  if (!c || !form.value) return [];
  const taken = new Set(
    form.value.rows.filter((_, j) => j !== i).map((r) => r.asset)
  );
  return c.eligible.filter((e) => !taken.has(e.asset));
}
function addRow() {
  if (!form.value) return;
  form.value.rows.push({ asset: '', amount: '' });
  const i = form.value.rows.length - 1;
  void focusAfter(`#${form.value.key}-asset-${i}`);
}
function removeRow(i: number) {
  if (!form.value) return;
  form.value.rows.splice(i, 1);
  void focusAfter(`#${form.value.key}-asset-${Math.max(0, i - 1)}`);
}

/** A field's input id, for the error summary's links. */
function fieldId(k: string, field: string | null): string {
  if (!field) return `${k}-errors`;
  const m = /^allocations\[(\d+)\]\.(asset|amount)$/.exec(field);
  if (m) return `${k}-${m[2]}-${m[1]}`;
  if (field === 'acknowledge') return `${k}-ack`;
  if (field === 'recheck') return `${k}-recheck`;
  if (field === 'changed') return `${k}-changed`;
  if (field === 'note') return `${k}-note`;
  return `${k}-errors`;
}
/**
 * fa2b v6 (the lead's reading of b3ce6ace): the error list as it is true
 * now. "Press Try again first" only while the changed facts are stale, and
 * "tick that you checked" only while there is a tick to give.
 */
const shownIssues = computed(() =>
  (form.value?.issues ?? []).filter((x) =>
    props.stale ? x.field !== 'recheck' : x.field !== 'changed'
  )
);
const issueAt = (field: string) =>
  shownIssues.value.find((x) => x.field === field) ??
  (form.value?.refusal?.field === field ? { text: refusalText.value } : null);
const issueText = (x: Issue | { text: string }) =>
  'text' in x ? x.text : t(x.key, x.params ?? {});
const issueParams = (x: Issue) => {
  const p = { ...(x.params ?? {}) };
  for (const k of ['total', 'remaining', 'after', 'cap', 'booked'])
    if (typeof p[k] === 'string') p[k] = amt(p[k]);
  return p;
};

/** A refusal in words: who, when and the amounts as the page writes them. */
function refusalWords(r: Refusal): string {
  const words = t(r.key, {
    ...r.params,
    remaining: r.params.remaining ? amt(String(r.params.remaining)) : '',
    who: r.who,
    when: when(r.when),
    assets: assetsWords(r.standing?.allocations ?? []),
  });
  return r.standing?.lapsed
    ? `${words} ${t('assets.match.refused.then.lapsed')}`
    : words;
}
/**
 * The review's refusal as it is true now: "tick that you checked" only while
 * the tick is there (the reread brings it), "press Try again" only while
 * these rows couldn't be read again.
 */
const refusalText = computed(() => {
  const r = form.value?.refusal;
  if (!r) return '';
  const next = !r.then
    ? ''
    : dup.value.assets.length
    ? t('assets.match.refused.then.tick', { entry: form.value!.entry })
    : props.stale
    ? t('assets.match.refused.then.tryTick')
    : '';
  return next ? `${r.text} ${next}` : r.text;
});
/** The held words, and where the match standing now is, if it is shown. */
const heldText = computed(() => {
  const h = props.held;
  if (!h) return '';
  const next =
    h.standing === null
      ? ''
      : standingRow.value
      ? t('assets.match.refused.then.takeBack')
      : props.stale
      ? t('assets.match.refused.then.trySee')
      : '';
  return next ? `${h.text} ${next}` : h.text;
});
/** Said at the top of the section, by the page (it outlives a reread). */
function holdHere(h: Omit<Held, 'account'>) {
  said.value = props.hold ? '' : h.text;
  props.hold?.(h);
}

async function confirm() {
  const f = form.value;
  const c = cand.value;
  if (!f || !c || f.saving) return;
  // Rule 1: while another send is out, a press is ignored: nothing is
  // cleared, checked or focused (beginSend below stays the real lock).
  if (props.sendBusy) return;
  f.refusal = null;
  f.issues = checkReview(c, f.rows, {
    acknowledged: f.ack,
    note: f.note,
    decimals: decimals.value,
  }).map((x) => ({ ...x, params: issueParams(x) }));
  // fa2b v6 (the lead's ruling on the verifier's v6e note): changed facts
  // that couldn't be read again can't be checked, so Confirm asks for Try
  // again first; there is no tick to give.
  if (f.changed && props.stale)
    f.issues.unshift({ field: 'changed', key: 'assets.match.err.changedStale', params: { entry: c.entry } });
  else if (f.changed && !f.rechecked)
    f.issues.unshift({ field: 'recheck', key: 'assets.match.err.recheck', params: { entry: c.entry } });
  if (f.issues.length) {
    void focusAfter(`#${f.key}-errors`);
    return;
  }
  const tok = props.beginSend ? props.beginSend() : 0;
  if (tok === null) return;
  // Where this action leaves focus: its own review (the one focus rule).
  const from = `#${f.key}-detail`;
  f.saving = true;
  // Until its answer says otherwise, it may have been recorded.
  const before = isUnsure(c.entry);
  unanswered.add(key(c.entry));
  const order = props.view.entries.map((e) => e.entry);
  const s = summary(c, f.rows, decimals.value);
  const matchedTo = assetsWords(f.rows.map((r) => ({ asset: r.asset })));
  let id: string;
  try {
    const res = requireDecision(
      await api.fixedAssetMatch(
        token(),
        matchBody(props.account, c, f.rows, {
          acknowledged: f.ack,
          note: f.note,
          decimals: decimals.value,
          approverId: session.name,
        })
      )
    );
    id = res.match.id;
  } catch (err) {
    // Rule 6: the form shows its refusal; focus only if it owns the page.
    props.answered?.(tok, null);
    f.saving = false;
    // Task fa6: no answer isn't a refusal: it may have been recorded.
    const unsure = noAnswer(err);
    const r =
      !unsure && err instanceof ApiError
        ? refusalOf(err.code, err.details, c.entry, nameOf)
        : null;
    // A refusal answers this one, not an earlier one that got no answer.
    if (!unsure && !before) unanswered.delete(key(c.entry));
    const old = !!r && provesOld('matched', r.reason);
    const words = unsure
      ? t('assets.match.noAnswer.match', { entry: c.entry })
      : r && !r.fallback
      ? refusalWords(r)
      : `${t('assets.match.refused.nothing')} ${
          err instanceof Error ? err.message : String(err)
        }`;
    // After every await (the lead's rule): still my form? still the owner?
    if (form.value !== f) {
      if (unsure && alive) props.unsure?.(null);
      // Another review is open: this one's answer is said above it, and that
      // review, its text and the focus are left alone.
      if ((old || unsure) && owns(tok))
        holdHere({ tone: 'refused', text: words, standing: null });
      if (old) void props.reload();
      return;
    }
    if (r) {
      if (r.changed) {
        f.rereading = true;
        await props.reload();
        f.rereading = false;
        if (form.value !== f) return;
        const now = byEntry(f.entry);
        if (!now) return gone(f, owns(tok));
        if (!reviewable(now)) return notNow(f, owns(tok));
        markChanged(f, now, owns(tok));
        return;
      }
    }
    if (unsure) props.unsure?.(null);
    f.refusal = {
      text: words,
      field: r?.field ?? null,
      ...(r?.reason === 'DUPLICATE_PERIOD' ? { then: 'tick' as const } : {}),
    };
    if (owns(tok)) void focusAfterIfStill(`#${f.key}-errors`, from);
    if (!old) return;
    // The refusal proved these facts old: read them again under it.
    f.rereading = true;
    await props.reload();
    f.rereading = false;
    // Another send of this review started meanwhile: its answer decides.
    if (form.value !== f || f.saving) return;
    const now = byEntry(f.entry);
    if (now && reviewable(now)) {
      if (freshness(f.mark, now) === 'changed') markChanged(f, now, false);
      return;
    }
    // Its own earlier Confirm may be what matched it: said, not "nothing".
    if (isUnsure(f.entry) || !owns(tok))
      return now ? notNow(f, owns(tok)) : gone(f, owns(tok));
    form.value = null;
    if (!now && props.open === f.key) emit('update:open', null);
    holdHere({ tone: 'refused', text: words, standing: null });
    void focusAfterIfStill(`#${props.sectionId}-held`, from);
    return;
  }
  const words = s.partial
    ? t('assets.match.said.partial', {
        entry: c.entry,
        allocated: amt(s.allocated),
        assets: matchedTo,
        left: amt(s.left),
      })
    : t('assets.match.said.matched', { entry: c.entry, assets: matchedTo });
  unanswered.delete(key(c.entry));
  recorded.set(key(c.entry), { id, text: words });
  props.answered?.(tok, { from });
  f.saving = false;
  // Its own review, or this entry's opened again meanwhile (task ac1): it is
  // matched now. A review of another entry, and its text, stay.
  const again = !!form.value && form.value !== f && form.value.key === f.key;
  if (form.value === f || again) {
    form.value = null;
    if (props.open === f.key) emit('update:open', null);
  }
  if (!owns(tok)) {
    // The page moved on (a Refresh), but this closed a review: say why.
    if (!again) return;
    said.value = words;
    void focusAfterIfStill(`#${props.sectionId}-said`, from);
    return;
  }
  said.value = words;
  await props.reload();
  if (!owns(tok)) return;
  const next = nextUnresolved(order, props.view.entries, c.entry);
  void focusAfterIfStill(next ? `#${key(next)}-btn` : `#${props.sectionId}`, from);
}

/**
 * A conflict (lead's amendment 2): the fresh read becomes what Confirm
 * sends; the person must tick that they checked it, and tick the duplicate
 * month again if it is still shown.
 */
/*
 * fa2b v6b (the lead's rules 2, 6, 7): a changed entry's notice is announced
 * (Notice, attention); focus goes to it only from its own review, and only
 * for the answer that owns the page (`focus`). A closed review says why and
 * focuses only from its own place; an answer that lost the page (`speak`
 * false) writes no line and moves no focus.
 */
function markChanged(f: Form, now: CandidateView, focus = true) {
  if (form.value !== f) return;
  f.changed = true;
  f.rechecked = false;
  f.ack = false;
  f.mark = readMark(now);
  if (focus) void focusAfterIfStill(`#${f.key}-changed`, `#${f.key}-detail`);
}

/**
 * Still listed, but no longer matchable here (another person matched part
 * of it meanwhile, its match lapsed, no asset can take it now): the review
 * closes and its details stay open, as it is now (lead's amendment 2).
 */
function notNow(f: Form, speak = true) {
  if (form.value !== f) return;
  const entry = f.entry;
  form.value = null;
  if (!speak) return;
  said.value = closedWords(entry, 'notNow');
  saidUnsure = isUnsure(entry);
  void focusAfterIfStill(`#${key(entry)}-title`, `#${key(entry)}-detail`);
}

function gone(f: Form, speak = true) {
  if (form.value !== f) return;
  const entry = f.entry;
  form.value = null;
  if (props.open === f.key) emit('update:open', null);
  if (!speak) return;
  said.value = closedWords(entry, 'gone');
  saidUnsure = isUnsure(entry);
  void focusAfterIfStill(`#${props.sectionId}`, `#${key(entry)}-detail`);
}

// A fresh read under an open review (Refresh, another person's decision):
// the same entry keeps the note and rows with fresh facts behind them;
// a changed one is a conflict, said; a gone one closes.
watch(
  () => props.view,
  () => {
    const f = form.value;
    // Its own conflict's reread is running: that continuation decides.
    if (!f || f.saving || f.rereading) return;
    const now = byEntry(f.entry);
    const fr = freshness(f.mark, now);
    if (fr === 'gone' || !now) return gone(f);
    if (!reviewable(now)) return notNow(f);
    // A reread isn't the owner's action: the notice is announced, not focused.
    if (fr === 'changed') markChanged(f, now, false);
  }
);

/**
 * Task fa6 (Product/UX answer 1, point 2): a Refresh or Try again has read
 * both lists after a send that got no answer. Its outcome is said where the
 * send was, and brought into view: recorded (the line above says so), or not
 * by the time of this read, so the form no longer asks for a Refresh.
 */
watch(
  () => props.looked,
  () => {
    const f = form.value;
    if (said.value && saidUnsure) {
      saidUnsure = false;
      props.found?.(`#${props.sectionId}-said`);
    } else if (f && isUnsure(f.entry) && !f.saving) {
      f.refusal = {
        text: t('assets.match.noAnswer.notMatched', { entry: f.entry }),
        field: null,
      };
      props.found?.(`#${f.key}-errors`);
    }
    const b = back.value;
    if (
      b?.unsure &&
      !b.saving &&
      [...props.view.matched, ...props.view.lapsed].some((m) => m.id === b.id)
    ) {
      b.error = t('assets.match.noAnswer.notTaken', { entry: b.entry });
      props.found?.(`#${b.key}-back-error`);
    }
  },
  // After the watcher above has closed or kept the review for this view.
  { flush: 'post' }
);

/* ------------------------------------------------------------ matched */
const matched = computed(() => matchedDetails(props.view));
const history = computed(() => sortedHistory(props.view.history));
interface Back {
  key: string;
  /** The match row's id (fa2b v4: the page drops it once taken back). */
  id: string;
  entry: string;
  lapsed: boolean;
  partial: boolean;
  amount: string;
  note: string;
  noteError: string;
  error: string;
  /** Task fa6: a send of this form got no answer. */
  unsure: boolean;
  saving: boolean;
}
const back = ref<Back | null>(null);
/**
 * Task fa6 (Product/UX answer 1, point 3): the refusal's way to the match
 * that stands now, only while its row is on the page, and the row marked
 * once reached, until its form closes or the refusal goes.
 */
const standingRow = computed(() => {
  const id = props.held?.standing;
  return id
    ? [...props.view.matched, ...props.view.lapsed].find((m) => m.id === id)
    : undefined;
});
const reached = ref<string | null>(null);
const rowId = (id: string) => `${matchKey(props.account, id)}-row`;
function toStanding() {
  const m = standingRow.value;
  if (!m) return;
  reached.value = m.id;
  const el = document.getElementById(rowId(m.id));
  el?.scrollIntoView?.({ block: 'center' });
  el?.focus({ preventScroll: true });
}
watch(
  () => [props.held, back.value?.id] as const,
  ([h, open]) => {
    if (reached.value !== h?.standing && reached.value !== open)
      reached.value = null;
  }
);
/** fa2b v5: whether this list is current, or kept from an earlier read. */
const currentKey = computed(() =>
  props.stale ? 'assets.match.lapsed.stale' : 'assets.match.lapsed.current'
);
function openBack(id: string, entry: string, lapsed: boolean, m?: MatchedDetail) {
  const k = matchKey(props.account, id);
  if (back.value?.key === k) return closeBack();
  said.value = '';
  emit('acted');
  back.value = {
    key: k,
    id,
    entry,
    lapsed,
    partial: !!m?.left,
    amount: m?.amount ?? '',
    note: '',
    noteError: '',
    error: '',
    unsure: false,
    saving: false,
  };
  void focusAfter(`#${k}-back-note`);
}
function closeBack() {
  const k = back.value?.key;
  back.value = null;
  emit('acted');
  if (k) void focusAfter(`#${k}-back`);
}
async function takeBack() {
  const b = back.value;
  if (!b || b.saving) return;
  // Rule 1: while another send is out, a press is ignored.
  if (props.sendBusy) return;
  b.error = '';
  b.noteError = '';
  if (b.note.trim().length < MIN_NOTE) {
    b.noteError = t('assets.match.err.note', { min: MIN_NOTE });
    void focusAfter(`#${b.key}-back-note`);
    return;
  }
  const tok = props.beginSend ? props.beginSend() : 0;
  if (tok === null) return;
  // Where this action leaves focus: its own form (the one focus rule).
  const from = `#${b.key}-back-form`;
  b.saving = true;
  let res: Awaited<ReturnType<typeof api.fixedAssetMatch>>;
  try {
    res = requireDecision(
      await api.fixedAssetMatch(token(), {
        answer: 'unmatched',
        entry: b.entry,
        account: props.account,
        // The match this form was opened on, never one looked up now.
        match: b.id,
        note: b.note.trim(),
        approverId: session.name,
        approverKind: 'human',
      })
    );
  } catch (err) {
    props.answered?.(tok, null);
    b.saving = false;
    const mine = back.value === b;
    const unsure = noAnswer(err);
    const r =
      !unsure && err instanceof ApiError
        ? refusalOf(err.code, err.details, b.entry, nameOf)
        : null;
    const words = unsure
      ? t('assets.match.noAnswer.back', { entry: b.entry })
      : r && !r.fallback
      ? refusalWords(r)
      : `${t('assets.match.refused.nothing')} ${
          err instanceof Error ? err.message : String(err)
        }`;
    if (r && provesOld('unmatched', r.reason)) {
      // That match is gone: its row and form go at once, and never without
      // a word (it would look accepted) unless a Refresh or a date change
      // took the page and the form with it.
      const own = owns(tok);
      if (mine) back.value = null;
      if (own || (mine && alive))
        holdHere({ tone: 'refused', text: words, standing: r.standing?.id ?? null });
      props.matchGone?.(b.id);
      if (own && mine)
        void focusAfterIfStill(`#${props.sectionId}-held`, from);
      return;
    }
    if (unsure && alive) props.unsure?.({ id: b.id, entry: b.entry });
    // After every await: still my form? (Not mine: mark nothing on it.)
    if (!mine) {
      if (unsure && owns(tok))
        holdHere({ tone: 'refused', text: words, standing: null });
      return;
    }
    b.unsure = b.unsure || unsure;
    b.error = words;
    if (owns(tok)) void focusAfterIfStill(`#${b.key}-back-error`, from);
    return;
  }
  // fa2b v6 (the verifier's note 4, item 1): what the server took back is
  // its answer's, not what the form held when it opened.
  const id = res.takesBack ?? b.id;
  const lapsed = res.lapsed ?? b.lapsed;
  props.answered?.(tok, { tookBack: { id, lapsed }, from });
  // Its own form only: a newer one the owner opened, and its note, stay.
  if (back.value === b) back.value = null;
  if (!owns(tok)) return;
  const changes = (res.consequence?.assets ?? [])
    .map((a) =>
      t('assets.match.said.change', {
        name: nameOf(a.asset),
        before: amt(a.bookedBefore),
        after: amt(a.bookedAfter),
      })
    )
    .join('; ');
  // Task fa6: whether it counted changed since the form was opened: what it
  // did now, kept through the reread (a match-only section would go).
  if (id === b.id && lapsed !== b.lapsed && (lapsed || changes))
    holdHere({
      tone: 'done',
      text: t(
        lapsed
          ? 'assets.match.said.backStopped'
          : 'assets.match.said.backCounting',
        { entry: b.entry, changes }
      ),
      standing: null,
    });
  // The form's partial amount is said only of the match it showed.
  else said.value = lapsed
    ? t('assets.match.said.backLapsed', { entry: b.entry })
    : b.partial && id === b.id && lapsed === b.lapsed
    ? t('assets.match.said.backPartial', { entry: b.entry, amount: amt(b.amount) })
    : t('assets.match.said.back', { entry: b.entry });
  await props.reload();
  await nextTick();
  if (!owns(tok)) return;
  if (alive && !props.pageFocusAfterBack)
    void focusAfterIfStill(`#${props.sectionId}`, from);
}

/* ------------------------------------------------------------- words */
function notWords(c: CandidateView): string {
  if (c.notMatchable === 'MATCH_EXISTS') {
    const m = partialOf(props.view, c);
    // Its match was just taken back: no words until a matches read says
    // what the entry is now (the lead's ruling on the verifier's v6 probe).
    if (!m) return '';
    return t('assets.match.not.partial', {
      matched: amt(m?.amount ?? '0'),
      assets: assetsWords(m?.allocations ?? []),
      remaining: amt(c.remaining),
    });
  }
  if (c.notMatchable) return t(`assets.match.not.${c.notMatchable}`);
  if (!c.eligible.length)
    return t('assets.match.noEligible', { account: props.account });
  return '';
}
function suggestion(c: CandidateView): string {
  const f = fitWords(c, nameOf);
  const p = { ...f.params };
  if (typeof p.month === 'string') p.month = month(`${p.month}-01`);
  return t(f.key, p);
}
function ineligibleWords(asset: string, reason: string): string {
  const l = lineOf(asset);
  return t(ineligibleKey(reason), {
    name: nameOf(asset),
    date: day(
      reason === 'BEFORE_OPENING'
        ? l?.opening?.date ?? ''
        : reason === 'ASSET_DISPOSED'
        ? l?.disposal?.date ?? ''
        : l?.inServiceDate ?? ''
    ),
  });
}
function lapsedWords(l: LapsedView): { text: string; lang?: string } {
  if (session.lang === 'pl')
    return {
      text: t(`assets.match.lapsed.${l.reason}`, {
        entry: l.entry,
        assets: l.assets.map(nameOf).join(', '),
        asset: nameOf(l.reasonAsset ?? l.assets[0] ?? ''),
        account: props.account,
        date: day(l.date),
      }),
    };
  const w = servedWords(l.words, session.lang)!;
  return { text: w.text, lang: w.lang };
}
function lapsedNowWords(l: LapsedView): string {
  const n = lapsedNow(props.view, l);
  if (n.kind === 'amount')
    return t('assets.match.lapsed.nowAmount', {
      amount: amt(n.amount),
      entry: l.entry,
      account: props.account,
    });
  return t(
    n.kind === 'cancelled'
      ? 'assets.match.lapsed.nowCancelled'
      : 'assets.match.lapsed.nowNotListed',
    { entry: l.entry, account: props.account }
  );
}
const lineDetails = (l: {
  party: string | null;
  costCenter: string | null;
  project: string | null;
  donorRestriction?: string | null;
  allocationSchedule?: string | null;
  fixedAsset: string | null;
}) =>
  [
    l.party && t('assets.match.posted.party', { v: l.party }),
    l.costCenter && t('assets.match.posted.costCenter', { v: l.costCenter }),
    l.project && t('assets.match.posted.project', { v: l.project }),
    l.donorRestriction &&
      t('assets.match.posted.donorRestriction', { v: l.donorRestriction }),
    l.allocationSchedule &&
      t('assets.match.posted.allocationSchedule', { v: l.allocationSchedule }),
    l.fixedAsset &&
      t('assets.match.posted.fixedAsset', { v: nameOf(l.fixedAsset) }),
  ].filter(Boolean) as string[];
/** A line's debit is the side shown when it isn't zero. */
const toNonZeroDebit = (v: string) => /[1-9]/.test(v);
const docLink = (entry: string) => ({
  name: 'document',
  params: { schemaName: 'JournalEntry', name: entry },
});
</script>

<template>
  <section
    class="space-y-3"
    :aria-labelledby="sectionId"
    :data-account="account"
    data-test="match-section"
  >
    <h2 :id="sectionId" class="text-lg font-semibold break-words" tabindex="-1">
      {{ t('assets.match.section.title', { account }) }}
    </h2>
    <p v-if="line" data-test="match-state">{{ line }}</p>
    <details v-if="why" class="text-sm" data-test="match-why">
      <summary class="link cursor-pointer">{{ t('assets.match.why') }}</summary>
      <p class="mt-1 break-words" :lang="why.lang">{{ why.text }}</p>
    </details>
    <p
      v-if="said"
      :id="`${sectionId}-said`"
      class="text-sm"
      role="status"
      tabindex="-1"
      data-test="match-said"
    >
      {{ said }}
    </p>
    <!-- Task fa6: kept until the person acts, whatever is read meanwhile. -->
    <p
      v-if="held"
      :id="`${sectionId}-held`"
      :class="[
        'text-sm break-words',
        held.tone === 'refused' ? 'text-status-danger-fg' : '',
      ]"
      :role="held.tone === 'refused' ? 'alert' : 'status'"
      tabindex="-1"
      data-test="match-held"
    >
      {{ heldText }}
    </p>
    <!-- Beside the alert, not in it: next after it by keyboard. -->
    <Button
      v-if="standingRow"
      size="sm"
      variant="outline"
      data-test="match-held-go"
      @click="toStanding"
      >{{ t('assets.match.standing.go', { entry: standingRow.entry }) }}</Button
    >

    <!-- Lapsed matches first (Product/UX S2-3): they never read as ties. -->
    <div v-if="view.lapsed.length" class="space-y-2" data-test="match-lapsed">
      <h3 class="font-semibold">{{ t('assets.match.lapsed.title') }}</h3>
      <p class="text-sm text-text-muted" data-test="match-lapsed-current">
        {{ t(currentKey) }}
      </p>
      <Notice
        v-for="l in view.lapsed"
        :id="rowId(l.id)"
        :key="l.id"
        level="attention"
        tabindex="-1"
        :class="reached === l.id ? 'match-reached' : ''"
        :data-entry="l.entry"
        data-test="match-lapsed-item"
      >
        <Badge
          v-if="reached === l.id"
          variant="info"
          data-test="match-reached"
          >{{ t('assets.match.standing.mark') }}</Badge
        >
        <p class="break-words">
          <router-link class="link mono" :to="docLink(l.entry)">{{
            l.entry
          }}</router-link>
          · {{ day(l.date) }} · {{ l.assets.map(nameOf).join(', ') }}
        </p>
        <p class="break-words" :lang="lapsedWords(l).lang">
          {{ lapsedWords(l).text }}
        </p>
        <p class="text-sm" data-test="match-lapsed-now">
          {{ lapsedNowWords(l) }}
        </p>
        <template v-if="canDecide">
          <Button
            :id="`${matchKey(account, l.id)}-back`"
            size="sm"
            variant="outline"
            :aria-expanded="
              back?.key === matchKey(account, l.id) ? 'true' : 'false'
            "
            :aria-controls="`${matchKey(account, l.id)}-back-form`"
            data-test="match-take-back"
            @click="openBack(l.id, l.entry, true)"
            >{{ t('assets.match.takeBack') }}</Button
          >
          <form
            v-if="back?.key === matchKey(account, l.id)"
            :id="`${back.key}-back-form`"
            class="space-y-2 mt-2"
            data-test="match-back-form"
            @submit.prevent="takeBack"
          >
            <Label :for="`${back.key}-back-note`">{{
              t('assets.match.back.note')
            }}</Label>
            <Textarea
              :id="`${back.key}-back-note`"
              v-model="back.note"
              :aria-invalid="back.noteError ? 'true' : undefined"
              :aria-describedby="
                back.noteError ? `${back.key}-back-note-err` : undefined
              "
              data-test="match-back-note"
            />
            <FieldError
              v-if="back.noteError"
              :id="`${back.key}-back-note-err`"
              field="note"
              >{{ back.noteError }}</FieldError
            >
            <p
              v-if="back.error"
              :id="`${back.key}-back-error`"
              class="text-sm text-status-danger-fg"
              role="alert"
              tabindex="-1"
              data-test="match-back-error"
            >
              {{ back.error }}
            </p>
            <div class="flex flex-wrap gap-2">
              <Button
                type="submit"
                size="sm"
                :disabled="back.saving"
                :aria-busy="back.saving || sendBusy ? 'true' : undefined"
                data-test="match-back-send"
                >{{
                  back.saving
                    ? t('assets.match.saving')
                    : t('assets.match.back.send')
                }}</Button
              >
              <Button
                type="button"
                size="sm"
                variant="ghost"
                data-test="match-back-cancel"
                @click="closeBack"
                >{{ t('assets.match.cancel') }}</Button
              >
            </div>
          </form>
        </template>
      </Notice>
    </div>

    <!-- The entries naming no asset: hidden only when there are none. -->
    <div v-if="view.entries.length" class="space-y-2" data-test="match-entries">
      <h3 class="font-semibold">{{ t('assets.match.entries.title') }}</h3>
      <Card as="div" class="overflow-x-auto">
        <table class="tbl tbl-cards tbl-cards-content" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('assets.match.col.date') }}</th>
              <th role="columnheader">{{ t('assets.match.col.entry') }}</th>
              <th class="num" role="columnheader">
                {{ t('assets.match.col.remaining') }}
              </th>
              <th role="columnheader">
                {{ t('assets.match.col.suggestion') }}
              </th>
              <th role="columnheader">
                <span class="sr-only">{{ t('assets.match.col.action') }}</span>
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <template v-for="c in view.entries" :key="key(c.entry)">
              <tr
                role="row"
                :data-entry="c.entry"
                :data-fit="c.fit"
                data-test="match-entry"
              >
                <td
                  role="cell"
                  class="tnum whitespace-nowrap"
                  :data-label="t('assets.match.col.date')"
                >
                  {{ day(c.date) }}
                </td>
                <td
                  role="cell"
                  class="whitespace-nowrap"
                  :data-label="t('assets.match.col.entry')"
                >
                  <router-link class="link mono" :to="docLink(c.entry)">{{
                    c.entry
                  }}</router-link>
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.match.col.remaining')"
                >
                  {{ amt(c.remaining) }}
                </td>
                <td
                  role="cell"
                  :data-label="t('assets.match.col.suggestion')"
                  class="break-words"
                >
                  <span
                    v-if="c.matchable && c.eligible.length"
                    data-test="match-fit"
                    >{{ suggestion(c) }}</span
                  >
                  <span v-else class="text-text-muted" data-test="match-not">{{
                    notWords(c)
                  }}</span>
                  <span
                    v-if="c.mixed"
                    class="block text-xs text-text-muted"
                    data-test="match-mixed"
                    >{{ t('assets.match.mixed') }}</span
                  >
                </td>
                <!-- No card label: the button names itself (not cell-none, which hides a card's cell). -->
                <td role="cell">
                  <Button
                    :id="`${key(c.entry)}-btn`"
                    size="sm"
                    :variant="reviewable(c) ? 'outline' : 'ghost'"
                    :aria-expanded="isOpen(c) ? 'true' : 'false'"
                    :aria-controls="`${key(c.entry)}-detail`"
                    :data-test="
                      reviewable(c) ? 'match-review' : 'match-details'
                    "
                    @click="openEntry(c)"
                    >{{
                      isOpen(c)
                        ? t('assets.match.close')
                        : reviewable(c)
                        ? t('assets.match.review')
                        : t('assets.match.details')
                    }}</Button
                  >
                </td>
              </tr>
              <!-- The detail row: full width, no card labels (Product/UX S2-1). -->
              <tr v-if="isOpen(c)" role="row" class="tbl-detail-row">
                <td
                  :id="`${key(c.entry)}-detail`"
                  role="cell"
                  colspan="5"
                  class="cell-detail"
                  data-test="match-detail"
                >
                  <div class="space-y-3">
                    <h4
                      :id="`${key(c.entry)}-title`"
                      class="font-semibold break-words"
                      tabindex="-1"
                    >
                      {{
                        t(
                          form && form.entry === c.entry
                            ? 'assets.match.review.title'
                            : 'assets.match.review.detailsTitle',
                          { entry: c.entry }
                        )
                      }}
                    </h4>
                    <p class="text-sm break-words" data-test="match-identity">
                      <router-link class="link mono" :to="docLink(c.entry)">{{
                        c.entry
                      }}</router-link>
                      · {{ day(c.date) }}
                      <template v-if="c.content">
                        · {{ c.content.entryType }}
                        <template v-if="c.content.userRemark">
                          · “{{ c.content.userRemark }}”</template
                        >
                        <template v-if="c.content.referenceNumber">
                          ·
                          {{
                            t('assets.match.review.reference', {
                              ref: c.content.referenceNumber,
                              date: day(c.content.referenceDate),
                            })
                          }}</template
                        >
                      </template>
                    </p>
                    <p
                      v-if="!c.matchable || !c.eligible.length"
                      class="text-sm"
                      data-test="match-detail-not"
                    >
                      {{ notWords(c) }}
                    </p>
                    <!-- The lines as posted, exactly as served. -->
                    <div v-if="c.content" class="space-y-1">
                      <h5 class="text-sm font-semibold">
                        {{ t('assets.match.review.asPosted') }}
                      </h5>
                      <ul class="text-sm space-y-1" data-test="match-lines">
                        <li
                          v-for="(l, i) in c.content.lines"
                          :key="i"
                          class="break-words"
                          data-test="match-line"
                        >
                          <span>{{ l.account }}</span>
                          ·
                          <span class="tnum">{{
                            toNonZeroDebit(l.debit)
                              ? t('assets.match.review.debit', {
                                  amount: amt(l.debit),
                                })
                              : t('assets.match.review.credit', {
                                  amount: amt(l.credit),
                                })
                          }}</span>
                          <span
                            v-if="lineDetails(l).length"
                            class="block text-xs text-text-muted"
                            data-test="match-line-details"
                            >{{ lineDetails(l).join(' · ') }}</span
                          >
                        </li>
                      </ul>
                      <p
                        class="text-sm text-text-muted"
                        data-test="match-scope"
                      >
                        {{
                          t('assets.match.review.scope', {
                            entry: c.entry,
                            account,
                            amount: amt(c.remaining),
                          })
                        }}
                      </p>
                    </div>

                    <!-- Review form (owner / named approver). -->
                    <form
                      v-if="form && form.entry === c.entry && cand"
                      class="space-y-3"
                      novalidate
                      data-test="match-form"
                      @submit.prevent="confirm"
                    >
                      <Notice
                        v-if="form.changed"
                        :id="`${form.key}-changed`"
                        level="attention"
                        tabindex="-1"
                        data-test="match-changed"
                      >
                        <!-- fa2b v6 (the verifier's v6e note): over kept
                             rows a matches read couldn't refresh, the notice
                             says they may be out of date, and has no tick. -->
                        <p>
                          {{
                            t(
                              stale
                                ? 'assets.match.refused.changedStale'
                                : 'assets.match.refused.changed',
                              { entry: c.entry }
                            )
                          }}
                        </p>
                        <label
                          v-if="!stale"
                          class="flex items-start gap-2 mt-2"
                        >
                          <input
                            :id="`${form.key}-recheck`"
                            v-model="form.rechecked"
                            type="checkbox"
                            :aria-invalid="
                              issueAt('recheck') ? 'true' : undefined
                            "
                            :aria-describedby="
                              issueAt('recheck')
                                ? `${form.key}-recheck-err`
                                : undefined
                            "
                            data-test="match-recheck"
                          />
                          <span>{{
                            t('assets.match.review.recheck', { entry: c.entry })
                          }}</span>
                        </label>
                        <FieldError
                          v-if="!stale && issueAt('recheck')"
                          :id="`${form.key}-recheck-err`"
                          field="recheck"
                          >{{ issueText(issueAt('recheck')!) }}</FieldError
                        >
                      </Notice>
                      <div
                        v-if="shownIssues.length || form.refusal"
                        :id="`${form.key}-errors`"
                        class="ui-error-summary space-y-1"
                        role="alert"
                        tabindex="-1"
                        data-test="match-errors"
                      >
                        <!-- After "no answer came" never "nothing was recorded". -->
                        <p
                          v-if="shownIssues.length || !isUnsure(form.entry)"
                          class="font-semibold"
                        >
                          {{
                            t(
                              isUnsure(form.entry)
                                ? 'assets.match.noAnswer.fix'
                                : 'assets.match.err.title'
                            )
                          }}
                        </p>
                        <p v-if="form.refusal" data-test="match-refusal">
                          {{ refusalText }}
                        </p>
                        <ul v-if="shownIssues.length" class="list-disc pl-5">
                          <li v-for="(x, i) in shownIssues" :key="i">
                            <a
                              class="link"
                              :href="`#${fieldId(form.key, x.field)}`"
                              data-test="match-issue"
                              >{{ issueText(x) }}</a
                            >
                          </li>
                        </ul>
                      </div>

                      <!-- Scope and amounts together, kept in view (S2-2). -->
                      <dl
                        v-if="sum"
                        class="match-sum"
                        aria-live="polite"
                        data-test="match-summary"
                      >
                        <div>
                          <dt>{{ t('assets.match.sum.now') }}</dt>
                          <dd class="tnum">{{ amt(sum.remaining) }}</dd>
                        </div>
                        <div>
                          <dt>{{ t('assets.match.sum.allocated') }}</dt>
                          <dd class="tnum" data-test="match-allocated">
                            {{ amt(sum.allocated) }}
                          </dd>
                        </div>
                        <div>
                          <dt>{{ t('assets.match.sum.left') }}</dt>
                          <dd class="tnum" data-test="match-left">
                            {{ amt(sum.left) }}
                          </dd>
                        </div>
                      </dl>
                      <p
                        v-if="sum?.partial"
                        class="text-sm"
                        data-test="match-partial-note"
                      >
                        {{
                          t('assets.match.review.partial', {
                            left: amt(sum.left),
                          })
                        }}
                      </p>
                      <p
                        v-if="suggestedNow"
                        class="text-sm"
                        data-test="match-suggested"
                      >
                        {{ t('assets.match.review.suggestion') }}
                      </p>
                      <p
                        v-else-if="cand.fit === 'ambiguous'"
                        class="text-sm"
                        data-test="match-ambiguous"
                      >
                        {{
                          t('assets.match.review.ambiguous', {
                            assets: cand.fitting.map(nameOf).join(', '),
                          })
                        }}
                      </p>
                      <p
                        v-else-if="cand.fit === 'none'"
                        class="text-sm"
                        data-test="match-none"
                      >
                        {{
                          t('assets.match.review.none', {
                            month: month(cand.date),
                          })
                        }}
                      </p>

                      <!-- Allocation rows: stacked at 390. -->
                      <fieldset class="space-y-3">
                        <legend class="text-sm font-semibold">
                          {{ t('assets.match.review.matchTo') }}
                        </legend>
                        <div
                          v-for="(r, i) in form.rows"
                          :key="i"
                          class="match-row"
                          data-test="match-row"
                        >
                          <div class="space-y-1">
                            <Label :for="`${form.key}-asset-${i}`">{{
                              t('assets.match.review.asset', { n: i + 1 })
                            }}</Label>
                            <!-- Full width: a native select is otherwise as wide as its longest option and pushes the table sideways at 560. -->
                            <Select
                              :id="`${form.key}-asset-${i}`"
                              v-model="r.asset"
                              class="w-full min-w-0"
                              :aria-invalid="
                                issueAt(`allocations[${i}].asset`)
                                  ? 'true'
                                  : undefined
                              "
                              :aria-describedby="
                                issueAt(`allocations[${i}].asset`)
                                  ? `${form.key}-asset-${i}-err`
                                  : undefined
                              "
                              data-test="match-asset"
                            >
                              <option value="">
                                {{ t('assets.match.review.choose') }}
                              </option>
                              <option
                                v-for="e in options(i)"
                                :key="e.asset"
                                :value="e.asset"
                              >
                                {{
                                  t('assets.match.review.option', {
                                    name: e.name,
                                    asset: e.asset,
                                    month: month(cand.date),
                                    amount: amt(e.scheduleMonth),
                                  })
                                }}
                              </option>
                              <option
                                v-if="r.asset && noLonger.includes(r.asset)"
                                :value="r.asset"
                              >
                                {{ nameOf(r.asset) }}
                              </option>
                            </Select>
                            <FieldError
                              v-if="issueAt(`allocations[${i}].asset`)"
                              :id="`${form.key}-asset-${i}-err`"
                              :field="`allocations[${i}].asset`"
                              >{{ issueText(issueAt(`allocations[${i}].asset`)!) }}</FieldError
                            >
                            <FieldError
                              v-else-if="r.asset && noLonger.includes(r.asset)"
                              :id="`${form.key}-asset-${i}-err`"
                              :field="`allocations[${i}].asset`"
                              data-test="match-no-longer"
                              >{{
                                t('assets.match.err.noLonger', {
                                  name: nameOf(r.asset),
                                })
                              }}</FieldError
                            >
                          </div>
                          <div class="space-y-1">
                            <Label :for="`${form.key}-amount-${i}`">{{
                              t('assets.match.review.amount', { n: i + 1 })
                            }}</Label>
                            <Input
                              :id="`${form.key}-amount-${i}`"
                              v-model="r.amount"
                              inputmode="decimal"
                              class="tnum text-right"
                              :aria-invalid="
                                issueAt(`allocations[${i}].amount`)
                                  ? 'true'
                                  : undefined
                              "
                              :aria-describedby="
                                issueAt(`allocations[${i}].amount`)
                                  ? `${form.key}-amount-${i}-err`
                                  : undefined
                              "
                              data-test="match-amount"
                            />
                            <FieldError
                              v-if="issueAt(`allocations[${i}].amount`)"
                              :id="`${form.key}-amount-${i}-err`"
                              :field="`allocations[${i}].amount`"
                              >{{ issueText(issueAt(`allocations[${i}].amount`)!) }}</FieldError
                            >
                          </div>
                          <div
                            v-if="form.rows.length > 1"
                            class="match-row-remove"
                          >
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              :aria-label="
                                t('assets.match.review.remove', { n: i + 1 })
                              "
                              data-test="match-remove"
                              @click="removeRow(i)"
                              >{{
                                t('assets.match.review.removeShort')
                              }}</Button
                            >
                          </div>
                        </div>
                        <Button
                          v-if="form.rows.length < cand.eligible.length"
                          type="button"
                          size="sm"
                          variant="outline"
                          data-test="match-add"
                          @click="addRow"
                          >{{ t('assets.match.review.add') }}</Button
                        >
                        <FieldError
                          v-if="issueAt('allocations')"
                          field="allocations"
                          >{{ issueText(issueAt('allocations')!) }}</FieldError
                        >
                      </fieldset>

                      <!-- What changes, for every selected asset (Q3). -->
                      <div
                        v-for="x in impacts"
                        :key="x.asset"
                        class="text-sm space-y-0.5"
                        :data-asset="x.asset"
                        data-test="match-impact"
                      >
                        <p class="font-semibold break-words">
                          {{ t('assets.match.impact.title', { name: x.name }) }}
                        </p>
                        <p class="tnum">
                          {{
                            t('assets.match.impact.accumulated', {
                              date: day(asOf),
                              before: amt(x.accumulatedBefore),
                              after: amt(x.accumulatedAfter),
                            })
                          }}
                        </p>
                        <p class="tnum">
                          {{
                            t('assets.match.impact.nbv', {
                              before: amt(x.nbvBefore),
                              after: amt(x.nbvAfter),
                            })
                          }}
                        </p>
                        <p class="tnum">
                          {{
                            t('assets.match.impact.booked', {
                              before: amt(x.bookedBefore),
                              after: amt(x.bookedAfter),
                              cap: amt(x.cap),
                            })
                          }}
                        </p>
                        <p class="tnum">
                          {{
                            t('assets.match.impact.schedule', {
                              month: month(cand.date),
                              amount: amt(x.scheduleMonth),
                            })
                          }}
                        </p>
                      </div>

                      <details
                        v-if="cand.ineligible.length"
                        class="text-sm"
                        data-test="match-not-offered"
                      >
                        <summary class="link cursor-pointer">
                          {{
                            tn(
                              'assets.match.review.notOffered',
                              cand.ineligible.length
                            )
                          }}
                        </summary>
                        <ul class="mt-1 space-y-1">
                          <li
                            v-for="x in cand.ineligible"
                            :key="x.asset"
                            class="break-words"
                          >
                            {{ ineligibleWords(x.asset, x.reason) }}
                          </li>
                        </ul>
                      </details>

                      <!-- Duplicate month: one checkbox beside the warning (Q4). -->
                      <Notice
                        v-if="dup.assets.length"
                        level="attention"
                        data-test="match-duplicate"
                      >
                        <p
                          v-for="e in dup.assets"
                          :key="e.asset"
                          class="break-words"
                        >
                          {{
                            t('assets.match.review.duplicate', {
                              name: e.name,
                              month: month(cand.date),
                              entries: e.duplicate!.entries.map((d) => `${d.entry} (${amt(d.amount)}${d.matched ? `, ${t('assets.match.review.byMatch')}` : ''})`).join('; '),
                            })
                          }}
                        </p>
                        <label class="flex items-start gap-2 mt-2">
                          <input
                            :id="`${form.key}-ack`"
                            v-model="form.ack"
                            type="checkbox"
                            :aria-invalid="
                              issueAt('acknowledge') ? 'true' : undefined
                            "
                            :aria-describedby="
                              issueAt('acknowledge')
                                ? `${form.key}-ack-err`
                                : undefined
                            "
                            data-test="match-ack"
                          />
                          <span>{{
                            t('assets.match.review.duplicateCheck', {
                              entry: c.entry,
                              month: month(cand.date),
                            })
                          }}</span>
                        </label>
                        <FieldError
                          v-if="issueAt('acknowledge')"
                          :id="`${form.key}-ack-err`"
                          field="acknowledge"
                          >{{ issueText(issueAt('acknowledge')!) }}</FieldError
                        >
                      </Notice>

                      <!-- Closed period: before Confirm (Q5). -->
                      <Notice
                        v-if="closed"
                        level="attention"
                        data-test="match-closed"
                        >{{
                          t('assets.match.review.closed', {
                            date: day(cand.date),
                            entry: c.entry,
                          })
                        }}</Notice
                      >

                      <div class="space-y-1">
                        <Label :for="`${form.key}-note`">{{
                          t('assets.match.review.note')
                        }}</Label>
                        <Textarea
                          :id="`${form.key}-note`"
                          v-model="form.note"
                          :aria-invalid="issueAt('note') ? 'true' : undefined"
                          :aria-describedby="`${form.key}-note-help${
                            issueAt('note') ? ` ${form.key}-note-err` : ''
                          }`"
                          data-test="match-note"
                        />
                        <p
                          :id="`${form.key}-note-help`"
                          class="text-xs text-text-muted"
                        >
                          {{
                            t('assets.match.review.noteHelp', { min: MIN_NOTE })
                          }}
                        </p>
                        <FieldError
                          v-if="issueAt('note')"
                          :id="`${form.key}-note-err`"
                          field="note"
                          >{{ issueText(issueAt('note')!) }}</FieldError
                        >
                      </div>
                      <p
                        class="text-sm text-text-muted"
                        data-test="match-your-name"
                      >
                        {{
                          t('assets.match.review.yourName', {
                            name: session.name,
                          })
                        }}
                      </p>
                      <div class="flex flex-wrap gap-2">
                        <Button
                          type="submit"
                          :disabled="form.saving"
                          :aria-busy="
                            form.saving || sendBusy ? 'true' : undefined
                          "
                          data-test="match-confirm"
                          >{{
                            form.saving
                              ? t('assets.match.saving')
                              : t('assets.match.confirm')
                          }}</Button
                        >
                        <Button
                          type="button"
                          variant="ghost"
                          data-test="match-cancel"
                          @click="closeEntry(c)"
                          >{{ t('assets.match.cancel') }}</Button
                        >
                      </div>
                    </form>

                    <!-- Details (a viewer, or an entry no review can take). -->
                    <div v-else class="space-y-2" data-test="match-readonly">
                      <p
                        v-if="c.proposal?.length && c.matchable"
                        class="text-sm"
                        data-test="match-readonly-suggestion"
                      >
                        {{ t('assets.match.review.suggestionOnly') }}
                        {{ assetsWords(c.proposal) }}
                      </p>
                      <ul
                        v-if="c.eligible.length"
                        class="text-sm space-y-1"
                        data-test="match-readonly-eligible"
                      >
                        <li
                          v-for="e in c.eligible"
                          :key="e.asset"
                          class="break-words"
                        >
                          {{
                            t('assets.match.review.eligibleLine', {
                              name: e.name,
                              month: month(c.date),
                              schedule: amt(e.scheduleMonth),
                              booked: amt(e.booked),
                              nbv: amt(e.netBookValue),
                            })
                          }}
                        </li>
                      </ul>
                      <ul
                        v-if="c.ineligible.length"
                        class="text-sm space-y-1"
                        data-test="match-readonly-ineligible"
                      >
                        <li
                          v-for="x in c.ineligible"
                          :key="x.asset"
                          class="break-words"
                        >
                          {{ ineligibleWords(x.asset, x.reason) }}
                        </li>
                      </ul>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        data-test="match-close"
                        @click="closeEntry(c)"
                        >{{ t('assets.match.close') }}</Button
                      >
                    </div>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </Card>
    </div>

    <!-- Matched entries: partial ones stay visibly partial (S2-2). -->
    <div v-if="matched.length" class="space-y-2" data-test="match-matched">
      <h3 class="font-semibold">{{ t('assets.match.matched.title') }}</h3>
      <ul class="space-y-2">
        <li
          v-for="m in matched"
          :id="rowId(m.id)"
          :key="m.id"
          tabindex="-1"
          :class="['space-y-1', reached === m.id ? 'match-reached' : '']"
          :data-entry="m.entry"
          data-test="match-matched-item"
        >
          <Badge
            v-if="reached === m.id"
            variant="info"
            data-test="match-reached"
            >{{ t('assets.match.standing.mark') }}</Badge
          >
          <p class="break-words">
            <router-link class="link mono" :to="docLink(m.entry)">{{
              m.entry
            }}</router-link>
            · {{ day(m.date) }} ·
            <span class="tnum">{{ amt(m.amount) }}</span>
          </p>
          <ul class="text-sm pl-4">
            <li v-for="a in m.allocations" :key="a.asset" class="break-words">
              <span class="tnum">{{ amt(a.amount) }}</span> →
              {{ nameOf(a.asset) }}
            </li>
          </ul>
          <p class="text-sm text-text-muted break-words">
            {{
              t('assets.match.matched.by', {
                who: m.decidedBy,
                when: when(m.decidedAt),
              })
            }}<template v-if="m.note">: “{{ m.note }}”</template>
          </p>
          <div class="flex flex-wrap gap-2">
            <Badge
              v-if="m.left"
              variant="warning"
              size="compact"
              data-test="match-badge-partial"
              >{{
                t('assets.match.matched.partial', { left: amt(m.left) })
              }}</Badge
            >
            <Badge
              v-if="m.acknowledged.includes('DUPLICATE_PERIOD')"
              variant="info"
              size="compact"
              data-test="match-badge-duplicate"
              >{{ t('assets.match.matched.duplicate') }}</Badge
            >
            <Badge
              v-if="m.inClosedPeriod"
              variant="outline"
              size="compact"
              data-test="match-badge-closed"
              >{{ t('assets.match.matched.closedBadge') }}</Badge
            >
          </div>
          <p
            v-if="m.inClosedPeriod"
            class="text-sm text-text-muted"
            data-test="match-closed-marker"
          >
            {{ t('assets.match.matched.closed') }}
          </p>
          <template v-if="canDecide">
            <Button
              :id="`${matchKey(account, m.id)}-back`"
              size="sm"
              variant="outline"
              :aria-expanded="
                back?.key === matchKey(account, m.id) ? 'true' : 'false'
              "
              :aria-controls="`${matchKey(account, m.id)}-back-form`"
              data-test="match-take-back"
              @click="openBack(m.id, m.entry, false, m)"
              >{{ t('assets.match.takeBack') }}</Button
            >
            <form
              v-if="back?.key === matchKey(account, m.id)"
              :id="`${back.key}-back-form`"
              class="space-y-2"
              data-test="match-back-form"
              @submit.prevent="takeBack"
            >
              <Label :for="`${back.key}-back-note`">{{
                t('assets.match.back.note')
              }}</Label>
              <Textarea
                :id="`${back.key}-back-note`"
                v-model="back.note"
                :aria-invalid="back.noteError ? 'true' : undefined"
                :aria-describedby="
                  back.noteError ? `${back.key}-back-note-err` : undefined
                "
                data-test="match-back-note"
              />
              <FieldError
                v-if="back.noteError"
                :id="`${back.key}-back-note-err`"
                field="note"
                >{{ back.noteError }}</FieldError
              >
              <p
                v-if="back.error"
                :id="`${back.key}-back-error`"
                class="text-sm text-status-danger-fg"
                role="alert"
                tabindex="-1"
                data-test="match-back-error"
              >
                {{ back.error }}
              </p>
              <div class="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  size="sm"
                  :disabled="back.saving"
                  :aria-busy="back.saving || sendBusy ? 'true' : undefined"
                  data-test="match-back-send"
                  >{{
                    back.saving
                      ? t('assets.match.saving')
                      : t('assets.match.back.send')
                  }}</Button
                >
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-test="match-back-cancel"
                  @click="closeBack"
                  >{{ t('assets.match.cancel') }}</Button
                >
              </div>
            </form>
          </template>
        </li>
      </ul>
    </div>

    <!-- Every decision, newest first (lead's amendment 6). -->
    <details v-if="history.length" class="text-sm" data-test="match-history">
      <summary class="link cursor-pointer">
        {{ tn('assets.match.history.title', history.length) }}
      </summary>
      <p class="mt-1 text-text-muted" data-test="match-history-current">
        {{ t(currentKey) }}
      </p>
      <ul class="mt-1 space-y-2">
        <li
          v-for="h in history"
          :key="h.id"
          class="break-words"
          :data-id="h.id"
          data-test="match-history-item"
        >
          {{
            t(
              h.action === 'matched'
                ? 'assets.match.history.matched'
                : 'assets.match.history.unmatched',
              {
                when: when(h.decidedAt),
                who: h.decidedBy,
                entry: h.entry,
                assets: assetsWords(h.allocations),
              }
            )
          }}
          <span v-if="h.note" class="block text-text-muted"
            >“{{ h.note }}”</span
          >
          <span
            v-if="h.acknowledged.includes('DUPLICATE_PERIOD')"
            class="block text-text-muted"
            >{{ t('assets.match.matched.duplicate') }}</span
          >
          <span v-if="h.inClosedPeriod" class="block text-text-muted">{{
            t('assets.match.matched.closedBadge')
          }}</span>
        </li>
      </ul>
    </details>
  </section>
</template>

<style>
/* The match a refusal led to: a bar and its label, not colour alone. */
.match-reached {
  border-left: 4px solid var(--color-focus);
  padding-left: 0.75rem;
}
.cell-detail {
  padding: 0.75rem 1rem;
}
.match-sum {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
  gap: 0.5rem 1rem;
}
.match-sum dt {
  font-size: 0.75rem;
  color: var(--color-text-muted);
}
.match-sum dd {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.match-row {
  display: grid;
  gap: 0.5rem;
}
@media (min-width: 640px) {
  .match-row {
    grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) auto;
    align-items: end;
  }
}
.ui-error-summary {
  border-left: 3px solid var(--color-status-danger-fg);
  padding: 0.5rem 0.75rem;
}
</style>
