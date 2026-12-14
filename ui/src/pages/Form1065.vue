<script setup lang="ts">
/**
 * issue 100 P5 (ui r162, words-r162 with Product/UX's notes): Form 1065 for
 * a US partnership, a read-only preview from `GET /api/view/form-1065-summary`
 * (tools r170: as agent-tools get_form_1065_summary). Form 1120-S's page
 * (pages/Form1120S.vue) without the tax depreciation (the summary takes
 * none): the tax year in the address, the preview sentence on top, the
 * browser's Print and the server's CSV. The refusal says the type on the
 * day refused in the owner's words and its own return; the year's own
 * refusals (no partners for the year, income before the first partner)
 * are the server's English, with the owner's way to Settings.
 */
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { isOwnerSignIn, t } from '../lib/session';
import {
  form1120Refusal,
  form1120YearOf,
  form1120Years,
  returnFor,
  type Form1120Refusal,
} from '../lib/form1120';
import {
  form1065FileName,
  partnersRefusalOf,
  type Form1065,
} from '../lib/form1065';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import CsvButton from '../components/CsvButton.vue';
import Form1065Sheet from '../components/Form1065Sheet.vue';

const route = useRoute();
const router = useRouter();

const year = computed(() => form1120YearOf(route.query.taxYear, today()));
const years = computed(() => form1120Years(today(), year.value));
const query = computed(() => ({ taxYear: year.value }));

function setYear(y: string) {
  if (y === year.value) return;
  void router.replace({ query: { ...route.query, taxYear: y } });
}

type Answer =
  | { f: Form1065 }
  | { refused: Form1120Refusal }
  | { partners: string };
const view = useLoad<Answer>(async () => {
  try {
    const out = await api.view<{ form1065: Form1065 }>(
      token(),
      'form-1065-summary',
      query.value
    );
    return { f: out.form1065 };
  } catch (err) {
    // The summary's own refusals are said in words, not as an error.
    const refused = form1120Refusal(
      err,
      year.value,
      'FORM_1065_NOT_A_PARTNERSHIP'
    );
    if (refused) return { refused };
    const partners = partnersRefusalOf(err);
    if (partners) return { partners };
    throw err;
  }
});
const f = computed(() =>
  view.data.value && 'f' in view.data.value ? view.data.value.f : null
);
/**
 * task u126 (Product/UX u126 B-S3-3): a year whose shares changed: how it
 * is split, and (the owner) where to change it.
 */
const allocLine = computed(() => {
  const a = f.value?.allocation;
  if (!f.value || !a || a.status === 'one-part') return '';
  return a.method === 'proration'
    ? t('f1065.alloc.proration', {
        year: f.value.taxYear,
        date: day(a.selectedOn ?? ''),
      })
    : t('f1065.alloc.interim', { year: f.value.taxYear });
});
const refused = computed(() =>
  view.data.value && 'refused' in view.data.value
    ? view.data.value.refused
    : null
);
const partnersWords = computed(() =>
  view.data.value && 'partners' in view.data.value
    ? view.data.value.partners
    : ''
);
/** The type on the day refused, its own return (linked where Pacioli has it). */
const typeRefusal = computed(() => {
  const r = refused.value;
  if (!r || r.kind !== 'type') return null;
  if (r.country && r.country !== 'us')
    return { head: t('f1065.refused.notUs'), own: null, notUs: true };
  return {
    head: t('f1065.refused.typeOn', {
      date: r.onDay ? day(r.onDay) : '',
      type: r.type ? t(`orgType.${r.type}`) : t('f1120.refused.noType'),
    }),
    own: returnFor(r.type),
    notUs: false,
  };
});
const otherRefusal = computed(() => {
  const r = refused.value;
  if (!r || r.kind === 'type') return '';
  if (r.kind === 'noFiscalYear')
    return t('f1065.refused.noFiscalYear', { year: year.value });
  return t(`f1065.refused.${r.kind}`, {
    year: year.value,
    years: r.years.join(', '),
  });
});

async function csv() {
  const out = await api.view<{ form1065: { csv?: string } }>(
    token(),
    'form-1065-summary',
    { ...query.value, format: 'csv' }
  );
  return out.form1065.csv;
}
/** The browser's print, of the summary only (Form1065Sheet's print sheet). */
const PRINTING = 'form-1065-printing';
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
    class="form-1065 mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="form-1065"
  >
    <h1 class="text-2xl font-semibold">{{ t('f1065.title') }}</h1>
    <Alert tone="warn" data-test="form-1065-preview">{{
      t('scheduleC.preview')
    }}</Alert>

    <div class="flex flex-wrap items-end gap-4">
      <div class="space-y-1">
        <Label for="form-1065-year">{{ t('scheduleC.year') }}</Label>
        <Select
          id="form-1065-year"
          :model-value="year"
          data-test="form-1065-year"
          @update:model-value="setYear"
        >
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </Select>
      </div>
      <span v-if="f" class="inline-flex flex-wrap gap-2">
        <CsvButton :fetch-csv="csv" :file-name="form1065FileName(f)" />
        <Button
          variant="outline"
          size="sm"
          data-test="form-1065-print"
          @click="print"
          >{{ t('scheduleC.print') }}</Button
        >
      </span>
    </div>

    <Alert v-if="view.error.value" tone="error">{{ view.error.value }}</Alert>
    <Alert v-if="typeRefusal" tone="info" data-test="form-1065-refused">
      {{ typeRefusal.head
      }}<template v-if="typeRefusal.own"
        >{{ ' ' }}{{ t('f1120.refused.itsReturn') }}{{ ' '
        }}<RouterLink
          v-if="typeRefusal.own.to"
          :to="typeRefusal.own.to"
          class="link"
          data-test="form-1065-own-return"
          >{{ typeRefusal.own.form }}</RouterLink
        ><template v-else>{{ typeRefusal.own.form }}</template
        >.</template
      ><template v-if="!typeRefusal.notUs"
        >{{ ' ' }}{{ t('f1120.refused.ifWrong') }}</template
      >
    </Alert>
    <Alert v-else-if="otherRefusal" tone="info" data-test="form-1065-refused">{{
      otherRefusal
    }}</Alert>
    <Alert v-else-if="partnersWords" tone="info" data-test="form-1065-refused">
      <span lang="en" data-test="form-1065-refused-words">{{
        partnersWords
      }}</span>
      <RouterLink
        v-if="isOwnerSignIn()"
        :to="{ name: 'partners', query: { focus: 'record' } }"
        class="link block"
        data-test="form-1065-record-partners"
        >{{ t('f1065.refused.recordPartnersPage') }}</RouterLink
      >
    </Alert>

    <p v-if="allocLine" class="text-sm" data-test="form-1065-allocation">
      {{ allocLine
      }}<template v-if="isOwnerSignIn()"
        >{{ ' '
        }}<RouterLink
          :to="{
            name: 'settings',
            query: { focus: 'partners-allocation', year: f?.taxYear },
          }"
          class="link"
          data-test="form-1065-allocation-change"
          >{{ t('f1065.alloc.change') }}</RouterLink
        ></template
      >
    </p>
    <Form1065Sheet v-if="f" :f="f" />
  </main>
</template>
