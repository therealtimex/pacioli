<script setup lang="ts">
/**
 * #93, `#/budgets/projects?projects=…&projects=…&budgets=…` (in Reports,
 * from Budgets; lib/projectComparison.ts). Read-only: projects side by
 * side, e.g. an event across years. Per income and expense account, each
 * project's budget ("no budget" when none), actual, actual as % of budget
 * and, from the second project on, the change in actual from the one
 * before; each section's total and the net. The figures are the view's,
 * as `get_project_comparison` gives them; Download CSV is the same.
 * - Projects are chosen, ordered and removed here; every project is
 *   offered, closed and disabled ones too (past events are the point).
 * - Two budgets of overlapping years naming a project (409): the page says
 *   so and asks which budgets to count.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  budgetsConflictOf,
  budgetsText,
  changePercentText,
  defaultTicked,
  comparisonCsvName,
  comparisonParams,
  MAX_PROJECTS,
  moved,
  namesFromQuery,
  percentText,
  SECTIONS,
  type BudgetsConflict,
  type ProjectComparison,
  type ProjectFigures,
} from '../lib/projectComparison';
import { filterOptions, readDimensions } from '../lib/dimensions';
import type { BudgetSummary } from '../lib/budgets';
import { ApiError } from '../lib/api';
import { session, t } from '../lib/session';
import { amt } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import CsvButton from '../components/CsvButton.vue';

usePageTitle(() => t('projects.title'));
const route = useRoute();
const router = useRouter();

const chosen = computed(() => namesFromQuery(route.query.projects));
const budgetsChosen = computed(() => namesFromQuery(route.query.budgets));

/** Every project, closed and disabled ones marked. */
const all = ref<{ name: string; disabled: boolean; status: string }[]>([]);
const allLoaded = ref(false);
const budgetList = ref<BudgetSummary[]>([]);
onMounted(async () => {
  try {
    all.value = filterOptions(
      readDimensions(
        await api.view<Record<string, unknown>>(token(), 'dimensions')
      )
    ).projects;
  } catch {
    /* the picker stays empty; the address still works */
  }
  allLoaded.value = true;
});
const addable = computed(() =>
  all.value.filter((p) => !chosen.value.includes(p.name))
);
const markOf = (name: string) => {
  const p = all.value.find((x) => x.name === name);
  return p
    ? [
        p.status === 'closed' ? t('dims.closed') : '',
        p.disabled ? t('dims.disabled') : '',
      ]
        .filter(Boolean)
        .join(', ')
    : '';
};

function setProjects(list: string[]) {
  void router.replace({
    query: { ...route.query, projects: list.length ? list : undefined },
  });
}
function setBudgets(list: string[]) {
  void router.replace({
    query: { ...route.query, budgets: list.length ? list : undefined },
  });
}
const adding = ref('');
function add(name: string) {
  if (name && chosen.value.length < MAX_PROJECTS)
    setProjects([...chosen.value, name]);
  adding.value = '';
}

const comparison = useLoad<{
  data: ProjectComparison | null;
  conflict: BudgetsConflict | null;
}>(async () => {
  if (!chosen.value.length) return { data: null, conflict: null };
  try {
    const data = await api.view<ProjectComparison>(
      token(),
      'project-comparison',
      comparisonParams(chosen.value, budgetsChosen.value)
    );
    return { data, conflict: null };
  } catch (err) {
    const conflict =
      err instanceof ApiError && err.status === 409
        ? budgetsConflictOf(err.details)
        : null;
    if (!conflict) throw err;
    if (!budgetList.value.length)
      budgetList.value = (
        await api.view<{ budgets: BudgetSummary[] }>(token(), 'budgets', {})
      ).budgets;
    return { data: null, conflict };
  }
});
const c = computed(() => comparison.data.value?.data ?? null);
const conflict = computed(() => comparison.data.value?.conflict ?? null);
async function csv() {
  return (
    await api.view<ProjectComparison>(
      token(),
      'project-comparison',
      comparisonParams(chosen.value, budgetsChosen.value, 'csv')
    )
  ).csv;
}
/**
 * The budgets to count, as ticked: those counted so far less the two that
 * overlap (lib defaultTicked).
 */
