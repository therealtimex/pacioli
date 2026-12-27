<script setup lang="ts">
import { focusAfter } from '../lib/focusHeading';
/**
 * #21, `#/till/sessions/:name` (GET api/view/till-sessions/:name): one
 * till session. Its sales; once its
 * closing is requested, the till section as stored in its batch; once
 * posted, #21's "done when": the ledger (posted invoices with the session's
 * id, payments by account, the till cash account) against the approved
 * till section, equal at the minor unit or each difference shown, as the
 * stock tie is. An empty session closed with nothing to post says so.
 *
 * Asking again is the close route sent again with the recorded count (and
 * the stored cash-out): the count stands, the closing entry is drafted
 * anew if needed, and the batch is requested again.
 *
 * Task ga5 (G3 area 4, issue 160; Product/UX ga5 Q1): the Document
 * template's header on a List body, no aside: the title from the address
 * (shown while loading), the status as a badge in the list's tone, back to
 * where it was opened (else Till sessions). The session loads in a
 * StateBlock (an unknown session: not found); a cashier's wait is the
 * page's one stop; "doesn't tie" an attention at the tie table, "not
 * posted yet" a note.
 */
import { computed, onMounted, ref, watch } from 'vue';
import {
  samePerson,
  canRequestAgain,
  whyAgain,
  sign,
  type CloseResult,
  openingLineOf,
  tillStatusKey,
  type TillSession,
} from '../lib/till';
import { session as signedIn, t, tn } from '../lib/session';
import { splitAround } from '../lib/association';
import { tillRefusalText, useTillSend } from '../lib/useTillSend';
import { ApiError } from '../lib/api';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import NotRecorded from '../components/till/NotRecorded.vue';
import { amt, num, when } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import type { TillWait } from '../lib/tillWait';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import CantPostNow from '../components/CantPostNow.vue';
import { cantPostWarning, postsBefore } from '../lib/view';
import Card from '../components/ui/Card.vue';
import OwnerRunLine from '../components/till/OwnerRunLine.vue';
import CashierMark from '../components/till/CashierMark.vue';
import HeldPointsReturn from '../components/till/HeldPointsReturn.vue';
import HeldTaxSale from '../components/till/HeldTaxSale.vue';
import OutsideBooks from '../components/till/OutsideBooks.vue';
import SalesList from '../components/till/SalesList.vue';
import TillSectionCard from '../components/till/TillSectionCard.vue';
import { useTillNotes } from '../lib/useTillNotes';
import { useBackLink } from '../lib/backLink';
import { errorWords, recordState } from '../lib/pageState';
import { tillBadgeVariant } from '../lib/tillBadge';

const props = defineProps<{ name: string }>();
usePageTitle(() => t('till.session.title', { session: props.name }));

const s = useLoad(
  async () =>
    (
      await api.view<{ session: TillSession }>(
        token(),
        `till-sessions/${encodeURIComponent(props.name)}`
      )
    ).session,
  () => props.name
);
/**
 * Finding AN (v0.4.59): the cash-out entered on its own is a link to its
 * page, for whoever may open a document (a cashier reads its number).
 */
const ENTRY = '\u0000ENTRY\u0000';
const cashOutLeftParts = computed(() => {
  const left = s.data.value?.cashOutLeft;
  if (!left) return null;
  const [before, after] = splitAround(
    t('till.session.cashOutLeft', {
      amount: amt(left.amount, s.data.value!.currency),
      account: left.account,
      entry: ENTRY,
      state: t(`till.session.cashOutState.${left.state}`),
    }),
    ENTRY
  );
  return { before, after, entry: left.entry };
});
/** ui r140: the till's notes for its section (the card reads nothing). */
const tillNotes = useTillNotes(() => s.data.value?.section?.till);
onMounted(s.load);
watch(() => props.name, () => void s.load());
/**
 * Lead r118 (Product/UX): on this page the owner's session says only that
 * a cashier sees the sessions they opened. So does one of their own that they
 * opened with an earlier sign-in (issue 398). The server answers the same
 * once it is closed, so "ask the owner to close it" would go stale here.
 */
