<script setup lang="ts">
/**
 * issue 112 part 1 (task 112): a Vietnamese household business's own page
 * (hộ kinh doanh), in simple words, Vietnamese first: money in and out
 * ("tiền vào", "tiền ra") for the period, the revenue for the year against
 * the 1-billion threshold (Decree 141/2026) with Pacioli's warning from 80 %
 * and, once over it, the e-invoice duty in words; the tax status the owner
 * set; and the revenue book S1a-HKD with its PDF. One read of `GET
 * /api/view/household?from&to`. A read-only preview: nothing is filed.
 *
 * v2 (Product/UX S2-1, S2-2): the book shown and printed is the tax
 * status's (the view's `bookFor`); with none, no PDF. The owner sets the
 * tax status in Settings' Tax group since task set3 (issue 142; Product/UX
 * Q5): Change here opens that row, and Back comes here again, read anew; a
 * named approver reads it.
 *
 * task 112b: each status's own book when the status changed inside the
 * period, each with its PDF (the part's book and span). A viewer reads
 * this page (the lead's decision, 12-09) with no PDF and no tax status
 * form: the server refuses a viewer both.
 *
 * issue 134 (task hh2): the tax card (HouseholdTaxCard), with its own
 * quarter in the address (`?quarter=`, Product/UX hh2 S4-1: a change reads
 * the view once, keeping the page on screen). The sector groups' form is
 * behind its button on the card (S3-2), its saved line by the button.
 *
 * issue 135 (task hh3): the returns card (HouseholdReturnsCard) under the
 * tax card, with its opened return in the address (`?return=`, Product/UX
 * hh3 Q2): a change reads the view once, keeping the page on screen. Its
 * owner's link to the sector groups moves focus to the tax card's button
 * (S3-5: one place to fix them).
 *
 * issue 138 (task vn9): the owner's money card (HouseholdOwnerCard) just
 * before the returns it changes, over their year; an answer rereads the
 * view, keeping the page. The settlement's note leads to it.
 *
 * Task ga8 (G3, issue 169; Product/UX ga8 ask 4): on the Report template.
 * The title in PageHeader, back to Reports; the period bar under it; the
 * preview an attention Notice under the bar; both stay put while the read
 * loads or fails. The read in StateBlock: loading, failed in words with
 * Try again, or ready. A period before the company became a household
 * business (NOT_HOUSEHOLD) is no failure: StateBlock's empty state says
 * so, without Try again (the way out is the period bar). A failed reread
 * after a change at a card (its quarter, its return, its sector groups
 * saved) is said at that card, in place of its figures, with Try again:
 * the rest of the page stays, and focus stays on the card's select.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { downloadBytes } from '../lib/download';
import { useAnswerPurchase } from '../lib/answerPurchase';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { notHouseholdWords } from '../lib/household';
import type { HouseholdPart, HouseholdView } from '../lib/household';
import { typeWords } from '../lib/organizationType';
import { errorWords } from '../lib/pageState';
import { reportsBack } from '../lib/reportPage';
import { focusAfterIfStill } from '../lib/focusHeading';
import Alert from '../components/ui/Alert.vue';
import CopyTag from '../components/CopyTag.vue';
import Button from '../components/ui/Button.vue';
import Notice from '../components/ui/Notice.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import WholeText from '../components/WholeText.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import HouseholdSheet from '../components/HouseholdSheet.vue';
import HouseholdTaxCard from '../components/HouseholdTaxCard.vue';
import HouseholdOwnerCard from '../components/HouseholdOwnerCard.vue';
import HouseholdReturnsCard from '../components/HouseholdReturnsCard.vue';

const period = usePeriod();
const route = useRoute();
const router = useRouter();
/**
 * An address value the server takes, or '' (the default). Sweep 12-19
 * (hh3 FU 15): one longer than the server's limit (7 for a quarter, 40 for
 * a return) is junk in the address, so the card opens its default instead
 * of the page failing with "return: must be at most 40 characters".
 */
