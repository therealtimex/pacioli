<script setup lang="ts">
/**
 * Issue 239 round 4: the cash flow page's second tab, "From profit to
 * cash" (view `cash-bridge`, get_cash_bridge): the profit, each step that
 * moved it, and the change in cash, as the statement's own figures.
 *
 * Product/UX's answer to the sketch:
 * - Q1: a tab of the cash flow page (`view=bridge` in the address); the
 *   bar keeps the period and the page leaves Compare out here (it stays in
 *   the address for the statement);
 * - S3-2: the sentence is the page's language, built from the answer's
 *   parts (lib/why.ts), never the tool's English;
 * - Q4: a bar on each step only, decoration (aria-hidden), its width a
 *   share of the largest step; the figure, with its sign, says it;
 * - each step has "why?": the drivers page, against the previous period;
 * - a tie that fails is the page's stop;
 * - S3-1: in Vietnam, no B03 lines here: a foot line on how B03 differs,
 *   and a link to the forms page's B03 for the same dates (where this
 *   sign-in may open it).
 * A table from 640 px; under it, the step and its figure stack.
 */
import { computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { session, t, isNamedApprover } from '../lib/session';
import { amt } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { errorWords } from '../lib/pageState';
import { reportState } from '../lib/reportPage';
import { redirectFor } from '../lib/credentials';
import {
  barWidth,
  bridgeSentence,
  stepHasDrivers,
  stepLabel,
  whyLink,
  type Bridge,
} from '../lib/why';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import StateBlock from './ui/StateBlock.vue';

/** The address's dates, or '' (then the view picks the year so far). */
const props = defineProps<{ from: string; to: string }>();
const route = useRoute();

const bridge = useLoad(async () =>
  api.view<{ cashBridge: Bridge; b03Form: string | null }>(
    token(),
    'cash-bridge',
    { from: props.from || undefined, to: props.to || undefined }
  )
);
watch(
  () => [props.from, props.to],
  () => void bridge.load(),
  { immediate: true }
);
const b = computed(() => bridge.data.value?.cashBridge ?? null);
const block = computed(() =>
  reportState({ data: bridge.data.value, error: bridge.error.value })
);
const sentence = computed(() =>
  b.value
    ? bridgeSentence(
        b.value,
        session.lang,
        session.companyView?.reportingPack === 'us-nonprofit',
        t
      )
    : ''
);
const steps = computed(() => b.value?.steps ?? []);
const label = (s: { line: string; label: string }) =>
  stepLabel(s.line, s.label, t);
const mayOpen = (page: string) =>
  !redirectFor(session.role, isNamedApprover(), page);
/** A step's drivers, against the previous period (Product/UX: always). */
const stepWhy = (line: string) =>
  whyLink(
    {
      subject: `step:${line}`,
      from: b.value?.fromDate ?? props.from,
      to: b.value?.toDate ?? props.to,
      base: 'previousPeriod',
    },
    { via: 'cf', back: route.query }
  );
const signOf = (v: string) => (v.startsWith('-') ? -1 : /[1-9]/.test(v) ? 1 : 0);
const b03 = computed(() => {
  const form = bridge.data.value?.b03Form ?? null;
  return form
    ? {
        form,
        to: mayOpen('statutory-forms')
          ? {
              name: 'statutory-forms',
              query: {
                form,
                from: b.value?.fromDate ?? props.from,
                to: b.value?.toDate ?? props.to,
              },
            }
          : null,
      }
    : null;
});
</script>

<template>
  <div class="space-y-4" data-test="cash-bridge">
    <Notice v-if="b && !b.ties.steps" level="stop" data-test="bridge-broken">{{
      t('bridge.stepsBroken', { difference: amt(b.ties.difference) })
    }}</Notice>
    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(bridge.error.value)"
      @retry="bridge.load"
    >
      <div v-if="b" class="space-y-4">
        <p class="max-w-prose" data-test="bridge-sentence">{{ sentence }}</p>
        <Notice
          v-if="b.startDiffers"
          level="note"
          data-test="bridge-start-differs"
          >{{
            t('bridge.startDiffers', {
              start: amt(b.startDiffers.bridgeStart),
              pl: amt(b.startDiffers.profitAndLossNetProfit),
            })
          }}</Notice
        >
        <Card
          as="div"
          class="overflow-x-auto box-hug box-hug-sm"
          role="region"
          tabindex="0"
          :aria-label="t('bridge.tab.bridge')"
          data-test="bridge-frame"
        >
          <table
            class="tbl tbl-cards w-full"
            role="table"
            data-test="bridge-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" class="cell-account">
                  {{ t('bridge.col.step') }}
                </th>
                <th role="columnheader" class="num">
                  {{ t('bridge.col.amount') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                role="row"
                class="font-semibold bg-surface-subtle"
                data-kind="start"
                data-test="bridge-row"
              >
                <td role="cell" class="cell-account">
                  {{ t('cf.netProfit') }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('bridge.col.amount')"
                >
                  {{ amt(b.start.amount) }}
                </td>
              </tr>
              <tr
                v-for="s in steps"
                :key="s.line"
                role="row"
                :class="{ 'font-semibold': s.kind === 'subtotal' }"
                :data-kind="s.kind"
                :data-line="s.line"
                data-test="bridge-row"
              >
                <td role="cell" class="cell-account">
                  <div class="sm:flex sm:items-center sm:gap-3">
                    <details
                      v-if="s.kind === 'step' && s.accounts.length"
                      class="min-w-0 sm:flex-1"
                      data-test="bridge-accounts"
                    >
                      <summary class="cursor-pointer">{{ label(s) }}</summary>
                      <ul
                        class="mt-1 space-y-0.5 text-sm text-text-muted pl-4"
                        :aria-label="t('bridge.accounts')"
                      >
                        <li
                          v-for="a in s.accounts"
                          :key="a.account"
                          class="flex justify-between gap-3"
                        >
                          <span class="break-words">{{ a.label }}</span>
                          <span class="num whitespace-nowrap">{{
                            amt(a.amount)
                          }}</span>
                        </li>
                      </ul>
                    </details>
                    <span v-else class="min-w-0 sm:flex-1">{{ label(s) }}</span>
                    <!-- Q4: decoration; the figure says it. -->
                    <span
                      v-if="s.kind === 'step'"
                      aria-hidden="true"
                      class="
                        block
                        h-1.5
                        mt-1
                        sm:mt-0 sm:w-32 sm:flex-shrink-0
                        rounded
                        bg-surface-subtle
                      "
                      data-test="bridge-bar"
                      ><span
                        class="block h-1.5 rounded"
                        :class="
                          signOf(s.amount) < 0
                            ? 'bg-status-danger-fg'
                            : 'bg-status-success-fg'
                        "
                        :style="{ width: barWidth(s.amount, steps) }"
                    /></span>
                  </div>
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('bridge.col.amount')"
                >
                  {{ amt(s.amount) }}
                  <router-link
                    v-if="stepHasDrivers(s) && mayOpen('why')"
                    :to="stepWhy(s.line)"
                    class="link text-sm font-normal ml-2"
                    :aria-label="
                      t('why.stepLinkLabel', {
                        step: label(s),
                        amount: amt(s.amount),
                      })
                    "
                    data-test="bridge-why"
                    >{{ t('why.stepLink') }}</router-link
                  >
                </td>
              </tr>
              <tr
                role="row"
                class="font-bold bg-surface-subtle"
                data-kind="end"
                data-test="bridge-row"
              >
                <td role="cell" class="cell-account">
                  {{ t('cf.netChange') }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('bridge.col.amount')"
                >
                  {{ amt(b.end.amount) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <p
          v-if="b03"
          class="text-sm text-text-muted max-w-prose"
          data-test="bridge-b03"
        >
          {{ t('bridge.vn.note') }}
          <router-link
            v-if="b03.to"
            :to="b03.to"
            class="link"
            data-test="bridge-b03-link"
            >{{ t('bridge.vn.link', { form: b03.form }) }}</router-link
          >
        </p>
      </div>
    </StateBlock>
  </div>
</template>
