<script setup lang="ts">
/**
 * Issue 416: beside an open amount or a balance, where Frappe Books proposed a
 * wrong amount and it isn't certain how much money moved. For everybody who
 * sees it; only the owner can settle it.
 */
import { computed } from 'vue';
import type { OpenAmountsInDoubt } from '../../../agent-tools/viewTypes';
import { isOwnerSignIn, t } from '../lib/session';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  doubt?: OpenAmountsInDoubt | null;
  /** A list of several parties: their names stand beside the invoices. */
  list?: boolean;
}>();
const invoices = computed(() => props.doubt?.invoices ?? []);
const names = computed(() =>
  invoices.value
    .map(({ name, party }) => (props.list ? `${name} (${party})` : name))
    .join(', ')
);
</script>

<template>
  <Notice
    v-if="invoices.length"
    level="attention"
    :title="t('openAmounts.doubt.title')"
    data-test="open-amounts-in-doubt"
  >
    {{ t('openAmounts.doubt.text', { invoices: names }) }}
    <template v-if="isOwnerSignIn()" #action
      ><router-link
        :to="{ name: 'open-amounts', query: { invoice: invoices[0].name } }"
        class="link"
        >{{ t('openAmounts.notice.look') }}</router-link
      ></template
    >
  </Notice>
</template>
