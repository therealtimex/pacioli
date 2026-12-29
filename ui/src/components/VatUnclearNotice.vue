<script setup lang="ts">
/**
 * Issue 427: what can't be told of filed returns, month by month: its name, a
 * short line and the way to the question on that month's own page. With several
 * months the server's words are folded; on paper they are open.
 */
import { computed } from 'vue';
import { periodName } from '../lib/carLimit';
import { amt } from '../lib/format';
import { hasOwnerMenu } from '../lib/nav';
import { isOwnerSignIn, session, t } from '../lib/session';
import {
  saidWords,
  unclearMonths,
  type UnclearMonth,
  type VatReturnIssue,
} from '../lib/vatReturn';

const props = defineProps<{ issue: VatReturnIssue; several: boolean }>();

const months = computed(() => unclearMonths(props.issue) ?? []);
const dong = (x: string | undefined) => amt((x ?? '0').replace('-', ''), 'VND');
const named = (period: string) => periodName(period, session.lang, t);
const name = (x: UnclearMonth) => named(x.period);
const toOpen = (x: UnclearMonth) => x.record ?? x.period;
/** Of late papers there is more to say: what it is, what to do, and why. */
const full = (x: UnclearMonth) =>
  (x.kind === 'late' ? x.say.map((s) => [s]) : [x.say]).map((say) =>
    saidWords(say, session.lang, (n) => amt(n, 'VND'), !hasOwnerMenu())
  );
const short = (x: UnclearMonth) =>
  t(`vatReturn.unclear.${x.kind}`, {
    ...{ vat: dong(x.vat), shown: dong(x.shown), filed: dong(x.filed) },
    ...{ period: name(x), record: named(toOpen(x)) },
  });
/** The question is on that month's page; only the owner can answer it. */
const asks = (x: UnclearMonth) => (isOwnerSignIn() ? x.asks : undefined);
</script>

<template>
  <ul class="space-y-3">
    <li
      v-for="x in months"
      :key="x.period"
      class="space-y-1"
      data-test="vat-unclear-month"
      :data-period="x.period"
    >
      <p class="font-semibold">{{ name(x) }}</p>
      <template v-if="several">
        <p data-test="vat-unclear-short">{{ short(x) }}</p>
        <p v-if="x.hasBills" data-test="vat-unclear-bills">
          {{ t('vatReturn.unclear.bills') }}
        </p>
        <details data-print-open>
          <summary class="cursor-pointer">
            {{ t('vatReturn.unclear.details') }}
            <span class="sr-only">{{ name(x) }}</span>
          </summary>
          <p v-for="(line, k) in full(x)" :key="k" class="mt-1">{{ line }}</p>
        </details>
      </template>
      <template v-else>
        <p v-for="(line, k) in full(x)" :key="k" data-test="vat-unclear-full">
          {{ line }}
        </p>
      </template>
      <router-link
        v-if="x.opens"
        :to="{
          name: 'vat-return',
          query: { period: toOpen(x), ...(asks(x) ? { ask: asks(x) } : {}) },
        }"
        class="link inline-block"
        data-test="vat-unclear-open"
        >{{
          t(
            asks(x)
              ? `vatReturn.unclear.ask${x.asks}`
              : 'vatReturn.issue.openReturn',
            { period: named(toOpen(x)) }
          )
        }}</router-link
      >
    </li>
  </ul>
</template>
