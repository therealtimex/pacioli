<script setup lang="ts">
/**
 * #93, `#/budgets/projects?projects=…&projects=…&budgets=…` (in Reports,
 * from Budgets; lib/projectComparison.ts). Read-only: projects side by
 * side, e.g. an event across years. Per income and expense account, each
 * project's budget ("no budget" when none), actual, actual as % of budget
 * and, from the second project on, the change in actual from the one
 * before; each section's total and the net. The figures are the view's,
 * as `get_project_comparison` gives them.
 * - Projects are chosen, ordered (oldest first) and removed here; every
 *   project is offered, closed and disabled ones too. Focus stays on the
 *   picker after each action (S3 3).
 * - v2 (S2-1): two budgets of overlapping years naming a project (409): a
 *   choice of one between just those budgets, per overlap; the others
 *   always count. "Choose again" clears the choice.
 * - v2 (S2-2): one Change column per later project ("+1,440.00 ·
 *   +20.0%"), its heading wrapping; from 1024 px the frame opens scrolled
 *   to its end, so the newest project sits by the Account column.
 * - v2 (S2-3): below 640 px one card per account, its figures grouped by
 *   project (the name once, then budget · actual · %, then the change).
 * - Under the table: the budgets summed for each project (lead), the
 *   note. Download CSV gives the table as shown (S4). Print: the table
 *   alone, smaller (S3 6).
 *
 * Task ga3 (G3 area 3, issue 146): the Report template. PageHeader (the
 * title, the intro and the Budgets link; back to Reports; with a
 * comparison, Download CSV in its actions); the project picker stays the
 * page's own section; the comparison's read in StateBlock (a failure in
 * words, Try again; no income or expense row its empty state); the help
 * and the budgets counted are notes. The table and its print are as
 * before.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  budgetsConflictOf,
  budgetsFromPicks,
  andList,
  budgetsText,
  budgetYear,
  changeCell,
  changePercentText,
  comparisonCsvName,
  amountText,
  comparisonParams,
  frameStart,
  MAX_PROJECTS,
  moved,
  namesFromQuery,
  percentText,
  picksOf,
  SECTIONS,
  sideBySideCsv,
  signedAmount,
  type BudgetsConflict,
  type ProjectComparison,
  type ProjectFigures,
} from '../lib/projectComparison';
import { filterOptions, readDimensions } from '../lib/dimensions';
import { ApiError } from '../lib/api';
import { session, t } from '../lib/session';
import { amt, dateRange } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import FieldError from '../components/ui/FieldError.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import CsvButton from '../components/CsvButton.vue';

usePageTitle(() => t('projects.title'));
const route = useRoute();
const router = useRouter();

const chosen = computed(() => namesFromQuery(route.query.projects));
const budgetsChosen = computed(() => namesFromQuery(route.query.budgets));

/** Every project, closed and disabled ones marked. */
const all = ref<{ name: string; disabled: boolean; status: string }[]>([]);
const allLoaded = ref(false);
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

