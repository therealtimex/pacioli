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
 */
import { computed, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { amt, day, num } from '../lib/format';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { UNMARKED_SHOWN, ratioNumber } from '../lib/cooperative';
import type { MemberBusinessSide, MemberBusinessView } from '../lib/views';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import PeriodPicker from '../components/PeriodPicker.vue';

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
const unmarked = computed(() => {
  const all = mb.value?.unmarkedInvoices ?? [];
  return allUnmarked.value ? all : all.slice(0, UNMARKED_SHOWN);
});
</script>

<template>
  <main
    class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="member-business"
  >
    <h1 class="text-2xl font-semibold">{{ t('mb.title') }}</h1>
    <Alert tone="warn" data-test="member-business-preview">{{
      t('mb.preview', { currency: currency ?? '' })
    }}</Alert>
    <PeriodPicker :from="period.from" :to="period.to" />

    <Alert v-if="view.error.value" tone="error">{{ view.error.value }}</Alert>
    <Skeleton
      v-if="view.loading.value && !mb"
      :lines="4"
      :label="t('app.loading')"
    />

    <template v-if="mb">
      <Card class="p-4 space-y-2" data-test="member-business-ratio">
        <p
          v-if="mb.internalRatio !== null"
          class="text-xl font-semibold tnum"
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
        <Alert v-if="mb.below" tone="warn" data-test="member-business-below">{{
          t('mb.below', { min: pct(mb.minInternalRatio ?? 0) })
        }}</Alert>
      </Card>

      <!-- Product/UX S3: turned, two money columns fit 390 px. -->
      <div class="overflow-x-auto">
        <table class="w-full text-sm" data-test="member-business-table">
          <thead>
            <tr class="text-left">
              <th scope="col" class="py-1 pr-3">{{ t('mb.col.side') }}</th>
              <th scope="col" class="py-1 pr-3 text-right">
                {{ t('mb.revenue') }}
              </th>
              <th scope="col" class="py-1 text-right">{{ t('mb.costs') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in ROWS"
              :key="r.key"
              class="border-t border-border"
              :class="r.total ? 'font-medium' : ''"
              :data-row="r.key"
            >
              <th
                scope="row"
                class="py-1 pr-3 text-left"
                :class="[
                  r.indent ? 'pl-4 font-normal text-text-muted' : '',
                  r.total ? 'font-medium' : r.indent ? '' : 'font-normal',
                ]"
              >
                {{ t(r.label) }}
              </th>
              <td class="py-1 pr-3 text-right tnum">
                {{ money(mb.revenue[r.key]) }}
              </td>
              <td class="py-1 text-right tnum">
                {{ money(mb.costs[r.key]) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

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
            t('mb.unmarkedShowAll', { count: num(mb.unmarkedInvoices.length) })
          }}
        </button>
      </section>
    </template>
  </main>
</template>