const VIEW_WORDS: Record<string, string> = {
  'till.refusal.SESSION_NOT_YOURS_OWNER':
    'till.refusal.SESSION_NOT_YOURS_OWNER_VIEW',
  'till.refusal.SESSION_NOT_YOURS_EARLIER':
    'till.refusal.SESSION_NOT_YOURS_EARLIER_VIEW',
};
const waitWords = (w: TillWait) =>
  w.key && VIEW_WORDS[w.key] ? t(VIEW_WORDS[w.key]) : w.words;
const cur = computed(() => s.data.value?.currency ?? null);
const { back } = useBackLink(() => ({
  to: { name: 'till-sessions' },
  label: t('till.sessions.title'),
}));
/** StateBlock's state; an unknown session is "not found", not a failure. */
const block = computed(() => recordState(!!s.data.value, s.error.value));
/**
 * #73 (lead r125 S3, r127): "Opening count 220.00: 4.00 more than
 * TILL-0007's closing count (216.00)", amber when it differs; "… the same
 * as …" when not; "… the till's first session …" when there was no earlier
 * close (lib/till.ts openingLineOf, shared with the batch page).
 */
const openingLine = computed(() =>
  s.data.value
    ? openingLineOf(s.data.value, (x: string) => amt(x, cur.value))
    : null
);

// r29: the session's batch, to know whether it can be asked for again
// (stale, rejected, or approved but no longer able to post) and whether it
// was superseded (then it offers nothing: its replacement is decided).
// #65 P2: a cashier doesn't read batches (the approver's): no batch, and
// asking again is the approver's.
const cashier = computed(() => signedIn.role === 'cashier');
const batch = useLoad(async () => {
  const id = s.data.value?.batch;
  return id && !cashier.value
    ? (await api.getBatchItems(token(), id)).batch
    : null;
});
watch(
  () => s.data.value?.batch,
  () => void batch.load()
);
/** Issue 215: its batch, while one of its documents can't post. */
const cantPost = computed(() => {
  const b = batch.data.value;
  return b && !again.value && cantPostWarning(b, b.cantPost, 'Till') ? b : null;
});
/** It holds a return or a sale that can't post. */
const holds = computed(
  () =>
    !!s.data.value?.heldPointsReturns?.length ||
    !!s.data.value?.heldTaxSales?.length
);
const again = computed(
  () =>
    !!s.data.value &&
    // Issue 199: a cashier asks again for their own once it was rejected (they
    // don't read its batch); anything else is the approver's.
    (!cashier.value || s.data.value.status === 'rejected') &&
    // Task lp1 (issue 180): not while a return in it can't post.
    !holds.value &&
    !batch.loading.value &&
    canRequestAgain(s.data.value, batch.data.value ?? null)
);
/**
 * #87 S4 (lead r173): an approved session whose batch can't post (asked
 * for again below) says "Needs a new request", not "Approved".
 */
const statusWords = computed(() => {
  const st = s.data.value?.status ?? '';
  return st === 'approved' &&
    (again.value || batch.data.value?.effectiveStatus === 'lapsed')
    ? t('status.unverifiable')
    : t(tillStatusKey(st) ?? st);
});
/** Why it is asked for again, and what asking does. */
const againText = computed(() => {
  const d = s.data.value;
  const b = batch.data.value ?? null;
  if (!d) return '';
  if (d.nothingLeft) return t('till.session.nothingLeft');
  const name = b?.decision?.approverId ?? d.rejectedBy ?? '';
  // Asking again would lock both of them out: not told to.
  const locks = !!asksAgain.value && asksAgainWords.value.locksBoth;
  if (!locks && b?.needsSecondApprover)
    return t('till.session.secondNow', { name });
  if (!locks && cashier.value && d.rejectedBy)
    return t('till.session.rejectedBy', { name });
  const why = whyAgain(d, b);
  if (!why) return t(locks ? 'till.session.needsNew' : 'till.session.againHelp');
  return `${why} ${t(
    locks ? 'till.session.someoneAsks' : 'till.session.askNow'
  )}`;
});
const send = useTillSend();
const requester = send.sender<Record<string, unknown>, CloseResult>(
  'request',
  (body) => api.till.close(token(), props.name, body)
);
/** Issue 182: someone else closed it, so both will have made the new request. */
const asksAgain = computed(() => {
  const by = s.data.value?.asksAgain;
  if (!by || cashier.value) return null;
  // Issue 199: a cashier's session: always said to the approver who asks.
  if (s.data.value?.cashierLogin) return by;
  return samePerson(by, signedIn.name) ? null : by;
});
/** Both will have made it: who can approve it then, if a second one must. */
const secondRequired = ref(false);
/** Read, or can't be: what is said doesn't change under the reader. */
const secondRead = ref(false);
watch(asksAgain, async (by) => {
  if (!by || secondRead.value) return;
  try {
    secondRequired.value = (
      await api.approvalSettings(token())
    ).settings.requireSecondApprover;
  } catch {
    /* not said here then; the batch's page says it, and the server decides */
  } finally {
    secondRead.value = true;
  }
});
/**
 * Issue 199 (Product/UX): its batch lacks only a second approver, so with no
 * other approver there is a way that asking again would close.
 */
