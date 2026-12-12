<script setup lang="ts">
/**
 * task k113 (issue 113 C7 part 1, plan §3): a Vietnamese cooperative's
 * business with members against business with others for a period, from
 * posted sales and purchase invoices by their mark (C2), one read of `GET
 * /api/view/member-business?from&to` (get_member_business). The internal
 * ratio on revenue against the charter's lowest share, listed and never
 * refused; purchases both ways, with a second ratio when the charter
 * measures use by purchases from members (Product/UX's call, Q5). Read-only;
 * a viewer reads it too.
 */
import { computed, watch } from 'vue';
import { session, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { amt, num } from '../lib/format';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { costRatio, ratioNumber } from '../lib/cooperative';
import type { MemberBusinessView } from '../lib/views';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import PeriodPicker from '../components/PeriodPicker.vue';

const period = usePeriod();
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
  () => void view.load(),
  { immediate: true }
);

const mb = computed(() => view.data.value);
const currency = computed(
  () => mb.value?.currency ?? session.company?.currency ?? null
);
const money = (v: string) => amt(v, currency.value);
const pct = (h: number) => `${num(ratioNumber(h))}%`;
/**
 * The charter's use measure, for the purchases ratio: only the owner's
 * settings carry it, so a viewer sees no second ratio.
 */
const charterMeasure = useLoad<string | null>(async () => {
  if (session.role !== 'approver') return null;
  try {
    const s = await api.approvalSettings(token());
    return s.settings.cooperative?.charter.inForce?.useMeasure ?? null;
  } catch {
    return null;
  }
});
void charterMeasure.load();
const useMeasure = computed(() => charterMeasure.data.value ?? null);
const purchasesRatio = computed(() =>
  mb.value ? costRatio(mb.value.costs, useMeasure.value) : null
);
const rows = computed(() =>
  mb.value
    ? [
        { key: 'revenue', label: t('mb.revenue'), side: mb.value.revenue },
        { key: 'costs', label: t('mb.costs'), side: mb.value.costs },
      ]
    : []
);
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
          {{ t('mb.ratio', { percent: pct(mb.internalRatio) }) }}
        </p>
        <p v-else data-test="member-business-no-revenue">
          {{ t('mb.noRevenue') }}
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
        <p
          v-if="purchasesRatio !== null"
          class="tnum"
          data-test="member-business-cost-ratio"
        >
          {{ t('mb.costRatio', { percent: pct(purchasesRatio) }) }}
        </p>
      </Card>

      <!-- A table from 640 px; labelled cards below it. -->
      <div class="hidden sm:block overflow-x-auto">
        <table class="w-full text-sm" data-test="member-business-table">
          <thead>
            <tr class="text-left">
              <th scope="col" class="py-1 pr-3">{{ t('mb.col.side') }}</th>
              <th scope="col" class="py-1 pr-3 text-right">
                {{ t('mb.col.internal') }}
              </th>
              <th scope="col" class="py-1 pr-3 text-right">
                {{ t('mb.col.external') }}
              </th>
              <th scope="col" class="py-1 pr-3 text-right">
                {{ t('mb.col.unmarked') }}
              </th>
              <th scope="col" class="py-1 text-right">
                {{ t('mb.col.total') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in rows"
              :key="r.key"
              class="border-t border-border"
              :data-row="r.key"
            >
              <th scope="row" class="py-1 pr-3 text-left font-medium">
                {{ r.label }}
              </th>
              <td class="py-1 pr-3 text-right tnum">
                {{ money(r.side.internal) }}
              </td>
              <td class="py-1 pr-3 text-right tnum">
                {{ money(r.side.external) }}
              </td>
              <td class="py-1 pr-3 text-right tnum">
                {{ money(r.side.unmarked) }}
              </td>
              <td class="py-1 text-right tnum font-medium">
                {{ money(r.side.total) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="sm:hidden space-y-3" data-test="member-business-cards">
        <Card
          v-for="r in rows"
          :key="r.key"
          class="p-3 space-y-1"
          :data-row="r.key"
        >
          <h2 class="font-semibold">{{ r.label }}</h2>
          <dl class="grid grid-cols-2 gap-x-3 gap-y-1 text-sm tnum">
            <dt class="text-text-muted">{{ t('mb.col.internal') }}</dt>
            <dd class="text-right">{{ money(r.side.internal) }}</dd>
            <dt class="text-text-muted">{{ t('mb.col.external') }}</dt>
            <dd class="text-right">{{ money(r.side.external) }}</dd>
            <dt class="text-text-muted">{{ t('mb.col.unmarked') }}</dt>
            <dd class="text-right">{{ money(r.side.unmarked) }}</dd>
            <dt class="text-text-muted">{{ t('mb.col.total') }}</dt>
            <dd class="text-right font-medium">{{ money(r.side.total) }}</dd>
          </dl>
        </Card>
      </div>

      <section
        v-if="mb.unmarkedInvoices.length"
        class="space-y-2"
        data-test="member-business-unmarked"
      >
        <h2 class="font-semibold">{{ t('mb.unmarkedTitle') }}</h2>
        <p class="text-sm text-text-muted">{{ t('mb.unmarkedWhy') }}</p>
        <ul class="flex flex-wrap gap-x-3 gap-y-1">
          <li
            v-for="u in mb.unmarkedInvoices"
            :key="`${u.schemaName}/${u.name}`"
          >
            <router-link
              class="link"
              :to="{ name: 'document', params: u }"
              data-test="member-business-unmarked-link"
              >{{ u.name }}</router-link
            >
          </li>
        </ul>
      </section>
    </template>
  </main>
</template>
