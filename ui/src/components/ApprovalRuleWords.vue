<script setup lang="ts">
/** Issue 359: one approval rule, read: its number and a line for each part. */
import type { RuleToSave } from '../lib/approvalRules';
import { ruleLines } from '../lib/approvalRules';
import { amt } from '../lib/format';
import { t, tn } from '../lib/session';

const props = defineProps<{
  rule: RuleToSave;
  /** Its place, from 1. */
  number: number;
  nameOf: (id: string) => string;
  currency: string;
}>();
const money = (v: string) => `${amt(v, props.currency)} ${props.currency}`;
</script>

<template>
  <div class="min-w-0 space-y-0.5" data-test="rule-words">
    <p class="font-medium">{{ t('rules.rule', { rule: `R${number}` }) }}</p>
    <p
      v-for="line in ruleLines({ t, tn }, rule, money, nameOf)"
      :key="line"
      class="break-words text-sm"
    >
      {{ line }}
    </p>
  </div>
</template>
