<script setup lang="ts">
/**
 * #53 (core-dev's plan-53 §8): a confirm approval's card. What the approver
 * signs is the order as stored in the snapshot (never the live draft): the
 * party, the dates, the currency at the order's own rate, each line as
 * entered (quantity, unit, rate, tax, amount; its cost centre and project
 * when set), net, the tax rows and the total; then the total in the company
 * currency against the sign-off threshold. Confirming an order posts
 * nothing: there is no posting preview, and the card says so.
 */
import { computed } from 'vue';
import { contentOf, taxRowsByRate, type Approval } from '../lib/view';
import { signOffCompare } from '../lib/orders';
import { documentTypeName } from '../lib/docTypes';
import { t } from '../lib/session';
import { shownRate } from '../lib/bankRate';
import { amt, day, num } from '../lib/format';
import Alert from './ui/Alert.vue';
import Card from './ui/Card.vue';
import LineDimensions from './LineDimensions.vue';

const props = defineProps<{
  approval: Approval;
  /** The sign-off threshold now (null: none set; undefined: not known). */
  threshold?: string | null;
  companyCurrency: string | null;
}>();

type Row = Record<string, unknown>;
const c = computed(() => contentOf(props.approval.snapshot) as Row);
const str = (v: unknown) =>
  typeof v === 'string' || typeof v === 'number' ? String(v) : '';
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const items = computed(() => rows(c.value.items));
// Task pr1 (issue 175): one row per account and rate (rates not signed).
const taxes = computed(() =>
  taxRowsByRate(rows(c.value.taxes), props.approval.taxRates)
);
/** The order's own currency; empty in the snapshot: the company's. */
const orderCurrency = computed(() => str(c.value.currency) || null);
const currency = computed(
  () => orderCurrency.value || props.companyCurrency || null
);
/** A foreign order: its own rate is part of what is signed. */
const foreign = computed(
  () =>
    Boolean(orderCurrency.value) &&
    (props.companyCurrency
      ? orderCurrency.value !== props.companyCurrency
      : Boolean(c.value.exchangeRate))
);
/** Each line as entered: the unit it was ordered in, else the stock unit. */
const qty = (r: Row) => str(r.transferQuantity) || str(r.quantity);
const unit = (r: Row) => str(r.transferUnit) || str(r.unit);
/** The company currency: the session's; else, for an order in it, its own. */
const homeCurrency = computed(
  () => props.companyCurrency || (foreign.value ? null : currency.value)
);
const companyTotal = computed(
  () => str(c.value.companyTotal) || props.approval.order?.companyTotal || null
);
const compare = computed(() =>
  props.threshold === undefined
    ? null
    : signOffCompare(companyTotal.value, props.threshold)
);
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-3" data-test="confirm-card">
    <h2 class="font-semibold text-lg" data-test="confirm-title">
      {{ t('confirm.title', { name: approval.name }) }}
    </h2>
    <p data-test="confirm-head">
      {{ documentTypeName(t, approval.schemaName) }} ·
      <span class="font-medium">{{ str(c.party) || '—' }}</span> ·
      <span class="tnum">{{ day(str(c.date)) }}</span>
    </p>
    <p
      v-if="c.expectedDate || foreign"
      class="text-text-muted"
      data-test="confirm-expected"
    >
      <span v-if="c.expectedDate">{{
        t('confirm.expected', { date: day(str(c.expectedDate)) })
      }}</span>
      <span v-if="c.expectedDate && foreign"> · </span>
      <span v-if="foreign" data-test="confirm-rate">{{
        t('confirm.rate', {
          currency: currency ?? '',
          rate: c.exchangeRate
            ? shownRate(c.exchangeRate, currency, companyCurrency)
            : '—',
        })
      }}</span>
    </p>

    <!-- G3 S10d: the totals share the table's box, so from 640 px their
         figures end where the Amount column's do. -->
    <div class="box-hug space-y-3" data-test="confirm-figures">
      <div class="overflow-x-auto">
        <table
          class="tbl tbl-cards tbl-cards-wide"
          role="table"
          data-test="confirm-lines"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('doc.col.item') }}</th>
              <th role="columnheader" class="num">
                {{ t('doc.col.quantity') }}
              </th>
              <th role="columnheader">{{ t('confirm.col.unit') }}</th>
              <th role="columnheader" class="num">{{ t('doc.col.rate') }}</th>
              <th role="columnheader">{{ t('doc.col.tax') }}</th>
              <th role="columnheader" class="num">{{ t('doc.col.amount') }}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="(r, i) in items"
              :key="i"
              role="row"
              data-test="confirm-line"
            >
              <td role="cell" class="wrap-anywhere">
                <span class="font-medium">{{ str(r.item) }}</span>
                <span
                  v-if="r.description"
                  class="block text-sm text-text-muted item-description"
                  >{{ str(r.description) }}</span
                >
                <LineDimensions :row="r" />
              </td>
              <td role="cell" class="num" :data-label="t('doc.col.quantity')">
                {{ num(qty(r)) }}
              </td>
              <td role="cell" :data-label="t('confirm.col.unit')">
                {{ unit(r) || '—' }}
              </td>
              <td role="cell" class="num" :data-label="t('doc.col.rate')">
                {{ amt(r.rate, currency) }}
              </td>
              <td
                role="cell"
                :class="{ 'cell-none': !r.tax }"
                :data-label="t('doc.col.tax')"
              >
                {{ str(r.tax) }}
              </td>
              <td role="cell" class="num" :data-label="t('doc.col.amount')">
                {{ amt(r.amount, currency) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <dl
        class="ml-auto max-w-sm space-y-1 px-2 text-sm"
        data-test="confirm-totals"
      >
        <div class="flex justify-between gap-4">
          <dt class="text-text-muted">{{ t('field.netTotal') }}</dt>
          <dd class="tnum">{{ amt(c.netTotal, currency) }}</dd>
        </div>
        <div
          v-for="(x, i) in taxes"
          :key="i"
          class="flex justify-between gap-4"
          data-test="confirm-tax"
        >
          <!-- Sweep 12-19 (pr1 FU 3): a row without a rate says "Tax" too. -->
          <dt class="text-text-muted">
            {{
              x.rate === null
                ? t('confirm.taxRowNoRate', { account: str(x.account) })
                : t('confirm.taxRow', {
                    account: str(x.account),
                    rate: num(x.rate),
                  })
            }}
          </dt>
          <dd class="tnum">{{ amt(x.amount, currency) }}</dd>
        </div>
        <div class="flex justify-between gap-4 font-semibold">
          <dt>{{ t('confirm.total', { currency: currency ?? '' }) }}</dt>
          <dd class="tnum" data-test="confirm-total">
            {{ amt(c.grandTotal, currency) }}
          </dd>
        </div>
      </dl>
    </div>

    <p v-if="compare" class="font-medium" data-test="confirm-company">
      {{
        t(`confirm.company.${compare}`, {
          currency: homeCurrency ?? '',
          total: companyTotal ? amt(companyTotal, homeCurrency) : '—',
          threshold: threshold ? amt(threshold, homeCurrency) : '',
        })
      }}
    </p>

    <Alert tone="info" data-test="confirm-posts-nothing">{{
      t('confirm.postsNothing')
    }}</Alert>
  </Card>
</template>
