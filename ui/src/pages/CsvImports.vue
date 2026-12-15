<script setup lang="ts">
/**
 * #22, `#/csv-imports?mapping` (in Lists; GET /api/view/csv-imports): the
 * saved CSV import mappings (what each row makes, which column fills which
 * field, the file's formats) and the imports done with them (when, which
 * mapping, the file as its hash and size, the counts, the documents made,
 * linked). With a mapping chosen: its imports only, and its changes.
 * Read-only: importing is the agent's tool (import_csv), never this page's.
 *
 * Task ga6 (G3 area 7, issue 163): the List template. PageHeader (title,
 * intro, Refresh); the mapping picker in a FilterBar (all mappings by
 * default; Clear goes back to all); the view in one StateBlock, each
 * section with its own empty state; a mapping that misses required fields
 * an attention in its card; the imports 25 a page with Pager (a new
 * mapping starts at page 1).
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  csvTypeKey,
  delimiterKey,
  mappedFields,
  unmappedRequired,
  type CsvFieldMapping,
  type CsvImport,
  type CsvImportsView,
} from '../lib/imports';
import { documentTypeName } from '../lib/docTypes';
import { t, tn } from '../lib/session';
import { num, when } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { focusFirstFilter, useListPage, withoutPage } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';

usePageTitle(() => t('csvImports.title'));
const route = useRoute();
const router = useRouter();
const mapping = computed(() =>
  typeof route.query.mapping === 'string' ? route.query.mapping.trim() : ''
);
const view = useLoad(async () =>
  api.view<CsvImportsView>(token(), 'csv-imports', {
    mapping: mapping.value || undefined,
  })
);
onMounted(view.load);
watch(mapping, () => void view.load());
/** All the mappings, for the picker (the view gives one when filtered). */
const all = useLoad(async () =>
  (await api.view<CsvImportsView>(token(), 'csv-imports', { limit: '1' }))
    .mappings
);
onMounted(all.load);
/** A mapping chosen (or all again): its imports from page 1. */
function pick(v: string) {
  void router.replace({
    query: { ...withoutPage(route.query), mapping: v || undefined },
  });
}
function clearMapping() {
  pick('');
  focusFirstFilter('csv-mapping');
}
/** Refresh: the view and the picker's mappings, read again. */
function refresh() {
  void view.load();
  void all.load();
}
/** StateBlock's state: a failure, still loading, or the view. */
const block = computed(() => {
  if (view.error.value) return 'error';
  return view.data.value ? 'ready' : 'loading';
});
const { page, shown, total } = useListPage(
  () => view.data.value?.imports ?? [],
  '#csv-imports-table'
);

const typeWords = (type: string | null | undefined) => {
  const k = csvTypeKey(type);
  return k ? t(k) : type ?? '';
};
/** Where a field comes from: a column, or one value for every row. */
const fromWords = (f: CsvFieldMapping) =>
  f.column !== undefined
    ? t('csvImports.fromColumn', { column: f.column })
    : f.constant
    ? t('csvImports.fromConstant', { value: f.constant })
    : t('csvImports.fromEmpty');
const fieldNotes = (f: CsvFieldMapping) =>
  [
    f.invert ? t('csvImports.inverted') : '',
    f.dateFormat ? t('csvImports.ownDateFormat', { format: f.dateFormat }) : '',
  ]
    .filter(Boolean)
    .join(' · ');
/** A document made: its own page where it has one. */
const docTo = (d: { schemaName: string; name: string }) =>
  d.schemaName === 'Party'
    ? { name: 'contacts', query: { party: d.name } }
    : d.schemaName === 'SalesInvoice' || d.schemaName === 'PurchaseInvoice'
    ? { name: 'document', params: { schemaName: d.schemaName, name: d.name } }
    : null;
/** An invoice's type in words; a party or item needs none (its name). */
const docType = (d: { schemaName: string }) =>
  d.schemaName === 'Party' || d.schemaName === 'Item'
    ? ''
    : documentTypeName(t, d.schemaName, null);
/** The Notes column only for a mapping with any note. */
const hasNotes = (m: { fields: CsvFieldMapping[] }) =>
  m.fields.some((f) => fieldNotes(f));
const counts = (i: CsvImport) =>
  i.totals
    ? [
        i.dryRun
          ? tn('csvImports.count.wouldCreate', i.totals.wouldCreate)
          : tn('csvImports.count.created', i.totals.created),
        i.totals.existing
          ? tn('csvImports.count.existing', i.totals.existing)
          : '',
        i.totals.repeated
          ? tn('csvImports.count.repeated', i.totals.repeated)
          : '',
        i.totals.refused
          ? tn('csvImports.count.refused', i.totals.refused)
          : '',
      ].filter(Boolean)
    : [];