const fromAddress = (v: unknown, max: number) =>
  typeof v === 'string' && v.length <= max ? v : '';
/** The tax card's quarter, from the address ("2026-Q3"); none: the next due. */
const quarter = computed(() => fromAddress(route.query.quarter, 7));
/** The returns card's opened return ("2026-Q4"); none: the next due. */
const returnKey = computed(() => fromAddress(route.query.return, 40));

/** ui r153: the server's NOT_HOUSEHOLD in words; else as handleError says. */
const refusal = (err: unknown) =>
  notHouseholdWords(err, t, (x) => typeWords(x, t)) ??
  errorWords(handleError(err));
/**
 * Task ga8 (4a): the words of the latest read's NOT_HOUSEHOLD, if it
 * refused so; '' for any other answer. An earlier read answering late
 * never sets it (useLoad drops its answer too).
 */
const notHousehold = ref('');
let started = 0;
const view = useLoad<HouseholdView>(async () => {
  const n = ++started;
  notHousehold.value = '';
  try {
    const out = await api.view<{ household: HouseholdView }>(
      token(),
      'household',
      {
        from: period.value.from,
        to: period.value.to,
        ...(quarter.value ? { quarter: quarter.value } : {}),
        ...(returnKey.value ? { return: returnKey.value } : {}),
      }
    );
    return out.household;
  } catch (err) {
    const words = notHouseholdWords(err, t, (x) => typeWords(x, t));
    if (words) {
      if (n === started) notHousehold.value = words;
      throw new Error(words);
    }
    throw err;
  }
});

/**
 * Task ga8 (Product/UX ga8 ask 4, 4a): StateBlock's state. The read
 * refused with NOT_HOUSEHOLD is empty (no Try again); a failed reread that
 * kept the page is said at its card (`cardFailed`), so the page is ready.
 */
const pageState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (view.data.value) return 'ready';
  const e = view.error.value;
  if (!e) return 'loading';
  return notHousehold.value ? 'empty' : 'error';
});
const pageError = computed(() => errorWords(view.error.value));

/** A card whose change rereads the view, keeping the page. */
type CardAt = 'tax' | 'returns' | 'owner';
/**
 * Task ga8 (Product/UX ga8 ask 4, 4b): the card whose reread failed, with
 * what failed in words; null while none has. It stays through Try again
 * until an answer replaces it, so focus on its Try again isn't lost.
 */
const cardFailed = ref<{ at: CardAt; words: string } | null>(null);
useAnswerPurchase(() => reread('returns'));
let rereads = 0;
async function reread(at: CardAt) {
  const n = ++rereads;
  await view.load({ keep: true });
  if (n !== rereads) return;
  const e = view.error.value;
  cardFailed.value = e && view.data.value ? { at, words: errorWords(e) } : null;
  if (cardFailed.value?.at === 'returns') {
    await nextTick();
    showReturnsError();
  }
}
/**
 * Task ga8 follow-up (Product/UX ga8 ask 5, S3-2): on a phone a return's
 * error can sit below the screen, under the list the owner tapped in.
 * Scroll it in, the least needed; focus stays on the link they tapped.
 */
function showReturnsError() {
  if (typeof document === 'undefined') return;
  const el = document.querySelector(
    '[data-test="household-returns-card"] [data-test="household-card-failed"]'
  ) as { scrollIntoView?(o: { block: 'nearest' }): void } | null;
  el?.scrollIntoView?.({ block: 'nearest' });
}
/**
 * Try again at a card: the same reread; loaded, focus goes back to the tax
 * card's select, the owner's question or the opened return's heading.
 */
