<script setup lang="ts">
/**
 * Statutory forms (#32, #27): the country's own report forms (Vietnam's
 * B01a-DNN and B02-DNN under Circular 133), as the view evaluates them.
 * Choose a form and its date or period; the lines in the form's own codes
 * and labels (local, with English under), each opening its `trace`: per
 * column, the accounts (and parties) and amounts, the formula, or the
 * statement figure it was built from. Then the coverage report. While the
 * mapping is a preview, a banner says it needs local review. Read-only.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  coverageCount,
  formParams,
  formTieProblems,
  hasTrace,
  termParts,
  traceFor,
  type FormLine,
  type FormSummary,
  type StatutoryForm,
} from '../lib/reports';
import { csvFileName } from '../lib/statements';
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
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
import PeriodPicker from '../components/PeriodPicker.vue';
import CsvButton from '../components/CsvButton.vue';

const route = useRoute();
const router = useRouter();
const INDENT = ['pl-0', 'pl-0', 'pl-4', 'pl-8', 'pl-12'];
const period = usePeriod();

const list = useLoad(
  async () =>
    (
      await api.view<{ statutoryForms: { count: number; forms: FormSummary[] } }>(
        token(),
        'statutory-forms'
      )
    ).statutoryForms.forms
);
const chosen = computed<FormSummary | null>(() => {
  const forms = list.data.value ?? [];
  const id = String(route.query.form ?? '');
  return forms.find((f) => f.id === id) ?? forms.find((f) => f.applies) ?? null;
});
const asOf = ref('');
watch(
  () => period.value.to,
  (to) => (asOf.value = to),
  { immediate: true }
);

const params = (format?: string) => {
  const f = chosen.value!;
  return {
    form: f.id,
    ...formParams(f.kind, period.value.from, period.value.to),
    format,
  };
};
const form = useLoad(async () => {
  if (!chosen.value) return null;
  return (
    await api.view<{ statutoryForm: StatutoryForm }>(
      token(),
      'statutory-form',
      params()
    )
  ).statutoryForm;
});
async function csv() {
  return (
    await api.view<{ statutoryForm: StatutoryForm }>(
      token(),
      'statutory-form',
      params('csv')
    )
  ).statutoryForm.csv;
}

function setForm(id: string) {
  void router.replace({ query: { ...route.query, form: id } });
}
function applyAsOf() {
  void router.replace({ query: { ...route.query, to: asOf.value } });
}

const open = ref(new Set<string>());
function toggle(code: string) {
  const next = new Set(open.value);
  if (next.has(code)) next.delete(code);
  else next.add(code);
  open.value = next;
}
const columnText = (c: StatutoryForm['columns'][number]) =>
  c.date
    ? day(c.date)
    : c.fromDate && c.toDate
    ? `${day(c.fromDate)} – ${day(c.toDate)}`
    : '';
const termText = (term: Parameters<typeof termParts>[0]) =>
  termParts(term)
    .map((p) => t(p.key, p.params))
    .join(' · ');
/** The form's own check (B01a: 200 = 500), where it fails. */
const ties = computed(() =>
  form.data.value ? formTieProblems(form.data.value) : []
);
const columnLabel = (key: string) => {
  const c = form.data.value?.columns.find((x) => x.key === key);
  return c ? `${c.label.local} (${columnText(c)})` : key;
};
/** Scroll to and focus the figures left out (or the coverage report). */
function showLeftOut() {
  const el =
    document.getElementById('form-left-out') ??
    document.getElementById('form-coverage');
  el?.scrollIntoView({ block: 'start' });
  el?.focus();
}
const amountOf = (l: FormLine, key: string) => {
  const v = l.amounts[key];
  return v === null || v === undefined ? '' : amt(v);
};

onMounted(async () => {
  await list.load();
  await form.load();
});
watch([chosen, period], (n, o) => {
  if (n[0]?.id !== o[0]?.id || n[1].from !== o[1].from || n[1].to !== o[1].to) {
    open.value = new Set();
    void form.load();
  }
});
</script>

