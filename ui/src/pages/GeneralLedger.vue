<script setup lang="ts">
/**
 * General ledger (#4): posted lines across accounts, filtered by dates,
 * account (a group takes its leaves), party and document, paged. Each
 * page opens with the running balance brought forward and ends with the
 * balance carried forward; each line opens its document. A table from
 * 640 px; labelled cards below.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { csvFileName, type GeneralLedger } from '../lib/statements';
import { session, t } from '../lib/session';
import { documentTypeName } from '../lib/docTypes';
import { amt, day, drcr } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import CsvButton from '../components/CsvButton.vue';
import DimensionFilter from '../components/DimensionFilter.vue';
import LineDimensions from '../components/LineDimensions.vue';
import {
  dimensionQuery,
  filterOptions,
  readDimensions,
  type DimensionQuery,
} from '../lib/dimensions';

const PAGE = 100;
const TYPES = ['', 'SalesInvoice', 'PurchaseInvoice', 'Payment', 'JournalEntry', 'Shipment', 'PurchaseReceipt', 'StockMovement'] as const;
const route = useRoute();
const router = useRouter();
const period = usePeriod();
const q = (k: string) => (typeof route.query[k] === 'string' ? (route.query[k] as string) : '');
const offset = computed(() => Math.max(0, Number.parseInt(q('offset') || '0', 10) || 0));

const blank = () => ({
  from: period.value.from,
  to: period.value.to,
  account: q('account'),
  party: q('party'),
  referenceType: q('referenceType'),
  referenceName: q('referenceName'),
});
const form = ref(blank());
watch(() => route.query, () => (form.value = blank()));

/** All accounts, groups included (a group takes every account under it). */
const accounts = computed(() => (session.companyView?.accounts ?? []).map((a) => a.name));

function apply() {
  const f = form.value;
  void router.replace({
    query: {
      from: f.from,
      to: f.to,
      account: f.account.trim() || undefined,
      party: f.party.trim() || undefined,
      referenceType: f.referenceType || undefined,
      referenceName: f.referenceName.trim() || undefined,
    },
  });
}
function clear() {
  void router.replace({ query: { from: period.value.from, to: period.value.to } });
}
function page(to: number | null) {
  if (to === null) return;
  void router.replace({ query: { ...route.query, offset: to ? String(to) : undefined } });
}

/** #42 P4 step 4: the cost centre or project filter, and the sums by one. */
const dims = computed(() => dimensionQuery(route.query));
const GROUP_BY = ['', 'costCenter', 'project'] as const;
const groupBy = computed(() =>
  (GROUP_BY as readonly string[]).includes(q('groupBy')) ? q('groupBy') : ''
);
const dimOptions = ref<ReturnType<typeof filterOptions>>({
  costCenters: [],
  projects: [],
});
const hasDims = computed(
  () => dimOptions.value.costCenters.length + dimOptions.value.projects.length > 0
);
onMounted(async () => {
  try {
    dimOptions.value = filterOptions(
      readDimensions(await api.view<Record<string, unknown>>(token(), 'dimensions'))
    );
  } catch {
    /* no filter offered */
  }
});
function setDims(d: DimensionQuery) {
  void router.replace({
    query: {
      ...route.query,
      costCenter: d.costCenter,
      project: d.project,
      unassigned: d.unassigned,
      offset: undefined,
    },
  });
}
function setGroupBy(v: string) {
  void router.replace({ query: { ...route.query, groupBy: v || undefined } });
}

const params = (format?: string, all = false) => ({
  from: period.value.from,
  to: period.value.to,
  ...dims.value,
  groupBy: groupBy.value || undefined,
  account: q('account') || undefined,
  party: q('party') || undefined,
  referenceType: q('referenceType') || undefined,
  referenceName: q('referenceName') || undefined,
  limit: all ? '5000' : String(PAGE),
  offset: all ? undefined : String(offset.value),
  format,
});
const gl = useLoad(
  async () => (await api.view<{ generalLedger: GeneralLedger }>(token(), 'general-ledger', params())).generalLedger
);
async function csv() {
  return (await api.view<{ generalLedger: GeneralLedger }>(token(), 'general-ledger', params('csv', true))).generalLedger.csv;
}
/** A group account: its leaves are other accounts than the one asked for. */
const isGroup = (f: GeneralLedger['filters']) =>
  Boolean(f.accounts?.length) && !(f.accounts!.length === 1 && f.accounts![0] === f.account);
const shown = computed(() => {
  const g = gl.data.value;
  if (!g || !g.count) return null;
  return { first: g.offset + 1, last: g.offset + g.lines.length, count: g.count };
});
onMounted(gl.load);
watch(() => route.query, () => void gl.load());
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
</script>

