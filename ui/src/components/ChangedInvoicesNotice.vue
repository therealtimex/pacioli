<script setup lang="ts">
/**
 * Issue 384: posted invoices whose lines an earlier version changed, on Home
 * and Month end, until the owner has put them back. A read of its own: the
 * page doesn't wait for it, and says nothing if it fails.
 */
import { onMounted, ref } from 'vue';
import type { ChangedInvoicesView } from '../../../agent-tools/viewTypes';
import { num } from '../lib/format';
import { t } from '../lib/session';
import { api, token } from '../lib/useApi';
import Notice from './ui/Notice.vue';

const count = ref(0);
onMounted(async () => {
  try {
    const { changedInvoices } = await api.view<{
      changedInvoices: ChangedInvoicesView;
    }>(token(), 'changed-invoices');
    count.value = changedInvoices.count;
  } catch {
    count.value = 0;
  }
});
</script>

<template>
  <Notice
    v-if="count"
    level="attention"
    :title="t('changedInvoices.notice.title', { count: num(count) })"
    data-test="changed-invoices-notice"
  >
    {{ t('changedInvoices.notice.text') }}
    <template #action
      ><router-link :to="{ name: 'changed-invoices' }" class="link">{{
        t('changedInvoices.notice.open')
      }}</router-link></template
    >
  </Notice>
</template>
