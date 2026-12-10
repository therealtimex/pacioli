<script setup lang="ts">
/**
 * issue 112 part 1 (task 112): a household business's page as the view
 * gives it (see pages/Household.vue): money in and out, the revenue for
 * the year against the 1-billion threshold with its status, the duty once
 * over it and Pacioli's 80 % rule, the tax status, and the revenue book
 * S1a-HKD (words in an amount cell, such as "rates not confirmed", stay
 * words). The page puts the PDF button in the `book-actions` slot.
 *
 * v2 (Product/UX S2-1, S2-2): the book is the tax status's (`bookFor`):
 * S1a-HKD or S2a-HKD with its business-line groups; with no status, or
 * taxable income (S2b–S2e not built), the revenue lines under a plain
 * heading and a line saying why. A status taking effect inside the period
 * is said. The owner's tax status form goes in the `tax-status-actions`
 * slot; `canSetStatus` says whether this sign-in may set it.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import { amt, day, num } from '../lib/format';
import {
  barWidth,
  isFigure,
  localText,
  THRESHOLD_STATUS,
  wordsIn,
  type HouseholdView,
} from '../lib/household';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';

const props = withDefaults(
  defineProps<{ h: HouseholdView; canSetStatus?: boolean }>(),
  { canSetStatus: false }
);

const currency = computed(() => props.h.book.currency);
const money = (v: string | null | undefined) =>
  v === null || v === undefined || v === '' ? '' : amt(v, currency.value);
const cell = (v: string, amount: boolean) =>
  amount && isFigure(v) ? money(v) : v;
const th = computed(() => props.h.threshold);
const status = computed(() =>
  th.value ? THRESHOLD_STATUS[th.value.status] : null
);
const sections = computed(() => props.h.book.sections);
const entries = computed(
  () =>
    sections.value.flatMap((s) => s.rows).filter((r) => r.kind === 'entry')
      .length
);
const bookFor = computed(() => props.h.bookFor);
/** "VN-S2a-HKD" → "S2a-HKD". */
const bookCode = computed(() =>
  (bookFor.value.book ?? '').replace(/^VN-/, '')
);
const untied = computed(() => props.h.book.checks.filter((c) => !c.ties));
const taxWords = computed(() => {
  const w = props.h.taxStatus.words;
  return w ? wordsIn(w, session.lang) : '';
});
</script>

