<script setup lang="ts">
/**
 * Issue 168 (task cur2, piece 2; Product/UX cur2 ask 2): Home's attention for
 * a company kept in a currency no longer in use, first in Needs you (Q1),
 * in every Needs you state. The owner of a company whose currency changed
 * in Pacioli's time (BGN) is offered the New company form, filled in (Q2);
 * a named approver or viewer reads the words alone. Dismiss on every one
 * (Q3): plain, remembered per person by the page.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import {
  newCompanyLink,
  offersNewCompany,
  withdrawnCurrencyWords,
} from '../lib/withdrawnCurrency';
import type { FromCompany, WithdrawnCurrency } from '../lib/withdrawnCurrency';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  withdrawn: WithdrawnCurrency;
  from: FromCompany;
  /** The owner: may make companies (Companies answers others 403). */
  mayCreate: boolean;
}>();
defineEmits<{ dismiss: [] }>();

const words = computed(() =>
  withdrawnCurrencyWords(props.withdrawn, session.lang, t)
);
const link = computed(() =>
  props.mayCreate && offersNewCompany(props.withdrawn)
    ? newCompanyLink(props.from, props.withdrawn)
    : null
);
</script>

<template>
  <Notice
    level="attention"
    :title="t('currencyWithdrawn.title')"
    :data-code="withdrawn.code"
    data-test="home-currency-withdrawn"
  >
    <p>{{ words }}</p>
    <template #action>
      <Button
        v-if="link"
        :to="link"
        size="sm"
        data-test="home-currency-withdrawn-new"
        >{{ t('currencyWithdrawn.newCompany') }}</Button
      >
      <Button
        variant="outline"
        size="sm"
        data-test="home-currency-withdrawn-dismiss"
        @click="$emit('dismiss')"
        >{{ t('currencyWithdrawn.dismiss') }}</Button
      >
    </template>
  </Notice>
</template>
