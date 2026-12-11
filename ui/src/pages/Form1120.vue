<script setup lang="ts">
/**
 * issue 102 (ui r159, words-r159 with Product/UX's answers): Form 1120 for
 * a US C corporation, a read-only preview from
 * `GET /api/view/form-1120-summary` (agent-tools get_form_1120_summary).
 * The tax year (?taxYear=, Schedule C's list: this year back to 2025, the
 * refusals in words) and the tax depreciation for line 20 (?taxDepreciation=,
 * optional, never stored: Apply only changes the address, so CSV and Print
 * carry it). The preview sentence is always on top: Pacioli never files.
 * Print is the browser's (a print sheet keeps only the summary); the CSV
 * is the server's.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { t } from '../lib/session';
import { day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import {
  form1120FileName,
  form1120Query,
  form1120Refusal,
  form1120YearOf,
  form1120Years,
  returnFor,
  taxDepreciationOf,
  type Form1120,
  type Form1120Refusal,
} from '../lib/form1120';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import CsvButton from '../components/CsvButton.vue';
import Form1120Sheet from '../components/Form1120Sheet.vue';

const route = useRoute();
const router = useRouter();

const year = computed(() => form1120YearOf(route.query.taxYear, today()));
const years = computed(() => form1120Years(today(), year.value));
const dep = computed(() => taxDepreciationOf(route.query.taxDepreciation));
const query = computed(() => form1120Query(year.value, dep.value));

/** What is typed, until Apply puts it in the address. */
const depText = ref(dep.value ?? '');
watch(dep, (v) => (depText.value = v ?? ''));
const badDep = computed(
  () => depText.value.trim() !== '' && taxDepreciationOf(depText.value) === null
);

function setYear(y: string) {
  if (y === year.value) return;
  void router.replace({ query: { ...route.query, taxYear: y } });
}
function applyDep() {
  if (badDep.value) return;
  const next: Record<string, string> = { taxYear: year.value };
  const d = taxDepreciationOf(depText.value);
  if (d) next.taxDepreciation = d;
  void router.replace({ query: next });
}

type Answer = { f: Form1120 } | { refused: Form1120Refusal };
const view = useLoad<Answer>(async () => {
  try {
    const out = await api.view<{ form1120: Form1120 }>(
      token(),
      'form-1120-summary',
      query.value
    );
    return { f: out.form1120 };
  } catch (err) {
    // The summary's own refusals are said in words, not as an error.
    const refused = form1120Refusal(err, year.value);
    if (refused) return { refused };
    throw err;
  }
});
const f = computed(() =>
  view.data.value && 'f' in view.data.value ? view.data.value.f : null
);
const refused = computed(() =>
  view.data.value && 'refused' in view.data.value
    ? view.data.value.refused
    : null
);
/** Product/UX S3-1: the type on that day, its own return, and Settings. */
const typeRefusal = computed(() => {
  const r = refused.value;
  if (!r || r.kind !== 'type') return null;
  const own = returnFor(r.type);
  return {
    head: r.onDay
      ? t('f1120.refused.typeOn', {
          date: day(r.onDay),
          type: r.type ? t(`orgType.${r.type}`) : t('f1120.refused.noType'),
        })
      : t('f1120.refused.typeLastDay', {
          type: r.type ? t(`orgType.${r.type}`) : t('f1120.refused.noType'),
        }),
    own,
  };
});
const otherRefusal = computed(() => {
  const r = refused.value;
  if (!r || r.kind === 'type') return '';
  if (r.kind === 'noFiscalYear')
    return t('f1120.refused.noFiscalYear', { year: year.value });
  return t(`f1120.refused.${r.kind}`, {
    year: year.value,
    years: r.years.join(', '),
  });
});

async function csv() {
  const out = await api.view<{ form1120: { csv?: string } }>(
    token(),
    'form-1120-summary',
    { ...query.value, format: 'csv' }
  );
  return out.form1120.csv;
}
/** The browser's print, of the summary only (Form1120Sheet's print sheet). */
const PRINTING = 'form-1120-printing';
const donePrinting = () => document.body.classList.remove(PRINTING);
function print() {
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);

onMounted(view.load);
watch(
  () => JSON.stringify(query.value),
  () => void view.load()
);
</script>

<template>
  <main
    class="form-1120 mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="form-1120"
  >
    <h1 class="text-2xl font-semibold">{{ t('f1120.title') }}</h1>
    <Alert tone="warn" data-test="form-1120-preview">{{
      t('scheduleC.preview')
    }}</Alert>

    <div class="flex flex-wrap items-end gap-4">
      <div class="space-y-1">
        <Label for="form-1120-year">{{ t('scheduleC.year') }}</Label>
        <Select
          id="form-1120-year"
          :model-value="year"
          data-test="form-1120-year"
          @update:model-value="setYear"
        >
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </Select>
      </div>
      <span v-if="f" class="inline-flex flex-wrap gap-2">
        <CsvButton :fetch-csv="csv" :file-name="form1120FileName(f)" />
        <Button
          variant="outline"
          size="sm"
          data-test="form-1120-print"
          @click="print"
          >{{ t('scheduleC.print') }}</Button
        >
      </span>
    </div>

    <form
      class="flex flex-wrap items-end gap-4"
      novalidate
      data-test="form-1120-dep-form"
      @submit.prevent="applyDep"
    >
      <div class="space-y-1">
        <Label for="form-1120-dep">{{ t('f1120.taxDepreciation') }}</Label>
        <Input
          id="form-1120-dep"
          v-model="depText"
          inputmode="decimal"
          size="sm"
          aria-describedby="form-1120-dep-help"
          :aria-invalid="badDep || undefined"
          data-test="form-1120-dep"
        />
      </div>
      <Button
        type="submit"
        variant="outline"
        size="sm"
        :disabled="badDep"
        data-test="form-1120-apply"
        >{{ t('scheduleC.apply') }}</Button
      >
      <HelpText id="form-1120-dep-help" class="w-full">{{
        t('f1120.taxDepreciationHelp')
      }}</HelpText>
      <FieldError
        v-if="badDep"
        field="form-1120-dep"
        class="w-full"
        data-test="form-1120-bad-dep"
        >{{ t('f1120.badDepreciation') }}</FieldError
      >
    </form>

    <Alert v-if="view.error.value" tone="error">{{ view.error.value }}</Alert>
    <Alert v-if="typeRefusal" tone="info" data-test="form-1120-refused">
      {{ typeRefusal.head }}
      <template v-if="typeRefusal.own">
        {{ t('f1120.refused.itsReturn') }}
        <RouterLink
          v-if="typeRefusal.own.to"
          :to="typeRefusal.own.to"
          class="link"
          data-test="form-1120-own-return"
          >{{ typeRefusal.own.form }}</RouterLink
        ><template v-else> {{ typeRefusal.own.form }}</template
        >.
      </template>
      {{ t('f1120.refused.ifWrong') }}
    </Alert>
    <Alert v-else-if="otherRefusal" tone="info" data-test="form-1120-refused">{{
      otherRefusal
    }}</Alert>

    <Form1120Sheet v-if="f" :f="f" />
  </main>
</template>
