<script setup lang="ts">
/**
 * task k113 (issue 113 C7 part 1, plan §3): a Vietnamese cooperative's
 * business with members against business with others for a period, from
 * posted sales and purchase invoices by their mark (C2), one read of `GET
 * /api/view/member-business?from&to` (get_member_business). Read-only; a
 * viewer reads it too. The period is in the address, the financial year by
 * default.
 *
 * Product/UX PRODUCTUX-1: one ratio, the server's (Q5: of the side the
 * charter measures use by, costs for a purchasing cooperative since task
 * d113), and "nothing to measure" when that side has nothing. The
 * table is turned to fit a phone: rows with members, with others, of which
 * not marked, total; columns revenue and costs. The unmarked invoices, each
 * linked, the first 20 then "Show all", with who acts and what's possible.
 *
 * Task ga6 (G3 area 7, issue 163): the Report template, a statement at
 * 48 rem (Product/UX ga6 Q6). PageHeader; the period in StatementBar; the
 * preview an attention first under it; the read in StateBlock; the ratio
 * in the figure size, "below the minimum" an attention in its card; the
 * revenue/costs table a statement (three columns, a table at every width).
 */
import { computed, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { amt, day, num } from '../lib/format';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { errorWords } from '../lib/pageState';
import { UNMARKED_SHOWN, ratioNumber } from '../lib/cooperative';
import type { MemberBusinessSide, MemberBusinessView } from '../lib/views';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';

const period = usePeriod();
/** Product/UX S3: the first 20 unmarked invoices, then all. */
const allUnmarked = ref(false);
const view = useLoad<MemberBusinessView>(
  async () =>
    (
      await api.view<{ memberBusiness: MemberBusinessView }>(
        token(),
        'member-business',
        { from: period.value.from, to: period.value.to }
      )
    ).memberBusiness
);
watch(
  () => [period.value.from, period.value.to],
  () => {
    allUnmarked.value = false;
    void view.load();
  },
  { immediate: true }
);

const mb = computed(() => view.data.value);
const currency = computed(
  () => mb.value?.currency ?? session.company?.currency ?? null
);
const money = (v: string) => amt(v, currency.value);
const pct = (h: number) => `${num(ratioNumber(h))}%`;
/** task d113: a purchasing cooperative's ratio is of its costs. */
const costsSide = computed(() => mb.value?.ratioSide === 'costs');
type Row = {
  key: keyof MemberBusinessSide;
  label: string;
  indent?: boolean;
  total?: boolean;
};
const ROWS: Row[] = [
  { key: 'internal', label: 'mb.col.internal' },
  { key: 'external', label: 'mb.col.external' },
  { key: 'unmarked', label: 'mb.col.unmarked', indent: true },
  { key: 'total', label: 'mb.col.total', total: true },
];
/** StateBlock's state: a failure, still loading, or the figures. */
const block = computed(() => {
  if (view.error.value) return 'error';
  return mb.value ? 'ready' : 'loading';
});
const unmarked = computed(() => {
  const all = mb.value?.unmarkedInvoices ?? [];
  return allUnmarked.value ? all : all.slice(0, UNMARKED_SHOWN);
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="member-business">
    <PageHeader :title="t('mb.title')" />
    <StatementBar
      id-base="member-business"
      :from="period.from"
      :to="period.to"
      compare="none"
      :compare-options="[]"
      compare-words="pl.compare"
    />
    <Notice level="attention" data-test="member-business-preview">{{
      t('mb.preview', { currency: currency ?? '' })
    }}</Notice>

    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(view.error.value)"
      @retry="view.load"
    >
      <template v-if="mb">
        <div class="space-y-4">
          <Card class="p-4 space-y-2" data-test="member-business-ratio">
            <p
              v-if="mb.internalRatio !== null"
              class="text-figure"
              data-test="member-business-ratio-value"
            >
              {{
                t(costsSide ? 'mb.ratioCosts' : 'mb.ratio', {
                  percent: pct(mb.internalRatio),
                })
              }}
            </p>
            <p v-else data-test="member-business-no-revenue">
              {{ t(costsSide ? 'mb.noCosts' : 'mb.noRevenue') }}
            </p>
            <p class="text-sm text-text-muted" data-test="member-business-min">
              {{
                mb.minInternalRatio === null
                  ? t('mb.noMin')
                  : t('mb.min', { percent: pct(mb.minInternalRatio) })
              }}
            </p>
            <Notice
              v-if="mb.below"
              level="attention"
              data-test="member-business-below"
              >{{
                t('mb.below', { min: pct(mb.minInternalRatio ?? 0) })
              }}</Notice
            >
          </Card>

          <!-- Product/UX S3: turned, two money columns fit 390 px. -->
          <div class="overflow-x-auto">
            <table class="tbl tbl-statement" data-test="member-business-table">
              <thead>
                <tr>
                  <th scope="col">{{ t('mb.col.side') }}</th>
                  <!-- Task ga6: a heading wraps (its figures don't), so
                       three columns fit 320 px. -->
                  <th scope="col" class="num">
                    <span class="whitespace-normal">{{ t('mb.revenue') }}</span>
                  </th>
                  <th scope="col" class="num">
                    <span class="whitespace-normal">{{ t('mb.costs') }}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="r in ROWS"
                  :key="r.key"
                  :class="r.total ? 'font-semibold' : ''"
                  :data-row="r.key"
                >
                  <th
                    scope="row"
                    class="th-row"
                    :style="r.indent ? { paddingLeft: '1rem' } : undefined"
                  >
                    <span
                      :class="
                        r.total
                          ? 'font-semibold'
                          : r.indent
                          ? 'text-text-muted'
                          : ''
                      "
                      >{{ t(r.label) }}</span
                    >
                  </th>
                  <td class="num">{{ money(mb.revenue[r.key]) }}</td>
                  <td class="num">{{ money(mb.costs[r.key]) }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Issue 265: why invoices marked with members are with others. -->
          <p
            v-if="mb.notMembers?.length"
            class="text-sm break-words"
            data-test="member-business-not-members"
          >
            {{ t('mb.notMembers', { parties: mb.notMembers.join(', ') }) }}
          </p>

          <section
            v-if="mb.unmarkedInvoices.length"
            class="space-y-2"
            data-test="member-business-unmarked"
          >
            <h2 class="font-semibold">{{ t('mb.unmarkedTitle') }}</h2>
            <p class="text-sm text-text-muted">{{ t('mb.unmarkedWhy') }}</p>
            <p class="text-sm" data-test="member-business-unmarked-act">
              {{ t('mb.unmarkedAct') }}
            </p>
            <!-- Product/UX k113 v2 S3-3: enough to judge each without opening. -->
            <ul id="member-business-unmarked-list" class="space-y-1 text-sm">
              <li
                v-for="u in unmarked"
                :key="`${u.schemaName}/${u.name}`"
                class="break-words"
                data-test="member-business-unmarked-line"
              >
                <router-link
                  class="link"
                  :to="{
                    name: 'document',
                    params: { schemaName: u.schemaName, name: u.name },
                  }"
                  data-test="member-business-unmarked-link"
                  >{{ u.name }}</router-link
                >
                · {{ u.party }} · <span class="tnum">{{ day(u.date) }}</span> ·
                <span class="tnum">{{ money(u.netTotal) }}</span>
              </li>
            </ul>
            <button
              v-if="!allUnmarked && mb.unmarkedInvoices.length > UNMARKED_SHOWN"
              type="button"
              class="link text-sm"
              aria-controls="member-business-unmarked-list"
              :aria-expanded="false"
              data-test="member-business-unmarked-all"
              @click="allUnmarked = true"
            >
              {{
                t('mb.unmarkedShowAll', {
                  count: num(mb.unmarkedInvoices.length),
                })
              }}
            </button>
          </section>
        </div>
      </template>
    </StateBlock>
  </main>
</template>
