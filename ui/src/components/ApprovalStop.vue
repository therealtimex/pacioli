<script setup lang="ts">
/**
 * Task os1 (ga1 FU 1; docs/design.md, Notices): the one stop of an
 * approval's or a batch's page, directly under its header. It lists every
 * reason the request can't go ahead, in lib/approvalStop's order: one reason
 * is shown as its own block (its first line is the title); two or more under
 * the stop's title, one list item each. The page fills each reason through
 * the `reason` slot, with the words its separate box had.
 */
import { computed } from 'vue';
import type { StopReason } from '../lib/approvalStop';
import { t } from '../lib/session';
import Notice from './ui/Notice.vue';

const props = defineProps<{ reasons: StopReason[]; batch?: boolean }>();
const several = computed(() => props.reasons.length > 1);
</script>

<template>
  <Notice
    v-if="reasons.length"
    level="stop"
    :title="
      several ? t(batch ? 'stop.titleBatch' : 'stop.titleSingle') : undefined
    "
    data-test="approval-stop"
    :data-reasons="reasons.join(' ')"
  >
    <ul v-if="several" class="approval-stop-list">
      <li v-for="r in reasons" :key="r" :data-stop="r">
        <slot :id="r" name="reason" />
      </li>
    </ul>
    <div v-else :data-stop="reasons[0]">
      <slot :id="reasons[0]" name="reason" />
    </div>
  </Notice>
</template>

<style>
.approval-stop-list {
  list-style: disc;
  padding-left: 1.25rem;
  margin-top: 0.5rem;
}
.approval-stop-list > li + li {
  margin-top: 0.75rem;
}
</style>