const ticked = ref<string[]>([]);
watch(conflict, (x) => {
  if (x)
    ticked.value = defaultTicked(
      budgetList.value.map((b) => b.name),
      budgetsChosen.value,
      x
    );
});
function toggle(name: string, on: boolean) {
  ticked.value = on
    ? [...ticked.value, name]
    : ticked.value.filter((b) => b !== name);
}

const empty = computed(
  () =>
    c.value && !c.value.income.accounts.length && !c.value.expense.accounts.length
);
/** Columns per project: budget, actual, % (and the change, from the 2nd). */
const spanOf = (i: number) => (i === 0 ? 3 : 5);
const budgetText = (f: ProjectFigures) =>
  f.budget === null ? t('projects.noBudget') : amt(f.budget);
const dash = '—';

watch(
  () => JSON.stringify([chosen.value, budgetsChosen.value]),
  () => void comparison.load(),
  { immediate: true }
);
</script>

<template>
  <main
    class="mx-auto max-w-screen-2xl p-3 sm:p-6 space-y-4"
    data-test="projects"
  >
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('projects.title') }}</h1>
      <p class="text-text-muted">{{ t('projects.intro') }}</p>
      <p class="text-sm">
        <router-link class="link" :to="{ name: 'budgets' }">{{
          t('projects.toBudgets')
        }}</router-link>
      </p>
    </div>

    <section
      class="space-y-2"
      :aria-label="t('projects.chosen')"
      data-test="projects-picker"
    >
      <h2 class="text-lg font-semibold">{{ t('projects.chosen') }}</h2>
      <p v-if="!chosen.length" class="text-sm text-text-muted">
        {{ t('projects.pick') }}
      </p>
      <ol v-else class="flex flex-wrap gap-2">
        <li
          v-for="(name, i) in chosen"
          :key="name"
          class="flex items-center gap-1 rounded border border-border px-2 py-1"
          :data-project="name"
          data-test="projects-chosen"
        >
          <span class="tnum text-text-muted">{{ i + 1 }}.</span>
          <span class="break-words">{{ name }}</span>
          <span v-if="markOf(name)" class="text-xs text-text-muted"
            >({{ markOf(name) }})</span
          >
          <Button
            variant="ghost"
            size="sm"
            :disabled="i === 0"
            :aria-label="t('projects.earlier', { project: name })"
            data-test="projects-up"
            @click="setProjects(moved(chosen, name, -1))"
            >↑</Button
          >
          <Button
            variant="ghost"
            size="sm"
            :disabled="i === chosen.length - 1"
            :aria-label="t('projects.later', { project: name })"
            data-test="projects-down"
            @click="setProjects(moved(chosen, name, 1))"
            >↓</Button
          >
          <Button
            variant="ghost"
            size="sm"
            :aria-label="t('projects.remove', { project: name })"
            data-test="projects-remove"
            @click="setProjects(chosen.filter((x) => x !== name))"
            >×</Button
          >
        </li>
      </ol>
      <div
        v-if="addable.length && chosen.length < MAX_PROJECTS"
        class="space-y-1 max-w-sm"
      >
        <Label for="projects-add">{{ t('projects.add') }}</Label>
        <Select
          id="projects-add"
          :model-value="adding"
          data-test="projects-add"
          @update:model-value="add"
        >
          <option value="">{{ t('projects.addChoose') }}</option>
          <option v-for="p in addable" :key="p.name" :value="p.name">
            {{ markOf(p.name) ? `${p.name} (${markOf(p.name)})` : p.name }}
          </option>
        </Select>
      </div>
      <EmptyState
        v-if="allLoaded && !all.length && !chosen.length"
        data-test="projects-none"
      >
        {{ t('projects.none') }}
      </EmptyState>
    </section>

    <p class="text-sm text-text-muted" data-test="projects-help">
      {{ t('projects.help') }}
    </p>

    <Alert v-if="comparison.error.value" tone="error">{{
      comparison.error.value
    }}</Alert>
    <Skeleton
      v-if="comparison.loading.value && !comparison.data.value"
      :label="t('app.loading')"
      :lines="4"
    />

    <Card v-if="conflict" class="p-3 space-y-2" data-test="projects-conflict">
      <Alert tone="warn">{{
        t('projects.conflict', {
          project: conflict.project,
          budgets: conflict.budgets.join(', '),
        })
      }}</Alert>
      <fieldset class="space-y-1">
        <legend class="font-semibold">{{ t('projects.whichBudgets') }}</legend>
        <p class="text-sm text-text-muted" data-test="projects-unticked">
          {{ t('projects.unticked') }}
        </p>
        <label
          v-for="b in budgetList"
          :key="b.name"
          class="flex items-center gap-2"
        >
          <input
            type="checkbox"
            :checked="ticked.includes(b.name)"
            :data-budget="b.name"
            data-test="projects-budget"
            @change="toggle(b.name, ($event.target as HTMLInputElement).checked)"
          />
          <span class="break-words">{{ b.name }}</span>
        </label>
      </fieldset>
      <Button
        :disabled="!ticked.length"
        data-test="projects-budgets-apply"
        @click="setBudgets(ticked)"
        >{{ t('projects.countThese') }}</Button
      >
    </Card>

    <template v-if="c">
      <div class="flex flex-wrap items-center gap-3">
        <p
          v-if="budgetsChosen.length"
          class="text-sm"
          data-test="projects-budgets-counted"
        >
          {{ t('projects.counted', { budgets: c.budgets.join(', ') }) }}
          {{ ' ' }}
          <button
            type="button"
            class="link"
            data-test="projects-budgets-all"
            @click="setBudgets([])"
          >
            {{ t('projects.countAll') }}
          </button>
        </p>
        <CsvButton
          :fetch-csv="csv"
          :file-name="comparisonCsvName(c.projects)"
        />
      </div>
      <EmptyState v-if="empty" data-test="projects-rows-none">
        {{ t('projects.noRows') }}
      </EmptyState>
      <Card
        v-else
        tabindex="0"
        as="div"
        class="overflow-x-auto"
        role="region"
        :aria-label="t('projects.frame')"
      >
        <table
          class="tbl tbl-cards tbl-cards-wide tbl-sticky"
          role="table"
          data-test="projects-table"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" rowspan="2" class="cell-account">
                {{ t('budgets.account') }}
              </th>
              <th
                v-for="(p, i) in c.projects"
                :key="p"
                role="columnheader"
                class="text-center"
                :colspan="spanOf(i)"
              >
                {{ p }}
              </th>
            </tr>
            <tr role="row">
              <template v-for="(p, i) in c.projects" :key="p">
                <th role="columnheader" class="num">
                  {{ t('budgets.figure.budget') }}
                </th>
                <th role="columnheader" class="num">
                  {{ t('budgets.figure.actual') }}
                </th>
                <th role="columnheader" class="num">
                  {{ t('projects.percent') }}
                </th>
                <template v-if="i > 0">
                  <th role="columnheader" class="num">
                    {{ t('projects.change', { previous: c.projects[i - 1] }) }}
                  </th>
                  <th role="columnheader" class="num">
                    {{ t('projects.changePercent') }}
                  </th>
                </template>
              </template>
            </tr>
          </thead>
          <tbody
            v-for="s in SECTIONS"
            :key="s"
            role="rowgroup"
            :data-section="s"
          >
            <tr role="row" class="bg-surface-subtle" data-kind="section">
              <td
                role="cell"
                class="cell-account font-semibold"
                :colspan="1 + c.projects.reduce((n, _, i) => n + spanOf(i), 0)"
              >
                {{ t(`projects.section.${s}`) }}
              </td>
            </tr>
            <tr
              v-for="r in [
                ...c[s].accounts.map((a) => ({
                  key: a.account,
                  label: a.account,
                  own: a.postedOnGroup,
                  total: false,
                  projects: a.projects,
                })),
                {
                  key: '\u0000total',
                  label: t(`projects.total.${s}`),
                  own: false,
                  total: true,
                  projects: c[s].total.projects,
                },
              ]"
              :key="r.key"
              role="row"
              :class="{ 'font-semibold': r.total }"
              :data-account="r.total ? undefined : r.label"
              :data-total="r.total ? s : undefined"
              data-test="projects-row"
            >
              <td role="cell" class="cell-account">
                <span class="inline-block break-words">{{ r.label }}</span>
                <span
                  v-if="r.own"
                  class="block text-xs text-text-muted font-normal"
                  >{{ t('budgets.ownRow') }}</span
                >
              </td>
              <template v-for="(f, i) in r.projects" :key="f.project">
                <td
                  role="cell"
                  class="num"
                  :data-label="`${f.project} · ${t('budgets.figure.budget')}`"
                  :data-project="f.project"
                  data-test="projects-budget-cell"
                >
                  <span
                    :class="{ 'text-xs text-text-muted': f.budget === null }"
                    >{{ budgetText(f) }}</span
                  >
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="`${f.project} · ${t('budgets.figure.actual')}`"
                  data-test="projects-actual-cell"
                >
                  {{ amt(f.actual) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="`${f.project} · ${t('projects.percent')}`"
                  data-test="projects-percent-cell"
                >
                  {{ percentText(f.percentOfBudget, session.lang) ?? dash }}
                </td>
                <template v-if="i > 0">
                  <td
                    role="cell"
                    class="num"
                    :data-label="`${f.project} · ${t('projects.change', {
                      previous: c.projects[i - 1],
                    })}`"
                    data-test="projects-change-cell"
                  >
                    {{ f.change ? amt(f.change.amount) : dash }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="`${f.project} · ${t(
                      'projects.changePercent'
                    )}`"
                    data-test="projects-change-percent-cell"
                  >
                    {{
                      changePercentText(
                        f.change?.percent ?? null,
                        session.lang
                      ) ?? dash
                    }}
                  </td>
                </template>
              </template>
            </tr>
          </tbody>
          <tbody role="rowgroup" data-section="net">
            <tr
              role="row"
              class="font-semibold bg-surface-subtle"
              data-total="net"
              data-test="projects-row"
            >
              <td role="cell" class="cell-account">
                {{ t('projects.net') }}
              </td>
              <template v-for="(f, i) in c.net.projects" :key="f.project">
                <td
                  role="cell"
                  class="num"
                  :data-label="`${f.project} · ${t('budgets.figure.budget')}`"
                  data-test="projects-budget-cell"
                >
                  <span
                    :class="{ 'text-xs text-text-muted': f.budget === null }"
                    >{{ budgetText(f) }}</span
                  >
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="`${f.project} · ${t('budgets.figure.actual')}`"
                  data-test="projects-actual-cell"
                >
                  {{ amt(f.actual) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="`${f.project} · ${t('projects.percent')}`"
                >
                  {{ percentText(f.percentOfBudget, session.lang) ?? dash }}
                </td>
                <template v-if="i > 0">
                  <td
                    role="cell"
                    class="num"
                    :data-label="`${f.project} · ${t('projects.change', {
                      previous: c.projects[i - 1],
                    })}`"
                  >
                    {{ f.change ? amt(f.change.amount) : dash }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="`${f.project} · ${t(
                      'projects.changePercent'
                    )}`"
                  >
                    {{
                      changePercentText(
                        f.change?.percent ?? null,
                        session.lang
                      ) ?? dash
                    }}
                  </td>
                </template>
              </template>
            </tr>
          </tbody>
        </table>
      </Card>
      <section
        class="text-sm space-y-1"
        :aria-label="t('projects.budgetsTitle')"
        data-test="projects-budgets"
      >
        <h2 class="font-semibold">{{ t('projects.budgetsTitle') }}</h2>
        <ul class="space-y-0.5">
          <li
            v-for="p in c.budgetsByProject ?? []"
            :key="p.project"
            class="break-words"
            :data-project="p.project"
            data-test="projects-budgets-of"
          >
            {{
              p.budgets.length
                ? t('projects.budgetsOf', {
                    project: p.project,
                    budgets: budgetsText(p),
                  })
                : t('projects.budgetsNone', { project: p.project })
            }}
          </li>
        </ul>
      </section>
      <p class="text-sm text-text-muted" data-test="projects-note">
        {{ t('projects.whole') }}
      </p>
    </template>
  </main>
</template>
