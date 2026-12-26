<script setup lang="ts">
/**
 * Task n99 (issue 172 follow-ups; Product/UX us2 ask 1 S2-1 and S3-1, n99 ask
 * 1): Reports → Forms 1099, for a US company. What the business paid each
 * supplier marked as needing a 1099 in a calendar year (by payment date),
 * against its box's IRS threshold, from `GET /api/view/1099-totals`
 * (agent-tools get_1099_totals). Read-only for the owner and a named
 * approver; a viewer doesn't get the page (lead's Q2).
 *
 * On the Report template: PageHeader (back to Reports; Print and Download
 * CSV once there's a result), the year (Schedule C's helpers, so line I's
 * link lands on the same year) outside the read's block, the preview an
 * attention, then the result in StateBlock: "Need a 1099" and "Below the
 * threshold" (cards while the content is under 52 rem, n99 S2-1), the
 * thresholds used, and the suppliers paid but not marked. A year without
 * the IRS table, or a company outside the US, is a note in its place.
 *
 * The owner marks a supplier (Payee1099Form): Change in each payee's row
 * (its own column, named for the supplier), Mark beside each unmarked
 * supplier, "Mark a supplier" after the lists. One form open at a time,
 * under what opened it. A save rereads, keeping the page (S3-2), and the
 * notice has one place at the top of the result, with focus (S3-1).
 * Task usu1: the two tables share their column widths (f1099-table), so
 * the amounts line up down the page; each unmarked supplier has what it
 * was paid beside it.
 * Print is the browser's, of the result alone: no buttons, no forms, no
 * Change column; the TIN never more than its last four.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t } from '../lib/session';
import { today } from '../lib/format';
import { currencyDecimals, formatAmount } from '../lib/money';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { scheduleCYearOf, scheduleCYears } from '../lib/scheduleC';
import {
  formBoxVars,
  form1099FileName,
  negativeOf,
  NOT_MARKED,
  payeeNowOf,
  thresholdRows,
  totalsEmpty,
  totalsRefusalKey,
  type Form1099Payee,
  type Form1099Totals,
  type PayeeNow,
} from '../lib/form1099';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import CsvButton from '../components/CsvButton.vue';
import Payee1099Form from '../components/Payee1099Form.vue';
import WholeText from '../components/WholeText.vue';

const route = useRoute();
const router = useRouter();

const year = computed(() => scheduleCYearOf(route.query.year, today()));
/** Product/UX n99 ask 2 S4-4: a year typed in the address shows in the select. */
const years = computed(() => {
  const ys = scheduleCYears(today(), year.value);
  return ys.includes(year.value)
    ? ys
    : [...ys, year.value].sort((a, b) => Number(b) - Number(a));
});
function setYear(y: string) {
  if (y === year.value) return;
  void router.replace({ query: { ...route.query, year: y } });
}

type Answer = { r: Form1099Totals } | { refused: string };
const view = useLoad<Answer>(async () => {
  try {
    const out = await api.view<{ form1099: Form1099Totals }>(
      token(),
      '1099-totals',
      { year: year.value }
    );
    return { r: out.form1099 };
  } catch (err) {
    const refused = totalsRefusalKey(err);
    if (refused) return { refused };
    throw err;
  }
});
const r = computed(() =>
  view.data.value && 'r' in view.data.value ? view.data.value.r : null
);
const refused = computed(() =>
  view.data.value && 'refused' in view.data.value
    ? view.data.value.refused
    : null
);
const block = computed(() =>
  reportState(
    { data: view.data.value, error: view.error.value },
    !!r.value && totalsEmpty(r.value)
  )
);

const owner = computed(() => isOwnerSignIn());
const decimals = computed(() => currencyDecimals(r.value?.currency));
const amount = (v: string) => formatAmount(v, decimals.value, session.lang);
const formBox = (p: { form: string; box: string; boxLabel?: string }) =>
  t('form1099.formBox', formBoxVars(p.form, p.box, p.boxLabel));
const company = computed(
  () => session.companyView?.companyName ?? session.company?.name ?? ''
);
const notUsd = computed(() =>
  r.value?.warnings.some((w) => w.code === 'CURRENCY_NOT_USD')
);

async function csv() {
  const out = await api.view<{ form1099: { csv?: string } }>(
    token(),
    '1099-totals',
    { year: year.value, format: 'csv' }
  );
  return out.form1099.csv;
}

/** The browser's print, of the result alone. */
const PRINTING = 'form-1099-printing';
const donePrinting = () => document.body.classList.remove(PRINTING);
function print() {
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);

