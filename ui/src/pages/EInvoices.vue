<script setup lang="ts">
/**
 * issue 114 (task 114p, round 4): Vietnam's e-invoices, from
 * `GET /api/view/einvoices` (agent-tools get_einvoice_status). The counts
 * by state, filters by state and dates (in the address), and the list;
 * each invoice opens its own e-invoice page. A company with e-invoicing off
 * sees one line saying so and how it's turned on, and nothing else.
 * Read-only: owner, named approvers and viewers read it alike.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { t } from '../lib/session';
import { day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import {
  EINVOICE_LIMIT,
  EINVOICE_STATES,
  filtersOf,
  stateKey,
  type EInvoiceList as List,
} from '../lib/einvoices';
import Alert from '../components/ui/Alert.vue';
import DateField from '../components/ui/DateField.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import EInvoiceList from '../components/EInvoiceList.vue';

const route = useRoute();
const router = useRouter();
const filters = computed(() => filtersOf(route.query));
/** From after To: said on the field, and not asked for. */
const dateIssue = computed(() =>
  filters.value.from && filters.value.to && filters.value.from > filters.value.to
    ? 'einv.fromAfterTo'
    : null
);

const view = useLoad<List>(async () => {
  const f = filters.value;
  const out = await api.view<{ einvoices: List }>(token(), 'einvoices', {
    state: f.state,
    from: f.from,
    to: dateIssue.value ? null : f.to,
    limit: String(EINVOICE_LIMIT),
  });
  return out.einvoices;
});
const list = computed(() => view.data.value);
const on = computed(() => list.value?.einvoicing.on === true);
const settings = computed(() =>
  list.value && list.value.einvoicing.on ? list.value.einvoicing : null
);

function set(key: 'state' | 'from' | 'to', value: string) {
  const query = { ...route.query } as Record<string, string>;
  if (value) query[key] = value;
  else delete query[key];
  void router.replace({ query });
}
/** The filters kept by the count links (the state is theirs to set). */
const kept = computed(() => {
  const q: Record<string, string> = {};
  if (filters.value.from) q.from = filters.value.from;
  if (filters.value.to) q.to = filters.value.to;
  return q;
});

onMounted(view.load);
watch(filters, () => void view.load(), { deep: true });
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="einvoices">
    <h1 class="text-2xl font-semibold">{{ t('einv.title') }}</h1>
    <Alert v-if="view.error.value" tone="error">{{ view.error.value }}</Alert>
    <Skeleton
      v-if="view.loading.value && !list"
      :label="t('app.loading')"
      :lines="4"
    />

    <p v-if="list && !on" data-test="einvoices-off">{{ t('einv.off') }}</p>

    <template v-if="list && on && settings">
      <p class="text-text-muted" data-test="einvoices-settings">
        {{
          t('einv.settings', {
            provider: settings.provider,
            series: [settings.template, settings.series]
              .filter(Boolean)
              .join(' '),
            from: day(settings.from),
          })
        }}
        <span v-if="settings.environment !== 'production'">{{
          t('einv.sandbox')
        }}</span>
      </p>
      <Alert
        v-if="!settings.providerInstalled"
        tone="warn"
        data-test="einvoices-no-provider"
        >{{ t('einv.code.PACIOLI_NO_PROVIDER') }}</Alert
      >

      <div class="flex flex-wrap items-end gap-4">
        <div class="space-y-1">
          <Label for="einvoices-state">{{ t('einv.col.state') }}</Label>
          <Select
            id="einvoices-state"
            :model-value="filters.state ?? ''"
            data-test="einvoices-state"
            @update:model-value="(v: string) => set('state', v)"
          >
            <option value="">{{ t('einv.all') }}</option>
            <option v-for="s in EINVOICE_STATES" :key="s" :value="s">
              {{ t(stateKey(s) ?? s) }}
            </option>
          </Select>
        </div>
        <div class="space-y-1">
          <Label for="einvoices-from">{{ t('einv.from') }}</Label>
          <DateField
            id="einvoices-from"
            :model-value="filters.from ?? ''"
            optional
            size="sm"
            data-test="einvoices-from"
            @update:model-value="(v: string) => set('from', v)"
          />
        </div>
        <div class="space-y-1">
          <Label for="einvoices-to">{{ t('einv.to') }}</Label>
          <DateField
            id="einvoices-to"
            :model-value="filters.to ?? ''"
            optional
            size="sm"
            :error="dateIssue ? t(dateIssue) : null"
            data-test="einvoices-to"
            @update:model-value="(v: string) => set('to', v)"
          />
        </div>
      </div>

      <EInvoiceList :list="list" :state="filters.state" :query="kept" />
    </template>
  </main>
</template>
