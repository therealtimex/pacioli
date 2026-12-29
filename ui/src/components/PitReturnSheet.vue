<script setup lang="ts">
/**
 * issue 109 part 2 (ui r143): one PIT return 05/KK-TNCN as the view gives it
 * (see pages/PitReturn.vue): the quarter, the form's indicators [15]–[44]
 * in its order with their printed Vietnamese labels (en/pl words under
 * them), people as counts and amounts in đồng, [29]–[31] marked secondary,
 * what the books don't tell, the people by their codes, and the tie to 3335
 * month by month with each entry named. Task vn11 (Product/UX 14): what to
 * look at comes first, then which months of the pasted payroll were used.
 * On paper (the page's Print) the preview sentence heads it.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import { amt, day, today } from '../lib/format';
import { ledgerChecks, monthsShort, salariesText } from '../lib/pitReturn';
import { missingCheck } from '../lib/pitYearWords';
import type { PitIndicator, PitReturn } from '../lib/pitReturn';
import Card from './ui/Card.vue';
import PitChecks from './PitChecks.vue';
import PitIndicatorTable from './PitIndicatorTable.vue';
import PitLedgerSection from './PitLedgerSection.vue';
import PitNotFilled from './PitNotFilled.vue';
import TaxDueLine from './TaxDueLine.vue';

const props = defineProps<{
  ret: PitReturn;
  /** The quarter's months with payroll, and the others pasted with them. */
  used?: string[];
  left?: string[];
  /** The quarter's ended months with no payroll in the paste. */
  missing?: string[];
}>();

/** The printed label's words in the session's language (vi: none). */
function translated(i: PitIndicator) {
  if (session.lang === 'vi') return '';
  const key = `pitReturn.line.${i.id}`;
  const w = t(key);
  return w === key ? '' : w;
}
/** A not-filled entry in the session's words (the server's, if new). */
function whyWords(n: { ids: string[]; why: string }) {
  const key = `pitReturn.notFilled.${n.ids[0] ?? ''}`;
  const w = t(key);
  return w === key ? n.why : w;
}
const notOver = computed(() => props.ret.toDate >= today());
const checks = computed(() => [
  ...missingCheck(props.missing ?? [], t, 'pitReturn.check.missing'),
  ...ledgerChecks(props.ret.issues, t),
]);
</script>

