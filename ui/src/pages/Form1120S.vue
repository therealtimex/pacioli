<script setup lang="ts">
/**
 * issue 101 (ui r161, words-r161 with Product/UX's answers): Form 1120-S
 * for a US S corporation, a read-only preview from
 * `GET /api/view/form-1120s-summary` (agent-tools get_form_1120s_summary).
 * Form 1120's page (pages/Form1120.vue): the tax year in the address, the
 * tax depreciation (here for line 14: issue 143, the owner's saved figure
 * on the card, or a link's for this view), the preview sentence
 * on top, the browser's Print and the server's CSV. The refusal says the
 * type on the day refused in the owner's words, its own return, and
 * (S3-1, with its Correction) whether S status ended inside the year,
 * starts inside it, or starts after it.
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
import type { LocationQueryRaw } from 'vue-router';
import { day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { isOwnerSignIn, session, t } from '../lib/session';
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
import Form1120SSheet from '../components/Form1120SSheet.vue';
import TaxDepreciationCard from '../components/TaxDepreciationCard.vue';

const route = useRoute();
const router = useRouter();

const year = computed(() => form1120YearOf(route.query.taxYear, today()));
const years = computed(() => form1120Years(today(), year.value));
const dep = computed(() => taxDepreciationOf(route.query.taxDepreciation));
const query = computed(() => form1120Query(year.value, dep.value));

const owner = computed(() => isOwnerSignIn());

/** issue 143 (PRODUCTUX-1 S3-1): another year drops a link's figure. */
function setYear(y: string) {
  if (y === year.value) return;
  const next: LocationQueryRaw = { ...route.query, taxYear: y };
  delete next.taxDepreciation;
  void router.replace({ query: next });
}
/** The card: a one-off figure for this view (null: none), in the address. */
function showDep(d: string | null) {
  const next: Record<string, string> = { taxYear: year.value };
  if (d) next.taxDepreciation = d;
  if (d === dep.value) void view.load({ keep: true });
  else void router.replace({ query: next });
}
/** The card saved, or "use the saved figure": drop the link's figure. */
function dropDep() {
  if (dep.value === null) void view.load({ keep: true });
  else void router.replace({ query: { taxYear: year.value } });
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

/**
 * The summary's block. The same year is read again with keep (the card's
 * figure), so a failed re-read is the error, not the old summary without a
 * word.
 */
const block = computed(() =>
  reportState({
    data: view.error.value ? null : view.data.value,
    error: view.error.value,
  })
);
/** The refusal in words, for the status line (links as their text). */
const refusedWords = computed(() => {
  const r = typeRefusal.value;
  if (!r) return otherRefusal.value;
  return [
    r.head,
    r.own ? `${t('f1120.refused.itsReturn')} ${r.own.form}.` : '',
    r.next ?? '',
    r.notUs ? '' : t('f1120.refused.ifWrong'),
  ]
    .filter(Boolean)
    .join(' ');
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
// The same year read again (the card's figure): keep the sheet and the
// card's notice while it reads.
watch(
  () => JSON.stringify(query.value),
  (now, was) =>
    void view.load({
      keep: JSON.parse(now).taxYear === JSON.parse(was).taxYear,
    })
);
</script>

<template>
  <main class="form-1120-s p-3 sm:p-6 space-y-4" data-test="form-1120-s">
    <PageHeader :title="t('f1120s.title')" :back="reportsBack()">
      <template v-if="f" #actions>
        <CsvButton :fetch-csv="csv" :file-name="form1120SFileName(f)" />
        <Button
          variant="outline"
          size="sm"
          data-test="form-1120-s-print"
          @click="print"
          >{{ t('scheduleC.print') }}</Button
        >
      </template>
    </PageHeader>
    <BooksChangedNotice v-if="f" :up-to="f.toDate" />

    <div
      class="form-1120-s-controls flex flex-wrap items-start gap-x-4 gap-y-3"
      data-test="form-1120-s-period"
    >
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
    </div>
    <Notice level="attention" data-test="form-1120-s-preview">{{
      t('scheduleC.preview')
    }}</Notice>

    <p role="status" class="sr-only" data-test="form-1120-s-said">
      {{ refusedWords }}
    </p>
    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <Notice v-if="typeRefusal" level="note" data-test="form-1120-s-refused">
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
      </Notice>
      <Notice
        v-else-if="otherRefusal"
        level="note"
        data-test="form-1120-s-refused"
        >{{ otherRefusal }}</Notice
      >

      <!-- issue 143 (S3-4): only with a summary: never a Set the server refuses. -->
      <TaxDepreciationCard
        v-if="f"
        :year="year"
        line="14"
        :figure="f.taxDepreciation"
        :from="f.taxDepreciationFrom"
        :currency="f.currency"
        :owner="owner"
        s-corp
        @saved="dropDep"
        @use-saved="dropDep"
        @show="showDep"
      />
      <Form1120SSheet v-if="f" :f="f" />
    </StateBlock>
  </main>
</template>
