<script setup lang="ts">
/**
 * issue 99 (task 99): Schedule C (Form 1040) for a US sole proprietor or
 * single-member LLC, a read-only preview from
 * `GET /api/view/schedule-c-summary` (agent-tools get_schedule_c_summary).
 * The year (?year=), and the totals of the 1099-NEC and 1099-K forms the
 * owner received (?nec=, ?k=: the books record none). The preview
 * sentence is always on top: Pacioli never files. Print is the browser's
 * (a print sheet keeps only the summary); the CSV is the server's.
 *
 * Task ga4 (G3 area 3 part 2, issue 150): on the Report template.
 * PageHeader (back to Reports; CSV and Print once there's a summary), the
 * year as the page's own row (on change, outside the read's block, so it
 * keeps focus: Product/UX ga4 ask 4), the preview an attention first under
 * it, the 1099 form a typed form under that, the summary in StateBlock. A
 * refusal is a note in its place, and said in a status line (Product/UX
 * ga4 ask 1 S3-2).
 *
 * Issue 172 (task us2; Product/UX us2 ask 1): Schedule C's header answers
 * (lines F, I and J and the 471(c) inventory treatment) in a card above
 * the 1099-received form (S4-1), which gets its own heading; the owner
 * states them there. A save rereads the summary and keeps the card (and
 * its notice) on screen.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, t } from '../lib/session';
import { today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import {
  amount1099,
  scheduleCFileName,
  scheduleCQuery,
  scheduleCRefusalKey,
  scheduleCYearOf,
  scheduleCYears,
  type ScheduleC,
} from '../lib/scheduleC';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Button from '../components/ui/Button.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import CsvButton from '../components/CsvButton.vue';
import ScheduleCSheet from '../components/ScheduleCSheet.vue';
import ScheduleCChoicesCard from '../components/ScheduleCChoicesCard.vue';

const route = useRoute();
const router = useRouter();

const year = computed(() => scheduleCYearOf(route.query.year, today()));
const years = computed(() => scheduleCYears(today(), year.value));
const nec = computed(() => amount1099(route.query.nec));
const k = computed(() => amount1099(route.query.k));
const query = computed(() => scheduleCQuery(year.value, nec.value, k.value));

/** What is typed in the 1099 fields, until Apply puts it in the address. */
const necText = ref(nec.value ?? '');
const kText = ref(k.value ?? '');
const badAmount = computed(
  () =>
    (necText.value.trim() !== '' && amount1099(necText.value) === null) ||
    (kText.value.trim() !== '' && amount1099(kText.value) === null)
);

function setYear(y: string) {
  if (y === year.value) return;
  void router.replace({ query: { ...route.query, year: y } });
}
function apply1099() {
  if (badAmount.value) return;
  const next: Record<string, string> = { year: year.value };
  const n = amount1099(necText.value);
  const kk = amount1099(kText.value);
  if (n) next.nec = n;
  if (kk) next.k = kk;
  void router.replace({ query: next });
}

type Answer = { sc: ScheduleC } | { refused: string };
const view = useLoad<Answer>(async () => {
  try {
    const out = await api.view<{ scheduleC: ScheduleC }>(
      token(),
      'schedule-c-summary',
      query.value
    );
    return { sc: out.scheduleC };
  } catch (err) {
    // The summary's own refusals are said in words, not as an error.
    const refused = scheduleCRefusalKey(err);
    if (refused) return { refused };
    throw err;
  }
});
const sc = computed(() =>
  view.data.value && 'sc' in view.data.value ? view.data.value.sc : null
);
const refused = computed(() =>
  view.data.value && 'refused' in view.data.value
    ? view.data.value.refused
    : null
);

const block = computed(() =>
  reportState({ data: view.data.value, error: view.error.value })
);
const refusedWords = computed(() => (refused.value ? t(refused.value) : ''));

async function csv() {
  const out = await api.view<{ scheduleC: { csv?: string } }>(
    token(),
    'schedule-c-summary',
    { ...query.value, format: 'csv' }
  );
  return out.scheduleC.csv;
}
/** The browser's print, of the summary only (ScheduleCSheet's print sheet). */
const PRINTING = 'schedule-c-printing';
const donePrinting = () => document.body.classList.remove(PRINTING);
function print() {
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);

const owner = computed(() => isOwnerSignIn());
/** After a save: read again, keeping the card (and its notice) shown. */
const reread = () => void view.load({ keep: true });

onMounted(view.load);
watch(
  () => JSON.stringify(query.value),
  () => void view.load()
);
</script>

<template>
  <main class="schedule-c p-3 sm:p-6 space-y-4" data-test="schedule-c">
    <PageHeader :title="t('scheduleC.title')" :back="reportsBack()">
      <template v-if="sc" #actions>
        <CsvButton :fetch-csv="csv" :file-name="scheduleCFileName(sc)" />
        <Button
          variant="outline"
          size="sm"
          data-test="schedule-c-print"
          @click="print"
          >{{ t('scheduleC.print') }}</Button
        >
      </template>
    </PageHeader>

    <div
      class="schedule-c-controls flex flex-wrap items-start gap-x-4 gap-y-3"
      data-test="schedule-c-period"
    >
      <div class="space-y-1">
        <Label for="schedule-c-year">{{ t('scheduleC.year') }}</Label>
        <Select
          id="schedule-c-year"
          :model-value="year"
          data-test="schedule-c-year"
          @update:model-value="setYear"
        >
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </Select>
      </div>
    </div>
    <Notice level="attention" data-test="schedule-c-preview">{{
      t('scheduleC.preview')
    }}</Notice>

    <ScheduleCChoicesCard
      v-if="sc"
      :year="sc.year"
      :header="sc.header"
      :owner="owner"
      @saved="reread"
    />

    <form
      class="flex flex-wrap items-end gap-4"
      aria-labelledby="schedule-c-1099-title"
      data-test="schedule-c-1099-form"
      @submit.prevent="apply1099"
    >
      <h2
        id="schedule-c-1099-title"
        class="w-full text-lg font-semibold"
        data-test="schedule-c-1099-title"
      >
        {{ t('scheduleC.received1099Title') }}
      </h2>
      <p class="w-full text-sm text-text-muted">
        {{ t('scheduleC.received1099Help') }}
      </p>
      <div class="space-y-1">
        <Label for="schedule-c-nec">{{ t('scheduleC.nec') }}</Label>
        <Input
          id="schedule-c-nec"
          v-model="necText"
          inputmode="decimal"
          size="sm"
          data-test="schedule-c-nec"
        />
      </div>
      <div class="space-y-1">
        <Label for="schedule-c-k">{{ t('scheduleC.k') }}</Label>
        <Input
          id="schedule-c-k"
          v-model="kText"
          inputmode="decimal"
          size="sm"
          data-test="schedule-c-k"
        />
      </div>
      <Button
        type="submit"
        variant="outline"
        size="sm"
        :disabled="badAmount"
        data-test="schedule-c-apply"
        >{{ t('scheduleC.apply') }}</Button
      >
      <FieldError
        v-if="badAmount"
        field="schedule-c-1099"
        class="w-full"
        data-test="schedule-c-bad-amount"
        >{{ t('scheduleC.badAmount') }}</FieldError
      >
    </form>

    <p role="status" class="sr-only" data-test="schedule-c-said">
      {{ refusedWords }}
    </p>
    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <Notice v-if="refused" level="note" data-test="schedule-c-refused">{{
        refusedWords
      }}</Notice>
      <ScheduleCSheet v-if="sc" :sc="sc" />
    </StateBlock>
  </main>
</template>
