<script setup lang="ts">
/**
 * issue 101 (ui r161, words-r161 with Product/UX's answers): Form 1120-S
 * for a US S corporation, a read-only preview from
 * `GET /api/view/form-1120s-summary` (agent-tools get_form_1120s_summary).
 * Form 1120's page (pages/Form1120.vue): the tax year in the address, the
 * tax depreciation (here for line 14) never stored, the preview sentence
 * on top, the browser's Print and the server's CSV. The refusal says the
 * type on the day refused in the owner's words, its own return, and
 * (S3-1, with its Correction) whether S status ended inside the year,
 * starts inside it, or starts after it.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { session, t } from '../lib/session';
import {
  form1120Query,
  form1120Refusal,
  form1120YearOf,
  form1120Years,
  returnFor,
  taxDepreciationOf,
  type Form1120Refusal,
} from '../lib/form1120';
import {
  form1120SFileName,
  sRefusalNext,
  type Form1120S,
} from '../lib/form1120s';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import CsvButton from '../components/CsvButton.vue';
import Form1120SSheet from '../components/Form1120SSheet.vue';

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

type Answer = { f: Form1120S } | { refused: Form1120Refusal };
const view = useLoad<Answer>(async () => {
  try {
    const out = await api.view<{ form1120s: Form1120S }>(
      token(),
      'form-1120s-summary',
      query.value
    );
    return { f: out.form1120s };
  } catch (err) {
    // The summary's own refusals are said in words, not as an error.
    const refused = form1120Refusal(
      err,
      year.value,
      'FORM_1120S_NOT_AN_S_CORPORATION'
    );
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
/**
 * Product/UX words-r161 S3-1: the type on the day refused in the owner's
 * words, its own return (a link where Pacioli has the page), then what
 * the S status does in or after the year, and Settings.
 */
const typeRefusal = computed(() => {
  const r = refused.value;
  if (!r || r.kind !== 'type') return null;
  if (r.country && r.country !== 'us')
    return { head: t('f1120s.refused.notUs'), own: null, next: '', notUs: true };
  const next = sRefusalNext(
    r.onDay,
    r.sFrom,
    year.value,
    session.companyView?.fiscalYearStart
  );
  return {
    head: t('f1120s.refused.typeOn', {
      date: r.onDay ? day(r.onDay) : '',
      type: r.type ? t(`orgType.${r.type}`) : t('f1120.refused.noType'),
    }),
    own: returnFor(r.type),
    next: next
      ? t(next.key, {
          ...next.params,
          ...(next.params.date ? { date: day(next.params.date) } : {}),
        })
      : '',
    notUs: false,
  };
});
const otherRefusal = computed(() => {
  const r = refused.value;
  if (!r || r.kind === 'type') return '';
  if (r.kind === 'noFiscalYear')
    return t('f1120s.refused.noFiscalYear', { year: year.value });
  return t(`f1120s.refused.${r.kind}`, {
    year: year.value,
    years: r.years.join(', '),
  });
});

async function csv() {
  const out = await api.view<{ form1120s: { csv?: string } }>(
    token(),
    'form-1120s-summary',
    { ...query.value, format: 'csv' }
  );
  return out.form1120s.csv;
}
/** The browser's print, of the summary only (Form1120SSheet's print sheet). */
const PRINTING = 'form-1120-s-printing';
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
    class="form-1120-s mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="form-1120-s"
  >
    <h1 class="text-2xl font-semibold">{{ t('f1120s.title') }}</h1>
    <Alert tone="warn" data-test="form-1120-s-preview">{{
      t('scheduleC.preview')
    }}</Alert>

    <div class="flex flex-wrap items-end gap-4">
      <div class="space-y-1">
        <Label for="form-1120-s-year">{{ t('scheduleC.year') }}</Label>
        <Select
          id="form-1120-s-year"
          :model-value="year"
          data-test="form-1120-s-year"
          @update:model-value="setYear"
        >
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </Select>
      </div>
      <span v-if="f" class="inline-flex flex-wrap gap-2">
        <CsvButton :fetch-csv="csv" :file-name="form1120SFileName(f)" />
        <Button
          variant="outline"
          size="sm"
          data-test="form-1120-s-print"
          @click="print"
          >{{ t('scheduleC.print') }}</Button
        >
      </span>
    </div>

    <form
      class="flex flex-wrap items-end gap-4"
      novalidate
      data-test="form-1120-s-dep-form"
      @submit.prevent="applyDep"
    >
      <div class="space-y-1">
        <Label for="form-1120-s-dep">{{ t('f1120s.taxDepreciation') }}</Label>
        <Input
          id="form-1120-s-dep"
          v-model="depText"
          inputmode="decimal"
          size="sm"
          aria-describedby="form-1120-s-dep-help"
          :aria-invalid="badDep || undefined"
          data-test="form-1120-s-dep"
        />
      </div>
      <Button
        type="submit"
        variant="outline"
        size="sm"
        :disabled="badDep"
        data-test="form-1120-s-apply"
        >{{ t('scheduleC.apply') }}</Button
      >
      <HelpText id="form-1120-s-dep-help" class="w-full">{{
        t('f1120s.taxDepreciationHelp')
      }}</HelpText>
      <FieldError
        v-if="badDep"
        field="form-1120-s-dep"
        class="w-full"
        data-test="form-1120-s-bad-dep"
        >{{ t('f1120.badDepreciation') }}</FieldError
      >
    </form>

    <Alert v-if="view.error.value" tone="error">{{ view.error.value }}</Alert>
    <Alert v-if="typeRefusal" tone="info" data-test="form-1120-s-refused">
      <!-- Product/UX r161 S3-1: the type, its return, then the S start or
           end, then Settings. Each sentence's space is written out: Vue
           drops whitespace between templates. S4: the stop outside the link. -->
      {{ typeRefusal.head
      }}<template v-if="typeRefusal.own"
        >{{ ' ' }}{{ t('f1120.refused.itsReturn') }}{{ ' '
        }}<RouterLink
          v-if="typeRefusal.own.to"
          :to="typeRefusal.own.to"
          class="link"
          data-test="form-1120-s-own-return"
          >{{ typeRefusal.own.form }}</RouterLink
        ><template v-else>{{ typeRefusal.own.form }}</template
        >.</template
      ><template v-if="typeRefusal.next"
        >{{ ' ' }}{{ typeRefusal.next }}</template
      ><template v-if="!typeRefusal.notUs"
        >{{ ' ' }}{{ t('f1120.refused.ifWrong') }}</template
      >
    </Alert>
    <Alert
      v-else-if="otherRefusal"
      tone="info"
      data-test="form-1120-s-refused"
      >{{ otherRefusal }}</Alert
    >

    <Form1120SSheet v-if="f" :f="f" />
  </main>
</template>
