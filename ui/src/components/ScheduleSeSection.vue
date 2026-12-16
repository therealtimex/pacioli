<script setup lang="ts">
/**
 * issue 177 (task us3; Product/UX us3 ask 1): self-employment tax so far,
 * at the bottom of the Schedule C page, read only and with its own read
 * (`GET /api/view/schedule-se-preview`, get_schedule_se_preview).
 *
 * - The figures from this business's line 31 to the company's today, in
 *   us6's figures grid, so a label that wraps keeps its amount on the
 *   right (S3-1); net earnings under $400, or no profit, in words.
 * - An account on no Schedule C line: "Not final" first, with a way to the
 *   sheet's list, and no words that there is no tax.
 * - Form 1040-ES's dates, "Passed" and "Next" by the company's today (the
 *   server's), in every state, a loss included (Q4).
 * - What it leaves out: closed, its summary naming the first two and the
 *   count (Q2).
 * - Not in the print or the CSV. The page's link near the top comes to
 *   the heading (S2-1).
 */
import { computed, onMounted, watch } from 'vue';
import { session, t } from '../lib/session';
import { amt, day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { errorWords } from '../lib/pageState';
import { reportState } from '../lib/reportPage';
import {
  percentWords,
  SCHEDULE_SE_HEADING,
  SE_NAMED_FIRST,
  seFigures,
  seKey,
  seOutcomeKey,
  yearEnded,
  type ScheduleSe,
} from '../lib/scheduleSe';
import Badge from './ui/Badge.vue';
import StateBlock from './ui/StateBlock.vue';

const props = defineProps<{ year: string }>();

const view = useLoad<ScheduleSe>(async () => {
  const out = await api.view<{ scheduleSe: ScheduleSe }>(
    token(),
    'schedule-se-preview',
    { year: props.year }
  );
  return out.scheduleSe;
});
const se = computed(() => view.data.value);
const block = computed(() =>
  reportState({ data: view.data.value, error: view.error.value })
);
onMounted(view.load);
watch(
  () => props.year,
  () => void view.load()
);

const ended = computed(() =>
  yearEnded(props.year, se.value?.estimatedTax.today ?? today())
);
const money = (v: string) => amt(v, se.value?.currency);
const percent = (v: string) => percentWords(v, session.lang);
const figures = computed(() => (se.value ? seFigures(se.value) : []));
/** A figure's label, with the year's own rate and limit in it. */
function label(k: string) {
  const r = se.value!.rates;
  if (k === 'line31') return t(seKey('fig.line31', ended.value));
  return t(`scheduleC.se.fig.${k}`, {
    rate: percent(
      k === 'net'
        ? r.netEarnings
        : k === 'medicare'
        ? r.medicare
        : r.socialSecurity
    ),
    limit: money(r.wageBase),
  });
}
const outcome = computed(() => {
  const s = se.value;
  const key = s && seOutcomeKey(s, ended.value);
  return s && key
    ? t(key, {
        year: s.year,
        amount: s.netEarnings === null ? '' : money(s.netEarnings),
        floor: money(s.rates.floor),
      })
    : '';
});
const itemName = (item: string) => t(`scheduleC.se.outName.${item}`);
const leftOut = computed(() => {
  const items = se.value?.leavesOut ?? [];
  return t('scheduleC.se.leavesOut', {
    items: items
      .slice(0, SE_NAMED_FIRST)
      .map((x) => itemName(x.item))
      .join(', '),
    n: Math.max(items.length - SE_NAMED_FIRST, 0),
  });
});

/** The sheet's list of accounts on no line: focus its heading. */
function toUnplaced() {
  const el = document.getElementById('schedule-c-unmapped-title');
  el?.scrollIntoView({ block: 'start' });
  el?.focus();
}
</script>

<template>
  <section
    class="schedule-se space-y-2"
    :aria-labelledby="SCHEDULE_SE_HEADING"
    data-test="schedule-se"
  >
    <h2
      :id="SCHEDULE_SE_HEADING"
      class="text-lg font-semibold"
      tabindex="-1"
      data-test="schedule-se-title"
    >
      {{ t(seKey('title', ended), { year }) }}
    </h2>
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <div v-if="se" class="space-y-3">
        <p class="text-sm text-text-muted" data-test="schedule-se-period">
          {{
            t('scheduleC.se.period', {
              from: day(se.fromDate),
              to: day(se.asOf),
            })
          }}
        </p>
        <p
          v-if="se.unplaced"
          class="text-sm font-semibold text-status-warn-fg"
          data-test="schedule-se-not-final"
        >
          {{ t('scheduleC.se.notFinal', { n: se.unplaced.accounts }) }}
          <button
            type="button"
            class="link font-normal"
            data-test="schedule-se-to-list"
            @click="toUnplaced"
          >
            {{ t('scheduleC.se.toList') }}
          </button>
        </p>
        <dl
          v-if="figures.length"
          class="schedule-se-figures text-sm"
          data-test="schedule-se-figures"
        >
          <template v-for="[k, v] in figures" :key="k">
            <dt :class="{ 'schedule-se-tax': k === 'tax' }">{{ label(k) }}</dt>
            <dd
              class="tnum"
              :class="{ 'schedule-se-tax': k === 'tax' }"
              :data-test="`schedule-se-${k}`"
            >
              {{ money(v) }}
            </dd>
          </template>
        </dl>
        <p v-if="outcome" data-test="schedule-se-outcome">{{ outcome }}</p>

        <div class="space-y-1">
          <h3 id="schedule-se-dates" class="font-semibold">
            {{ t('scheduleC.se.datesTitle', { year: se.year }) }}
          </h3>
          <table
            class="tbl schedule-se-dates"
            aria-labelledby="schedule-se-dates"
            data-test="schedule-se-dates"
          >
            <thead>
              <tr>
                <th scope="col">{{ t('scheduleC.se.col.payment') }}</th>
                <th scope="col">{{ t('scheduleC.se.col.due') }}</th>
                <th scope="col">{{ t('scheduleC.se.col.state') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="d in se.estimatedTax.dates"
                :key="d.payment"
                :data-state="d.state"
              >
                <th scope="row" class="th-row whitespace-nowrap">
                  {{ t(`scheduleC.se.payment.${d.payment}`) }}
                </th>
                <td class="whitespace-nowrap">{{ day(d.due) }}</td>
                <td>
                  <Badge v-if="d.state === 'next'" variant="info">{{
                    t('scheduleC.se.state.next')
                  }}</Badge>
                  <span v-else class="text-text-muted">{{
                    t(`scheduleC.se.state.${d.state}`)
                  }}</span>
                </td>
              </tr>
            </tbody>
          </table>
          <p class="text-sm text-text-muted">
            {{ t('scheduleC.se.datesNote') }}
          </p>
        </div>

        <details data-test="schedule-se-leaves-out">
          <summary class="link cursor-pointer text-sm">{{ leftOut }}</summary>
          <ul class="mt-2 list-disc space-y-1 pl-5 text-sm">
            <li v-for="x in se.leavesOut" :key="x.item" :data-item="x.item">
              {{ t(`scheduleC.se.out.${x.item}`) }}
            </li>
          </ul>
          <p class="mt-2 text-xs text-text-muted">
            {{
              t('scheduleC.se.source', {
                year: se.year,
                checked: day(se.source.checkedOn),
              })
            }}
          </p>
        </details>
      </div>
    </StateBlock>
  </section>
</template>

<style>
/* S3-1: as the 1099 figures: the amounts keep their column. */
.schedule-se dl.schedule-se-figures {
  display: grid;
  grid-template-columns: minmax(0, max-content) max-content;
  row-gap: 0.125rem;
}
.schedule-se dl.schedule-se-figures dd {
  /* The space between is padding, so the tax's rule is one line. */
  padding-left: 1.5rem;
  text-align: right;
}
.schedule-se dl.schedule-se-figures .schedule-se-tax {
  border-top: 1px solid var(--color-border);
  padding-top: 0.25rem;
  font-weight: 600;
}
.schedule-se table.schedule-se-dates {
  width: auto;
}
</style>