/* ---- the owner's form: one open at a time ---- */
const P = 'f1099';
/** Which form is open: `row:<party>`, `mark:<party>` or `other`. */
const open = ref<string | null>(null);
const openNow = ref<PayeeNow>(NOT_MARKED(''));
/** The button that opened it, for focus on Cancel and Esc. */
let opener = '';
const notice = ref('');

const buttonId = (kind: string, party: string) =>
  `${P}-${kind}-${encodeURIComponent(party).replace(/%/g, '_')}`;

function start(kind: 'row' | 'mark' | 'other', now: PayeeNow) {
  notice.value = '';
  openNow.value = now;
  opener = kind === 'other' ? `${P}-other` : buttonId(kind, now.party);
  open.value = kind === 'other' ? 'other' : `${kind}:${now.party}`;
}
async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
async function cancel() {
  open.value = null;
  await focus(opener);
}
async function saved(out: {
  party: string;
  changed: boolean;
  marked: boolean;
  form: string | null;
  box: string | null;
}) {
  open.value = null;
  notice.value = !out.changed
    ? t('form1099.f.nothing')
    : out.marked && out.form && out.box
    ? t('form1099.saved.marked', {
        party: out.party,
        formBox: t('form1099.formBox', formBoxVars(out.form, out.box)),
      })
    : t('form1099.saved.unmarked', { party: out.party });
  // S3-2: read again, keeping the page (and the notice) on screen.
  if (out.changed) await view.load({ keep: true });
  await focus(`${P}-notice`);
}

/** Another year is a new reading: the notice and any open form go. */
watch(year, () => {
  notice.value = '';
  open.value = null;
  void view.load();
});
onMounted(view.load);

const COLS = 6;
const tables = computed(() =>
  r.value
    ? [
        {
          id: 'need',
          title: t('form1099.need', { year: year.value }),
          rows: r.value.reportable,
        },
        {
          id: 'below',
          title: t('form1099.below'),
          rows: r.value.belowThreshold,
        },
      ]
    : []
);
const isOpen = (kind: string, p: Form1099Payee | string) =>
  open.value === `${kind}:${typeof p === 'string' ? p : p.party}`;
</script>

