<script setup lang="ts">
/**
 * Issue 233 round 2 (SKETCH-233b-approval.md; Product/UX
 * PRODUCTUX-233b-approval.md): a budget's approval card. What the person
 * approves is the budget as signed (the snapshot), against the budget it
 * revises as it stands now:
 * - the header lines: the fiscal year, what it revises (official since …
 *   approved by …, or set before budget approvals);
 * - the consequence as plain text (S2 answer 2), and a link to the
 *   revision against actuals (S3-2);
 * - per account (cost centre, project), the year's amount before and
 *   after and the difference; each row opens to its changed months,
 *   closed by default (S3-1); then how many are unchanged;
 * - the totals, income and expenses only, net the profit (S4).
 * A new budget (no base) shows the year per account instead, and, when the
 * year already has a budget in force, that this one would stand beside it.
 */
import { computed } from 'vue';
import type { Approval } from '../lib/view';
import { t, tn } from '../lib/session';
import { amt, dateRange, periodText, zonedDay } from '../lib/format';
import { budgetRevisesLine, budgetYearLabel } from '../lib/budgets';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import LineDimensions from './LineDimensions.vue';

const props = defineProps<{ approval: Approval }>();

const b = computed(() => props.approval.budget!);
const revision = computed(() => Boolean(b.value.revises));
const revisesLine = computed(() =>
  b.value.revises
    ? budgetRevisesLine(b.value.revises, zonedDay)
    : { key: '', params: {} }
);
const year = computed(() => budgetYearLabel(b.value.fromDate, b.value.toDate));
const money = (v: string | null) => (v === null ? '—' : amt(v, null));
/** A signed difference, as the variance shows it (a true minus). */
const diff = (v: string | null) => {
  if (v === null) return '—';
  return `${Number(v) > 0 ? '+' : ''}${amt(v, null)}`;
};
const toFigures = computed(() => ({
  name: 'budgets',
  query: { budget: props.approval.name },
}));
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-3" data-test="budget-confirm">
    <h2
      class="font-semibold text-lg break-words"
      data-test="budget-confirm-title"
    >
      {{ approval.name }}
    </h2>
    <p class="tnum" data-test="budget-confirm-year">
      {{
        t('budgetApproval.year', {
          range: dateRange(b.fromDate, b.toDate),
        })
      }}
    </p>
    <p v-if="b.revises" data-test="budget-confirm-revises">
      {{ t(revisesLine.key, revisesLine.params) }}
    </p>
    <p v-if="b.description" class="text-text-muted break-words">
      {{ b.description }}
    </p>
    <p data-test="budget-consequence">
      {{
        revision
          ? t('budgetApproval.consequenceRevision', {
              year,
              base: b.revises?.name ?? '',
            })
          : t('budgetApproval.consequenceNew', { year })
      }}
    </p>
    <p>
      <router-link
        class="link"
        :to="toFigures"
        data-test="budget-see-actuals"
        >{{
          t(
            revision ? 'budgetApproval.seeRevision' : 'budgetApproval.seeBudget'
          )
        }}</router-link
      >
    </p>
    <!-- S3-4: its base was replaced since; naming and linking what is in
         force now (Approve is withheld: block.budgetBaseGone). -->
    <Notice
      v-if="b.baseSuperseded && approval.status === 'pending'"
      level="attention"
      data-test="budget-base-gone"
    >
      {{
        t('budgetApproval.baseGone', {
          base: b.baseSuperseded.base,
          by: b.baseSuperseded.by ?? '—',
        })
      }}
      <template v-if="b.baseSuperseded.by" #action>
        <router-link
          class="link"
          :to="{ name: 'budgets', query: { budget: b.baseSuperseded.by } }"
          data-test="budget-base-gone-link"
          >{{ b.baseSuperseded.by }}</router-link
        >
      </template>
    </Notice>
    <Notice
      v-if="b.officialBeside.length"
      level="attention"
      data-test="budget-beside"
    >
      {{
        tn('budgetApproval.beside', b.officialBeside.length, {
          year,
          names: b.officialBeside.join(', '),
        })
      }}
    </Notice>

    <h3 class="font-semibold">
      {{
        t(
          revision ? 'budgetApproval.changesTitle' : 'budgetApproval.linesTitle'
        )
      }}
    </h3>
    <div class="overflow-x-auto">
      <table
        class="tbl tbl-cards tbl-cards-wide"
        role="table"
        data-test="budget-changes"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('budgetApproval.colAccount') }}</th>
            <template v-if="revision">
              <th role="columnheader" class="num">
                {{ t('budgetApproval.colOfficial') }}
              </th>
              <th role="columnheader" class="num">
                {{ t('budgetApproval.colRevision') }}
              </th>
              <th role="columnheader" class="num">
                {{ t('budgetApproval.colDifference') }}
              </th>
            </template>
            <th v-else role="columnheader" class="num">
              {{ t('budgetApproval.colYear') }}
            </th>
          </tr>
        </thead>
        <tbody
          v-for="(c, i) in b.changes"
          :key="i"
          role="rowgroup"
          :data-account="c.account"
          data-test="budget-change-row"
        >
          <tr role="row">
            <td role="cell" class="wrap-anywhere">
              <span class="font-medium">{{ c.account }}</span>
              <LineDimensions :row="c" />
              <span
                v-if="c.moved"
                class="block text-sm text-text-muted"
                data-test="budget-change-moved"
                >{{ t('budgetApproval.moved') }}</span
              >
            </td>
            <template v-if="revision">
              <td
                role="cell"
                class="num tnum"
                :data-label="t('budgetApproval.colOfficial')"
              >
                {{ money(c.before) }}
              </td>
              <td
                role="cell"
                class="num tnum"
                :data-label="t('budgetApproval.colRevision')"
              >
                {{ money(c.after) }}
              </td>
              <td
                role="cell"
                class="num tnum"
                :data-label="t('budgetApproval.colDifference')"
                data-test="budget-change-difference"
              >
                {{ diff(c.difference) }}
              </td>
            </template>
            <td
              v-else
              role="cell"
              class="num tnum"
              :data-label="t('budgetApproval.colYear')"
            >
              {{ money(c.after) }}
            </td>
          </tr>
          <!-- S3-1: the row opens to its changed months, closed by default. -->
          <tr v-if="revision && c.months.length" role="row">
            <td role="cell" colspan="4" class="pt-0">
              <details data-test="budget-change-months">
                <summary class="link text-sm">
                  {{ t('budgetApproval.monthsShow') }}
                </summary>
                <ul class="text-sm tnum space-y-0.5 pt-1">
                  <li
                    v-for="m in c.months"
                    :key="m.period"
                    :data-period="m.period"
                    data-test="budget-change-month"
                  >
                    <span class="font-medium">{{ periodText(m.period) }}</span
                    >: {{ money(m.before) }} → {{ money(m.after) }} ({{
                      diff(m.difference)
                    }})
                  </li>
                </ul>
              </details>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p
      v-if="revision && b.unchanged"
      class="text-sm text-text-muted"
      data-test="budget-unchanged"
    >
      {{ tn('budgetApproval.unchanged', b.unchanged) }}
    </p>
    <p class="tnum" data-test="budget-totals">
      {{
        t('budgetApproval.totals', {
          income: revision
            ? `${money(b.totals.income.after)} (${diff(
                b.totals.income.difference
              )})`
            : money(b.totals.income.after),
          expense: revision
            ? `${money(b.totals.expense.after)} (${diff(
                b.totals.expense.difference
              )})`
            : money(b.totals.expense.after),
          net: revision
            ? `${money(b.totals.net.after)} (${diff(b.totals.net.difference)})`
            : money(b.totals.net.after),
        })
      }}
    </p>
  </Card>
</template>