<template>
  <div class="space-y-4" data-test="household-sheet">
    <div class="grid gap-4 sm:grid-cols-2" data-test="household-cash">
      <Card class="p-4 space-y-1">
        <h2 class="text-sm text-text-muted">{{ t('household.moneyIn') }}</h2>
        <p class="text-2xl font-semibold tabular-nums" data-test="household-in">
          {{ money(h.cash.in) }}
        </p>
      </Card>
      <Card class="p-4 space-y-1">
        <h2 class="text-sm text-text-muted">{{ t('household.moneyOut') }}</h2>
        <p
          class="text-2xl font-semibold tabular-nums"
          data-test="household-out"
        >
          {{ money(h.cash.out) }}
        </p>
      </Card>
      <p class="text-sm text-text-muted sm:col-span-2">
        {{ t('household.cashNote') }}
      </p>
    </div>

    <Card class="p-4 space-y-3" data-test="household-threshold">
      <h2 class="text-lg font-semibold">{{ t('household.threshold') }}</h2>
      <Alert
        v-if="h.thresholdRefusal"
        tone="info"
        data-test="household-threshold-refused"
        >{{ t('household.thresholdNoYear') }}</Alert
      >
      <template v-if="th && status">
        <p class="flex flex-wrap items-center gap-2">
          <span class="tabular-nums" data-test="household-revenue">{{
            t('household.revenueToDate', {
              year: th.year,
              day: day(th.asOf),
              amount: money(th.revenueToDate),
            })
          }}</span>
          <Badge :variant="status.variant" data-test="household-status">{{
            t(status.key)
          }}</Badge>
        </p>
        <div
          class="h-3 w-full rounded bg-surface-subtle overflow-hidden"
          role="progressbar"
          :aria-valuenow="th.percentOfThreshold"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="t('household.threshold')"
        >
          <div
            class="h-full"
            :class="
              status.variant === 'success'
                ? 'bg-status-success-fg'
                : status.variant === 'warning'
                ? 'bg-status-warn-fg'
                : 'bg-status-danger-fg'
            "
            :style="{ width: `${barWidth(th.percentOfThreshold)}%` }"
          />
        </div>
        <p class="text-sm" data-test="household-limit">
          {{
            t('household.limit', {
              amount: money(th.threshold.amount),
              percent: num(th.percentOfThreshold),
              basis: wordsIn(th.threshold.basisWords, session.lang),
            })
          }}
        </p>
        <p v-if="th.crossedOn" class="text-sm" data-test="household-crossed-on">
          {{ t('household.crossedOn', { day: day(th.crossedOn) }) }}
        </p>
        <p v-if="th.status === 'overAllYear'" class="text-sm">
          {{
            t('household.priorYearOver', {
              year: th.priorYear.year,
              amount: money(th.priorYear.revenue),
            })
          }}
        </p>
        <Alert v-if="th.duty.applies" tone="warn" data-test="household-duty">{{
          wordsIn(th.duty.words, session.lang)
        }}</Alert>
        <p class="text-xs text-text-muted" data-test="household-rule">
          {{ wordsIn(th.rule, session.lang) }}
        </p>
      </template>
    </Card>

    <Card class="p-4 space-y-1" data-test="household-tax-status">
      <h2 class="text-lg font-semibold">{{ t('household.taxStatus') }}</h2>
      <p v-if="h.taxStatus.status">
        {{ taxWords }}
        <span class="text-text-muted">{{
          t('household.since', { day: day(h.taxStatus.effectiveFrom!) })
        }}</span>
      </p>
      <p v-else class="text-text-muted" data-test="household-tax-status-unset">
        {{
          t(
            canSetStatus
              ? 'household.taxStatusUnsetOwner'
              : 'household.taxStatusUnsetOther'
          )
        }}
      </p>
      <p class="text-xs text-text-muted">{{ t('household.noTaxYet') }}</p>
      <slot name="tax-status-actions" />
    </Card>

    <Card class="p-4 space-y-3" data-test="household-book">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-lg font-semibold" data-test="household-book-heading">
          {{
            bookFor.book
              ? `${localText(h.book.book.name)} (${bookCode})`
              : t('household.revenueLines')
          }}
        </h2>
        <slot v-if="bookFor.book" name="book-actions" />
      </div>
      <Alert
        v-if="!bookFor.status"
        tone="info"
        data-test="household-book-needs-status"
        >{{
          t(
            canSetStatus
              ? 'household.bookNeedsStatusOwner'
              : 'household.bookNeedsStatusOther'
          )
        }}</Alert
      >
      <Alert
        v-else-if="!bookFor.book"
        tone="info"
        data-test="household-book-later"
        >{{ t('household.bookLater') }}</Alert
      >
      <p
        v-for="c in bookFor.changes"
        :key="c.effectiveFrom"
        class="text-sm"
        data-test="household-status-changed"
      >
        {{
          t('household.statusChanged', {
            day: day(c.effectiveFrom),
            status: t(`household.taxStatusName.${c.status}`),
          })
        }}
      </p>
      <slot name="book-alerts" />
      <Alert
        v-for="c in untied"
        :key="c.id"
        tone="error"
        data-test="household-untied"
        >{{ localText(c.label) }}: {{ c.differences.join('; ') }}</Alert
      >
      <!-- #71: a statement scrolls in its own frame, focusable and named. -->
      <div
        class="overflow-x-auto"
        role="region"
        tabindex="0"
        :aria-label="localText(h.book.book.name)"
        data-test="household-book-frame"
      >
        <table class="w-full text-sm" data-test="household-book-table">
          <thead>
            <tr>
              <th
                v-for="c in h.book.columns"
                :key="c.key"
                scope="col"
                class="text-left p-2"
                :class="{ 'text-right': c.amount }"
              >
                {{ localText(c.label) }} ({{ c.code }})
              </th>
            </tr>
          </thead>
          <tbody v-for="s in sections" :key="s.key">
            <tr v-if="s.heading" data-kind="heading">
              <th
                scope="rowgroup"
                :colspan="h.book.columns.length"
                class="text-left p-2 border-t border-border font-semibold"
              >
                {{ s.heading }}
              </th>
            </tr>
            <tr
              v-for="(r, i) in s.rows"
              :key="i"
              :class="{ 'font-semibold': r.kind !== 'entry' }"
              :data-kind="r.kind"
            >
              <td
                v-for="c in h.book.columns"
                :key="c.key"
                class="p-2 border-t border-border"
                :class="{ 'text-right tabular-nums': c.amount }"
              >
                {{
                  /Date$/.test(c.key) && r.cells[c.key]
                    ? day(r.cells[c.key])
                    : cell(r.cells[c.key] ?? '', c.amount)
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="!entries" class="text-text-muted">
        {{ t('household.bookEmpty') }}
      </p>
      <p v-if="bookFor.book" class="text-xs text-text-muted">
        {{ h.book.book.statusNote }}
      </p>
    </Card>
  </div>
</template>