/** Focus an element by selector once the address's change is drawn (S3 3). */
async function focusAfter(selector: () => string | null) {
  await nextTick();
  await nextTick();
  const sel = selector();
  const el = sel
    ? globalThis.document?.querySelector?.<HTMLElement>(sel) ?? null
    : null;
  el?.focus?.();
}
/** A name inside a quoted attribute selector. */
const esc = (v: string) => v.replace(/["\\]/g, '\\$&');
const chipSel = (name: string, test: string) =>
  `[data-project="${esc(name)}"] [data-test="${test}"]`;

async function setProjects(list: string[]) {
  await router.replace({
    query: { ...route.query, projects: list.length ? list : undefined },
  });
}
async function setBudgets(list: string[]) {
  await router.replace({
    query: { ...route.query, budgets: list.length ? list : undefined },
  });
}
async function move(name: string, by: -1 | 1) {
  const list = moved(chosen.value, name, by);
  await setProjects(list);
  const i = list.indexOf(name);
  // The same arrow while it still works, else the other one.
  const atEnd = by < 0 ? i === 0 : i === list.length - 1;
  const same = by < 0 ? 'projects-up' : 'projects-down';
  const other = by < 0 ? 'projects-down' : 'projects-up';
  void focusAfter(() => chipSel(name, atEnd ? other : same));
}
async function remove(name: string) {
  const i = chosen.value.indexOf(name);
  const list = chosen.value.filter((x) => x !== name);
  await setProjects(list);
  const next = list[i] ?? list[i - 1];
  void focusAfter(() =>
    next ? chipSel(next, 'projects-remove') : '#projects-add'
  );
}
const adding = ref('');
async function add(name: string) {
  adding.value = '';
  if (!name || chosen.value.length >= MAX_PROJECTS) return;
  await setProjects([...chosen.value, name]);
  // v3 (S4 3): stay on the Add list while it is there; the chip after the last.
  void focusAfter(() =>
    globalThis.document?.querySelector?.('#projects-add')
      ? '#projects-add'
      : `[data-test="projects-chosen"][data-project="${esc(name)}"]`
  );
}

/** A comparison of these projects, or the budgets' conflict to settle. */
async function compare(names: string[]) {
  try {
    const data = await api.view<ProjectComparison>(
      token(),
      'project-comparison',
      comparisonParams(names, budgetsChosen.value)
    );
    return { data, conflict: null };
  } catch (err) {
    const conflict =
      err instanceof ApiError && err.status === 409
        ? budgetsConflictOf(err.details)
        : null;
    if (!conflict) throw err;
    return { data: null, conflict };
  }
}
/**
 * Product/UX ga3 ask 4 S3-2: the names in the address no project has (a
 * stale link after a rename), from the view's NOT_FOUND issues, one per
 * name, at `projects[i]`.
 */
function unknownProjects(err: unknown, names: string[]): string[] {
  const e = err as {
    code?: unknown;
    details?: { issues?: { field?: unknown; message?: unknown }[] };
  } | null;
  const issues = e?.details?.issues;
  if (!e || e.code !== 'NOT_FOUND' || !Array.isArray(issues)) return [];
  return issues.flatMap((x) => {
    const at = /^projects\[(\d+)\]$/.exec(String(x.field));
    return at && /does not exist/.test(String(x.message)) && names[+at[1]]
      ? [names[+at[1]]]
      : [];
  });
}
/** The chosen names no project has: marked at their place, left out. */
const unknown = ref<string[]>([]);
const comparison = useLoad<{
  data: ProjectComparison | null;
  conflict: BudgetsConflict | null;
}>(async () => {
  unknown.value = [];
  if (!chosen.value.length) return { data: null, conflict: null };
  try {
    return await compare(chosen.value);
  } catch (err) {
    const missing = unknownProjects(err, chosen.value);
    if (!missing.length) throw err;
    unknown.value = missing;
    void focusAfter(
      () => `[data-test="projects-chosen"][data-project="${esc(missing[0])}"]`
    );
    const rest = chosen.value.filter((n) => !missing.includes(n));
    return rest.length ? await compare(rest) : { data: null, conflict: null };
  }
});
const c = computed(() => comparison.data.value?.data ?? null);
const conflict = computed(() => comparison.data.value?.conflict ?? null);

/** S2-1: one pick per overlap, as the address had it. */
const picks = ref<(string | null)[]>([]);
/** v3 (S4 2): "Choose again" keeps the counted budgets selected. */
const lastCounted = ref<string[]>([]);
const focusChoice = ref(false);
watch(conflict, async (x) => {
  picks.value = x
    ? picksOf(
        x.overlaps,
        budgetsChosen.value.length ? budgetsChosen.value : lastCounted.value
      )
    : [];
  if (!x || !focusChoice.value) return;
  focusChoice.value = false;
  await nextTick();
  const radios = [
    ...(globalThis.document?.querySelectorAll?.(
      '[data-test="projects-budget"]'
    ) ?? []),
  ] as HTMLInputElement[];
  (radios.find((r) => r.checked) ?? radios[0])?.focus?.();
});
async function chooseAgain() {
  lastCounted.value = (c.value?.overlaps ?? [])
    .map((o) => o.counted)
    .filter((b): b is string => Boolean(b));
  focusChoice.value = true;
  await setBudgets([]);
}
const allPicked = computed(
  () => picks.value.length > 0 && picks.value.every(Boolean)
);
/** The counted line appears with the new answer: focus it then (S3 3). */
const focusCounted = ref(false);
async function countPicks() {
  focusCounted.value = true;
  await setBudgets(budgetsFromPicks(picks.value));
}
const overlapYear = (o: { budgets: { fromDate: string; toDate: string }[] }) =>
  [...new Set(o.budgets.map(budgetYear))].join(', ');

/** S4: the page's CSV is the table as shown. */
function csv(): Promise<string> {
  return Promise.resolve(
    c.value
    ? sideBySideCsv(c.value, {
        account: t('budgets.account'),
        budget: t('budgets.figure.budget'),
        actual: t('budgets.figure.actual'),
        percent: t('projects.percent'),
        change: (previous) => t('projects.change', { previous }),
        changePercent: t('projects.changePercent'),
        totalIncome: t('projects.total.income'),
        totalExpense: t('projects.total.expense'),
        net: t('projects.net'),
        budgetsSummed: t('projects.budgetsSummed'),
      })
    : ''
  );
}

const empty = computed(
  () =>
    c.value && !c.value.income.accounts.length && !c.value.expense.accounts.length
);
/** Columns per project: budget, actual, % (and the change, from the 2nd). */
/** The comparison's read; no income or expense row: its empty state. */
const block = computed(() =>
  reportState(
    { data: comparison.data.value, error: comparison.error.value },
    !!empty.value
  )
);
const spanOf = (i: number) => (i === 0 ? 3 : 4);
/** ui r137: a figure, a negative with a true minus (as the change column). */
const figure = (v: string) => amountText(v, (x) => amt(x));
const budgetText = (f: ProjectFigures) =>
  f.budget === null ? t('projects.noBudget') : figure(f.budget);
const dash = '—';
const pct = (f: ProjectFigures) =>
  percentText(f.percentOfBudget, session.lang) ?? dash;
const change = (f: ProjectFigures) =>
  f.change ? changeCell(f.change, (v) => amt(v), session.lang) : dash;

/** S2-3: a card's lines; no budget and no % are said, not dashed. */
const cardFigures = (f: ProjectFigures) =>
  f.budget === null
    ? t('projects.figuresNoBudget', { actual: figure(f.actual) })
    : t('projects.figuresLine', {
        budget: figure(f.budget),
        actual: figure(f.actual),
        percent: pct(f),
      });
const cardChange = (
  ch: NonNullable<ProjectFigures['change']>,
  previous: string
) => {
  const amount = signedAmount(ch.amount, (v) => amt(v));
  const percent = changePercentText(ch.percent, session.lang);
  return percent
    ? t('projects.changeLine', { previous, amount, percent })
    : t('projects.changeLineAmount', { previous, amount });
};

/** The rows of a section: its accounts, then its total. */
const rowsOf = (s: (typeof SECTIONS)[number]) =>
  c.value
    ? [
        ...c.value[s].accounts.map((a) => ({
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
          projects: c.value[s].total.projects,
        },
      ]
    : [];

/** S2-2: from 1024 px the frame opens at its end (the newest project). */
const frame = ref<{ $el?: HTMLElement } | null>(null);
watch(c, async (x) => {
  if (!x) return;
  await nextTick();
  if (focusCounted.value) {
    focusCounted.value = false;
    globalThis.document
      ?.querySelector?.<HTMLElement>('[data-test="projects-budgets-counted"]')
      ?.focus?.();
  }
  // v3 (S3 1): at its end wherever the table shows (from 640 px).
  const el = frame.value?.$el;
  if (el)
    el.scrollLeft = frameStart(
      globalThis.innerWidth ?? 0,
      el.scrollWidth,
      el.clientWidth
    );
  onFrameScroll();
});
/** v3 (S4 1): scrolled from its start, a fade by the Account column. */
const scrolled = ref(false);
function onFrameScroll() {
  scrolled.value = (frame.value?.$el?.scrollLeft ?? 0) > 0;
}

watch(
  () => JSON.stringify([chosen.value, budgetsChosen.value]),
  () => void comparison.load(),
  { immediate: true }
);
</script>

<template>
  <main
    class="pc-page mx-auto max-w-screen-2xl p-3 sm:p-6 space-y-4"
    data-test="projects"
  >
    <PageHeader :title="t('projects.title')" :back="reportsBack()">
      <template #intro
        >{{ t('projects.intro') }}{{ ' '
        }}<router-link
          class="link pc-noprint"
          :to="{ name: 'budgets' }"
          data-test="projects-to-budgets"
          >{{ t('projects.toBudgets') }}</router-link
        ></template
      >
      <template v-if="c" #actions>
        <CsvButton
          class="pc-noprint"
          :fetch-csv="csv"
          :file-name="comparisonCsvName(c.projects)"
        />
      </template>
    </PageHeader>

    <section
      class="space-y-2 pc-noprint"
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
          tabindex="-1"
          :data-project="name"
          data-test="projects-chosen"
        >
          <span class="tnum text-text-muted">{{ i + 1 }}.</span>
          <span class="break-words">{{ name }}</span>
          <span v-if="markOf(name)" class="text-xs text-text-muted"
            >({{ markOf(name) }})</span
          >
          <FieldError
            v-if="unknown.includes(name)"
            field="projects"
            data-test="projects-unknown"
            >{{ t('projects.unknown') }}</FieldError
          >
          <Button
            class="pc-arrow"
            variant="ghost"
            size="sm"
            :disabled="i === 0"
            :aria-label="t('projects.earlier', { project: name })"
            data-test="projects-up"
            @click="move(name, -1)"
            >↑</Button
          >
          <Button
            class="pc-arrow"
            variant="ghost"
            size="sm"
            :disabled="i === chosen.length - 1"
            :aria-label="t('projects.later', { project: name })"
            data-test="projects-down"
            @click="move(name, 1)"
            >↓</Button
          >
          <Button
            variant="ghost"
            size="sm"
            :aria-label="t('projects.remove', { project: name })"
            data-test="projects-remove"
            @click="remove(name)"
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
        {{ ' ' }}
        <router-link class="link" to="/dimensions">{{
          t('projects.noneLink')
        }}</router-link>
      </EmptyState>
    </section>

    <Notice level="note" data-test="projects-help">{{
      t('projects.help')
    }}</Notice>

    <StateBlock
      v-if="chosen.length > unknown.length"
      :state="block"
      :rows="4"
      :error="errorWords(comparison.error.value)"
      retry-focus="block"
      @retry="comparison.load"
    >
      <template #empty
        ><span data-test="projects-rows-none">{{
          t('projects.noRows')
        }}</span></template
      >
      <div class="space-y-4">
        <Card
          v-if="conflict"
          class="p-3 space-y-3 pc-noprint"
          data-test="projects-conflict"
        >
          <Notice level="attention" data-test="projects-conflict-words">{{
            t('projects.conflict', {
              project: conflict.project,
              budgets: andList(
                conflict.overlaps[0]?.budgets.map((b) => b.name) ??
                  conflict.budgets,
                session.lang
              ),
              year: conflict.overlaps[0]
                ? overlapYear(conflict.overlaps[0])
                : '',
            })
          }}</Notice>
          <fieldset
            v-for="(o, k) in conflict.overlaps"
            :key="o.budgets.map((b) => b.name).join('\u0000')"
            class="space-y-1"
            data-test="projects-overlap"
          >
            <legend class="font-semibold">
              {{
                t(
                  o.budgets.length === 2
                    ? 'projects.overlap.two'
                    : 'projects.overlap.many',
                  {
                    project: andList(o.projects, session.lang),
                    year: overlapYear(o),
                    count: String(o.budgets.length),
                  }
                )
              }}
            </legend>
            <label
              v-for="b in o.budgets"
              :key="b.name"
              class="flex items-center gap-2"
            >
              <input
                type="radio"
                :name="`projects-overlap-${k}`"
                :value="b.name"
                :checked="picks[k] === b.name"
                :data-budget="b.name"
                data-test="projects-budget"
                @change="picks[k] = b.name"
              />
              <span class="break-words"
                >{{ b.name }}
                <span v-if="b.fromDate" class="text-text-muted text-sm">{{
                  dateRange(b.fromDate, b.toDate)
                }}</span></span
              >
            </label>
          </fieldset>
          <Button
            :disabled="!allPicked"
            data-test="projects-budgets-apply"
            @click="countPicks"
            >{{ t('projects.countThese') }}</Button
          >
        </Card>

        <template v-if="c">
          <Notice
            v-if="c.overlaps?.length"
            level="note"
            class="pc-noprint"
            tabindex="-1"
            data-test="projects-budgets-counted"
          >
            {{
              t('projects.counted', {
                budgets: c.overlaps.map((o) => o.counted).join(', '),
              })
            }}
            {{ ' ' }}
            <button
              type="button"
              class="link"
              data-test="projects-budgets-again"
              @click="chooseAgain"
            >
              {{ t('projects.chooseAgain') }}
            </button>
          </Notice>
          <template v-if="!empty">
            <!-- From 640 px: the table, its Account column sticky. -->
            <Card
              ref="frame"
              tabindex="0"
              as="div"
              class="pc-frame overflow-x-auto hidden sm:block"
              :class="{ 'pc-scrolled': scrolled }"
              role="region"
              :aria-label="t('projects.frame')"
              data-test="projects-frame"
              @scroll.passive="onFrameScroll"
            >
              <table
                class="tbl tbl-sticky pc-table"
                role="table"
                data-test="projects-table"
              >
                <thead role="rowgroup">
                  <tr role="row">
                    <th
                      role="columnheader"
                      rowspan="2"
                      class="cell-account pc-stick"
                    >
                      {{ t('budgets.account') }}
                    </th>
                    <th
                      v-for="(p, i) in c.projects"
                      :key="p"
                      role="columnheader"
                      class="text-center th-wrap"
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
                      <th v-if="i > 0" role="columnheader" class="num th-wrap">
                        <span class="block">{{ t('projects.changeFrom') }}</span
                        >{{ ' '
                        }}<span class="block">{{ c.projects[i - 1] }}</span>
                      </th>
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
                      class="font-semibold"
                      :colspan="
                        1 + c.projects.reduce((n, _, i) => n + spanOf(i), 0)
                      "
                    >
                      <span class="sticky-label">{{
                        t(`projects.section.${s}`)
                      }}</span>
                    </td>
                  </tr>
                  <tr
                    v-for="r in rowsOf(s)"
                    :key="r.key"
                    role="row"
                    :class="{ 'font-semibold': r.total }"
                    :data-account="r.total ? undefined : r.label"
                    :data-total="r.total ? s : undefined"
                    data-test="projects-row"
                  >
                    <td role="cell" class="cell-account pc-stick">
                      <span class="inline-block break-words">{{
                        r.label
                      }}</span>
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
                        :data-project="f.project"
                        data-test="projects-budget-cell"
                      >
                        <span
                          :class="{
                            'text-xs text-text-muted': f.budget === null,
                          }"
                          >{{ budgetText(f) }}</span
                        >
                      </td>
                      <td
                        role="cell"
                        class="num"
                        data-test="projects-actual-cell"
                      >
                        {{ figure(f.actual) }}
                      </td>
                      <td
                        role="cell"
                        class="num"
                        data-test="projects-percent-cell"
                      >
                        {{ pct(f) }}
                      </td>
                      <td
                        v-if="i > 0"
                        role="cell"
                        class="num whitespace-nowrap"
                        data-test="projects-change-cell"
                      >
                        {{ change(f) }}
                      </td>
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
                    <td role="cell" class="cell-account pc-stick">
                      {{ t('projects.net') }}
                    </td>
                    <template v-for="(f, i) in c.net.projects" :key="f.project">
                      <td
                        role="cell"
                        class="num"
                        data-test="projects-budget-cell"
                      >
                        <span
                          :class="{
                            'text-xs text-text-muted': f.budget === null,
                          }"
                          >{{ budgetText(f) }}</span
                        >
                      </td>
                      <td
                        role="cell"
                        class="num"
                        data-test="projects-actual-cell"
                      >
                        {{ figure(f.actual) }}
                      </td>
                      <td role="cell" class="num">{{ pct(f) }}</td>
                      <td
                        v-if="i > 0"
                        role="cell"
                        class="num whitespace-nowrap"
                      >
                        {{ change(f) }}
                      </td>
                    </template>
                  </tr>
                </tbody>
              </table>
            </Card>

            <!-- Below 640 px: one card per account, grouped by project. -->
            <div class="space-y-3 sm:hidden" data-test="projects-cards">
              <template v-for="s in [...SECTIONS, 'net' as const]" :key="s">
                <h2 v-if="s !== 'net'" class="text-lg font-semibold">
                  {{ t(`projects.section.${s}`) }}
                </h2>
                <Card
                  v-for="r in s === 'net'
                    ? [
                        {
                          key: 'net',
                          label: t('projects.net'),
                          own: false,
                          total: true,
                          projects: c.net.projects,
                        },
                      ]
                    : rowsOf(s)"
                  :key="`${s}:${r.key}`"
                  class="p-3 space-y-2"
                  :data-account="r.total ? undefined : r.label"
                  :data-total="r.total ? s : undefined"
                  data-test="projects-card"
                >
                  <h3 class="font-semibold break-words">{{ r.label }}</h3>
                  <div
                    v-for="(f, i) in r.projects"
                    :key="f.project"
                    class="text-sm"
                    :data-project="f.project"
                    data-test="projects-card-project"
                  >
                    <p class="font-semibold break-words">{{ f.project }}</p>
                    <p
                      class="tnum break-words"
                      data-test="projects-card-figures"
                    >
                      {{ cardFigures(f) }}
                    </p>
                    <p
                      v-if="i > 0 && f.change"
                      class="tnum break-words text-text-muted"
                      data-test="projects-card-change"
                    >
                      {{ cardChange(f.change, c.projects[i - 1]) }}
                    </p>
                  </div>
                </Card>
              </template>
            </div>
          </template>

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
      </div>
    </StateBlock>
  </main>
</template>

<style>
/* S3 1: the Account column stays in view when the table scrolls sideways
   (from 640 px): the first heading and each row's first cell; a section's
   name is a sticky span inside its wide cell. Task gp3 (gp1 follow-up 2):
   the shared rule does it (`tbl-sticky`, with its 1 px edge, and
   `sticky-label` for a section's name, styles.css); `pc-stick` marks the
   cells for the fade and for print. */
/* v3 (S4 1): scrolled from its start, a soft fade just right of the
   sticky Account column, so a figure cut there reads as cut. */
@media (min-width: 640px) {
  .pc-frame.pc-scrolled .pc-table .pc-stick::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    right: -1.25rem;
    width: 1.25rem;
    pointer-events: none;
    background: linear-gradient(to right, var(--color-surface), transparent);
  }
  .pc-frame.pc-scrolled .pc-table tr.bg-surface-subtle > .pc-stick::after {
    background: linear-gradient(
      to right,
      var(--color-surface-subtle),
      transparent
    );
  }
}
/* S3 4: a disabled arrow reads as unavailable, not as a pressable button. */
.pc-arrow.ui-btn:disabled,
.pc-arrow.ui-btn:disabled:hover {
  border-color: transparent;
  background: transparent;
  opacity: 0.35;
}
/* S3 6: printed, the table alone across the page, smaller; no menu,
   picker or buttons; the cards' layout never. */
@media print {
  .pc-page {
    page: pc-landscape;
  }
  body:has(.pc-page) .sidebar,
  body:has(.pc-page) header.bar,
  .pc-page .pc-noprint {
    display: none !important;
  }
  body:has(.pc-page) .shell-with-side {
    display: block !important;
  }
  .pc-page {
    max-width: none !important;
    padding: 0 !important;
  }
  .pc-page .pc-frame {
    display: block !important;
    overflow: visible !important;
    border: 0;
  }
  .pc-page [data-test='projects-cards'] {
    display: none !important;
  }
  .pc-page .pc-table {
    font-size: 7.5pt;
    width: 100%;
  }
  .pc-page .pc-table th,
  .pc-page .pc-table td {
    padding: 0.15rem 0.3rem;
  }
  .pc-page .cell-account {
    min-width: 0;
  }
  .pc-page .pc-table :is(th, td),
  .pc-page .sticky-label {
    position: static !important;
    box-shadow: none !important;
  }
  .pc-page .pc-stick::after {
    display: none !important;
  }
}
/* Issue 202: a named page, for this table only. A bare @page sets the paper
   of every page in the app (testDesign refuses it). */
@page pc-landscape {
  size: A4 landscape;
  margin: 10mm;
}
</style>