const alone = computed(() => !!batch.data.value?.needsSecondApprover);
/**
 * Who will have made the new request, who then can't approve it, and the way
 * out, the easiest first (Product/UX, ask 5). `locksBoth`: an approver other
 * than the one who counted asks, so that neither of them could approve.
 */
const asksAgainWords = computed(() => {
  const words = whoAndWays();
  // The cashier's way out stands beside it: for when that isn't open either.
  const cashierWay = alone.value && words.way === 'till.session.wayStuck';
  return {
    ...words,
    alone: alone.value
      ? t(cashierWay ? 'till.session.secondNowAlone' : 'batch.secondNowAlone', {
          cashier: s.data.value?.cashier ?? '',
          rest: t('batch.secondNowOff'),
        })
      : '',
  };
});
function whoAndWays(): {
  who: string;
  cant: string;
  ways: string;
  way?: string;
  locksBoth: boolean;
} {
  const name = asksAgain.value ?? '';
  const d = s.data.value;
  const second = secondRequired.value;
  if (!d?.cashierLogin)
    return {
      who: t('till.session.asksAgain', { name }),
      cant: second ? t('till.session.asksAgainSecond', { name }) : '',
      ways: '',
      locksBoth: false,
    };
  // Issue 199: the cashier is recorded, and whoever counted or asks.
  const counted = !d.closedByLogin;
  const p = { name, cashier: d.cashier };
  const who = t(
    counted ? 'till.session.counted' : 'till.session.asksAgain',
    p
  );
  if (!second) return { who, cant: '', ways: '', locksBoth: false };
  if (counted && samePerson(name, signedIn.name))
    return {
      who,
      cant: t('till.session.cantYou'),
      // A batch that only lacks a second approver: said once, below.
      ways: alone.value ? '' : t('till.session.wayNone'),
      locksBoth: false,
    };
  // The cashier's page has the button only once it was rejected.
  const cashierCan = d.status === 'rejected';
  const way = counted
    ? cashierCan
      ? 'till.session.wayEither'
      : 'till.session.wayCounter'
    : cashierCan
    ? 'till.session.wayCashier'
    : d.status === 'closingRequested'
    ? 'till.session.wayRejectFirst'
    : alone.value
    ? 'till.session.wayStuck'
    : 'till.session.wayAskThenReject';
  return {
    who,
    cant: t(counted ? 'till.session.cantBoth' : 'till.session.cantYou', p),
    ways: alone.value
      ? t(way, p)
      : `${t(way, p)} ${t('till.session.wayLast')}`,
    way,
    locksBoth: counted,
  };
}
/** Task lp1 (issue 180): a return that can't post, discarded from here. */
const discarder = send.sender(
  'discard',
  (b: { invoice: string } & Record<string, unknown>) =>
    api.till.discard(token(), props.name, b.invoice, b)
);
const discardingHeld = ref('');
/** Discarded, but the page couldn't be read again: said above the error. */
const discarded = ref('');
const heldError = ref<{ invoice: string; words: string } | null>(null);
async function discardHeld(invoice: string, reason: string) {
  discardingHeld.value = invoice;
  discarded.value = '';
  heldError.value = null;
  try {
    await send.run(
      discarder,
      { invoice, discardedBy: signedIn.name, reason },
      'discard'
    );
    await s.load();
    await batch.load();
    // Discarded, and the page can't be read again: say the first part too.
    if (s.error.value) discarded.value = invoice;
    void focusAfter(
      s.error.value
        ? '[data-test="till-held-discarded"]'
        : '[data-test="till-session-line"]'
    );
  } catch (err) {
    // Discarded already, in another tab: the page, read again, shows what
    // is next (Product/UX, ask 3).
    if (err instanceof ApiError && err.status === 409) {
      await s.load();
      await batch.load();
      const now = s.data.value;
      const held = [
        ...(now?.heldPointsReturns ?? []),
        ...(now?.heldTaxSales ?? []),
      ];
      if (now && !held.some((h) => h.invoice === invoice)) {
        void focusAfter('[data-test="till-session-line"]');
        return;
      }
    }
    heldError.value = {
      invoice,
      words: tillRefusalText(err) ?? handleError(err),
    };
  } finally {
    discardingHeld.value = '';
  }
}

