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
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, t } from '../lib/session';
import { day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { isLetterIssue, letterSentences } from '../lib/einvoiceSettings';
import {
  EINVOICE_LIMIT,
  LIST_STATES,
  SYMBOL_ISSUES,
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

/**
 * v2 (Product/UX S3 9): the counts are always over every state, so an
 * owner on Refused can hop to Not known. Read without a state they come
 * with the list; with a state, from the last read for these dates, or one
 * more read (`limit=1`: the view counts before it cuts).
 */
let countsFor: { key: string; counts: Record<string, number> } | null = null;
const view = useLoad<List>(async () => {
  const f = filters.value;
  const dates = { from: f.from, to: dateIssue.value ? null : f.to };
  const key = JSON.stringify(dates);
  const read = (state: string | null, limit: number) =>
    api
      .view<{ einvoices: List }>(token(), 'einvoices', {
        state,
        ...dates,
        limit: String(limit),
      })
      .then((o) => o.einvoices);
  if (!f.state) {
    const out = await read(null, EINVOICE_LIMIT);
    if (out.counts) countsFor = { key, counts: out.counts };
    return out;
  }
  const [out, all] = await Promise.all([
    read(f.state, EINVOICE_LIMIT),
    countsFor?.key === key ? Promise.resolve(null) : read(null, 1),
  ]);
  if (all?.counts) countsFor = { key, counts: all.counts };
  return countsFor ? { ...out, counts: countsFor.counts } : out;
});
const list = computed(() => view.data.value);
const on = computed(() => list.value?.einvoicing.on === true);
const settings = computed(() =>
  list.value && list.value.einvoicing.on ? list.value.einvoicing : null
);
/** The pair's faults as the server judges them (ui r158b: no rule here). */
const symbolIssues = computed(() => settings.value?.symbolIssues ?? []);
/**
 * tools r150 (Product/UX r149 S4s): every fault (the template's, then the
 * series'), then whom to check with and where the pair is set. ui r158b: a
 * fault the page doesn't know reads as the server's words.
 */
const symbolWarning = computed(() => {
  const issues = symbolIssues.value;
  if (issues.some((i) => !(SYMBOL_ISSUES as readonly string[]).includes(i)))
    return settings.value?.symbolIssueText ?? '';
  // tools r151 (Product/UX r150 S4): two faults (the template's, then the
  // series' length) in one sentence, the reason said once.
  const faults =
    issues.length === 2 &&
    (issues[0] === 'templateMissing' || issues[0] === 'template') &&
    issues[1] === 'seriesLength'
      ? [
          t('einv.symbolIssue.both', {
            template: t(`einv.symbolFault.${issues[0]}`),
          }),
        ]
      : [
          ...issues
            .filter((i) => !isLetterIssue(i))
            .map((i) => t(`einv.symbolIssue.${i}`)),
          // core r116c: one sentence per letter fault, the series quoted,
          // the shape cited once.
          ...letterSentences(issues, settings.value?.series ?? '', t),
        ];
  // ui r158 (Product/UX r158 S4-2): then whom to check with, and where the
  // pair is set: for the owner, a link to Settings (the template).
  return faults.join(' ');
});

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
// ui-dev S4-1 (r143's rule): watch the values, not the computed's object.
watch(
  () => JSON.stringify(filters.value),
  () => void view.load()
);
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
          t(
            settings.symbol && settings.symbolYear
              ? 'einv.settings'
              : 'einv.settingsNoSymbol',
            {
              provider: settings.providerName ?? settings.provider,
              template: settings.template ?? '—',
              series: settings.series ?? '—',
              symbol: settings.symbol ?? '',
              year: String(settings.symbolYear ?? ''),
              from: day(settings.from),
            }
          )
        }}
        <span v-if="settings.environment !== 'production'">{{
          t('einv.sandbox')
        }}</span>
      </p>
      <Alert
        v-if="symbolIssues.length"
        tone="warn"
        data-test="einvoices-symbol-issue"
        >{{ symbolWarning }}
        <template v-if="isOwnerSignIn()"
          >{{ t('einv.symbolCheckOwner') }}
          <RouterLink
            to="/settings?focus=einvoice"
            class="underline"
            data-test="einvoices-symbol-settings"
            >{{ t('einv.symbolCheckOwnerLink') }}</RouterLink
          ></template
        >
        <template v-else>{{ t('einv.symbolCheck') }}</template></Alert
      >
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
            <option v-for="s in LIST_STATES" :key="s" :value="s">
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

      <EInvoiceList
        :list="list"
        :state="filters.state"
        :query="kept"
        :dated="!!(filters.from || filters.to)"
      />
    </template>
  </main>
</template>