<template>
  <main
    class="mx-auto max-w-screen-2xl p-3 sm:p-6 space-y-4"
    data-test="statutory-forms"
  >
    <h1 class="text-2xl font-semibold">{{ t('forms.title') }}</h1>
    <Alert v-if="list.error.value" tone="error">{{ list.error.value }}</Alert>
    <Skeleton
      v-if="list.loading.value && !list.data.value"
      :label="t('app.loading')"
      :lines="2"
    />

    <div v-if="list.data.value" class="flex flex-wrap items-end gap-4">
      <div class="space-y-1 min-w-0 max-w-full">
        <Label for="form-choice">{{ t('forms.choose') }}</Label>
        <!-- A form's name is long: the select takes the width there is. -->
        <Select
          id="form-choice"
          class="w-full max-w-full"
          :model-value="chosen?.id ?? ''"
          data-test="form-choice"
          @update:model-value="setForm"
        >
          <option
            v-for="f in list.data.value"
            :key="f.id"
            :value="f.id"
            :disabled="!f.applies"
          >
            {{ f.name.local
            }}{{ f.applies ? '' : ` (${t('forms.notApplies')})` }}
          </option>
        </Select>
      </div>
      <PeriodPicker
        v-if="chosen?.kind === 'period'"
        :from="period.from"
        :to="period.to"
      />
      <form
        v-else-if="chosen"
        class="flex flex-wrap items-end gap-2"
        data-test="as-of"
        @submit.prevent="applyAsOf"
      >
        <div class="space-y-1">
          <Label for="form-as-of">{{ t('forms.asOf') }}</Label>
          <Input
            id="form-as-of"
            v-model="asOf"
            type="date"
            size="sm"
            class="tnum"
          />
        </div>
        <Button variant="outline" size="sm" type="submit">{{
          t('period.apply')
        }}</Button>
      </form>
      <CsvButton
        v-if="chosen"
        :fetch-csv="csv"
        :file-name="
          csvFileName(
            chosen.id,
            chosen.kind === 'period' ? period.from : null,
            period.to
          )
        "
      />
    </div>

    <Alert v-if="form.error.value" tone="error">{{ form.error.value }}</Alert>
    <Skeleton
      v-if="form.loading.value && !form.data.value"
      :label="t('app.loading')"
      :lines="6"
    />
    <template v-if="form.data.value">
      <!-- The mapping is not reviewed yet: said first, in both languages. -->
      <Alert
        v-if="form.data.value.form.status === 'preview'"
        tone="warn"
        data-test="form-preview"
      >
        <p class="font-semibold">{{ t('forms.preview') }}</p>
        <p v-if="form.data.value.form.statusNote" class="mt-1">
          {{ form.data.value.form.statusNote }}
        </p>
      </Alert>

      <!-- The form's own check does not tie: said before the form. -->
      <Alert v-if="ties.length" tone="error" data-test="form-tie">
        <p class="font-semibold">{{ t('forms.tie.title') }}</p>
        <p v-for="p in ties" :key="p.column" class="mt-1">
          {{
            t('forms.tie.line', {
              column: columnLabel(p.column),
              left: p.left.code,
              leftAmount: amt(p.left.amount),
              right: p.right.code,
              rightAmount: amt(p.right.amount),
              difference: amt(p.difference),
            })
          }}
        </p>
        <button
          type="button"
          class="link mt-1"
          data-test="form-tie-left-out"
          @click="showLeftOut"
        >
          {{
            form.data.value.leftOut.length
              ? t('forms.tie.seeLeftOut', {
                  count: form.data.value.leftOut.length,
                })
              : t('forms.tie.seeCoverage')
          }}
        </button>
      </Alert>

      <header class="space-y-1">
        <h2 class="text-xl font-semibold" lang="vi">
          {{ form.data.value.form.name.local }}
        </h2>
        <p class="text-text-muted" lang="en">
          {{ form.data.value.form.name.en }}
        </p>
        <p class="text-sm text-text-muted">
          {{ form.data.value.form.basis }} · {{ form.data.value.currency }}
        </p>
      </header>

      <Card
        tabindex="0"
        as="div"
        class="overflow-x-auto"
        data-test="form-panel"
      >
        <table
          class="tbl tbl-cards tbl-cards-wide"
          role="table"
          data-test="form-lines"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" class="cell-account">
                {{ t('forms.col.line') }}
              </th>
              <th role="columnheader">{{ t('forms.col.code') }}</th>
              <th role="columnheader">{{ t('forms.col.note') }}</th>
              <th
                v-for="c in form.data.value.columns"
                :key="c.key"
                class="num"
                role="columnheader"
              >
                <span class="th-wrap" lang="vi">{{ c.label.local }}</span>
                <span class="th-wrap block text-xs font-normal" lang="en">{{
                  c.label.en
                }}</span>
                <span class="th-wrap block text-xs font-normal">{{
                  columnText(c)
                }}</span>
              </th>
              <th role="columnheader">
                <span class="sr-only">{{ t('forms.col.trace') }}</span>
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <template v-for="l in form.data.value.lines" :key="l.code">
              <tr
                role="row"
                :class="{
                  'font-semibold': l.level <= 1 || l.top,
                  'bg-surface-subtle': l.top,
                  'text-text-muted': l.memo,
                }"
                :data-code="l.code"
                data-test="form-line"
              >
                <td role="cell" class="cell-account">
                  <span
                    class="block"
                    :class="INDENT[Math.min(l.level, INDENT.length - 1)]"
                  >
                    <span lang="vi">{{ l.label.local }}</span>
                    <span
                      class="block text-xs font-normal text-text-muted"
                      lang="en"
                      >{{ l.label.en }}</span
                    >
                  </span>
                </td>
                <td
                  class="whitespace-nowrap tnum"
                  role="cell"
                  :data-label="t('forms.col.code')"
                >
                  {{ l.code }}
                </td>
                <td
                  :class="{ 'cell-none': !l.note }"
                  role="cell"
                  :data-label="t('forms.col.note')"
                >
                  {{ l.note ?? '' }}
                </td>
                <td
                  v-for="c in form.data.value.columns"
                  :key="c.key"
                  class="num"
                  :class="{ 'cell-none': amountOf(l, c.key) === '' }"
                  role="cell"
                  :data-label="c.label.local"
                >
                  {{ amountOf(l, c.key) }}
                </td>
                <td role="cell" :class="{ 'cell-none': !hasTrace(l) }">
                  <Button
                    v-if="hasTrace(l)"
                    variant="outline"
                    size="sm"
                    :aria-expanded="open.has(l.code)"
                    :aria-controls="`trace-${l.code}`"
                    data-test="trace-toggle"
                    @click="toggle(l.code)"
                  >
                    {{
                      open.has(l.code)
                        ? t('forms.hideTrace')
                        : t('forms.showTrace')
                    }}
                  </Button>
                </td>
              </tr>
              <!-- Where the figure comes from, column by column. -->
              <tr
                v-if="open.has(l.code)"
                :id="`trace-${l.code}`"
                role="row"
                class="trace-row"
                data-test="trace"
              >
                <td
                  role="cell"
                  :colspan="form.data.value.columns.length + 4"
                  class="bg-surface-subtle"
                >
                  <div class="space-y-3 py-1 max-w-3xl">
                    <p class="text-sm font-semibold">
                      {{ t('forms.traceOf', { code: l.code }) }}
                    </p>
                    <div
                      v-for="c in form.data.value.columns"
                      :key="c.key"
                      class="space-y-1"
                      :data-column="c.key"
                    >
                      <p class="text-sm font-semibold">
                        <span lang="vi">{{ c.label.local }}</span>
                        ({{ columnText(c) }}): {{ amountOf(l, c.key) || '—' }}
                      </p>
                      <template v-if="traceFor(l, c.key)">
                        <p
                          v-if="traceFor(l, c.key)!.formula"
                          class="text-sm tnum"
                          data-test="trace-formula"
                        >
                          {{ t('forms.formula', { formula: traceFor(l, c.key)!.formula! }) }}
                        </p>
                        <p
                          v-if="traceFor(l, c.key)!.statement"
                          class="text-sm"
                          data-test="trace-statement"
                        >
                          {{
                            t('forms.fromStatement', {
                              statement: t(`forms.statement.${traceFor(l, c.key)!.statement}`),
                              path: traceFor(l, c.key)!.path ?? '',
                              value: amt(traceFor(l, c.key)!.value ?? ''),
                            })
                          }}
                        </p>
                        <p
                          v-if="traceFor(l, c.key)!.none"
                          class="text-sm"
                          data-test="trace-none"
                        >
                          {{ t('forms.none', { reason: traceFor(l, c.key)!.none! }) }}
                        </p>
                        <div
                          v-for="(x, k) in traceFor(l, c.key)!.terms ?? []"
                          :key="k"
                          class="text-sm"
                          data-test="trace-term"
                        >
                          <p class="text-text-muted">{{ termText(x.term) }}</p>
                          <p v-if="!x.accounts.length" class="text-text-muted">
                            {{ t('forms.noAccounts') }}
                          </p>
                          <ul v-else class="space-y-0.5">
                            <li
                              v-for="(a, m) in x.accounts"
                              :key="m"
                              class="flex flex-wrap justify-between gap-x-4"
                              data-test="trace-account"
                            >
                              <span class="break-words min-w-0"
                                >{{ a.account
                                }}<template v-if="a.party"
                                  >{{ ' · ' }}{{ a.party }}</template
                                ></span
                              >
                              <span class="tnum">{{ amt(a.amount) }}</span>
                            </li>
                          </ul>
                        </div>
                      </template>
                    </div>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </Card>

      <!-- Coverage: accounts no line takes, or takes twice, or on one side. -->
      <Card
        id="form-coverage"
        tabindex="-1"
        class="p-4 space-y-2"
        data-test="form-coverage"
      >
        <h2 class="font-semibold text-lg">{{ t('forms.coverage.title') }}</h2>
        <p v-if="!coverageCount(form.data.value)" class="text-sm">
          {{ t('forms.coverage.ok') }}
        </p>
        <template
          v-for="kind in (['unmapped', 'overlapping', 'oneSided'] as const)"
          :key="kind"
        >
          <div
            v-if="form.data.value.coverage[kind].length"
            :data-coverage="kind"
          >
            <p class="text-sm font-semibold">
              {{
                t(`forms.coverage.${kind}`, {
                  count: form.data.value.coverage[kind].length,
                })
              }}
            </p>
            <ul class="text-sm list-disc pl-5">
              <li v-for="a in form.data.value.coverage[kind]" :key="a.account">
                {{ a.account }}
              </li>
            </ul>
          </div>
        </template>
        <div
          v-if="form.data.value.leftOut.length"
          id="form-left-out"
          tabindex="-1"
          data-coverage="leftOut"
        >
          <p class="text-sm font-semibold">
            {{
              t('forms.coverage.leftOut', {
                count: form.data.value.leftOut.length,
              })
            }}
          </p>
          <ul class="text-sm list-disc pl-5">
            <li
              v-for="(a, i) in form.data.value.leftOut"
              :key="i"
              class="break-words"
            >
              {{ a.account }} · {{ a.column }}: {{ amt(a.balance) }}
            </li>
          </ul>
        </div>
      </Card>
    </template>
  </main>
</template>
