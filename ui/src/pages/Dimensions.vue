<script setup lang="ts">
/**
 * #42 P4 step 2: the cost centres (a tree) and the projects, read-only
 * (GET /api/view/dimensions, agent-dev's r120; the agent creates and edits
 * them through its tools, recorded). A group or disabled centre takes no
 * line; a closed or disabled project neither: each is marked.
 *
 * #76 S3-7: each cost centre's income and cost for the year to date, from
 * one read of the P&L by cost centre (the view's own year to date: no
 * dates sent), linking to it. A group takes no lines, so it shows no
 * figures; a centre with nothing booked shows a dash.
 *
 * Task ga6 (G3 area 7, issue 163): the List template. PageHeader (title,
 * intro, Refresh: both reads); the dimensions' read in StateBlock, each
 * card with its own empty state; "a group or disabled centre takes no
 * line" a note; the figures failing an attention at the tree, with Try
 * again (the tree still shows, without figures). No Pager: a tree is read
 * whole.
 */
import { computed, onMounted } from 'vue';
import { readDimensions, treeRows, type Dimensions } from '../lib/dimensions';
import { amt, day } from '../lib/format';
import { toUnits } from '../lib/money';
import { t } from '../lib/session';
import type { GroupedProfitAndLoss } from '../lib/statements';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { errorWords } from '../lib/pageState';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

usePageTitle(() => t('dims.title'));
const dims = useLoad<Dimensions>(async () =>
  readDimensions(await api.view<Record<string, unknown>>(token(), 'dimensions'))
);
onMounted(dims.load);
const rows = computed(() =>
  dims.data.value ? treeRows(dims.data.value.costCenters) : []
);
const projects = computed(() => dims.data.value?.projects ?? []);

const byCentre = useLoad<GroupedProfitAndLoss>(
  async () =>
    (
      await api.view<{ profitAndLoss: GroupedProfitAndLoss }>(
        token(),
        'profit-and-loss',
        { groupBy: 'costCenter' }
      )
    ).profitAndLoss
);
onMounted(byCentre.load);
/** A centre's income and cost this year, or null when nothing is booked. */
const figures = computed(() => {
  const pl = byCentre.data.value;
  const out = new Map<string, { income: string; cost: string }>();
  if (!pl || !Array.isArray(pl.columns)) return out;
  pl.columns.forEach((c, i) => {
    if (c.key === null) return;
    out.set(c.key, {
      income: pl.income.total.amounts[i] ?? '0',
      cost: pl.expense.total.amounts[i] ?? '0',
    });
  });
  return out;
});
/**
 * #76 v2 (Product/UX S4 3): the lines with no centre (the view's
 * Unassigned column), so the centres aren't read as the whole business.
 * Shown only when something is booked there.
 */
const unassigned = computed(() => {
  const pl = byCentre.data.value;
  if (!pl || !Array.isArray(pl.columns)) return null;
  const i = pl.columns.findIndex((c) => c.key === null);
  if (i < 0) return null;
  const income = pl.income.total.amounts[i] ?? '0';
  const cost = pl.expense.total.amounts[i] ?? '0';
  const zero = (v: string) => !v || toUnits(v) === 0n;
  return zero(income) && zero(cost) ? null : { income, cost };
});
/**
 * The year-to-date line's words, each date its own whole part (Product/UX
 * ga6 S4-1: never split at a hyphen at 320 px).
 */
