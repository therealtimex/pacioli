<script setup lang="ts">
/**
 * issue 111 A (task vn11; Product/UX ask 12): a year's transactions with
 * related parties, for Appendix I of the corporate tax return, from `GET
 * /api/view/related-party-year`. A page of its own with no link in Reports:
 * it is opened from Related parties and from the CIT return, on its year,
 * and goes back to the one it came from. The owner and approvers read it.
 *
 * It opens on the year in the address, else the one whose return is due
 * next. Books in another currency with a rate missing: the same notice and
 * link as the returns'.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, t } from '../lib/session';
import { today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { missingRatesOf } from '../lib/fctReturn';
import type { MissingRates } from '../lib/fctReturn';
import { errorWords } from '../lib/pageState';
import {
  askedYear,
  relatedDefaultYear,
  relatedYearCsv,
  relatedYearFileName,
  relatedYearRefusal,
  relatedYears,
  yearRuns,
} from '../lib/relatedYear';
import type { RelatedYear } from '../lib/relatedYear';
import { reportState } from '../lib/reportPage';
import Button from '../components/ui/Button.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import CsvButton from '../components/CsvButton.vue';
import MissingVndRates from '../components/MissingVndRates.vue';
import RelatedYearSheet from '../components/RelatedYearSheet.vue';

const route = useRoute();
const router = useRouter();

const year = computed(
  () => askedYear(route.query.year, today()) ?? relatedDefaultYear(today())
);
const years = computed(() => relatedYears(today()));
function pick(v: string | number) {
  void router.replace({ query: { ...route.query, year: String(v) } });
}
const back = computed(() =>
  route.query.from === 'cit-return'
    ? {
        to: { path: '/cit-return', query: { year: year.value } },
        label: t('nav.citReturn'),
      }
    : { to: '/related-parties', label: t('related.title') }
);

type Answer =
  | { r: RelatedYear }
  | { refused: string }
  | { missing: MissingRates; year: string };
const view = useLoad<Answer>(async () => {
  const asked = year.value;
  try {
    const out = await api.view<{ relatedPartyYear: RelatedYear }>(
      token(),
      'related-party-year',
      { year: asked }
    );
    return { r: out.relatedPartyYear };
  } catch (err) {
    const missing = missingRatesOf(err);
    if (missing) return { missing, year: asked };
    const refused = relatedYearRefusal(err);
    if (refused) return { refused };
    throw err;
  }
});
watch(year, () => void view.load(), { immediate: true });
const r = computed(() =>
  view.data.value && 'r' in view.data.value ? view.data.value.r : null
);
const refused = computed(() =>
  view.data.value && 'refused' in view.data.value
    ? view.data.value.refused
    : null
);
const missing = computed(() =>
  view.data.value && 'missing' in view.data.value ? view.data.value : null
);
const block = computed(() =>
  reportState({ data: view.data.value, error: view.error.value })
);

const csv = () =>
  Promise.resolve(r.value ? relatedYearCsv(r.value) : undefined);
/** On paper every document is listed, so each list opens first. */
const printing = ref(false);
const PRINTING = 'rel-year-printing';
function donePrinting() {
  printing.value = false;
  document.body.classList.remove(PRINTING);
}
async function print() {
  printing.value = true;
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  await nextTick();
  window.print();
}
onBeforeUnmount(donePrinting);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="rel-year">
    <PageHeader :title="t('relYear.title')" :back="back">
      <template v-if="r" #actions>
        <CsvButton :fetch-csv="csv" :file-name="relatedYearFileName(r.year)" />
        <Button
          variant="outline"
          size="sm"
          data-test="rel-year-print"
          @click="print"
          >{{ t('vatReturn.print') }}</Button
        >
      </template>
    </PageHeader>
    <Notice level="attention" data-test="rel-year-preview">{{
      t('vatReturn.preview')
    }}</Notice>
    <div class="max-w-xs space-y-1">
      <Label for="rel-year-year">{{ t('vatReturn.year') }}</Label>
      <Select
        id="rel-year-year"
        :model-value="year"
        data-test="rel-year-pick"
        @update:model-value="pick"
      >
        <option v-for="y in years" :key="y" :value="y">
          {{ yearRuns(y, today()) ? t('relYear.yearSoFar', { year: y }) : y }}
        </option>
      </Select>
    </div>

    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <MissingVndRates
        v-if="missing"
        :documents="missing.missing.documents"
        :count="missing.missing.count"
        :owner="isOwnerSignIn()"
        kind="related-year"
        :period="missing.year"
      />
      <Notice v-if="refused" level="note" data-test="rel-year-refused">{{
        t(refused)
      }}</Notice>
      <RelatedYearSheet
        v-if="r"
        :r="r"
        :as-of="today()"
        :printing="printing"
        :from="route.query.from === 'cit-return' ? 'cit-return' : undefined"
      />
    </StateBlock>
  </main>
</template>
