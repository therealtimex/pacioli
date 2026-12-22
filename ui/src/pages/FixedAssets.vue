<script setup lang="ts">
/**
 * r20: the fixed asset register as at a date (#37, GET
 * /api/view/fixed-assets?asOf). Whether it ties to the ledger first (and,
 * when it does not, each account's ledger and register balances and the
 * difference), then each asset: status, cost, accumulated depreciation, net
 * book value; an asset brought in part-way with its opening date and the
 * depreciation before it; a disposed one with the date and its entry;
 * depreciation the schedule has reached but not yet posted. The totals are
 * of the assets not disposed. Read-only. A table from 640 px; labelled cards
 * below.
 *
 * Task ga7 (G3 area 8, issue 164): the List template. PageHeader with
 * Refresh, the cooperative's book link a line under it; As at in
 * StatementBar, on change (Product/UX ga7 Q2); StateBlock for loading,
 * failed and no asset. Ties: an ok Alert. Doesn't tie: an attention right
 * above the register. The register whole with its totals (no Pager); cards
 * while the content is under 52 rem (Product/UX ga7 S3-1: it ran off the
 * side at 480–640). The cooperative's book stays below, with or without an
 * asset.
 *
 * Task fa2b (issue 246 round 2b): the matches. The banner says each
 * account's state in words that know its kind (an asset account or an
 * accumulated depreciation account, lead's amendment 1), with Why and a
 * link to the account's section. Below the tie table, in its order, one
 * section per accumulated account with entries naming no asset, matches
 * or lapsed matches (AssetMatchSection): the owner or a named approver
 * reviews and matches an entry, or takes a match back; a viewer reads it
 * all with no form. Register lines a person's match is part of get a
 * closed "where its depreciation comes from".
 *
 * Task fa4 (issue 246 round 4, Product/UX answer 1): accounts with a balance
 * that no asset in this view uses are named in the same notice, with their
 * own reason and Why, and are the tie table's last rows. An empty register
 * view with such accounts keeps its sentence first, then both. They have no
 * Review link and no match section: there is no asset to match to.
 */