const ytdParts = computed(() => {
  const pl = byCentre.data.value;
  if (!pl) return [];
  const FROM = '\u0001';
  const TO = '\u0002';
  return t('dims.ytd', { from: FROM, to: TO })
    .split(/(\u0001|\u0002)/)
    .filter(Boolean)
    .map((p) =>
      p === FROM
        ? { day: day(pl.fromDate), text: '' }
        : p === TO
        ? { day: day(pl.toDate), text: '' }
        : { day: '', text: p }
    );
});
/** StateBlock's state for the dimensions' read. */
const block = computed(() => {
  if (dims.error.value) return 'error';
  return dims.data.value ? 'ready' : 'loading';
});
/** Refresh: the dimensions and their figures again. */
function refresh() {
  void dims.load();
  void byCentre.load();
}
const plLink = { name: 'profit-and-loss', query: { groupBy: 'costCenter' } };
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="dimensions">
    <PageHeader :title="t('dims.title')" :intro="t('dims.intro')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="dims.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(dims.error.value)"
      retry-focus="block"
      @retry="dims.load"
    >
      <div v-if="dims.data.value" class="space-y-4">
        <Card class="p-4 sm:p-6 space-y-3" data-test="dims-cost-centers">
          <h2 class="font-semibold text-lg">{{ t('dims.costCenters') }}</h2>
          <Notice level="note">{{ t('dims.leavesOnly') }}</Notice>
          <p
            v-if="byCentre.data.value"
            class="text-sm flex flex-wrap gap-x-3 gap-y-1"
          >
            <span data-test="dims-cc-range"
              ><template v-for="(part, k) in ytdParts" :key="k"
                ><span v-if="part.day" class="whitespace-nowrap">{{
                  part.day
                }}</span
                ><template v-else>{{ part.text }}</template></template
              ></span
            >
            <router-link class="link" :to="plLink" data-test="dims-pl-link">{{
              t('dims.toPl')
            }}</router-link>
          </p>
          <p
            v-if="unassigned"
            class="text-sm tabular-nums"
            data-test="dims-cc-unassigned"
          >
            {{
              t('dims.unassigned', {
                income: amt(unassigned.income),
                cost: amt(unassigned.cost),
              })
            }}
          </p>
          <Notice
            v-if="byCentre.error.value"
            level="attention"
            data-test="dims-cc-error"
          >
            {{ errorWords(byCentre.error.value) }}
            <template #action>
              <Button
                variant="outline"
                size="sm"
                :loading="byCentre.loading.value"
                data-test="dims-cc-retry"
                @click="byCentre.load"
                >{{ t('app.retry') }}</Button
              >
            </template>
          </Notice>
          <EmptyState v-if="!rows.length" icon="folder-open">{{
            t('dims.noCostCenters')
          }}</EmptyState>
          <ul v-else role="tree" class="space-y-1" data-test="dims-tree">
            <li
              v-for="r in rows"
              :key="r.node.name"
              role="treeitem"
              :aria-level="r.depth + 1"
              :data-name="r.node.name"
              :data-depth="r.depth"
              data-test="dims-cost-center"
              class="flex flex-wrap items-center gap-2"
              :style="{ paddingLeft: `${r.depth * 1.25}rem` }"
            >
              <span
                class="break-words"
                :class="{
                  'font-semibold': r.node.isGroup,
                  'text-text-muted line-through': r.node.disabled,
                }"
                >{{ r.node.name }}</span
              >
              <Badge
                v-if="r.node.isGroup"
                variant="outline"
                size="compact"
                data-test="dims-group"
                >{{ t('dims.group') }}</Badge
              >
              <Badge
                v-if="r.node.disabled"
                variant="default"
                size="compact"
                data-test="dims-disabled"
                >{{ t('dims.disabled') }}</Badge
              >
              <span
                v-if="byCentre.data.value && !r.node.isGroup"
                class="ms-auto flex flex-wrap gap-x-4 text-sm tabular-nums"
              >
                <span
                  >{{ t('dims.col.income') }}:
                  <span data-test="dims-cc-income">{{
                  figures.get(r.node.name)
                    ? amt(figures.get(r.node.name)!.income)
                    : '—'
                  }}</span></span
                >
                <span
                  >{{ t('dims.col.cost') }}:
                  <span data-test="dims-cc-cost">{{
                  figures.get(r.node.name)
                    ? amt(figures.get(r.node.name)!.cost)
                    : '—'
                  }}</span></span
                >
              </span>
            </li>
          </ul>
        </Card>

        <Card class="p-4 sm:p-6 space-y-3" data-test="dims-projects">
          <h2 class="font-semibold text-lg">{{ t('dims.projects') }}</h2>
          <EmptyState v-if="!projects.length" icon="folder-open">{{
            t('dims.noProjects')
          }}</EmptyState>
          <table
            v-else
            class="tbl tbl-cards"
            role="table"
            data-test="dims-project-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('dims.col.project') }}</th>
                <th role="columnheader">{{ t('dims.col.party') }}</th>
                <th role="columnheader">{{ t('dims.col.status') }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="p in projects"
                :key="p.name"
                role="row"
                :data-name="p.name"
                data-test="dims-project"
              >
                <td
                  role="cell"
                  class="break-words"
                  :class="{ 'text-text-muted line-through': p.disabled }"
                >
                  {{ p.name }}
                </td>
                <td
                  role="cell"
                  class="break-words"
                  :class="{ 'cell-none': !p.party }"
                  :data-label="t('dims.col.party')"
                >
                  <router-link
                    v-if="p.party"
                    class="link"
                    :to="{ name: 'contacts', query: { party: p.party } }"
                    >{{ p.party }}</router-link
                  >
                </td>
                <td role="cell" :data-label="t('dims.col.status')">
                  <span data-test="dims-project-status">{{
                    t(p.status === 'closed' ? 'dims.closed' : 'dims.open')
                  }}</span
                  ><template v-if="p.disabled"
                    >{{ ' '
                    }}<span data-test="dims-disabled"
                      >· {{ t('dims.disabled') }}</span
                    ></template
                  >
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      </div>
    </StateBlock>
  </main>
</template>
