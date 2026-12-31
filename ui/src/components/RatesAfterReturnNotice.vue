<script setup lang="ts">
/**
 * Issue 470, Month end: a VND rate that changed after a VAT return was
 * recorded (agent-tools/vat/filedRates.ts). It stops nothing; the page of that
 * return has the documents.
 */
import { periodName } from '../lib/carLimit';
import { amt } from '../lib/format';
import { hasOwnerMenu } from '../lib/nav';
import type { RatesAfterReturn } from '../lib/periodClose';
import { session, t } from '../lib/session';
import { saidWords } from '../lib/vatReturn';
import Notice from './ui/Notice.vue';

defineProps<{ list: RatesAfterReturn }>();
const words = (say: RatesAfterReturn[number]['say']) =>
  saidWords(say, session.lang, (n) => amt(n, 'VND'), !hasOwnerMenu());
</script>

<template>
  <Notice
    level="attention"
    :title="t('close.ratesMoved.title')"
    data-test="rates-after-return"
  >
    <div v-for="x in list" :key="x.period" class="mt-2 first:mt-0">
      <p class="whitespace-pre-line break-words">{{ words(x.say) }}</p>
      <router-link
        :to="{ name: 'vat-return', query: { period: x.period } }"
        class="link"
        data-test="rates-after-return-open"
        >{{
          t('vatFiled.openBefore', {
            period: periodName(x.period, session.lang, t),
          })
        }}</router-link
      >
    </div>
  </Notice>
</template>