<template>
  <div class="pit-return-sheet space-y-4" data-test="pit-return-sheet">
    <PitChecks :items="checks" />
    <header class="space-y-1">
      <!-- The same heading as the year's return (Product/UX 15 S4-2). -->
      <h2 class="text-lg font-semibold" data-test="pit-return-form">
        <span lang="vi">{{ ret.form }} · {{ ret.periodLabel }}</span>
      </h2>
      <p class="text-sm text-text-muted">
        {{
          t('pitReturn.period', {
            from: day(ret.fromDate),
            to: day(ret.toDate),
            currency: ret.currency,
          })
        }}
      </p>
      <p v-if="used?.length" class="text-sm" data-test="pit-return-months-used">
        {{ t('pitReturn.monthsUsed', { months: monthsShort(used) }) }}
        <template v-if="left?.length">{{
          t('pitReturn.monthsLeft', {
            months: monthsShort(left),
            period: ret.period,
          })
        }}</template>
        <strong v-if="missing?.length" data-test="pit-return-missing">{{
          t('pitYear.monthsMissing', { months: monthsShort(missing) })
        }}</strong>
      </p>
      <p v-if="ret.salaries?.length" class="text-sm" data-test="pit-salaries">
        {{ salariesText(ret.salaries, t, day) }}
      </p>
      <TaxDueLine
        v-if="ret.deadline"
        :deadline="ret.deadline"
        :today="today()"
      />
      <p v-if="notOver" class="text-sm" data-test="pit-return-not-over">
        {{ t('vatReturn.notOver', { date: ret.toDate }) }}
      </p>
      <p class="tax-print-only text-sm">{{ t('vatReturn.preview') }}</p>
    </header>

    <PitIndicatorTable
      :indicators="ret.indicators"
      :currency="ret.currency"
      :title="ret.form"
      :words="translated"
    />
    <PitNotFilled
      :title="t('vatReturn.notFilledTitle')"
      :items="ret.notFilled"
      :words="whyWords"
      data-test="pit-return-not-filled"
    />

    <section class="space-y-2" data-test="pit-return-people">
      <h2 class="text-lg font-semibold">{{ t('pitReturn.peopleTitle') }}</h2>
      <p class="text-sm text-text-muted">{{ t('pitReturn.peopleWhat') }}</p>
      <Card
        as="div"
        class="pit-stack-card overflow-x-auto"
        tabindex="0"
        role="region"
        :aria-label="
          t('statement.frame', { title: t('pitReturn.peopleTitle') })
        "
      >
        <!-- Cards below 768, as the year's tables (Product/UX 15 S3-4). -->
        <table class="tbl tbl-statement pit-stack" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                {{ t('pitReturn.col.code') }}
              </th>
              <th scope="col" role="columnheader">
                {{ t('pitReturn.col.months') }}
              </th>
              <th scope="col" role="columnheader" class="num">
                {{ t('pitReturn.col.taxable') }}
              </th>
              <th scope="col" role="columnheader" class="num">
                {{ t('pitReturn.col.assessable') }}
              </th>
              <th scope="col" role="columnheader" class="num">
                {{ t('pitReturn.col.tax') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="p in ret.people"
              :key="p.code"
              role="row"
              :data-code="p.code"
            >
              <th scope="row" role="rowheader" class="th-row">
                <span class="wrap-anywhere">{{ p.code }}</span>
                <span
                  v-if="!p.resident"
                  class="block text-xs text-text-muted"
                  data-test="non-resident"
                  >{{ t('pitReturn.nonResident') }}</span
                >
              </th>
              <td role="cell">
                <span class="pit-stack-label">{{
                  t('pitReturn.col.months')
                }}</span
                >{{ ' '
                }}<span class="whitespace-nowrap">{{
                  monthsShort(p.months)
                }}</span>
              </td>
              <td role="cell" class="num">
                <span class="pit-stack-label">{{
                  t('pitReturn.col.taxable')
                }}</span
                >{{ ' ' }}<span>{{ amt(p.taxableIncome, ret.currency) }}</span>
              </td>
              <td role="cell" class="num">
                <span class="pit-stack-label">{{
                  t('pitReturn.col.assessable')
                }}</span
                >{{ ' '
                }}<span>{{ amt(p.assessableIncome, ret.currency) }}</span>
              </td>
              <td role="cell" class="num">
                <span class="pit-stack-label">{{ t('pitReturn.col.tax') }}</span
                >{{ ' ' }}<span>{{ amt(p.taxWithheld, ret.currency) }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
    </section>

    <PitLedgerSection
      :ledger="ret.ledger"
      :declared="ret.ledger.declared42"
      declared-line="42"
      :other="ret.ledger.otherQuarter"
      :other-title="t('pitReturn.ledger.otherQuarter')"
      :currency="ret.currency"
    />
  </div>
</template>

<style>
.pit-return-sheet .tax-print-only {
  display: none;
}
/* Print: the browser's, the return alone, headed by the preview sentence
   (as the VAT return's). */
@media print {
  body.pit-return-printing * {
    visibility: hidden;
  }
  body.pit-return-printing .pit-return-sheet,
  body.pit-return-printing .pit-return-sheet * {
    visibility: visible;
  }
  body.pit-return-printing .pit-return-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  body.pit-return-printing .pit-return-sheet .tax-print-only {
    display: block;
  }
  body.pit-return-printing .pit-return-sheet tr {
    break-inside: avoid;
  }
}
</style>
