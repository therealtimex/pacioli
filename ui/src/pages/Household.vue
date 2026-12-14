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
 */
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { downloadBytes } from '../lib/download';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { notHouseholdWords } from '../lib/household';
import type { HouseholdPart, HouseholdView } from '../lib/household';
import { typeWords } from '../lib/organizationType';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import HouseholdSheet from '../components/HouseholdSheet.vue';
import HouseholdTaxCard from '../components/HouseholdTaxCard.vue';
import HouseholdReturnsCard from '../components/HouseholdReturnsCard.vue';

const period = usePeriod();
const route = useRoute();
const router = useRouter();
/** The tax card's quarter, from the address ("2026-Q3"); none: the next due. */
const quarter = computed(() =>
  typeof route.query.quarter === 'string' ? route.query.quarter : ''
);
/** The returns card's opened return ("2026-Q4"); none: the next due. */
const returnKey = computed(() =>
  typeof route.query.return === 'string' ? route.query.return : ''
);

/** ui r153: the server's NOT_HOUSEHOLD in words; else as handleError says. */
const refusal = (err: unknown) =>
  notHouseholdWords(err, t, (x) => typeWords(x, t)) ?? handleError(err);
const view = useLoad<HouseholdView>(async () => {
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
    if (words) throw new Error(words);
    throw err;
  }
});
// A string, not an array: a new array each time re-read the view on any
// change of the address, the card's quarter included (issue 134).
watch(
  () => `${period.value.from}|${period.value.to}`,
  () => void view.load(),
  { immediate: true }
);
watch(quarter, () => void view.load({ keep: true }));
watch(returnKey, () => void view.load({ keep: true }));
function onQuarter(key: string) {
  void router.replace({ query: { ...route.query, quarter: key } });
}

const h = computed(() => view.data.value);
/** The PDF is an approver's (the owner or a named approver), not a viewer's. */
const canPdf = computed(() => session.role === 'approver');
const canSetStatus = computed(() => isOwnerSignIn());
const taxSaved = ref('');
/** The sector groups' form, open behind its button (Product/UX hh2 S3-2). */
const groupsOpen = ref(false);
function openGroups() {
  groupsOpen.value = true;
  taxSaved.value = '';
}
/** issue 135 (S3-5): to the tax card's sector groups button. */
function toGroups() {
  const el = document.querySelector<HTMLElement>(
    '[data-test="household-tax-open"]'
  );
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: 'center' });
}
async function onTaxSaved(changed: boolean) {
  groupsOpen.value = false;
  await view.load({ keep: true });
  // Product/UX hh2 ask 2 S3-2: the same setup again records nothing.
  taxSaved.value = t(changed ? 'householdTax.saved' : 'householdTax.unchanged');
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
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="household">
    <h1 class="text-2xl font-semibold">{{ t('household.title') }}</h1>
    <Alert tone="warn" data-test="household-preview">{{
      t('household.preview')
    }}</Alert>
    <PeriodPicker :from="period.from" :to="period.to" />

    <Alert v-if="view.error.value" tone="error">{{ view.error.value }}</Alert>
    <Skeleton
      v-if="view.loading.value && !h"
      :lines="4"
      :label="t('app.loading')"
    />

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
          :open="groupsOpen"
          :saved="taxSaved"
          :busy="view.loading.value"
          @quarter="onQuarter"
          @open="openGroups"
          @close="groupsOpen = false"
          @saved="onTaxSaved"
        />
        <HouseholdReturnsCard
          v-if="h.returns"
          :card="h.returns"
          :can-edit="canSetStatus"
          :busy="view.loading.value"
          @groups="toGroups"
        />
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
      </template>
      <template #book-alerts="{ part }">
        <Alert v-if="pdfError && pdfError.from === part.from" tone="error">{{
          pdfError.text
        }}</Alert>
      </template>
    </HouseholdSheet>
  </main>
</template>