<template>
  <main class="form-1099 p-3 sm:p-6 space-y-4" data-test="form-1099">
    <PageHeader
      :title="t('form1099.title')"
      :intro="t('form1099.intro')"
      :back="reportsBack()"
    >
      <template v-if="r && !totalsEmpty(r)" #actions>
        <CsvButton :fetch-csv="csv" :file-name="form1099FileName(year)" />
        <Button
          variant="outline"
          size="sm"
          data-test="f1099-print"
          @click="print"
          >{{ t('form1099.print') }}</Button
        >
      </template>
    </PageHeader>
    <BooksChangedNotice v-if="r" :up-to="`${r.year}-12-31`" />

    <div
      class="flex flex-wrap items-start gap-x-4 gap-y-3"
      data-test="f1099-period"
    >
      <div class="space-y-1">
        <Label for="f1099-year">{{ t('form1099.year') }}</Label>
        <Select
          id="f1099-year"
          :model-value="year"
          data-test="f1099-year"
          @update:model-value="setYear"
        >
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </Select>
      </div>
    </div>
    <Notice level="attention" data-test="f1099-preview">{{
      t('form1099.preview')
    }}</Notice>

    <StateBlock
      :state="block"
      :rows="6"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <template #empty
        ><span data-test="f1099-empty">{{
          t('form1099.empty', { year })
        }}</span></template
      >
      <Notice v-if="refused" level="note" data-test="f1099-refused">{{
        t(refused, { year })
      }}</Notice>

      <div v-if="r" class="f1099-sheet space-y-6" data-test="f1099-sheet">
        <p class="f1099-print-only text-sm">
          {{ t('form1099.printLine', { year, company }) }}
        </p>
        <Alert
          v-if="notice"
          :id="`${P}-notice`"
          tone="ok"
          tabindex="-1"
          class="f1099-no-print"
          data-test="f1099-notice"
          >{{ notice }}</Alert
        >
        <Notice v-if="notUsd" level="attention" data-test="f1099-not-usd">{{
          t('form1099.notUsd', { currency: r.currency })
        }}</Notice>

        <section
          v-for="tb in tables"
          v-show="tb.id === 'need' || tb.rows.length"
          :key="tb.id"
          class="space-y-2"
          :aria-labelledby="`${P}-${tb.id}-title`"
          :data-test="`f1099-${tb.id}`"
        >
          <h2 :id="`${P}-${tb.id}-title`" class="text-lg font-semibold">
            {{ tb.title }}
          </h2>
          <p
            v-if="!tb.rows.length"
            class="text-sm text-text-muted"
            :data-test="`f1099-${tb.id}-none`"
          >
            {{ t('form1099.needNone', { year }) }}
          </p>
          <table
            v-else
            class="f1099-table tbl tbl-cards tbl-cards-content"
            :data-test="`f1099-${tb.id}-table`"
          >
            <thead>
              <tr>
                <th scope="col" class="f1099-w-name">
                  {{ t('form1099.col.party') }}
                </th>
                <th scope="col" class="f1099-w-name">
                  {{ t('form1099.col.formBox') }}
                </th>
                <th scope="col" class="f1099-w-tin">
                  {{ t('form1099.col.tin') }}
                </th>
                <th scope="col" class="f1099-w-count text-right">
                  {{ t('form1099.col.payments') }}
                </th>
                <th scope="col" class="f1099-w-refunds text-right">
                  {{ t('form1099.col.refunds') }}
                </th>
                <th scope="col" class="f1099-w-total text-right">
                  {{ t('form1099.col.total', { year }) }}
                </th>
                <th
                  v-if="owner"
                  scope="col"
                  class="f1099-w-action f1099-no-print"
                >
                  <span class="sr-only">{{ t('form1099.col.actions') }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <template v-for="p in tb.rows" :key="p.party">
                <tr :data-test="`f1099-row-${p.party}`">
                  <td class="f1099-name font-medium">
                    <WholeText :text="p.party" />
                  </td>
                  <td :data-label="t('form1099.col.formBox')">
                    {{ formBox(p) }}
                  </td>
                  <td
                    :data-label="t('form1099.col.tin')"
                    :data-test="`f1099-tin-${p.party}`"
                  >
                    <WholeText
                      v-if="p.tinLast4"
                      :text="t('form1099.tinEnding', { last4: p.tinLast4 })"
                    />
                    <span
                      v-else
                      class="text-status-warn-fg font-medium"
                      data-test="f1099-tin-missing"
                      >{{ t('form1099.tinMissing') }}</span
                    >
                  </td>
                  <td
                    class="text-right tnum"
                    :data-label="t('form1099.col.payments')"
                  >
                    {{ p.payments }}
                  </td>
                  <td
                    class="text-right tnum"
                    :data-label="t('form1099.col.refunds')"
                  >
                    <WholeText :text="amount(p.refunds)" />
                  </td>
                  <td
                    class="text-right tnum font-semibold"
                    :data-label="t('form1099.col.total', { year })"
                  >
                    <WholeText :text="amount(p.total)" />
                    <span
                      v-if="negativeOf(r, p.party)"
                      class="block text-sm font-normal text-status-warn-fg"
                      data-test="f1099-negative"
                      >{{ t('form1099.negative', { year }) }}</span
                    >
                  </td>
                  <td v-if="owner" class="f1099-no-print">
                    <Button
                      :id="buttonId('row', p.party)"
                      variant="outline"
                      size="sm"
                      :aria-label="t('form1099.changeFor', { party: p.party })"
                      :disabled="!!open"
                      :data-test="`f1099-change-${p.party}`"
                      @click="start('row', payeeNowOf(p))"
                      >{{ t('form1099.change') }}</Button
                    >
                  </td>
                </tr>
                <tr v-if="isOpen('row', p)" class="f1099-no-print">
                  <td :colspan="COLS + 1">
                    <Payee1099Form
                      :now="openNow"
                      :id-base="`${P}-form`"
                      @saved="saved"
                      @cancel="cancel"
                    />
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </section>

        <section
          v-if="thresholdRows(r).length"
          class="space-y-1 text-sm"
          aria-labelledby="f1099-thresholds-title"
          data-test="f1099-thresholds"
        >
          <h2 id="f1099-thresholds-title" class="text-lg font-semibold">
            {{ t('form1099.thresholds') }}
          </h2>
          <ul class="space-y-0.5">
            <li v-for="th in thresholdRows(r)" :key="th.key">
              {{
                t('form1099.thresholdLine', {
                  formBox: t('form1099.formBox', formBoxVars(th.form, th.box)),
                  amount: amount(th.amount),
                })
              }}
            </li>
          </ul>
          <p class="text-text-muted">{{ t('form1099.source') }}</p>
        </section>

        <section
          v-if="r.nonPayeesPaid.length"
          class="space-y-2"
          aria-labelledby="f1099-unmarked-title"
          data-test="f1099-unmarked"
        >
          <h2 id="f1099-unmarked-title" class="text-lg font-semibold">
            {{ t('form1099.unmarked', { year }) }}
          </h2>
          <p class="text-sm text-text-muted">
            {{ t('form1099.unmarkedHelp', { year }) }}
          </p>
          <ul class="space-y-2">
            <li
              v-for="{ party: name, total } in r.nonPayeeTotals"
              :key="name"
              :data-test="`f1099-unmarked-${name}`"
            >
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                <WholeText
                  class="f1099-name w-full min-w-0 sm:w-auto"
                  :text="name"
                />
                <span
                  class="tnum whitespace-nowrap text-sm"
                  :data-test="`f1099-unmarked-paid-${name}`"
                  >{{ t('form1099.paid', { amount: amount(total) }) }}</span
                >
                <Button
                  v-if="owner"
                  :id="buttonId('mark', name)"
                  variant="outline"
                  size="sm"
                  class="f1099-no-print"
                  :aria-label="t('form1099.markFor', { party: name })"
                  :disabled="!!open"
                  :data-test="`f1099-mark-${name}`"
                  @click="start('mark', NOT_MARKED(name))"
                  >{{ t('form1099.mark') }}</Button
                >
              </div>
              <p
                v-if="total.startsWith('-')"
                class="text-sm text-status-warn-fg"
                :data-test="`f1099-unmarked-negative-${name}`"
              >
                {{ t('form1099.negative', { year }) }}
              </p>
              <div v-if="isOpen('mark', name)" class="f1099-no-print mt-2">
                <Payee1099Form
                  :now="openNow"
                  :id-base="`${P}-form`"
                  @saved="saved"
                  @cancel="cancel"
                />
              </div>
            </li>
          </ul>
        </section>
      </div>
    </StateBlock>

    <div
      v-if="!refused && (r || block === 'empty')"
      class="f1099-no-print space-y-3"
    >
      <template v-if="owner">
        <Button
          v-if="open !== 'other'"
          id="f1099-other"
          variant="outline"
          size="sm"
          class="w-full sm:w-auto"
          :disabled="!!open"
          data-test="f1099-other"
          @click="start('other', NOT_MARKED(''))"
          >{{ t('form1099.markOther') }}</Button
        >
        <Payee1099Form
          v-else
          :now="openNow"
          :id-base="`${P}-form`"
          :names="r?.nonPayeesPaid ?? []"
          @saved="saved"
          @cancel="cancel"
        />
      </template>
      <p v-else class="text-sm" data-test="f1099-owner-only">
        {{ t('form1099.ownerOnly') }}
      </p>
    </div>
  </main>
</template>

<style>
/* A supplier's name with no space in it breaks rather than pushing the
   page sideways. */
.f1099-name {
  overflow-wrap: anywhere;
}
/* Task usu1 (Product/UX n99 ask 2 S4-1): both tables take the same column
   widths, whatever is in them. Every column has its share: one without a
   width would still be sized by its content. For a named approver (and in
   print) the last column is gone and the others grow alike. As cards
   (display: block) none of this applies. */
.f1099-table {
  table-layout: fixed;
  width: 100%;
}
.f1099-table .f1099-w-name {
  width: 17%;
}
.f1099-table .f1099-w-tin {
  width: 14%;
}
.f1099-table .f1099-w-count {
  width: 11.5%;
}
.f1099-table .f1099-w-refunds {
  width: 12.5%;
}
.f1099-table .f1099-w-total {
  width: 14.5%;
}
.f1099-table .f1099-w-action {
  width: 13.5%;
}
.f1099-print-only {
  display: none;
}
/* Print: the browser's, the result alone, headed by its line. */
@media print {
  body.form-1099-printing * {
    visibility: hidden;
  }
  body.form-1099-printing .f1099-sheet,
  body.form-1099-printing .f1099-sheet * {
    visibility: visible;
  }
  body.form-1099-printing .f1099-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  /* Product/UX n99 ask 2 S3-1: a Letter page is under the 52 rem the
     content container turns tables into cards at, so the container is off
     in print: the payees print as tables. */
  body.form-1099-printing .shell-content {
    container-type: normal;
  }
  body.form-1099-printing .f1099-print-only {
    display: block;
  }
  body.form-1099-printing .f1099-no-print {
    display: none !important;
  }
  body.form-1099-printing .f1099-sheet tr {
    break-inside: avoid;
  }
}
</style>
