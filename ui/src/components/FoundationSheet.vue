<script setup lang="ts">
/**
 * issue 105 piece 105-7 (task f105; Product/UX words-105-7): a private
 * foundation's year on one sheet, three cards: the minimum distribution
 * (105-5) with its warnings, the month-end investment values (105-3a) and
 * the grants (105-2c) with each one's history when opened.
 *
 * Read only: the page (pages/Foundation.vue) loads the views and owns the
 * owner's values form, which goes in the `month-form` slot under its month;
 * the sheet emits `record` (a month's "Record values", or "Change values"
 * with `change`) and `history` (a grant's history button). The preparer's
 * figures card goes in the `figures` slot, under the distribution
 * (PRODUCTUX-2 S2-1).
 */
import { computed } from 'vue';
import { amt as formatAmt } from '../lib/format';
import {
  distributionWords,
  entryWords,
  grantLine,
  grantsHeadline,
  monthWords,
  recordedWords,
  warningWords,
} from '../lib/foundation';
import type {
  DistributionView,
  GrantDetail,
  GrantsView,
  ValuesView,
  Words,
} from '../lib/foundation';
import { session, t, tn } from '../lib/session';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Skeleton from './ui/Skeleton.vue';

const props = defineProps<{
  distribution: DistributionView | null;
  /** The distribution's refusal or failure, in words. */
  distributionError?: string;
  values: ValuesView | null;
  valuesError?: string;
  grants: GrantsView | null;
  grantsError?: string;
  /** The owner's sign-in: "Record values" and the owner's grant words. */
  owner?: boolean;
  /** A viewer's sign-in: the viewer's words for a rejected commitment. */
  viewer?: boolean;
  /**
   * A year the company wasn't a foundation in (PRODUCTUX-3 S3-3): Grants
   * only, which lists grants to date.
   */
  grantsOnly?: boolean;
  /** The signed-in name, for "Recorded by you". */
  me?: string | null;
  /** The month whose form is open (its asOf). */
  recording?: string;
  /** The grants whose history is open, and the histories loaded. */
  open?: string[];
  details?: Record<string, GrantDetail | string>;
}>();
const emit = defineEmits<{
  (e: 'record', asOf: string, change: boolean): void;
  (e: 'history', grant: string): void;
}>();

const w = computed<Words>(() => ({
  t,
  tn,
  amt: (v: string) => formatAmt(v),
  lang: session.lang,
}));
const dist = computed(() =>
  props.distribution ? distributionWords(props.distribution, w.value) : null
);
const warnings = computed(() =>
  props.distribution ? warningWords(props.distribution, w.value) : []
);
const grantsLine = computed(() =>
  props.grants ? grantsHeadline(props.grants, w.value) : ''
);
const isOpen = (g: string) => (props.open ?? []).includes(g);
/** A month with a field to fill or a value to change. */
const needsOrHas = (m: ValuesView['months'][number]) =>
  m.accounts.some((a) => a.held || a.fairValue !== null);
const detail = (g: string) => props.details?.[g];
/** The history list's id, for the button's aria-controls (PRODUCTUX-3 S4-6). */
const entriesId = (i: number) => `foundation-grant-entries-${i}`;
</script>

