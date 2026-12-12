<script setup lang="ts">
/**
 * task k113 (issue 113 C7; m113 FU 1, c113 FU 5): on the approval page of a
 * cooperative's members' capital entry or an indivisible asset's disposal,
 * the checks the server made at the request (agent-tools/coopChecks.ts),
 * each put into the page's words from its figures. Display only: they stop
 * nothing and aren't part of what is signed. A check this page doesn't know
 * shows the server's English words as they are. Product/UX Q6: Above
 * first, then Check this and Not checked, Within last; more than three
 * within lines are folded behind a disclosure.
 */
import { computed, ref } from 'vue';
import { t } from '../lib/session';
import { amt, day, num } from '../lib/format';
import Badge from './ui/Badge.vue';
import {
  COOP_ARTICLES,
  arrangeCoopChecks,
  coopBadge,
  coopCheckName,
  coopCheckWords,
  percentShown,
  type CoopCheck,
  type CoopCheckName,
} from '../lib/cooperative';

const props = defineProps<{
  checks: CoopCheck[];
  currency?: string | null;
}>();

const shown = () => ({
  amt: (v: string) => amt(v, props.currency),
  day: (iso: string) => day(iso),
  pct: (p: string) => percentShown(p, num),
  whole: (n: number) => `${num(n)}%`,
});
const VARIANT = {
  above: 'danger',
  listed: 'warning',
  notChecked: 'info',
  within: 'success',
  clear: 'success',
} as const;
const arranged = computed(() => arrangeCoopChecks(props.checks));
const open = ref(false);
const list = computed(() =>
  open.value
    ? [...arranged.value.shown, ...arranged.value.folded]
    : arranged.value.shown
);
const articles = (c: CoopCheck) =>
  COOP_ARTICLES[c.check as CoopCheckName] ?? null;
/** The page's words, or null: the server's own words then. */
const words = (c: CoopCheck) => coopCheckWords(c, t, shown());
</script>

<template>
  <section
    class="rounded-md border border-border p-3 space-y-3"
    data-test="coop-checks"
    aria-labelledby="coop-checks-title"
  >
    <div class="space-y-1">
      <h3 id="coop-checks-title" class="font-semibold">
        {{ t('coop.check.title') }}
      </h3>
      <p class="text-sm text-text-muted" data-test="coop-checks-intro">
        {{ t('coop.check.intro') }}
      </p>
    </div>
    <ul class="space-y-3">
      <li
        v-for="(c, i) in list"
        :key="`${c.check}-${i}`"
        class="space-y-1 min-w-0"
        data-test="coop-check"
        :data-check="c.check"
        :data-status="c.status"
      >
        <p class="flex flex-wrap items-center gap-2">
          <span class="font-medium break-words">{{ coopCheckName(c, t) }}</span>
          <Badge
            v-if="coopBadge(c)"
            size="compact"
            :variant="VARIANT[coopBadge(c)!]"
            data-test="coop-check-status"
            :data-badge="coopBadge(c)"
            >{{ t(`coop.check.status.${coopBadge(c)}`) }}</Badge
          >
        </p>
        <p v-if="words(c)" class="break-words" data-test="coop-check-words">
          {{ words(c) }}
        </p>
        <p v-else class="break-words" lang="en" data-test="coop-check-words">
          {{ c.words }}
        </p>
        <p
          v-if="articles(c)"
          class="text-xs text-text-muted break-words"
          data-test="coop-check-source"
        >
          {{ t('coop.check.rule', { articles: articles(c)! }) }}
        </p>
      </li>
    </ul>
    <button
      v-if="arranged.folded.length"
      type="button"
      class="link text-sm"
      :aria-expanded="open"
      data-test="coop-checks-fold"
      @click="open = !open"
    >
      {{ t('coop.check.withinFold', { count: arranged.folded.length }) }}
    </button>
  </section>
</template>
