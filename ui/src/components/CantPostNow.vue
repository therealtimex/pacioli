<script setup lang="ts">
/**
 * Issue 215: the documents of a request that posting would refuse now, each
 * with the server's reason (English, as everywhere, but for a missing
 * discount account, issue 254, and an entry in another currency, issue 354,
 * worded here), and what can be done
 * (lib/view.ts cantPostWarning). Read each time the page loads, so it goes
 * once they can post again. One reason in the page's stop (ApprovalStop).
 */
import { computed } from 'vue';
import {
  cantPostBill,
  cantPostWarning,
  cantPostWhy,
  DISCOUNT_ACCOUNT_MISSING,
  type CantPost,
  type Lapse,
} from '../lib/view';
import { documentTypeName } from '../lib/docTypes';
import { session, t } from '../lib/session';
import LaterYearRates from './LaterYearRates.vue';

const props = defineProps<{
  /** The approval or batch: its stored status and its effective state. */
  record: { status: string; effectiveStatus?: string; lapsed?: Lapse | null };
  items?: CantPost[];
  batch?: boolean;
  /** A till session's batch. */
  till?: boolean;
  /** An approved batch: how many unposted documents come before the first. */
  before?: number;
}>();
const warning = computed(() =>
  cantPostWarning(
    props.record,
    props.items,
    props.till ? 'Till' : props.batch ? 'Batch' : 'Single'
  )
);
/** Issue 453: nothing for the agent to put right where the reason says to ask. */
const onlyAsk = computed(
  () =>
    !!props.items?.length &&
    props.items.every(
      (i) =>
        ['laterYearClosed', 'laterYearPaid'].includes(i.facts?.why ?? '') ||
        !!(i.facts?.stop || i.facts?.moreThan)
    )
);
/**
 * Issue 253 (Product/UX): a bill's reason is long, so what to do now comes
 * first when there is no other reason.
 */
const whatFirst = computed(
  () =>
    !!props.items?.length &&
    props.items.every((i) => cantPostBill(i, session.lang))
);
</script>

<template>
  <div v-if="warning" data-test="cant-post" :data-state="record.status">
    <p class="font-semibold">{{ t(warning.title) }}</p>
    <p v-if="whatFirst" data-test="cant-post-what">
      {{ warning.keys.map((key) => t(key)).join(' ') }}
    </p>
    <ul class="list-disc pl-5 space-y-0.5">
      <li
        v-for="i in warning.items"
        :key="`${i.schemaName}/${i.name}`"
        class="break-words"
        data-test="cant-post-item"
        :data-document="i.name"
      >
        {{
          documentTypeName(t, i.schemaName, { returnAgainst: i.returnAgainst })
        }}
        {{ i.name }}:
        <!-- Issue 254: worded here, in the reader's language. -->
        <span
          v-if="i.code === DISCOUNT_ACCOUNT_MISSING && i.discount"
          data-test="cant-post-why"
          >{{ t('cantPost.discountWhy', { amount: i.discount }) }}</span
        >
        <div
          v-else-if="cantPostBill(i, session.lang)"
          class="space-y-2"
          data-test="cant-post-why"
        >
          <p v-for="p in cantPostBill(i, session.lang)" :key="p">{{ p }}</p>
        </div>
        <span
          v-else-if="cantPostWhy(i, session.lang)"
          data-test="cant-post-why"
          >{{ cantPostWhy(i, session.lang) }}</span
        >
        <LaterYearRates
          v-else-if="i.facts?.why.startsWith('laterYear')"
          :facts="i.facts"
        />
        <span v-else lang="en" data-test="cant-post-why">{{ i.message }}</span>
      </li>
    </ul>
    <p
      v-if="batch && record.status === 'approved'"
      data-test="cant-post-before"
    >
      {{
        before
          ? t('cantPost.before', { count: before })
          : t('cantPost.beforeNone')
      }}
    </p>
    <p v-if="!onlyAsk && !whatFirst" data-test="cant-post-what">
      {{ warning.keys.map((key) => t(key)).join(' ') }}
    </p>
    <slot />
  </div>
</template>