const asking = ref(false);
const askError = ref('');
const asked = ref('');
async function requestAgain() {
  asking.value = true;
  askError.value = '';
  try {
    const sess = s.data.value;
    const out = await send.run(
      requester,
      {
        closingCount: sess?.closingCount ?? [],
        cashOut: sess?.section?.cashOut ?? null,
        closedBy: signedIn.name,
      },
      'close'
    );
    asked.value = out.batch?.id ?? '';
    await s.load();
    // #87 S3-4 (Product/UX r168): focus goes to the line that says so.
    void focusAfter(
      out.closed
        ? '[data-test="till-session-closed-empty"]'
        : '[data-test="till-session-asked"]'
    );
  } catch (err) {
    askError.value =
      tillRefusalText(err) ??
      (err instanceof ApiError ? `${err.code}: ${err.message}` : handleError(err));
  } finally {
    asking.value = false;
  }
}
/** Issue 201: the points row counts points, not money. */
const tieAmount = (
  r: NonNullable<TillSession['tie']>['rows'][number],
  v: string
) => (r.key === 'loyaltyPoints' ? num(v.replace(/\.0+$/, '')) : amt(v, cur.value));
const tieLabel = (r: NonNullable<TillSession['tie']>['rows'][number]) =>
  r.key === 'method'
    ? t('till.tie.row.method', { method: r.method ?? '', account: r.account ?? '' })
    : r.key === 'cashAccount' ||
      r.key === 'overShort' ||
      r.key === 'cashOut' ||
      r.key === 'tax' ||
      r.key === 'loyalty'
    ? t(`till.tie.row.${r.key}`, { account: r.account ?? '' })
    : t(`till.tie.row.${r.key}`);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="till-session">
    <PageHeader
      :title="t('till.session.title', { session: name })"
      :back="back"
    >
      <template v-if="s.data.value" #status>
        <Badge
          :variant="tillBadgeVariant(s.data.value.status)"
          data-test="till-session-status"
          >{{ statusWords }}</Badge
        >
      </template>
    </PageHeader>
    <!-- #79: a session the cashier didn't open: a wait, not a sign-out.
         Reading it again can't help (the session stays its opener's, open
         or closed: lead r118), so it leads to the till instead. Task ga5:
         the page's one stop, under the header. -->
    <Notice
      v-if="s.wait.value"
      level="stop"
      data-test="till-wait"
      :data-reason="s.wait.value.reason"
    >
      <p>{{ waitWords(s.wait.value) }}</p>
      <template #action>
        <Button
          variant="outline"
          size="sm"
          :to="{ name: 'till' }"
          data-test="till-wait-to-till"
          >{{ t('till.wait.toTill') }}</Button
        >
      </template>
    </Notice>
    <OwnerRunLine />
    <Alert
      v-if="discarded && s.error.value"
      tone="ok"
      tabindex="-1"
      data-test="till-held-discarded"
      >{{ t('till.held.discarded', { invoice: discarded }) }}</Alert
    >
    <StateBlock
      v-if="!s.wait.value"
      :state="block"
      :rows="4"
      :error="errorWords(s.error.value)"
      @retry="s.load"
    >
      <template #empty>{{ t('page.notFound') }}</template>
      <div v-if="s.data.value" class="space-y-4">
        <HeldPointsReturn
          v-for="h in s.data.value.heldPointsReturns ?? []"
          :key="h.invoice"
          :held="h"
          :batch="s.data.value.batch"
          :status="s.data.value.status"
          :currency="s.data.value.currency"
          :cashier="cashier"
          :sending="discardingHeld === h.invoice"
          :error="heldError?.invoice === h.invoice ? heldError.words : ''"
          @discard="(reason) => discardHeld(h.invoice, reason)"
        />
        <HeldTaxSale
          v-for="h in s.data.value.heldTaxSales ?? []"
          :key="h.invoice"
          :held="h"
          :batch="s.data.value.batch"
          :status="s.data.value.status"
          :currency="s.data.value.currency"
          :cashier="cashier"
          :sending="discardingHeld === h.invoice"
          :error="heldError?.invoice === h.invoice ? heldError.words : ''"
          @discard="(reason) => discardHeld(h.invoice, reason)"
        />
        <HeldTaxSale
          v-for="c in s.data.value.countedTaxSales ?? []"
          :key="c.invoice"
          :counted="c"
          :status="s.data.value.status"
          :currency="s.data.value.currency"
          :cashier="cashier"
        />
        <Alert
          v-if="s.data.value.cashOutLeft"
          :tone="s.data.value.cashOutLeft.noEntry ? 'warn' : 'info'"
          data-test="till-cash-out-left"
          :data-state="s.data.value.cashOutLeft.state"
        >
          <p v-if="cashOutLeftParts">
            {{ cashOutLeftParts.before }}
            <router-link
              v-if="signedIn.role !== 'cashier'"
              :to="{
                name: 'document',
                params: {
                  schemaName: 'JournalEntry',
                  name: cashOutLeftParts.entry,
                },
              }"
              class="link"
              data-test="till-cash-out-entry"
              >{{ cashOutLeftParts.entry }}</router-link
            ><template v-else>{{ cashOutLeftParts.entry }}</template
            >{{ cashOutLeftParts.after }}
          </p>
          <p v-if="s.data.value.cashOutLeft.noEntry">
            {{
              t('till.session.cashOutNoEntry', {
                amount: amt(
                  s.data.value.cashOutLeft.amount,
                  s.data.value.currency
                ),
              })
            }}
          </p>
        </Alert>
        <Alert
          v-for="c in s.data.value.changedReturns ?? []"
          :key="c.invoice"
          tone="warn"
          data-test="till-changed-return"
          :data-invoice="c.invoice"
        >
          <p>
            {{
              c.points && !c.handOver && !c.short
                ? t('till.changed.whatPoints', {
                    invoice: c.invoice,
                    sale: c.returnAgainst ?? '',
                    saved: tn('till.points', c.points.saved, {
                      n: num(c.points.saved),
                    }),
                    now: tn('till.points', c.points.now, {
                      n: num(c.points.now),
                    }),
                    paid: amt(c.paid, s.data.value.currency),
                  })
                : t('till.changed.what', {
                    invoice: c.invoice,
                    sale: c.returnAgainst ?? '',
                    paid: amt(c.paid, s.data.value.currency),
                    now: amt(c.now, s.data.value.currency),
                  })
            }}
          </p>
          <p
            v-if="c.points && (c.handOver || c.short)"
            class="mt-1"
            data-test="till-changed-points"
          >
            {{
              t('till.changed.pointsToo', {
                saved: tn('till.points', c.points.saved, {
                  n: num(c.points.saved),
                }),
                now: tn('till.points', c.points.now, { n: num(c.points.now) }),
              })
            }}
          </p>
          <p class="font-bold mt-1" data-test="till-changed-cash">
            {{
              c.points && !c.handOver && !c.short
                ? t('till.changed.samePoints')
                : c.handOver
                ? t('till.changed.handOver', {
                    paid: amt(c.paid, s.data.value.currency),
                    more: amt(c.handOver, s.data.value.currency),
                  })
                : t('till.changed.short', {
                    short: amt(c.short ?? '0', s.data.value.currency),
                  })
            }}
          </p>
        </Alert>
        <!-- Said before a return is discarded too: what asking again records. -->
        <p
          v-if="holds && asksAgain"
          class="text-sm"
          data-test="till-session-asks-next"
        >
          {{ asksAgainWords }}
        </p>
        <p
          class="text-sm text-text-muted"
          tabindex="-1"
          data-test="till-session-line"
        >
          {{
            t('till.sessionLine', {
              session: s.data.value.name,
              at: when(s.data.value.openedAt),
              cashier: s.data.value.cashier,
            })
          }}<CashierMark :login="s.data.value.cashierLogin" /> ·
          {{ statusWords }}
          <span
            v-if="s.data.value.batch && cashier"
            class="id ml-1"
            data-test="till-session-batch"
            >{{ s.data.value.batch }}</span
          >
          <router-link
            v-else-if="s.data.value.batch"
            class="link id ml-1"
            :to="{ name: 'detail', params: { id: s.data.value.batch } }"
            data-test="till-session-batch"
            >{{ s.data.value.batch }}</router-link
          >
        </p>
        <p
          v-if="s.data.value.closedBy || s.data.value.cashAccount"
          class="text-sm text-text-muted"
          data-test="till-session-closed-by"
        >
          <span v-if="s.data.value.closedBy"
            >{{
              t('till.session.closedBy', {
                name: s.data.value.closedBy,
                at: when(s.data.value.closedAt),
              })
            }}<CashierMark :login="s.data.value.closedByLogin" /></span
          >{{ ' '
          }}<span v-if="s.data.value.cashAccount">{{
            t('till.session.cashAccount', { account: s.data.value.cashAccount })
          }}</span>
        </p>

        <!-- #73 (lead r125 S3): the opening against the till's last close. -->
        <p
          v-if="openingLine"
          class="text-sm"
          :class="
            openingLine.tone === 'differs'
              ? 'text-status-warn-fg font-semibold'
              : 'text-text-muted'
          "
          data-test="till-session-opening"
          :data-differs="openingLine.tone === 'differs'"
          :data-tone="openingLine.tone"
        >
          {{ openingLine.words }}
        </p>

        <Alert
          v-if="s.data.value.status === 'closed'"
          tone="ok"
          tabindex="-1"
          data-test="till-session-closed-empty"
        >
          {{
            t(
              s.data.value.batch
                ? 'till.session.closedLeft'
                : 'till.session.closedEmpty',
              { amount: amt(s.data.value.closingTotal ?? '0', cur) }
            )
          }}
        </Alert>

        <OutsideBooks
          :rows="s.data.value.outsideBooks ?? []"
          :currency="s.data.value.currency"
        />

        <!-- Issue 215: its batch can't post now: said as on the batch's page. -->
        <Alert v-if="cantPost" tone="warn" data-test="till-session-cant-post">
          <CantPostNow
            :record="cantPost"
            :items="cantPost.cantPost"
            :before="postsBefore(cantPost)"
            batch
            till
          >
            <router-link
              class="link"
              :to="{ name: 'detail', params: { id: cantPost.id } }"
              data-test="till-session-cant-post-batch"
              >{{
                t('cantPost.openBatch', { batch: cantPost.id })
              }}</router-link
            >
          </CantPostNow>
        </Alert>
        <!-- r29: a superseded batch offers nothing; its replacement is decided. -->
        <Alert
          v-if="batch.data.value?.supersededBy"
          tone="info"
          data-test="till-session-superseded"
        >
          {{ t('till.session.superseded', { batch: batch.data.value.id }) }}
          {{ ' '
          }}<router-link
            class="link id"
            :to="{
              name: 'detail',
              params: { id: batch.data.value.supersededBy },
            }"
            >{{ batch.data.value.supersededBy }}</router-link
          >
        </Alert>
        <Alert
          v-if="asked"
          tone="ok"
          tabindex="-1"
          data-test="till-session-asked"
        >
          {{ t('till.session.asked') }}{{ ' '
          }}<span v-if="cashier" class="id">{{ asked }}</span
          ><router-link
            v-else
            class="link id"
            :to="{ name: 'detail', params: { id: asked } }"
            >{{ asked }}</router-link
          >
        </Alert>
        <Card
          v-if="again && (!asksAgain || secondRead)"
          class="p-4 space-y-2"
          data-test="till-session-again"
        >
          <p>
            {{ againText }}
          </p>
          <div
            v-if="asksAgain"
            class="space-y-2"
            data-test="till-session-asks-again"
          >
            <p :class="{ 'font-bold': !asksAgainWords.cant }">
              {{ asksAgainWords.who }}
            </p>
            <p
              v-if="asksAgainWords.cant"
              class="font-bold"
              :class="{ 'text-status-warn-fg': asksAgainWords.locksBoth }"
              data-test="till-session-asks-cant"
            >
              {{ asksAgainWords.cant }}
            </p>
            <p v-if="asksAgainWords.ways" data-test="till-session-asks-ways">
              {{ asksAgainWords.ways }}
            </p>
          </div>
          <p v-if="asksAgainWords.alone" data-test="till-session-second-alone">
            {{ asksAgainWords.alone }}
          </p>
          <Button
            :loading="asking"
            :variant="
              asksAgain && asksAgainWords.locksBoth ? 'outline' : 'primary'
            "
            data-test="till-session-request-again"
            @click="requestAgain"
            >{{
              t(
                s.data.value.nothingLeft
                  ? 'till.session.finish'
                  : 'till.session.requestAgain'
              )
            }}</Button
          >
          <Alert
            v-if="askError"
            tone="error"
            data-test="till-session-ask-error"
            >{{ askError }}</Alert
          >
        </Card>

        <template v-if="s.data.value.tie">
          <Alert v-if="s.data.value.tie.ties" tone="ok" data-test="till-ties">{{
            t('till.tie.tiesLong')
          }}</Alert>
          <!-- Task ga5: an attention at its item, the tie table. -->
          <Notice
            v-else
            level="attention"
            :title="t('till.tie.differsLong')"
            data-test="till-no-tie"
            >{{ t('till.tie.differsHelp') }}</Notice
          >
          <Card as="div" class="overflow-x-auto">
            <table class="tbl tbl-cards" role="table" data-test="till-tie">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('till.tie.what') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('till.tie.approved') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('till.tie.ledger') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('till.tie.difference') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="(r, i) in s.data.value.tie.rows"
                  :key="i"
                  role="row"
                  :class="{
                    'text-status-warn-fg font-semibold':
                      sign(r.difference) !== 0,
                  }"
                  data-test="till-tie-row"
                >
                  <td role="cell">{{ tieLabel(r) }}</td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="t('till.tie.approved')"
                  >
                    {{ tieAmount(r, r.approved) }}
                  </td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="t('till.tie.ledger')"
                  >
                    {{ tieAmount(r, r.ledger) }}
                  </td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="t('till.tie.difference')"
                  >
                    {{ tieAmount(r, r.difference) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
        </template>
        <Notice
          v-else-if="
            s.data.value.status !== 'posted' && s.data.value.status !== 'closed'
          "
          level="note"
          data-test="till-tie-not-yet"
          >{{ t('till.tie.notYetLong') }}</Notice
        >

        <TillSectionCard
          v-if="s.data.value.section"
          :section="s.data.value.section"
          source="stored"
          outside-said
          :denominations="tillNotes"
        />

        <Card class="p-4 space-y-3">
          <h2 class="font-semibold text-lg">{{ t('till.sales.title') }}</h2>
          <SalesList
            :sales="s.data.value.sales"
            :currency="s.data.value.currency"
            :open="false"
          />
        </Card>
      </div>
    </StateBlock>
    <NotRecorded
      :open="send.blocked.open"
      :what="send.blocked.what"
      :why="send.blocked.why"
      :trying="send.blocked.trying"
      :detail="send.blocked.detail"
      :request-key="send.blocked.key"
      @retry="send.retry"
    />
  </main>
</template>