const SHOWN = 5;
/**
 * The view reads the latest 100 imports at most (agent-tools csvImport
 * pastCsvImports): at the cap, the count says they are the latest, not all
 * (verifier ga6 v1 S2-1).
 */
const VIEW_LIMIT = 100;
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="csv-imports">
    <PageHeader :title="t('csvImports.title')" :intro="t('csvImports.intro')">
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

    <FilterBar
      v-if="all.data.value && all.data.value.length"
      :active="mapping ? 1 : 0"
      id-base="csv-filters"
      @clear="clearMapping"
    >
      <div class="space-y-1 max-w-full">
        <Label for="csv-mapping">{{ t('csvImports.mapping') }}</Label>
        <Select
          id="csv-mapping"
          :model-value="mapping"
          class="max-w-full"
          data-test="csv-mapping-pick"
          @update:model-value="pick"
        >
          <option value="">{{ t('csvImports.allMappings') }}</option>
          <option v-for="m in all.data.value" :key="m.name" :value="m.name">
            {{ m.name }}
          </option>
        </Select>
      </div>
    </FilterBar>

    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <div v-if="view.data.value" class="space-y-4">
        <section class="space-y-3" data-test="csv-mappings">
          <h2 class="text-lg font-semibold">
            {{ t('csvImports.mappingsTitle') }}
          </h2>
          <EmptyState
            v-if="!view.data.value.mappings.length"
            data-test="csv-mappings-none"
          >
            {{ t('csvImports.noMappings') }}
          </EmptyState>
          <Card
            v-for="m in view.data.value.mappings"
            :key="m.name"
            class="p-4 space-y-2"
            :data-mapping="m.name"
            data-test="csv-mapping"
          >
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <h3 class="font-semibold break-words">{{ m.name }}</h3>
              <Badge variant="outline" data-test="csv-mapping-type">{{
                t('csvImports.makes', { type: typeWords(m.documentType) })
              }}</Badge>
            </div>
            <p class="text-sm text-text-muted" data-test="csv-mapping-format">
              {{
                t('csvImports.delimiter', {
                  value: t(delimiterKey(m.delimiter)),
                })
              }}
              ·
              {{ t('csvImports.dates', { format: m.dateFormat }) }}
              ·
              {{ t('csvImports.decimal', { sign: m.decimalSeparator }) }}
            </p>
            <Notice
              v-if="
                unmappedRequired(m, view.data.value.fields[m.documentType])
                  .length
              "
              level="attention"
              data-test="csv-mapping-missing"
              >{{
                t('csvImports.missing', {
                  fields: unmappedRequired(
                    m,
                    view.data.value.fields[m.documentType]
                  ).join(', '),
                })
              }}</Notice
            >
            <div class="overflow-x-auto">
              <table class="tbl tbl-cards" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">{{ t('csvImports.col.field') }}</th>
                    <th role="columnheader">{{ t('csvImports.col.from') }}</th>
                    <th v-if="hasNotes(m)" role="columnheader">
                      {{ t('csvImports.col.notes') }}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="f in mappedFields(
                      m,
                      view.data.value.fields[m.documentType]
                    )"
                    :key="f.field"
                    role="row"
                    data-test="csv-mapping-field"
                  >
                    <!-- ga6: an identifier, broken anywhere at 320 px. -->
                    <td role="cell" class="mono break-all">{{ f.field }}</td>
                    <td
                      role="cell"
                      class="break-words"
                      :data-label="t('csvImports.col.from')"
                    >
                      {{ fromWords(f) }}
                    </td>
                    <td
                      v-if="hasNotes(m)"
                      role="cell"
                      class="text-text-muted"
                      :data-label="t('csvImports.col.notes')"
                    >
                      {{ fieldNotes(f) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        </section>

        <section
          v-if="view.data.value.history"
          class="space-y-2"
          data-test="csv-history"
        >
          <h2 class="text-lg font-semibold">
            {{ t('csvImports.historyTitle', { mapping }) }}
          </h2>
          <ol class="list-decimal pl-6 space-y-1 text-sm">
            <li
              v-for="(h, i) in view.data.value.history"
              :key="i"
              data-test="csv-history-entry"
            >
              {{
                t(
                  h.kind === 'CsvMappingAdded'
                    ? 'csvImports.added'
                    : 'csvImports.changed'
                )
              }}<template v-if="h.note"
                >{{ ' '
                }}<span class="text-text-muted">({{ h.note }})</span></template
              >
            </li>
          </ol>
        </section>

        <section class="space-y-3" data-test="csv-imports-list">
          <h2 class="text-lg font-semibold">
            {{ t('csvImports.importsTitle') }}
          </h2>
          <EmptyState
            v-if="!view.data.value.imports.length"
            data-test="csv-imports-none"
          >
            {{ t('csvImports.noImports') }}
          </EmptyState>
          <div v-else class="overflow-x-auto">
            <table
              id="csv-imports-table"
              class="tbl tbl-cards tbl-cards-md"
              role="table"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('csvImports.col.when') }}</th>
                  <th role="columnheader">{{ t('csvImports.col.mapping') }}</th>
                  <th role="columnheader">{{ t('csvImports.col.file') }}</th>
                  <th role="columnheader">{{ t('csvImports.col.counts') }}</th>
                  <th role="columnheader">
                    {{ t('csvImports.col.documents') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="i in shown"
                  :key="i.call"
                  role="row"
                  :data-call="i.call"
                  data-test="csv-import"
                >
                  <!-- ga6: the time stays whole; the dry-run badge may go
                     under it (vi at 320 px scrolled 12 px). -->
                  <td role="cell" class="tnum">
                    <span class="whitespace-nowrap">{{
                      when(i.completedAt)
                    }}</span>
                    {{ ' ' }}
                    <Badge
                      v-if="i.dryRun"
                      variant="info"
                      data-test="csv-import-dry"
                      >{{ t('csvImports.dryRun') }}</Badge
                    >
                  </td>
                  <td
                    role="cell"
                    class="break-words"
                    :data-label="t('csvImports.col.mapping')"
                  >
                    <router-link
                      v-if="i.mapping"
                      class="link"
                      :to="{ query: { mapping: i.mapping } }"
                      >{{ i.mapping }}</router-link
                    >
                    <span class="block text-xs text-text-muted">{{
                      typeWords(i.documentType)
                    }}</span>
                  </td>
                  <td
                    role="cell"
                    :data-label="t('csvImports.col.file')"
                    data-test="csv-import-file"
                  >
                    <template v-if="i.file">
                      {{ tn('csvImports.lines', i.file.lines) }}
                      <span
                        class="
                          block
                          mono
                          text-xs text-text-muted
                          whitespace-nowrap
                        "
                        :title="i.file.sha256"
                        >{{ i.file.sha256.slice(0, 12) }}…</span
                      >
                    </template>
                  </td>
                  <td
                    role="cell"
                    :data-label="t('csvImports.col.counts')"
                    data-test="csv-import-counts"
                  >
                    <span v-for="(c, k) in counts(i)" :key="k" class="block">{{
                      c
                    }}</span>
                  </td>
                  <td
                    role="cell"
                    :data-label="t('csvImports.col.documents')"
                    data-test="csv-import-documents"
                  >
                    <span v-if="!i.documents.length" class="text-text-muted">{{
                      t('csvImports.noDocuments')
                    }}</span>
                    <ul v-else class="space-y-0.5">
                      <li
                        v-for="d in i.documents.slice(0, SHOWN)"
                        :key="d.name"
                      >
                        <router-link
                          v-if="docTo(d)"
                          class="link id"
                          :to="docTo(d)!"
                          >{{ d.name }}</router-link
                        >
                        <span v-else class="id">{{ d.name }}</span>
                        {{ ' ' }}
                        <span class="text-xs text-text-muted">
                          {{ docType(d) }}</span
                        >
                      </li>
                    </ul>
                    <details v-if="i.documents.length > SHOWN" class="mt-1">
                      <summary class="link cursor-pointer text-sm">
                        {{ tn('csvImports.more', i.documents.length - SHOWN) }}
                      </summary>
                      <ul class="space-y-0.5">
                        <li v-for="d in i.documents.slice(SHOWN)" :key="d.name">
                          <router-link
                            v-if="docTo(d)"
                            class="link id"
                            :to="docTo(d)!"
                            >{{ d.name }}</router-link
                          >
                          <span v-else class="id">{{ d.name }}</span>
                        </li>
                      </ul>
                    </details>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <Pager v-if="total" :total="total" :page="page" class="mt-4">
            <template #count>{{
              total >= VIEW_LIMIT
                ? t('csvImports.importCountLatest', { count: num(total) })
                : tn('csvImports.importCount', total)
            }}</template>
          </Pager>
        </section>
      </div>
    </StateBlock>
  </main>
</template>
