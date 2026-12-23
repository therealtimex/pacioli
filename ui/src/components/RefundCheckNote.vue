<script setup lang="ts">
/**
 * Issue 317: what to check about a refund, under the figures of its approval
 * (lib/refunds.ts): the other refunds that could be this one, each linked.
 * What is to be checked is a warning box; a plain fact is a note. The line
 * above the decision (RefundCheckAbove.vue) jumps here, so the box takes
 * focus.
 */
import { computed } from 'vue';
import { amt, day } from '../lib/format';
import { refundLines, type RefundCheck } from '../lib/refunds';
import { t } from '../lib/session';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  checks: RefundCheck[];
  currency: string | null;
}>();

const lines = computed(() =>
  props.checks.flatMap((c) =>
    refundLines(c, {
      t,
      money: (v) =>
        props.currency
          ? `${amt(v, props.currency)} ${props.currency}`
          : amt(v),
      day: (d) => (d ? day(d) : ''),
    })
  )
);
const warned = computed(() => lines.value.filter((l) => l.check));
const facts = computed(() => lines.value.filter((l) => !l.check));
</script>

<template>
  <div v-if="lines.length" class="space-y-2" data-test="refund-check">
    <Notice v-if="warned.length" level="attention">
      <template #title
        ><span tabindex="-1" data-test="refund-check-heading">{{
          t('refundCheck.title')
        }}</span></template
      >
      <ul class="mt-1 space-y-2">
        <li
          v-for="(l, i) in warned"
          :key="i"
          class="break-words"
          data-test="refund-check-line"
        >
          <LinkedText :text="l.text" :documents="l.documents" />
        </li>
      </ul>
    </Notice>
    <p
      v-for="(l, i) in facts"
      :key="i"
      class="text-sm break-words"
      data-test="refund-check-fact"
    >
      <LinkedText :text="l.text" :documents="l.documents" />
    </p>
  </div>
</template>
