<script setup lang="ts">
/**
 * issue 99 (task 99): Schedule C (Form 1040) for a US sole proprietor or
 * single-member LLC, a read-only preview from
 * `GET /api/view/schedule-c-summary` (agent-tools get_schedule_c_summary).
 * The year (?year=). The preview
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
 *
 * Issue 174 (task us6; Product/UX us6 ask 1): the 1099 forms received are
 * saved per year (Received1099Section), in place of the totals form. An
 * old link's ?nec= or ?k= is ignored quietly, and dropped from the address
 * (S4), so it isn't copied into new links.
 *
 * Issue 177 (task us3; Product/UX us3 ask 1): self-employment tax so far
 * and Form 1040-ES's dates (ScheduleSeSection), under the sheet and out of
 * the print. It lands screens down with no menu entry, so a link under the
 * year goes to its heading (S2-1).
 */
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, t } from '../lib/session';
import { today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import {
  scheduleCFileName,
  scheduleCQuery,
  scheduleCRefusalKey,
  scheduleCYearOf,
  scheduleCYears,
  type ScheduleC,
} from '../lib/scheduleC';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import { SCHEDULE_SE_HEADING, seKey, yearEnded } from '../lib/scheduleSe';
import Button from '../components/ui/Button.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import CsvButton from '../components/CsvButton.vue';
import ScheduleCSheet from '../components/ScheduleCSheet.vue';
import ScheduleCChoicesCard from '../components/ScheduleCChoicesCard.vue';
import Received1099Section from '../components/Received1099Section.vue';
import ScheduleSeSection from '../components/ScheduleSeSection.vue';

const route = useRoute();
const router = useRouter();

const year = computed(() => scheduleCYearOf(route.query.year, today()));
const years = computed(() => scheduleCYears(today(), year.value));
const query = computed(() => scheduleCQuery(year.value));

/** The address without an old link's 1099 totals (issue 174). */
function withoutTotals(q: typeof route.query) {
  return Object.fromEntries(
    Object.entries(q).filter(([key]) => key !== 'nec' && key !== 'k')
  );
}
function setYear(y: string) {
  if (y === year.value) return;
  void router.replace({ query: { ...withoutTotals(route.query), year: y } });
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

/** Product/UX us3 S2-1: the section is far below: scroll there, focus it. */
function toScheduleSe() {
  const el = document.getElementById(SCHEDULE_SE_HEADING);
  el?.scrollIntoView({ block: 'start' });
  el?.focus();
}

onMounted(() => {
  if ('nec' in route.query || 'k' in route.query)
    void router.replace({ query: withoutTotals(route.query) });
  void view.load();
});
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
    <BooksChangedNotice v-if="sc" :up-to="sc.toDate" />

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
    <p v-if="sc" class="text-sm">
      <button
        type="button"
        class="link text-left"
        data-test="schedule-c-to-se"
        @click="toScheduleSe"
      >
        {{ t(seKey('link', yearEnded(sc.year, today())), { year: sc.year }) }}
      </button>
    </p>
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

    <Received1099Section
      v-if="sc"
      :year="sc.year"
      :received="sc.received1099"
      :currency="sc.currency"
      :owner="owner"
      @saved="reread"
    />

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

    <ScheduleSeSection v-if="sc" :year="sc.year" />
  </main>
</template>