async function retryCard(at: CardAt) {
  await reread(at);
  await nextTick();
  const card = {
    tax: '[data-test="household-tax-card"]',
    returns: '[data-test="household-returns-card"]',
    owner: '[data-test="household-owner-card"]',
  }[at];
  if (cardFailed.value) {
    void focusAfterIfStill(`${card} [data-test="household-card-retry"]`, card);
  } else if (at === 'tax') {
    void focusAfterIfStill('#household-tax-quarter', card);
  } else if (at === 'owner') {
    void focusAfterIfStill('#household-owner-ask', card);
  } else {
    // Product/UX ga8 ask 5, S3-1: the card's own move to the opened
    // return ran while the error still stood (or never ran, the return
    // being the same one), so focus fell to the page.
    void focusAfterIfStill(
      '[data-test="household-returns-opened-heading"]',
      card
    );
  }
}

// A string, not an array: a new array each time re-read the view on any
// change of the address, the card's quarter included (issue 134).
watch(
  () => `${period.value.from}|${period.value.to}`,
  () => {
    rereads++;
    cardFailed.value = null;
    void view.load();
  },
  { immediate: true }
);
watch(quarter, () => void reread('tax'));
watch(returnKey, () => void reread('returns'));
function onQuarter(key: string) {
  void router.replace({ query: { ...route.query, quarter: key } });
}

function onReturn(key: string) {
  void router.replace({ query: { ...route.query, return: key } });
}

const h = computed(() => view.data.value);
/** The PDF is an approver's (the owner or a named approver), not a viewer's. */
const canPdf = computed(() => session.role === 'approver');
const canSetStatus = computed(() => isOwnerSignIn());
const taxSaved = ref('');
/**
 * The tax card's one open form: the sector groups (Product/UX hh2 S3-2) or
 * the revenue invoiced with the VAT cut (issue 188).
 */
const openForm = ref<'' | 'groups' | 'vatCut'>('');
function openTaxForm(form: 'groups' | 'vatCut') {
  openForm.value = form;
  taxSaved.value = '';
}
/**
 * issue 135 (S3-5): to the tax card's sector groups button; to its quarter
 * when the card has no such button (a status with no PIT on revenue yet).
 */
function toGroups() {
  const el =
    document.querySelector<HTMLElement>('[data-test="household-tax-open"]') ??
    document.querySelector<HTMLElement>('#household-tax-quarter');
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: 'center' });
}
/**
 * issue 112 (Product/UX vn12 ask 112b S3-1): opened from the two methods'
 * page to choose the sector groups (`?focus=sector-groups`): the first read
 * goes on to the tax card, once.
 */
const stopFocus = watch(
  () => view.data.value,
  (loaded) => {
    if (!loaded) return;
    void nextTick(() => {
      stopFocus();
      if (route.query.focus === 'sector-groups') toGroups();
    });
  }
);
/**
 * issue 188: from a return whose cut no longer fits to the tax card, on that
 * quarter: its notice has the button to change the amounts.
 */