<template>
  <div class="space-y-4" data-test="foundation-sheet">
    <!-- The minimum distribution (105-5, B4) -->
    <Card
      v-if="!grantsOnly"
      class="p-4 sm:p-6 space-y-3"
      data-test="foundation-distribution"
    >
      <h2 class="text-lg font-semibold">
        {{ t('foundation.dist.title') }}
      </h2>
      <Alert v-if="distributionError" tone="error">{{
        distributionError
      }}</Alert>
      <!-- Task ga8 (Product/UX ga8 ask 2 S4-1): a card whose read is still
           out shows StateBlock's loading, not an empty box. -->
      <Skeleton
        v-else-if="!distribution"
        :label="t('app.loading')"
        :lines="2"
        data-test="foundation-dist-loading"
      />
      <template v-if="dist">
        <p
          class="text-xl font-semibold tabular-nums"
          data-test="foundation-dist-headline"
        >
          {{ dist.headline }}
        </p>
        <p
          v-if="dist.reason"
          class="text-sm text-[var(--color-text-muted)]"
          data-test="foundation-dist-reason"
        >
          {{ dist.reason }}
        </p>
        <p
          v-for="(n, i) in dist.notes"
          :key="i"
          class="text-sm text-[var(--color-text-muted)]"
          data-test="foundation-dist-note"
        >
          {{ n }}
        </p>
      </template>
      <Alert
        v-for="x in warnings"
        :key="x.kind"
        :tone="x.kind === 'late' ? 'error' : 'warn'"
        :data-test="`foundation-warn-${x.kind}`"
        >{{ x.words }}</Alert
      >
    </Card>

    <!-- The preparer's figures (PRODUCTUX-2 S2-1) -->
    <slot v-if="!grantsOnly" name="figures" />

    <!-- The month-end investment values (105-3a, B2) -->
    <Card
      v-if="!grantsOnly"
      class="p-4 sm:p-6 space-y-3"
      data-test="foundation-values"
    >
      <h2 class="text-lg font-semibold">{{ t('foundation.values.title') }}</h2>
      <p class="text-sm text-[var(--color-text-muted)]">
        {{ t('foundation.values.lead') }}
      </p>
      <Alert v-if="valuesError" tone="error">{{ valuesError }}</Alert>
      <Skeleton
        v-else-if="!values"
        :label="t('app.loading')"
        :lines="2"
        data-test="foundation-values-loading"
      />
      <p
        v-if="values && !owner"
        class="text-sm"
        data-test="foundation-owner-records"
      >
        {{ t('foundation.values.ownerRecords') }}
      </p>
      <ul v-if="values" class="divide-y divide-[var(--color-border)]">
        <li
          v-for="m in values.months"
          :key="m.asOf"
          class="py-3 space-y-2"
          :data-test="`foundation-month-${m.asOf}`"
        >
          <div
            class="
              flex flex-col
              gap-2
              sm:flex-row sm:items-start sm:justify-between
            "
          >
            <div class="min-w-0 space-y-1">
              <p class="text-sm" data-test="foundation-month-words">
                {{ monthWords(m, w) }}
              </p>
              <ul class="text-sm text-[var(--color-text-muted)] space-y-0.5">
                <template v-for="a in m.accounts" :key="a.account">
                  <li v-if="a.fairValue !== null">
                    <span class="tabular-nums"
                      >{{ a.account }}: {{ w.amt(a.fairValue) }}</span
                    >
                    · {{ recordedWords(a, me, t) }}
                  </li>
                </template>
              </ul>
            </div>
            <Button
              v-if="owner && recording !== m.asOf && needsOrHas(m)"
              :id="`foundation-record-${m.asOf}`"
              variant="outline"
              size="sm"
              class="w-full sm:w-auto shrink-0"
              :data-test="`foundation-record-${m.asOf}`"
              @click="emit('record', m.asOf, m.missing.length === 0)"
              >{{
                m.missing.length
                  ? t('foundation.values.record')
                  : t('foundation.values.change')
              }}</Button
            >
          </div>
          <slot v-if="recording === m.asOf" name="month-form" :month="m" />
        </li>
      </ul>
    </Card>

    <!-- The grants (105-2c, B1) -->
    <Card class="p-4 sm:p-6 space-y-3" data-test="foundation-grants">
      <h2 class="text-lg font-semibold">{{ t('foundation.grants.title') }}</h2>
      <p class="text-sm text-[var(--color-text-muted)]">
        {{ t('foundation.grants.lead') }}
      </p>
      <Alert v-if="grantsError" tone="error">{{ grantsError }}</Alert>
      <Skeleton
        v-else-if="!grants"
        :label="t('app.loading')"
        :lines="2"
        data-test="foundation-grants-loading"
      />
      <template v-if="grants">
        <p v-if="grantsLine" data-test="foundation-grants-headline">
          {{ grantsLine }}
        </p>
        <p v-else class="text-sm" data-test="foundation-grants-none">
          {{
            viewer || !owner
              ? t('foundation.grants.noneViewer')
              : t('foundation.grants.none')
          }}
        </p>
        <ul class="divide-y divide-[var(--color-border)]">
          <li
            v-for="(g, gi) in grants.grants"
            :key="g.grant"
            class="py-3 space-y-1"
            :data-test="`foundation-grant-${g.grant}`"
          >
            <p class="font-medium break-words">{{ g.grantee }}</p>
            <p class="text-sm">{{ g.purpose }}</p>
            <p class="text-sm tabular-nums" data-test="foundation-grant-line">
              {{ grantLine(g, w, { viewer: !!viewer }) }}
            </p>
            <Button
              variant="link"
              size="sm"
              class="px-0"
              :aria-expanded="isOpen(g.grant)"
              :aria-controls="entriesId(gi)"
              :aria-label="
                isOpen(g.grant)
                  ? t('foundation.grants.hideHistoryOf', { grantee: g.grantee })
                  : t('foundation.grants.historyOf', { grantee: g.grantee })
              "
              :data-test="`foundation-history-${g.grant}`"
              @click="emit('history', g.grant)"
              >{{
                isOpen(g.grant)
                  ? t('foundation.grants.hideHistory')
                  : t('foundation.grants.history')
              }}</Button
            >
            <div :id="entriesId(gi)">
              <template v-if="isOpen(g.grant)">
                <Alert
                  v-if="typeof detail(g.grant) === 'string'"
                  tone="error"
                  >{{ detail(g.grant) }}</Alert
                >
                <ul
                  v-else-if="detail(g.grant)"
                  class="
                    text-sm
                    space-y-0.5
                    pl-3
                    border-l
                    border-[var(--color-border)]
                  "
                  data-test="foundation-grant-entries"
                >
                  <li
                    v-for="(e, i) in (detail(g.grant) as GrantDetail).entries"
                    :key="`${e.entry ?? 'none'}-${i}`"
                  >
                    {{ entryWords(e, w, { rejected: !!g.rejected }) }}
                  </li>
                </ul>
              </template>
            </div>
          </li>
        </ul>
      </template>
    </Card>
  </div>
</template>
