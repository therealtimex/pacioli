<script setup lang="ts">
/**
 * issue 114 (task 114p, round 4): Vietnam's e-invoices, from
 * `GET /api/view/einvoices` (agent-tools get_einvoice_status). The counts
 * by state, filters by state and dates (in the address), and the list;
 * each invoice opens its own e-invoice page. A company with e-invoicing off
 * sees one line saying so and how it's turned on, and nothing else.
 * Read-only: owner, named approvers and viewers read it alike.
 *
 * Task ga2 (G3 area 2, issue 144): the List template. PageHeader (title,
 * Refresh); "the provider isn't installed" is the page's one stop under it
 * (Product/UX ga2 S3-4); then StateBlock: e-invoicing off is its empty
 * state; the settings line is a note, a symbol fault an attention under
 * it; State, From and To in a FilterBar (each applies on change); the list,
 * 25 a page with Pager (the page in the address; a new filter starts at
 * page 1).
 */
import { computed, onMounted, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, t } from '../lib/session';
import { day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { focusFirstFilter, useListPage, withoutPage } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import { isLetterIssue, letterSentences } from '../lib/einvoiceSettings';
import {
  EINVOICE_LIMIT,
  LIST_STATES,
  SYMBOL_ISSUES,
  filtersOf,
  stateKey,
  type EInvoiceList as List,
} from '../lib/einvoices';
import Button from '../components/ui/Button.vue';
import DateField from '../components/ui/DateField.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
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
const stopped = computed(() =>
  on.value ? list.value?.stopped?.invoices ?? [] : []
);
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
  // A new filter starts at page 1 (no `page`).
  const query = withoutPage(route.query) as Record<string, string>;
  if (value) query[key] = value;
  else delete query[key];
  void router.replace({ query });
}
/** FilterBar: how many of State, From and To are set; Clear drops them. */
const active = computed(
  () =>
    [filters.value.state, filters.value.from, filters.value.to].filter(
      Boolean
    ).length
);
function clear() {
  const { state: _s, from: _f, to: _t, ...rest } = withoutPage(route.query);
  void [_s, _f, _t];
  void router.replace({ query: rest });
  focusFirstFilter('einvoices-state');
}
/** The filters kept by the count links (the state is theirs to set). */
const kept = computed(() => {
  const q: Record<string, string> = {};
  if (filters.value.from) q.from = filters.value.from;
  if (filters.value.to) q.to = filters.value.to;
  return q;
});

/** Task ga2: 25 a page; a new page moves focus to the list. */
const { page, shown, total } = useListPage(
  () => list.value?.invoices ?? [],
  '#einvoices-rows'
);
/** StateBlock's state: e-invoicing off is its empty state. */
const block = computed(() => {
  if (view.error.value) return 'error';
  if (!list.value) return 'loading';
  return on.value ? 'ready' : 'empty';
});
/** Refresh: read again, keeping the list shown until the answer. */
const refresh = () =>
  view.loading.value ? undefined : view.load({ keep: true });

onMounted(view.load);
// ui-dev S4-1 (r143's rule): watch the values, not the computed's object.
// Product/UX ga2 ask 2 S3-2: keep what's shown until the answer, so the
// FilterBar, its open state and focus, the notes and the counts stay put.
watch(
  () => JSON.stringify(filters.value),
  () => void view.load({ keep: true })
);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="einvoices">
    <PageHeader :title="t('einv.title')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="view.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <!-- Product/UX ga2 S3-4: nothing can be issued: the page's one stop. -->
    <Notice
      v-if="settings && !settings.providerInstalled"
      level="stop"
      data-test="einvoices-no-provider"
      >{{ t('einv.code.PACIOLI_NO_PROVIDER') }}</Notice
    >

    <Notice v-if="stopped.length" level="stop" data-test="einvoices-stopped">
      {{ t('einv.other.waits') }}
      <ul class="list-disc pl-5">
        <li v-for="name in stopped" :key="name">
          <RouterLink
            :to="{ name: 'einvoice', params: { invoice: name } }"
            class="underline"
            data-test="einvoices-stopped-link"
            >{{ name }}</RouterLink
          >
        </li>
      </ul>
    </Notice>

    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(view.error.value)"
      @retry="view.load"
    >
      <template #empty
        ><span data-test="einvoices-off">{{ t('einv.off') }}</span></template
      >
      <template v-if="settings">
        <div class="space-y-2">
          <Notice level="note" data-test="einvoices-settings"
            >{{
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
            }}<template v-if="settings.environment !== 'production'"
              >{{ ' ' }}{{ t('einv.sandbox') }}</template
            ></Notice
          >
          <Notice
            v-if="symbolIssues.length"
            level="attention"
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
            <template v-else>{{ t('einv.symbolCheck') }}</template></Notice
          >
        </div>

        <FilterBar
          :active="active"
          id-base="einvoices-filters"
          class="mt-4"
          @clear="clear"
        >
          <div class="space-y-1">
            <Label for="einvoices-state">{{ t('einv.col.state') }}</Label>
            <Select
              id="einvoices-state"
              :model-value="filters.state ?? ''"
              size="sm"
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
        </FilterBar>

        <div id="einvoices-rows" class="mt-4">
          <EInvoiceList
            v-if="list"
            :list="list"
            :state="filters.state"
            :query="kept"
            :dated="!!(filters.from || filters.to)"
            :page-rows="shown"
          />
          <Pager :total="total" :page="page" class="mt-4" />
        </div>
      </template>
    </StateBlock>
  </main>
</template>
