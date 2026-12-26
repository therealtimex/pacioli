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
 *
 * Task ga4 (G3 area 3 part 2, issue 150): on the Report template.
 * PageHeader (back to Reports; CSV and Print once there's a summary), the
 * tax year as the page's own row (on change, outside the read's block, so
 * it keeps focus: Product/UX ga4 ask 4), the preview an attention first
 * under it, the summary in StateBlock. A refusal is a note in its place,
 * and said in a status line (Product/UX ga4 ask 1 S3-2).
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
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Button from '../components/ui/Button.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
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

const block = computed(() =>
  reportState({ data: view.data.value, error: view.error.value })
);
/** The refusal in words, for the status line (links as their text). */
const refusedWords = computed(() => {
  const r = typeRefusal.value;
  if (!r) return otherRefusal.value || partnersWords.value || '';
  return [
    r.head,
    r.own ? `${t('f1120.refused.itsReturn')} ${r.own.form}.` : '',
    r.notUs ? '' : t('f1120.refused.ifWrong'),
  ]
    .filter(Boolean)
    .join(' ');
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
  <main class="form-1065 p-3 sm:p-6 space-y-4" data-test="form-1065">
    <PageHeader :title="t('f1065.title')" :back="reportsBack()">
      <template v-if="f" #actions>
        <CsvButton :fetch-csv="csv" :file-name="form1065FileName(f)" />
        <Button
          variant="outline"
          size="sm"
          data-test="form-1065-print"
          @click="print"
          >{{ t('scheduleC.print') }}</Button
        >
      </template>
    </PageHeader>
    <BooksChangedNotice v-if="f" :up-to="f.toDate" />

    <div
      class="form-1065-controls flex flex-wrap items-start gap-x-4 gap-y-3"
      data-test="form-1065-period"
    >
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
    </div>
    <Notice level="attention" data-test="form-1065-preview">{{
      t('scheduleC.preview')
    }}</Notice>

    <p role="status" class="sr-only" data-test="form-1065-said">
      {{ refusedWords }}
    </p>
    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <Notice v-if="typeRefusal" level="note" data-test="form-1065-refused">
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
      </Notice>
      <Notice
        v-else-if="otherRefusal"
        level="note"
        data-test="form-1065-refused"
        >{{ otherRefusal }}</Notice
      >
      <Notice
        v-else-if="partnersWords"
        level="note"
        data-test="form-1065-refused"
      >
        <span lang="en" data-test="form-1065-refused-words">{{
          partnersWords
        }}</span>
        <template v-if="isOwnerSignIn()" #action>
          <RouterLink
            :to="{ name: 'partners', query: { focus: 'record' } }"
            class="link"
            data-test="form-1065-record-partners"
            >{{ t('f1065.refused.recordPartnersPage') }}</RouterLink
          >
        </template>
      </Notice>

      <Notice v-if="allocLine" level="note" data-test="form-1065-allocation"
        >{{ allocLine
        }}<template v-if="isOwnerSignIn()" #action>
          <RouterLink
            :to="{
              name: 'settings',
              query: { focus: 'partners-allocation', year: f?.taxYear },
            }"
            class="link"
            data-test="form-1065-allocation-change"
            >{{ t('f1065.alloc.change') }}</RouterLink
          ></template
        ></Notice
      >
      <Form1065Sheet v-if="f" :f="f" />
    </StateBlock>
  </main>
</template>