function toVatCut(key: string) {
  if (quarter.value !== key) onQuarter(key);
  const el = document.querySelector<HTMLElement>('#household-tax-quarter');
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: 'start' });
}
/** issue 138: from the settlement's note to the owner's money card. */
function toOwnerMoney() {
  const el = document.querySelector<HTMLElement>('#household-owner-heading');
  if (!el) return;
  el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: 'start' });
}
async function onTaxSaved(
  changed: boolean,
  words: 'householdTax' | 'householdTax.cut'
) {
  openForm.value = '';
  await reread('tax');
  // Product/UX hh2 ask 2 S3-2: the same setup again records nothing.
  taxSaved.value = t(`${words}.${changed ? 'saved' : 'unchanged'}`);
}
/** The part whose PDF is being made, and the part a PDF failed for. */
const pdfBusy = ref('');
const pdfError = ref<{ from: string; text: string } | null>(null);
async function savePdf(part: HouseholdPart) {
  if (!part.book) return;
  pdfBusy.value = part.from;
  pdfError.value = null;
  try {
    const p = await api.bookPdf(token(), {
      book: part.book,
      from: part.from,
      to: part.to,
    });
    downloadBytes(p.bytes, p.fileName ?? `${part.book}.pdf`);
  } catch (err) {
    pdfError.value = { from: part.from, text: refusal(err) };
  } finally {
    pdfBusy.value = '';
  }
}
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="household">
    <PageHeader :title="t('household.title')" :back="reportsBack()" />
    <PeriodPicker :from="period.from" :to="period.to" />
    <Notice level="attention" data-test="household-preview">{{
      t('household.preview')
    }}</Notice>
    <BooksChangedNotice v-if="h" :up-to="h.to" />

    <StateBlock
      :state="pageState"
      :rows="4"
      :error="pageError"
      data-test="household-state"
      @retry="view.load"
    >
      <template #empty
        ><span data-test="household-not-household"
          ><WholeText :text="notHousehold" /></span
      ></template>
      <HouseholdSheet v-if="h" :h="h" :can-set-status="canSetStatus">
        <template #tax-status-actions>
          <Button
            v-if="canSetStatus"
            variant="outline"
            size="sm"
            :to="{ name: 'settings', query: { focus: 'household-tax-status' } }"
            :aria-label="t('household.taxStatusChangeLabel')"
            data-test="household-tax-status-change"
            >{{ t('household.taxStatusChange') }}</Button
          >
        </template>
        <template #tax-card>
          <HouseholdTaxCard
            v-if="h.taxCard"
            :card="h.taxCard"
            :status="h.taxCard.tax?.status ?? h.taxStatus.status"
            :can-edit="canSetStatus"
            :can-compare="canPdf"
            :open="openForm === 'groups'"
            :cut-open="openForm === 'vatCut'"
            :saved="taxSaved"
            :busy="view.loading.value"
            :failed="cardFailed?.at === 'tax' ? cardFailed.words : ''"
            :asked="quarter"
            @quarter="onQuarter"
            @open="openTaxForm('groups')"
            @open-cut="openTaxForm('vatCut')"
            @close="openForm = ''"
            @saved="(c) => onTaxSaved(c, 'householdTax')"
            @cut-saved="(c) => onTaxSaved(c, 'householdTax.cut')"
            @retry="retryCard('tax')"
          />
          <HouseholdOwnerCard
            v-if="h.ownerMoney"
            :card="h.ownerMoney"
            :can-answer="canPdf"
            :is-owner="canSetStatus"
            :busy="view.loading.value"
            :failed="cardFailed?.at === 'owner' ? cardFailed.words : ''"
            @answered="reread('owner')"
            @retry="retryCard('owner')"
          />
          <HouseholdReturnsCard
            v-if="h.returns"
            :card="h.returns"
            :can-edit="canSetStatus"
            :busy="view.loading.value"
            :failed="cardFailed?.at === 'returns' ? cardFailed.words : ''"
            :asked="returnKey"
            @open="onReturn"
            :owner-unanswered="h.ownerMoney?.toCheck.unanswered ?? 0"
            @groups="toGroups"
            @vat-cut="toVatCut"
            @owner-money="toOwnerMoney"
            @retry="retryCard('returns')"
          />
          <!-- Task vn12 piece 7: a household with staff files it too. -->
          <p v-if="canSetStatus" class="text-sm" data-test="household-pit">
            {{ t('household.pitStaff') }}{{ ' ' }}
            <router-link :to="{ name: 'pit-return' }" class="link">{{
              t('nav.pitReturn')
            }}</router-link>
          </p>
        </template>
        <template #book-actions="{ part }">
          <Button
            v-if="canPdf"
            variant="outline"
            size="sm"
            :disabled="!!pdfBusy"
            data-test="household-pdf"
            @click="savePdf(part)"
            >{{ t('household.pdf') }}</Button
          >
          <CopyTag />
        </template>
        <template #book-alerts="{ part }">
          <Alert v-if="pdfError && pdfError.from === part.from" tone="error">{{
            pdfError.text
          }}</Alert>
        </template>
      </HouseholdSheet>
    </StateBlock>
  </main>
</template>