<template>
  <main
    class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4"
    data-test="general-ledger"
  >
    <h1 class="text-2xl font-semibold">{{ t('gl.title') }}</h1>
    <form
      class="grid gap-3 sm:grid-cols-3 lg:grid-cols-6 items-end"
      data-test="gl-form"
      @submit.prevent="apply"
    >
      <div class="space-y-1">
        <Label for="gl-from">{{ t('period.from') }}</Label>
        <Input
          id="gl-from"
          v-model="form.from"
          type="date"
          size="sm"
          class="tnum"
          data-test="gl-from"
        />
      </div>
      <div class="space-y-1">
        <Label for="gl-to">{{ t('period.to') }}</Label>
        <Input
          id="gl-to"
          v-model="form.to"
          type="date"
          size="sm"
          class="tnum"
          data-test="gl-to"
        />
      </div>
      <div class="space-y-1 sm:col-span-2 lg:col-span-1">
        <Label for="gl-account">{{ t('doc.col.account') }}</Label>
        <Input
          id="gl-account"
          v-model="form.account"
          size="sm"
          list="gl-accounts"
          autocomplete="off"
          data-test="gl-account"
        />
        <datalist id="gl-accounts">
          <option v-for="a in accounts" :key="a" :value="a" />
        </datalist>
      </div>
      <div class="space-y-1">
        <Label for="gl-party">{{ t('doc.col.party') }}</Label>
        <Input
          id="gl-party"
          v-model="form.party"
          size="sm"
          autocomplete="off"
          data-test="gl-party"
        />
      </div>
      <div class="space-y-1">
        <Label for="gl-type">{{ t('gl.documentType') }}</Label>
        <Select id="gl-type" v-model="form.referenceType" data-test="gl-type">
          <option v-for="ty in TYPES" :key="ty" :value="ty">
            {{ ty ? typeName(ty) : t('gl.anyType') }}
          </option>
        </Select>
      </div>
      <div class="space-y-1">
        <Label for="gl-name">{{ t('gl.document') }}</Label>
        <Input
          id="gl-name"
          v-model="form.referenceName"
          size="sm"
          autocomplete="off"
          class="id"
          data-test="gl-name"
        />
      </div>
      <div class="flex flex-wrap gap-2 sm:col-span-3 lg:col-span-6">
        <Button type="submit" size="sm" data-test="gl-apply">{{
          t('period.apply')
        }}</Button>
        <Button
          variant="outline"
          size="sm"
          data-test="gl-clear"
          @click="clear"
          >{{ t('gl.clear') }}</Button
        >
        <CsvButton
          :fetch-csv="csv"
          :file-name="
            csvFileName(
              'general-ledger',
              period.from,
              period.to,
              q('account'),
              q('party'),
              q('referenceType'),
              q('referenceName')
            )
          "
        />
      </div>
    </form>
    <div v-if="hasDims" class="flex flex-wrap items-end gap-3">
      <DimensionFilter
        :query="dims"
        :options="dimOptions"
        id-base="gl-dims"
        @change="setDims"
      />
      <div class="space-y-1">
        <Label for="gl-group-by">{{ t('report.groupBy') }}</Label>
        <Select
          id="gl-group-by"
          :model-value="groupBy"
          data-test="gl-group-by"
          @update:model-value="setGroupBy"
        >
          <option v-for="g in GROUP_BY" :key="g" :value="g">
            {{ t(`report.groupBy.${g || 'none'}`) }}
          </option>
        </Select>
      </div>
    </div>
    <Alert v-if="gl.error.value" tone="error">{{ gl.error.value }}</Alert>
    <Skeleton
      v-if="gl.loading.value && !gl.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <template v-if="gl.data.value">
      <dl
        class="grid gap-x-6 gap-y-1 sm:grid-cols-2 tnum"
        data-test="gl-summary"
      >
        <div class="flex gap-2">
          <dt class="text-text-muted">{{ t('gl.opening') }}:</dt>
          <dd>{{ drcr(gl.data.value.openingBalance) }}</dd>
        </div>
        <div class="flex gap-2">
          <dt class="text-text-muted">{{ t('gl.closing') }}:</dt>
          <dd>{{ drcr(gl.data.value.closingBalance) }}</dd>
        </div>
        <div class="flex gap-2 sm:col-span-2">
          <dt class="text-text-muted">{{ t('gl.totals') }}:</dt>
          <dd>
            {{
              t('gl.debitCredit', {
                debit: amt(gl.data.value.totals.debit),
                credit: amt(gl.data.value.totals.credit),
              })
            }}
          </dd>
        </div>
      </dl>
      <!-- #42: the period's matching rows per cost centre or project. -->
      <Card
        v-if="gl.data.value.byDimension"
        as="div"
        class="overflow-x-auto"
        data-test="gl-by-dimension"
      >
        <table class="tbl tbl-cards" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">
                {{ t(`report.groupBy.${groupBy}`) }}
              </th>
              <th class="num" role="columnheader">
                {{ t('batch.col.debit') }}
              </th>
              <th class="num" role="columnheader">
                {{ t('batch.col.credit') }}
              </th>
              <th class="num" role="columnheader">
                {{ t('ledger.col.balance') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="d in gl.data.value.byDimension"
              :key="d.key ?? ''"
              role="row"
              :data-key="d.key ?? ''"
              data-test="gl-dim-row"
            >
              <td role="cell" class="break-words">
                {{ d.key === null ? t('pl.unassigned') : d.key }}
              </td>
              <td class="num" role="cell" :data-label="t('batch.col.debit')">
                {{ amt(d.debit) }}
              </td>
              <td class="num" role="cell" :data-label="t('batch.col.credit')">
                {{ amt(d.credit) }}
              </td>
              <td class="num" role="cell" :data-label="t('ledger.col.balance')">
                {{ drcr(d.balance) }}
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
      <p
        v-if="isGroup(gl.data.value.filters)"
        class="text-sm text-text-muted break-words"
        data-test="gl-leaves"
      >
        {{
          t('ledger.group', {
            accounts: (gl.data.value.filters.accounts ?? []).join(', '),
          })
        }}
      </p>
      <Card as="div" class="overflow-x-auto box-hug-content">
        <table
          class="tbl tbl-cards tbl-cards-wide tbl-cards-content"
          role="table"
          data-test="gl-table"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('ledger.col.date') }}</th>
              <th role="columnheader">{{ t('ledger.col.document') }}</th>
              <th role="columnheader">{{ t('doc.col.account') }}</th>
              <th role="columnheader">{{ t('ledger.col.party') }}</th>
              <th role="columnheader">{{ t('ledger.col.remark') }}</th>
              <th class="num" role="columnheader">
                {{ t('batch.col.debit') }}
              </th>
              <th class="num" role="columnheader">
                {{ t('batch.col.credit') }}
              </th>
              <th class="num" role="columnheader">
                {{ t('ledger.col.balance') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              class="bg-surface-subtle font-semibold"
              role="row"
              data-test="gl-brought-forward"
            >
              <td :colspan="7" role="cell">{{ t('gl.broughtForward') }}</td>
              <td class="num" role="cell" :data-label="t('ledger.col.balance')">
                {{ drcr(gl.data.value.broughtForward) }}
              </td>
            </tr>
            <tr v-if="!gl.data.value.lines.length" role="row">
              <td colspan="8" class="text-text-muted" role="cell">
                {{ t('ledger.empty') }}
              </td>
            </tr>
            <tr
              v-for="(l, i) in gl.data.value.lines"
              :key="i"
              role="row"
              data-test="gl-line"
            >
              <td class="whitespace-nowrap" role="cell">{{ day(l.date) }}</td>
              <!-- Product/UX U1 review S2 3: wraps between the type and its
                   number, so the ledger fits 720 px of content. -->
              <td
                class="cell-doc"
                role="cell"
                :data-label="t('ledger.col.document')"
              >
                <router-link
                  :to="{
                    name: 'document',
                    params: {
                      schemaName: l.referenceType,
                      name: l.referenceName,
                    },
                  }"
                  class="link"
                  data-test="gl-doc"
                  >{{ typeName(l.referenceType) }}
                  <span class="id">{{ l.referenceName }}</span></router-link
                >
              </td>
              <td
                class="break-words"
                role="cell"
                :data-label="t('doc.col.account')"
              >
                {{ l.account }}
                <LineDimensions :row="l" />
              </td>
              <td
                class="break-words"
                :class="{ 'cell-none': !l.party }"
                role="cell"
                :data-label="t('ledger.col.party')"
              >
                {{ l.party ?? '' }}
              </td>
              <td
                class="max-w-xs cell-remark"
                :class="{ 'cell-none': !l.remark }"
                role="cell"
                :data-label="t('ledger.col.remark')"
              >
                {{ l.remark ?? '' }}
              </td>
              <td
                class="num"
                :class="{ 'cell-none': !amt(l.debit, null, true) }"
                role="cell"
                :data-label="t('batch.col.debit')"
              >
                {{ amt(l.debit, null, true) }}
              </td>
              <td
                class="num"
                :class="{ 'cell-none': !amt(l.credit, null, true) }"
                role="cell"
                :data-label="t('batch.col.credit')"
              >
                {{ amt(l.credit, null, true) }}
              </td>
              <td class="num" role="cell" :data-label="t('ledger.col.balance')">
                {{ drcr(l.balance) }}
              </td>
            </tr>
            <tr
              class="bg-surface-subtle font-semibold"
              role="row"
              data-test="gl-carried-forward"
            >
              <td :colspan="7" role="cell">{{ t('gl.carriedForward') }}</td>
              <td class="num" role="cell" :data-label="t('ledger.col.balance')">
                {{ drcr(gl.data.value.carriedForward) }}
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
      <div class="flex flex-wrap items-center gap-3" data-test="gl-paging">
        <Button
          variant="outline"
          size="sm"
          :disabled="gl.data.value.offset === 0"
          data-test="gl-prev"
          @click="page(Math.max(0, gl.data.value.offset - PAGE))"
        >
          {{ t('gl.previous') }}
        </Button>
        <Button
          variant="outline"
          size="sm"
          :disabled="gl.data.value.nextOffset === null"
          data-test="gl-next"
          @click="page(gl.data.value.nextOffset)"
        >
          {{ t('gl.next') }}
        </Button>
        <span
          v-if="shown"
          class="text-sm text-text-muted tnum"
          role="status"
          data-test="gl-shown"
        >
          {{ t('gl.shown', shown) }}
        </span>
      </div>
    </template>
  </main>
</template>
