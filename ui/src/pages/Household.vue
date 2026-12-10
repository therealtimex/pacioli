<script setup lang="ts">
/**
 * issue 112 part 1 (task 112): a Vietnamese household business's own page
 * (hộ kinh doanh), in simple words, Vietnamese first: money in and out
 * ("tiền vào", "tiền ra") for the period, the revenue for the year against
 * the 1-billion threshold (Decree 141/2026) with Pacioli's warning from 80 %
 * and, once over it, the e-invoice duty in words; the tax status the owner
 * set; and the revenue book S1a-HKD with its PDF. One read of `GET
 * /api/view/household?from&to`. A read-only preview: nothing is filed and
 * no tax is worked out (Decree 68/2026 not read).
 *
 * v2 (Product/UX S2-1, S2-2): the book shown and printed is the tax
 * status's (the view's `bookFor`); with none, no PDF. The owner sets the
 * tax status here (HouseholdTaxStatusForm, the audited settings call); a
 * named approver reads it.
 *
 * task 112b: each status's own book when the status changed inside the
 * period, each with its PDF (the part's book and span). A viewer reads
 * this page (the lead's decision, 12-09) with no PDF and no tax status
 * form: the server refuses a viewer both.
 */
import { computed, ref, watch } from 'vue';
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
import HouseholdTaxStatusForm from '../components/HouseholdTaxStatusForm.vue';

const period = usePeriod();

/** ui r153: the server's NOT_HOUSEHOLD in words; else as handleError says. */
const refusal = (err: unknown) =>
  notHouseholdWords(err, t, (x) => typeWords(x, t)) ?? handleError(err);
const view = useLoad<HouseholdView>(async () => {
  try {
    const out = await api.view<{ household: HouseholdView }>(
      token(),
      'household',
      { from: period.value.from, to: period.value.to }
    );
    return out.household;
  } catch (err) {
    const words = notHouseholdWords(err, t, (x) => typeWords(x, t));
    if (words) throw new Error(words);
    throw err;
  }
});
watch(
  () => [period.value.from, period.value.to],
  () => void view.load(),
  { immediate: true }
);

const h = computed(() => view.data.value);
/** The PDF is an approver's (the owner or a named approver), not a viewer's. */
const canPdf = computed(() => session.role === 'approver');
const canSetStatus = computed(() => isOwnerSignIn());
/** The form's first day: the period's year's start (a household's year is the calendar's). */
const yearStart = computed(() => `${period.value.to.slice(0, 4)}-01-01`);
const saved = ref('');
async function onStatusSaved() {
  await view.load();
  saved.value = t('household.taxStatusSaved');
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

    <Alert v-if="saved" tone="ok" data-test="household-tax-status-saved">{{
      saved
    }}</Alert>
    <HouseholdSheet v-if="h" :h="h" :can-set-status="canSetStatus">
      <template #tax-status-actions>
        <HouseholdTaxStatusForm
          v-if="canSetStatus"
          :key="`${h.taxStatus.status}|${h.taxStatus.effectiveFrom}`"
          :current="h.taxStatus.status"
          :default-from="yearStart"
          @saved="onStatusSaved"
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
