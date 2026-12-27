<script setup lang="ts">
/**
 * Issue 308: on Home, under Needs you, recurring documents' periods that
 * nobody billed or booked, one line for each template, and those that an
 * agent ended. Until now only the agent heard of them. Home reads them.
 */
import { computed } from 'vue';
import type { RecurringOpenTemplate } from '../../../agent-tools/viewTypes';
import { day, num } from '../lib/format';
import { templateLine } from '../lib/recurringOpen';
import { t } from '../lib/session';
import Notice from './ui/Notice.vue';

const SHOWN = 5;
/** Those with something to look at, at least one. */
const props = defineProps<{ templates: RecurringOpenTemplate[] }>();
const isOpen = computed(() => props.templates.some((o) => o.open.length));
const more = computed(() => props.templates.length - SHOWN);
</script>

<template>
  <Notice
    level="attention"
    :title="t(isOpen ? 'recurringOpen.title' : 'recurringOpen.endedTitle')"
    data-test="recurring-open-notice"
  >
    <ul class="list-disc space-y-1 pl-5">
      <li
        v-for="o in templates.slice(0, SHOWN)"
        :key="o.template"
        class="break-words"
        data-test="recurring-open-line"
      >
        {{ templateLine(o, t, day, num) }}
      </li>
    </ul>
    <p v-if="more > 0" class="mt-1">
      {{ t('recurringOpen.more', { n: num(more) }) }}
    </p>
    <template #action
      ><router-link :to="{ name: 'recurring-open' }" class="link">{{
        t('recurringOpen.open')
      }}</router-link></template
    >
  </Notice>
</template>