import WholeText from '../components/WholeText.vue';
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  assetStatus,
  registerTie,
  sourceKey,
  unregisteredRows,
  type IndivisibleBookView,
  unpostedDepreciation,
  type FixedAssetRegister,
} from '../lib/assets';
import { session, t, tn } from '../lib/session';
import { plain } from '../lib/ownerWords';
import { amt, day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { errorWords } from '../lib/pageState';
import { reportState } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';
import AssetMatchSection from '../components/AssetMatchSection.vue';
import { focusAfterIfStill } from '../lib/focusHeading';
import { onMovedOn } from '../lib/movedOn';
import {
  anyDifference,
  bannerLines,
  matchOnlyAccounts,
  matchSections,
  needsRegistering,
  noLapsedLeft,
  registerWithoutTakenBack,
  withoutTakenBack,
  sectionId,
  servedWords,
  showSources,
  stateWordKey,
  unregisteredLines,
  unregisteredStateKey,
  type BannerLine,
  type FixedAssetMatchesView,
  type Held,
  type MatchedRegisterAsset,
  type MatchSection,
  type ReconciledTieRow,
  type SentAnswer,
  type UnregisteredLine,
} from '../lib/fixedAssetMatches';

const route = useRoute();
const router = useRouter();
const asOf = computed(() =>
  typeof route.query.asOf === 'string' && route.query.asOf
    ? route.query.asOf
    : today()
);
/** #72 R1: the date applies on change, once it is whole. */
function setBar(key: string, v: string) {
  if (key === 'date')
    void router.replace({ query: { ...route.query, asOf: v || undefined } });
}

/**
 * task k113 (issue 113 C7, c113 FU 10): a cooperative's book of indivisible
 * assets and its fund comes with the register (absent for any other
 * company).
 */
const book = ref<IndivisibleBookView | null>(null);
/** Product/UX Q7: the link at the top takes focus to the book's heading. */
function toBook() {
  const h = document.getElementById('indivisible-book-title');
  h?.scrollIntoView?.({ block: 'start' });
  h?.focus();
}
/**
 * fa2b v6 (the verifier's interim note 2): only the latest-started register
 * read writes the cooperative's book, as useLoad does for its own data.
 */
let regRead = 0;
const reg = useLoad(async () => {
  const mine = ++regRead;
  const out = await api.view<{
    fixedAssets: FixedAssetRegister;
    indivisibleBook?: IndivisibleBookView;
  }>(token(), 'fixed-assets', { asOf: asOf.value });
  if (mine === regRead) book.value = out.indivisibleBook ?? null;
  return out.fixedAssets;
});
/** A "Came from" value in the page's words; the server's value if unknown. */
const source = (v: string | null | undefined) => {
  const k = sourceKey(v);
  return k ? t(k) : v ?? '';
};
const tie = computed(() => (reg.data.value ? registerTie(reg.data.value) : []));
const status = (s: string) => {
  const x = assetStatus(s);
  return { text: x.labelKey ? t(x.label) : x.label, variant: x.variant };
};
// A failed Refresh is said, not the old answer as if fresh (verifier ga7
// v4 must 1; master's DonorRestrictions pattern).
const block = computed(() =>
  reportState(
    {
      // fa2b v6c: an old register stays hidden until a read succeeds (its
      // Try again keeps the data, and clears the error as it starts).
      data: registerHidden.value ? null : reg.data.value,
      error: reg.error.value,
    },
    // fa2b v3 (Product/UX direction 3): an empty register view is the
    // plain empty state only when no match evidence is pending, failed,
    // shown or just taken back; otherwise its truth comes first, then the
    // match-only accounts.
    // Task fa4: nor when accounts with a balance have no asset here.
    !reg.data.value?.assets.length &&
      !matchEvidence.value &&
      !noAssetHere.value.length
  )
);
/* -------------------------------------------- task fa2b: the matches */
const matches = useLoad(
  async () =>
    (
      await api.view<{ fixedAssetMatches: FixedAssetMatchesView }>(
        token(),
        'fixed-asset-matches',
        { asOf: asOf.value }
      )
    ).fixedAssetMatches
);
/** The owner and named approvers match; a viewer reads. */
const canDecide = computed(() => session.role === 'approver');
/**
 * The period lock, for the closed-period notice before Confirm: read only
 * for a sign-in that can confirm, never a viewer's (lead's amendment 11).
 * A failed read shows no notice and breaks nothing else.
 */
const lockDate = ref<string | null>(null);
async function readLock() {
  if (!canDecide.value) return;
  try {
    lockDate.value = (await api.periodLock(token())).periodLock.lockDate;
  } catch {
    lockDate.value = null;
  }
}
/** The review open on the page (one at a time, Product/UX S2-1). */
const openReview = ref<string | null>(null);
/**
 * fa2b v3/v4 (Product/UX directions 3 and 5; the verifier's v3 REVISE; the
 * lead's v4 answer): after a Take back the row is dropped from what the
 * page holds at once (the POST succeeded), so no failed or pending reread
 * shows it again. On a match-only account the page then says what happened
 * and places focus (the section may be gone), settled only by a matches
 * read that started after the Take back, for the same date, and only once
 * it succeeded and the register read is in too. A failed read says the
 * success and that the list couldn't be refreshed, and its Try again
 * settles the same Take back. A date change or a Refresh drops it: a late
 * answer writes no status and moves no focus. "None remain" is said only
 * when no lapsed match is left anywhere on the page.
 */
const backDone = ref<'clear' | 'taken' | 'stale' | 'checked' | null>(null);
/**
 * fa2b v5 (the lead's v5b ruling 3): a view is a date as read; a date change
 * or a Refresh makes a new one. A Take back belongs to the view it started
 * in: an answer in a later view settles nothing (no status, no focus).
 */
/**
 * fa2b v6 (the lead's v6 answer): one Match or Take back is sent at a time
 * on this page, and the newest action owns the page's status and focus.
 * `current` is its token. A newer send, a Refresh or a date change (a new
 * view) replaces it, so an older answer writes nothing and moves no focus.
 */
let nextToken = 0;
let current = 0;
/** A Match or Take back is being sent: other sends wait (busy). */
const sending = ref(false);
/** A Refresh or a date change: a new view; no action owns the page now. */
function newView() {
  current = 0;
  held.value = null;
  stopLooking();
  refreshing = false;
  settling = null;
  retryAsked = false;
}
/**
 * A date change is a new view from the moment it starts (an answer
 * arriving while the route changes belongs to the old one).
 */
const stopViewGuard = router.beforeEach((to, from) => {
  if (to.name === from.name && to.query.asOf !== from.query.asOf) newView();
});
onBeforeUnmount(stopViewGuard);
/** A send starts: its token, or null while another is being sent. */
function beginSend(): number | null {
  if (sending.value) return null;
  sending.value = true;
  held.value = null;
  stopLooking();
  // An earlier Take back still settling is closed, and a running Try again
  // loses the page: they say nothing more.
  settling = null;
  retryAsked = false;
  return (current = ++nextToken);
}
/** Whether an action still owns the page's status and focus. */
const isCurrent = (tok: number) => tok !== 0 && tok === current;
/**
 * Task fa6: what the page still says of the last send (a refusal that proved
 * it old, a take back that did something else than the page showed), on its
 * account's section, which stays for it. One at a time, as sends are. A
 * reread or Try again never clears it; a form opened or closed there, a new
 * send, a Refresh or a date change does.
 */
const held = ref<Held | null>(null);
const heldOn = (account: string) =>
  held.value?.account === account ? held.value : null;
/** A Take back that got no answer: its match, until a read shows it gone. */
let unsureBack: { account: string; id: string; entry: string } | null = null;
function holdOn(account: string, h: Omit<Held, 'account'>) {
  held.value = { account, ...h };
}
function unsureOn(account: string, b: { id: string; entry: string } | null) {
  noAnswerYet = true;
  if (b) unsureBack = { account, ...b };
}
function acted(account: string) {
  if (held.value?.account === account) held.value = null;
}
/** A refused Take back proved this match is gone: its row goes, then read. */
function matchGone(account: string, id: string) {
  dropMatch(account, id, true);
  backDone.value = null;
  void readBoth();
}
/** Take a match out of what the page holds (register lines: lapsed only). */
function dropMatch(account: string, id: string, fromRegister: boolean) {
  // Known now: a later answer said what became of it.
  if (unsureBack?.id === id) unsureBack = null;
  if (matches.data.value)
    matches.data.value = withoutTakenBack(matches.data.value, account, id);
  if (fromRegister && reg.data.value)
    reg.data.value = registerWithoutTakenBack(reg.data.value, account, id);
}
/** After a matches read: a match whose Take back got no answer may be gone. */
function settleUnsure() {
  const u = unsureBack;
  const view = matches.data.value;
  // One thing is said at a time; the next read says it otherwise.
  if (!u || !view || held.value) return;
  const there = view.accounts.some((a) =>
    [...a.matched, ...a.lapsed].some((m) => m.id === u.id)
  );
  if (there) return;
  unsureBack = null;
  held.value = {
    account: u.account,
    tone: 'done',
    text: t('assets.match.noAnswer.backGone', { entry: u.entry }),
    standing: null,
  };
}
/**
 * Task fa6 (Product/UX answer 1, point 2; the lead): a send got no answer
 * and the page said to press Refresh and look. What Refresh (or Try again)
 * then finds is brought into view, with focus, unless the person has done
 * something else meanwhile. `looking` is where they pressed; null: nobody is
 * waiting for it.
 */
const REFRESH = '[data-test=refresh]';
/** Entries whose Confirm has no answer (AssetMatchSection), while the page is open. */
const unanswered = new Set<string>();
/** Task ac1: matches recorded from this page, by review key, and their line. */
const recorded = new Map<string, { id: string; text: string }>();
/** A send got no answer, and nothing has shown yet what became of it. */
let noAnswerYet = false;
let looking: string | null = null;
let stopMoved: () => void = () => undefined;
function look(from: string) {
  stopLooking();
  looking = from;
  if (from === REFRESH) stopMoved = onMovedOn(from, stopLooking);
}
function stopLooking() {
  looking = null;
  stopMoved();
  stopMoved = () => undefined;
}
onBeforeUnmount(stopLooking);
/** Reads that ended well since a press of Refresh or Try again: sections look. */
const looked = ref(0);
/** What a look found (a section, or the page's held line): the first is shown. */
function found(sel: string) {
  noAnswerYet = false;
  const from = looking;
  if (!from) return;
  stopLooking();
  void focusAfterIfStill(sel, from);
}
/** A Refresh is being read (its outcome is said even if nobody waits). */
let refreshing = false;
/** Both reads a Refresh asked for have ended (the register can move the page). */
async function settleLook() {
  if (!refreshing || reg.loading.value || matches.loading.value) return;
  refreshing = false;
  if (matches.error.value) {
    // Still not known: the lists' own Try again is the next step.
    const from = looking;
    stopLooking();
    if (from && noAnswerYet)
      void focusAfterIfStill('[data-test=matches-retry]', from);
    return;
  }
  looked.value++;
  await nextTick();
  // A Refresh clears what was held, so this is what the read found.
  if (held.value) found(`#${sectionId(held.value.account)}-held`);
  stopLooking();
}
interface Settling {
  account: string;
  /** Where its Take back left focus (its form). */
  from: string;
  /** Its reread asked for (by reloadAll, right after the Take back). */
  armed: boolean;
  /** A matches read since then succeeded. */
  fresh: boolean;
}
let settling: Settling | null = null;
/**
 * A send's answer (`sent` null: it failed). A taken-back row leaves the
 * page whatever happened since (v5b ruling 1). True: the action still owns
 * the page, so its section may say so and a Take back settles. Else an
 * accepted send rereads (a read that started before it may have missed it)
 * and says nothing.
 */
function answered(
  tok: number,
  account: string,
  inRegister: boolean,
  sent: SentAnswer | null
): boolean {
  sending.value = false;
  const own = isCurrent(tok);
  if (!sent) return own;
  const taken = sent.tookBack;
  // Rule 3 (the lead's ruling on the verifier's v6 probe): every accepted
  // Take back leaves the held matches view, active or lapsed; its register
  // section stays until a matches read succeeds. Register lines hold only
  // lapsed matches.
  if (taken && inRegister) keptBack.value = new Set(keptBack.value).add(account);
  if (taken) dropMatch(account, taken.id, taken.lapsed);
  noAnswerYet = unsureBack !== null;
  if (!own) {
    void readBoth();
    return false;
  }
  if (taken && !inRegister)
    settling = { account, from: sent.from, armed: false, fresh: false };
  return true;
}
/** The match-only accounts the matches read serves now. */
const servedMatchOnly = () =>
  reg.data.value && matches.data.value
    ? matchOnlyAccounts(reg.data.value, matches.data.value)
    : [];
/** After a successful reread: a status, or focus where the work is. */
function settleBack(account: string, from: string) {
  const left = servedMatchOnly();
  if (left.length) {
    backDone.value = null;
    const at = left.find((a) => a.account === account) ?? left[0];
    void focusAfterIfStill(`#${sectionId(at.account)}`, from);
    return;
  }
  // Rule 4, decided by noneLeft alone. Else the section went but lapsed
  // matches may remain on accounts the register lists (direction 5): said
  // neutrally, never "none remain".
  backDone.value = noneLeft.value ? 'clear' : 'taken';
  void focusAfterIfStill('#assets-back-done', from);
}
/** Settles the Take back once its fresh read and the register are in. */
function trySettle() {
  const s = settling;
  if (!s || !s.fresh) return;
  if (reg.loading.value || matches.loading.value) return;
  settling = null;
  settleBack(s.account, s.from);
}
const readBoth = () =>
  Promise.all([reg.load({ keep: true }), matches.load({ keep: true })]);
/**
 * An action's reread (the `reload` a section calls after a decision): it
 * arms its own Take back's settlement, else clears an earlier status. Not a
 * new view (the lead's v5b ruling 3: only a Refresh or a date change is).
 */
async function reloadAll() {
  if (settling && !settling.armed) settling.armed = true;
  else backDone.value = null;
  await readBoth();
}
/**
 * fa2b v5 (Product/UX answer 6 S2; the lead's v5 answer): rows kept from an
 * earlier read are stale from the end of a failed matches read until a read
 * succeeds. A retry clears the error as it starts, so the error alone is no
 * proof: this is set only when a read ends.
 */
const matchesStale = ref(false);
/**
 * fa2b v6: register accounts kept on the page after their own accepted Take
 * back, until a matches read succeeds (or the date changes).
 */
const keptBack = ref<ReadonlySet<string>>(new Set());
/** fa2b v5 (S3): Try again was pressed; its success may move focus once. */
let retryAsked = false;
/** Where Try again is: focus still there (or on nothing) may be moved. */
const RETRY_FROM = '[data-test=matches-error]';
/**
 * fa2b v5 (the lead's v5b ruling 2, as ApprovalList does): Try again and its
 * alert stay on the page, busy, until the answer (useLoad clears the error
 * as a read starts), so the button that has focus never goes away under it;
 * a failed retry leaves focus on it.
 */
const retrying = ref(false);
let retryError = '';
function retryMatches() {
  if (retrying.value) return;
  retryError = matches.error.value;
  retrying.value = true;
  // Rule 2: Try again owns status and focus only with no send in flight.
  retryAsked = !sending.value;
  void matches.load({ keep: true });
}
/**
 * After a successful Try again, its button gone: focus, only if it is still
 * where Try again left it, to the first account with lapsed matches
 * (match-only first, then the register's), or to a status saying none are
 * left to review (no Take back claimed: a Refresh closed it).
 */
function focusAfterRetry() {
  // Task fa6: a refusal still shown is what the reread was for: focus goes
  // to it, and no status about lapsed matches is added.
  if (held.value)
    return void focusAfterIfStill(
      `#${sectionId(held.value.account)}-held`,
      RETRY_FROM
    );
  const only = servedMatchOnly().find((a) => a.lapsed.length);
  if (only)
    return void focusAfterIfStill(`#${sectionId(only.account)}`, RETRY_FROM);
  const next = sections.value.find((x) => x.view.lapsed.length);
  if (next) return void focusAfterIfStill(`#${next.section}`, RETRY_FROM);
  // fa2b v6 (the verifier's v5 item 2): "none to review" only when true of
  // the whole page (noneLeft); a register line read earlier may still show
  // one, and then focus goes to it (no status).
  if (noneLeft.value) {
    backDone.value = 'checked';
    return void focusAfterIfStill('#assets-back-done', RETRY_FROM);
  }
  // Else the first register-line warning if the register is shown, else
  // (its read failed) the register's own Try again.
  void focusAfterIfStill(
    registerHidden.value
      ? '[data-test=state-retry]'
      : '[data-test=asset-lapsed]',
    RETRY_FROM
  );
}
/**
 * The end of a matches read (useLoad ends only the latest): whether the kept
 * rows are stale; for a Take back settling, a failure says the list couldn't
 * be refreshed (once) and a success is the fresh read; else a successful
 * Try again places focus.
 */
watch(
  () => matches.loading.value,
  (loading) => {
    if (loading) return;
    retrying.value = false;
    const failed = !!matches.error.value;
    matchesStale.value = failed && !!matches.data.value;
    if (!failed && keptBack.value.size) keptBack.value = new Set();
    if (failed) retryAsked = false;
    else settleUnsure();
    void settleLook();
    const s = settling;
    if (!s || !s.armed) return void trySettleRetry();
    // A Take back settling owns the page's status and focus.
    retryAsked = false;
    if (failed) {
      if (backDone.value === 'stale') return;
      backDone.value = 'stale';
      void focusAfterIfStill('#assets-back-done', s.from);
      return;
    }
    s.fresh = true;
    trySettle();
  }
);
/**
 * fa2b v6c (the lead's finding): from the end of a failed register read
 * until one succeeds, the kept register's figures and state are old, so a
 * section shows no state sentence and no Why (its rows, forms and typed
 * text stay; the register's own error says why). Set when a read ends, as
 * matchesStale: a retry clears the error as it starts.
 */
const registerStale = ref(false);
/**
 * fa2b v6 (the lead's ruling on the verifier's probe at 8ee50159): the
 * cooperative's book and the link to it show under one condition, never
 * from a kept register that is stale or while a new date's register loads.
 */
const bookShown = computed(
  () => !!book.value && !!reg.data.value && !registerStale.value
);
/** The kept register isn't shown: its last read failed, or it is failing now. */
const registerHidden = computed(
  () => !!reg.error.value || registerStale.value
);
/**
 * fa2b v6 (the lead's ruling on the verifier's note 3): the one place rule 4
 * is decided. The latest register and matches reads for this date both
 * succeeded, neither is running, neither view is stale or hidden, and no
 * lapsed match is left anywhere on the page.
 */
const noneLeft = computed(
  () =>
    !reg.loading.value &&
    !matches.loading.value &&
    !reg.error.value &&
    !matches.error.value &&
    !registerStale.value &&
    !matchesStale.value &&
    !!reg.data.value &&
    !!matches.data.value &&
    noLapsedLeft(reg.data.value, matches.data.value)
);
/**
 * A successful Try again places status and focus only once both reads have
 * ended, as a Take back's settlement does. A send, a Refresh or a date
 * change in between drops it (retryAsked).
 */
function trySettleRetry() {
  if (!retryAsked || reg.loading.value || matches.loading.value) return;
  retryAsked = false;
  if (!matches.error.value) void lookAfterRetry();
}
/** Try again: what became of a send with no answer first, else as before. */
async function lookAfterRetry() {
  if (held.value) return focusAfterRetry();
  look(RETRY_FROM);
  looked.value++;
  await nextTick();
  if (looking !== RETRY_FROM) return;
  stopLooking();
  focusAfterRetry();
}
watch(
  () => reg.loading.value,
  (loading) => {
    if (loading) return;
    registerStale.value = !!reg.error.value && !!reg.data.value;
    trySettleRetry();
    trySettle();
    void settleLook();
  }
);
/** Match evidence an empty register view must not hide (direction 3). */
const matchEvidence = computed(
  () =>
    matches.loading.value ||
    !!matches.error.value ||
    matchOnly.value.length > 0 ||
    held.value !== null ||
    backDone.value !== null
);
const lines = computed<BannerLine[]>(() =>
  reg.data.value ? bannerLines(reg.data.value, matches.data.value) : []
);
/** Task fa4: the accounts no asset in this register view uses. */
const noAssetHere = computed<UnregisteredLine[]>(() =>
  reg.data.value ? unregisteredLines(reg.data.value) : []
);
const askToRegister = computed(() =>
  reg.data.value ? needsRegistering(reg.data.value) : false
);
const noAssetText = (l: UnregisteredLine) =>
  t(l.lineKey, {
    account: l.account,
    amount: amt(l.amount),
    asset: l.asset,
    date: l.from ? day(l.from) : '',
  });
/** The notice: a view with assets that doesn't tie, or such an account. */
const noTieShown = computed(() =>
  reg.data.value?.assets.length
    ? !reg.data.value.ledger.ties
    : noAssetHere.value.length > 0
);
const differs = computed(() =>
  reg.data.value ? anyDifference(reg.data.value) : false
);
const sections = computed(() =>
  reg.data.value && matches.data.value
    ? matchSections(
        reg.data.value,
        matches.data.value,
        keptBack.value,
        held.value?.account ?? null
      )
    : []
);
/**
 * fa2b v2: accounts no asset in this register view uses, served for their
 * lapsed matches. Shown whether or not the register ties (never a tie).
 */
const matchOnly = computed(() => servedMatchOnly());
/** A section's state sentence: the banner's line, or a match-only one. */
function sectionLine(sec: MatchSection): string {
  const { account } = sec;
  // Kept for what it holds, with no lapsed match below: no such line.
  if (!sec.inRegister)
    return sec.view.lapsed.length
      ? t('assets.match.orphan.section', { account })
      : '';
  const l = lineFor(account);
  return l ? lineText(l) : '';
}
/** A banner or section sentence for an account. */
function lineText(l: BannerLine): string {
  return t(l.lineKey, { account: l.account, difference: amt(l.difference) });
}
const why = (l: BannerLine | UnregisteredLine | undefined) =>
  l ? servedWords(l.words, session.lang) : null;
const lineFor = (account: string) =>
  lines.value.find((l) => l.kind === 'accumulated' && l.account === account);
/** The tie row's state word (kind-aware). */
function tieState(account: string, kindKey: string, ties: boolean): string {
  const r = reg.data.value;
  const x = r && unregisteredRows(r).find((u) => u.account === account);
  if (x) return t(unregisteredStateKey(x.reason));
  const rows = (
    kindKey === 'assets.tie.asset'
      ? r?.ledger.assetAccounts
      : r?.ledger.accumulatedDepreciationAccounts
  ) as ReconciledTieRow[] | undefined;
  const row = rows?.find((x) => x.account === account);
  return t(
    stateWordKey(
      kindKey === 'assets.tie.asset' ? 'asset' : 'accumulated',
      row?.state,
      ties
    )
  );
}
/** Whether the tie row reads as not reconciled (its state, not only D). */
function tieOff(account: string, kindKey: string, ties: boolean): boolean {
  const r = reg.data.value;
  const rows = (
    kindKey === 'assets.tie.asset'
      ? r?.ledger.assetAccounts
      : r?.ledger.accumulatedDepreciationAccounts
  ) as ReconciledTieRow[] | undefined;
  const st = rows?.find((x) => x.account === account)?.state;
  return st ? st !== 'reconciled' : !ties;
}
/** The banner's link: the account's section heading, focused. */
function toSection(account: string) {
  const h = document.getElementById(sectionId(account));
  h?.scrollIntoView?.({ block: 'start' });
  h?.focus();
}
const sources = (a: MatchedRegisterAsset) =>
  a.accumulatedBy && showSources(a) ? a.accumulatedBy : null;

/**
 * fa2b v6 (the lead's ruling on the verifier's note 3): the two "none"
 * statuses are shown only while noneLeft proves them. Otherwise "No lapsed
 * matches remain" falls back to "Match taken back." and "No lapsed matches
 * to review here." goes away, whatever ends late.
 */
const shownBackDone = computed(() =>
  noneLeft.value
    ? backDone.value
    : backDone.value === 'clear'
    ? 'taken'
    : backDone.value === 'checked'
    ? null
    : backDone.value
);
/** The Take back / Try again status's words. */
const backDoneKey = computed(() =>
  shownBackDone.value === 'clear'
    ? 'assets.match.backDone'
    : shownBackDone.value === 'taken'
    ? 'assets.match.backTaken'
    : shownBackDone.value === 'checked'
    ? 'assets.match.checkedNone'
    : 'assets.match.backStale'
);
/** fa2b v5 (ruling 4): either read running, Refresh is busy and waits. */
const reading = computed(() => reg.loading.value || matches.loading.value);
/** Refresh: a new view of the date, then both reads. */
function refresh() {
  if (reading.value) return;
  newView();
  backDone.value = null;
  refreshing = true;
  look(REFRESH);
  void readBoth();
}
/**
 * fa2b v5 (ruling 1): a register line's See link only when its section is
 * on the page (a banner Review link needs entries in the matches read, and
 * such an account always has a section).
 */
const hasSection = (account: string) =>
  sections.value.some((x) => x.account === account);
onMounted(() => {
  void reg.load();
  void matches.load();
  void readLock();
});
watch(asOf, () => {
  // A date change closes an open review: its facts are per date.
  openReview.value = null;
  newView();
  unsureBack = null;
  noAnswerYet = false;
  // The old date's Try again ends with no effect; its error never shows here.
  retryAsked = false;
  retrying.value = false;
  retryError = '';
  keptBack.value = new Set();
  backDone.value = null;
  void reg.load();
  void matches.load();
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="fixed-assets">
    <PageHeader :title="t('assets.title')" :intro="t(plain('assets.intro'))">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="reading ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <!-- task k113 (Product/UX Q7): the book is below the register. -->
    <!-- fa2b v6: the link only while the book it leads to is shown. -->
    <p v-if="bookShown">
      <a
        href="#indivisible-book"
        class="link"
        data-test="indivisible-book-jump"
        @click.prevent="toBook"
        >{{ t('assets.book.jump') }} <span aria-hidden="true">↓</span></a
      >
    </p>
    <StatementBar
      id-base="assets"
      :date="asOf"
      compare="none"
      :compare-options="[]"
      compare-words="pl.compare"
      @set="setBar"
    />
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(reg.error.value)"
      retry-focus="block"
      @retry="reg.load({ keep: true })"
    >
      <template #empty>
        <span data-test="assets-none"
          ><WholeText
            :text="
              t('assets.none', { date: day(reg.data.value?.asOf ?? asOf) })
            "
        /></span>
      </template>
      <div v-if="reg.data.value" class="space-y-4">
        <!-- fa2b v3 (Product/UX direction 3): an empty register view with
             match evidence: its truth first, then the evidence; no zero
             tables, never "ties". -->
        <template v-if="!reg.data.value.assets.length">
          <p data-test="assets-none">
            <WholeText
              :text="t('assets.none', { date: day(reg.data.value.asOf) })"
            />
          </p>
          <p
            v-if="matches.loading.value"
            class="text-sm text-text-muted"
            role="status"
            data-test="matches-checking"
          >
            {{ t('assets.match.checking') }}
          </p>
        </template>
        <!-- The tie first: ties, the page's answer; doesn't, an attention
             right above the register it is about. -->
        <Alert
          v-else-if="reg.data.value.ledger.ties"
          tone="ok"
          data-test="assets-ties"
        >
          {{ t('assets.ties', { date: day(reg.data.value.asOf) }) }}
        </Alert>
        <Notice v-if="noTieShown" level="attention" data-test="assets-no-tie"
          ><template #title
            ><WholeText
              :text="
                t(
                  differs ? 'assets.noTie' : 'assets.match.banner.agreesTitle',
                  {
                    date: day(reg.data.value.asOf),
                  }
                )
              "
          /></template>
          <ul v-if="lines.length || noAssetHere.length" class="space-y-2 mb-2">
            <li
              v-for="l in lines"
              :key="`${l.kind}:${l.account}`"
              :data-account="l.account"
              :data-kind="l.kind"
              :data-state="l.state"
              data-test="assets-state-line"
            >
              <span class="break-words">{{ lineText(l) }}</span>
              <template v-if="l.lapsedCount">
                {{ ' ' }}{{ tn('assets.match.line.lapsed', l.lapsedCount) }}
              </template>
              <a
                v-if="l.kind === 'accumulated' && l.reviewCount && l.section"
                :href="`#${l.section}`"
                class="link block"
                data-test="assets-review-link"
                @click.prevent="toSection(l.account)"
                >{{ tn('assets.match.reviewLink', l.reviewCount) }}
                <span aria-hidden="true">↓</span></a
              >
              <details v-if="why(l)" class="text-sm">
                <summary
                  class="link cursor-pointer"
                  :aria-label="t('assets.whyFor', { account: l.account })"
                >
                  {{ t('assets.match.why') }}
                </summary>
                <p class="mt-1 break-words" :lang="why(l)!.lang">
                  {{ why(l)!.text }}
                </p>
              </details>
            </li>
            <!-- Task fa4: then the accounts no asset in this view uses. -->
            <li
              v-for="l in noAssetHere"
              :key="`unregistered:${l.account}`"
              :data-account="l.account"
              :data-kind="l.kind"
              :data-reason="l.reason"
              data-test="assets-unregistered-line"
            >
              <span class="break-words">{{ noAssetText(l) }}</span>
              <details v-if="why(l)" class="text-sm">
                <summary
                  class="link cursor-pointer"
                  :aria-label="t('assets.whyFor', { account: l.account })"
                >
                  {{ t('assets.match.why') }}
                </summary>
                <p class="mt-1 break-words" :lang="why(l)!.lang">
                  {{ why(l)!.text }}
                </p>
              </details>
            </li>
          </ul>
          <!-- "An entry posted by hand" is the cause only where an asset uses
               the account. -->
          <p v-if="lines.length || !noAssetHere.length">
            {{ t('assets.noTieHelp') }}
          </p>
          <p v-if="askToRegister" data-test="assets-unregistered-help">
            {{ t('assets.unregistered.help') }}
          </p></Notice
        >
        <p
          v-if="matches.loading.value && reg.data.value.assets.length"
          class="text-sm text-text-muted"
          role="status"
          data-test="matches-checking"
        >
          {{ t('assets.match.checking') }}
        </p>
        <p
          v-if="shownBackDone"
          id="assets-back-done"
          class="text-sm"
          role="status"
          tabindex="-1"
          data-test="assets-back-done"
        >
          {{ t(backDoneKey) }}
        </p>
        <!-- fa2b v2 (the verifier's v1 S2): lapsed matches on accounts no
             asset in this register view uses. Not a tie state. -->
        <Notice
          v-if="matchOnly.length"
          level="attention"
          data-test="assets-orphans"
          ><template #title
            ><WholeText :text="t('assets.match.orphan.title')"
          /></template>
          <ul class="space-y-2">
            <li
              v-for="o in matchOnly"
              :key="o.account"
              :data-account="o.account"
              data-test="assets-orphan-line"
            >
              <span class="break-words">{{
                t('assets.match.orphan.line', { account: o.account })
              }}</span>
              {{ ' ' }}{{ tn('assets.match.line.lapsed', o.lapsed.length) }}
              <a
                :href="`#${sectionId(o.account)}`"
                class="link block"
                data-test="assets-orphan-link"
                @click.prevent="toSection(o.account)"
                >{{ t('assets.match.sources.see', { account: o.account }) }}
                <span aria-hidden="true">↓</span></a
              >
            </li>
          </ul>
        </Notice>

        <template v-if="reg.data.value.assets.length">
          <Card as="div" class="overflow-x-auto">
            <table
              class="tbl tbl-cards tbl-cards-content"
              role="table"
              data-test="assets-table"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('assets.asset') }}</th>
                  <th role="columnheader">{{ t('assets.inService') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('assets.cost') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('assets.accumulated') }}
                  </th>
                  <th class="num" role="columnheader">{{ t('assets.nbv') }}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="a in reg.data.value.assets"
                  :key="a.asset"
                  role="row"
                  :data-asset="a.asset"
                  :data-status="a.status"
                  data-test="asset-row"
                >
                  <td role="cell" class="space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-medium break-words">{{ a.name }}</span>
                      <Badge
                        :variant="status(a.status).variant"
                        size="compact"
                        data-test="asset-status"
                        >{{ status(a.status).text }}</Badge
                      >
                      <Badge
                        v-if="a.indivisible"
                        variant="info"
                        size="compact"
                        data-test="asset-indivisible"
                        >{{ t('assets.indivisible') }}</Badge
                      >
                    </div>
                    <p
                      v-if="a.indivisible && a.fundingSource"
                      class="text-sm text-text-muted"
                      data-test="asset-came-from"
                    >
                      {{
                        t('assets.cameFrom', {
                          source: source(a.fundingSource),
                        })
                      }}
                    </p>
                    <div class="mono text-xs text-text-muted">
                      {{ a.asset }}
                    </div>
                    <p
                      v-if="a.opening"
                      class="text-sm text-text-muted"
                      data-test="asset-opening"
                    >
                      {{
                        t('assets.opening', {
                          date: day(a.opening.date),
                          amount: amt(a.opening.accumulatedDepreciation),
                          months: a.opening.remainingLifeMonths,
                        })
                      }}
                    </p>
                    <p
                      v-if="a.disposal"
                      class="text-sm"
                      data-test="asset-disposal"
                    >
                      {{ t('assets.disposed', { date: day(a.disposal.date) })
                      }}{{ ' ' }}
                      <router-link
                        class="link mono"
                        :to="{
                          name: 'document',
                          params: {
                            schemaName: 'JournalEntry',
                            name: a.disposal.entry,
                          },
                        }"
                        >{{ a.disposal.entry }}</router-link
                      >
                    </p>
                    <p
                      v-if="unpostedDepreciation(a)"
                      class="text-sm text-status-warn-fg"
                      data-test="asset-unposted"
                    >
                      {{
                        t('assets.unposted', {
                          amount: amt(unpostedDepreciation(a)),
                        })
                      }}
                    </p>
                    <details
                      v-if="sources(a)"
                      class="text-sm"
                      data-test="asset-sources"
                    >
                      <summary class="link cursor-pointer">
                        {{ t('assets.match.sources.title') }}
                      </summary>
                      <p class="mt-1 tnum">
                        {{
                        t('assets.match.sources.split', {
                          opening: amt(sources(a)!.opening),
                          linked: amt(sources(a)!.linked),
                          matched: amt(sources(a)!.matched),
                        })
                        }}
                      </p>
                      <ul class="mt-1 space-y-0.5">
                        <li
                          v-for="m in (a as MatchedRegisterAsset).matches ?? []"
                          :key="m.id"
                          class="break-words"
                        >
                          {{
                            t('assets.match.sources.match', {
                              entry: m.entry,
                              date: day(m.date),
                              amount: amt(m.amount),
                              who: m.decidedBy,
                            })
                          }}
                          <span v-if="m.inClosedPeriod" class="text-text-muted">
                            · {{ t('assets.match.matched.closedBadge') }}</span
                          >
                        </li>
                      </ul>
                    </details>
                    <!-- fa2b v2: each links to the lapsed match's own
                       account, where it is listed and taken back. -->
                    <p
                      v-for="l in (a as MatchedRegisterAsset).lapsedMatches ?? []"
                      :key="l.id"
                      class="text-sm text-status-warn-fg break-words"
                      data-test="asset-lapsed"
                    >
                      {{ t('assets.match.sources.lapsed', { entry: l.entry }) }}
                      <a
                        v-if="hasSection(l.account)"
                        :href="`#${sectionId(l.account)}`"
                        class="link"
                        data-test="asset-lapsed-link"
                        @click.prevent="toSection(l.account)"
                        >{{
                          t('assets.match.sources.see', {
                            account: l.account,
                          })
                        }}</a
                      >
                    </p>
                  </td>
                  <td
                    role="cell"
                    class="tnum"
                    :data-label="t('assets.inService')"
                  >
                    {{ day(a.inServiceDate) }}
                    <span class="block text-xs text-text-muted">{{
                      t('assets.life', { months: a.usefulLifeMonths })
                    }}</span>
                  </td>
                  <td role="cell" class="num" :data-label="t('assets.cost')">
                    {{ amt(a.cost) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('assets.accumulated')"
                  >
                    {{ amt(a.accumulatedDepreciation) }}
                  </td>
                  <td role="cell" class="num" :data-label="t('assets.nbv')">
                    {{ amt(a.netBookValue) }}
                  </td>
                </tr>
                <tr
                  role="row"
                  class="font-semibold bg-surface-subtle"
                  data-test="assets-totals"
                >
                  <td role="cell">
                    {{ t('assets.totals') }}
                    <span class="block text-xs font-normal text-text-muted">{{
                      t('assets.totalsHelp')
                    }}</span>
                  </td>
                  <td role="cell" class="cell-none"></td>
                  <td role="cell" class="num" :data-label="t('assets.cost')">
                    {{ amt(reg.data.value.totals.cost) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('assets.accumulated')"
                  >
                    {{ amt(reg.data.value.totals.accumulatedDepreciation) }}
                  </td>
                  <td role="cell" class="num" :data-label="t('assets.nbv')">
                    {{ amt(reg.data.value.totals.netBookValue) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
        </template>

        <!-- Task fa4: also under an empty register view, for its accounts. -->
        <section
          v-if="reg.data.value.assets.length || noAssetHere.length"
          class="space-y-2"
          data-test="assets-tie"
        >
          <h2 class="text-lg font-semibold">{{ t('assets.tie.title') }}</h2>
          <Card as="div" class="overflow-x-auto">
            <table class="tbl tbl-cards" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('tie.account') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('tie.ledger') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('assets.tie.register') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('tie.difference') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="r in tie"
                  :key="`${r.kindKey}:${r.account}`"
                  role="row"
                  :class="{
                    'text-status-danger-fg font-semibold': tieOff(
                      r.account,
                      r.kindKey,
                      r.ties
                    ),
                  }"
                  :data-ties="r.ties ? 'yes' : 'no'"
                  data-test="tie-row"
                >
                  <td role="cell">
                    <span class="break-words">{{ r.account }}</span>
                    <span class="block text-xs text-text-muted font-normal">{{
                      t(r.kindKey)
                    }}</span>
                    <span
                      class="block text-xs font-normal"
                      data-test="tie-state"
                      >{{ tieState(r.account, r.kindKey, r.ties) }}</span
                    >
                  </td>
                  <td role="cell" class="num" :data-label="t('tie.ledger')">
                    {{ amt(r.ledger) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('assets.tie.register')"
                  >
                    {{ amt(r.expected) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('tie.difference')"
                    data-test="tie-difference"
                  >
                    {{ r.ties ? '—' : amt(r.difference) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
        </section>
      </div>
    </StateBlock>
    <!-- fa2b v6b (the lead's rules 5 and 8): the matches part stands outside
         the register's state block, so a failed register read neither hides
         the matches error, the Take back's status and the rows, nor closes a
         form with typed text. -->
    <div
      v-if="
        matches.error.value ||
        retrying ||
        sections.length ||
        (shownBackDone && registerHidden)
      "
      class="space-y-4"
      data-test="assets-matches"
    >
      <p
        v-if="shownBackDone && registerHidden"
        id="assets-back-done"
        class="text-sm"
        role="status"
        tabindex="-1"
        data-test="assets-back-done"
      >
        {{ t(backDoneKey) }}
      </p>
      <!-- Task fa2b: one section per accumulated account, tie order. -->
      <p
        v-if="matches.error.value || retrying"
        class="text-sm text-status-danger-fg"
        role="alert"
        data-test="matches-error"
      >
        {{ t('assets.match.loadFailed') }}
        {{ errorWords(matches.error.value || retryError) }}
        <Button
          size="sm"
          variant="outline"
          :aria-busy="retrying ? 'true' : undefined"
          data-test="matches-retry"
          @click="retryMatches"
          >{{ t('assets.match.retry') }}</Button
        >
      </p>
      <template v-if="reg.data.value">
        <AssetMatchSection
          v-for="sec in sections"
          :key="sec.account"
          v-model:open="openReview"
          :account="sec.account"
          :state="sec.state"
          :view="sec.view"
          :register="reg.data.value"
          :as-of="reg.data.value.asOf"
          :section-id="sec.section"
          :line="registerStale ? '' : sectionLine(sec)"
          :why="
            !registerStale && sec.inRegister ? why(lineFor(sec.account)) : null
          "
          :can-decide="canDecide"
          :lock-date="lockDate"
          :reload="reloadAll"
          :page-focus-after-back="!sec.inRegister"
          :stale="matchesStale"
          :send-busy="sending"
          :begin-send="beginSend"
          :answered="(tok, x) => answered(tok, sec.account, sec.inRegister, x)"
          :is-current="isCurrent"
          :held="heldOn(sec.account)"
          :hold="(h) => holdOn(sec.account, h)"
          :match-gone="(id) => matchGone(sec.account, id)"
          :unsure="(b) => unsureOn(sec.account, b)"
          :unanswered="unanswered"
          :recorded="recorded"
          :looked="looked"
          :found="found"
          @acted="acted(sec.account)"
        />
      </template>
    </div>
    <template v-if="bookShown">
      <!-- task k113 (issue 113 C7, Product/UX c113 Q1): a cooperative's
           book of indivisible assets and its fund, as a table. -->
      <section
        v-if="book"
        id="indivisible-book"
        class="space-y-2"
        data-test="indivisible-book"
      >
        <h2
          id="indivisible-book-title"
          class="text-lg font-semibold"
          tabindex="-1"
        >
          {{ t('assets.book.title', { date: day(book.asOf) }) }}
        </h2>
        <p v-if="!book.groups.length" data-test="indivisible-book-none">
          {{ t('assets.book.none') }}
        </p>
        <Card v-else as="div" class="overflow-x-auto">
          <table
            class="tbl tbl-cards"
            role="table"
            data-test="indivisible-book-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('assets.book.cameFrom') }}</th>
                <th class="num" role="columnheader">
                  {{ t('assets.book.assets') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('assets.book.cost') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('assets.book.bookValue') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="g in book.groups"
                :key="g.fundingSource ?? ''"
                role="row"
                :data-source="g.fundingSource ?? 'none'"
                data-test="indivisible-book-row"
              >
                <td role="cell">
                  <span class="break-words">{{
                    g.fundingSource
                      ? source(g.fundingSource)
                      : t('assets.book.noSource')
                  }}</span>
                  <span
                    v-if="!g.fundingSource"
                    class="block text-xs text-text-muted"
                    >{{ t('assets.book.noSourceHelp') }}</span
                  >
                  <span
                    class="block mono text-xs text-text-muted break-words"
                    >{{ g.assets.join(', ') }}</span
                  >
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.book.assets')"
                >
                  {{ g.assets.length }}
                </td>
                <td role="cell" class="num" :data-label="t('assets.book.cost')">
                  {{ amt(g.cost) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.book.bookValue')"
                >
                  {{ amt(g.bookValue) }}
                </td>
              </tr>
              <tr
                role="row"
                class="font-semibold bg-surface-subtle"
                data-test="indivisible-book-total"
              >
                <td role="cell">{{ t('assets.book.total') }}</td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.book.assets')"
                >
                  {{ book.total.count }}
                </td>
                <td role="cell" class="num" :data-label="t('assets.book.cost')">
                  {{ amt(book.total.cost) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.book.bookValue')"
                >
                  {{ amt(book.total.bookValue) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <h3 class="font-semibold">{{ t('assets.book.funds') }}</h3>
        <p v-if="!book.funds.length" data-test="indivisible-book-no-funds">
          {{ t('assets.book.noFunds') }}
        </p>
        <Card v-else as="div" class="overflow-x-auto">
          <table
            class="tbl tbl-cards"
            role="table"
            data-test="indivisible-book-funds"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('assets.book.fund') }}</th>
                <th class="num" role="columnheader">
                  {{ t('assets.book.balance') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="f in book.funds"
                :key="f.account"
                role="row"
                data-test="indivisible-book-fund"
              >
                <td role="cell">
                  <span class="break-words">{{ f.fund }}</span>
                  <span class="block mono text-xs text-text-muted">{{
                    f.account
                  }}</span>
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.book.balance')"
                >
                  {{ amt(f.balance) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <p class="text-sm text-text-muted" data-test="indivisible-book-footer">
          {{ t('assets.book.footer') }}
        </p>
      </section>
    </template>
  </main>
</template>
