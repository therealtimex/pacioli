<script setup lang="ts">
/**
 * Issue 416: invoices from Frappe Books that showed a wrong amount open, on the
 * owner's Home until each is answered. A read of its own: the page doesn't
 * wait for it, and says nothing if it fails. Most companies have none.
 */
import { computed, onMounted, ref } from 'vue';
import type { OpenAmountOnList } from '../../../agent-tools/viewTypes';
import { num } from '../lib/format';
import { t } from '../lib/session';
import { api, token } from '../lib/useApi';
import Notice from './ui/Notice.vue';

const invoices = ref<OpenAmountOnList[]>([]);
onMounted(async () => {
  try {
    invoices.value = (await api.openAmounts(token())).invoices ?? [];
  } catch {
    invoices.value = [];
  }
});
const waiting = computed(() =>
  invoices.value.filter((n) => !n.answer || n.toDo)
);
const open = computed(
  () => waiting.value.filter(({ state }) => state !== 'putRight').length
);
const putRight = computed(() => waiting.value.length - open.value);
const title = computed(() =>
  t(open.value ? 'openAmounts.notice.open' : 'openAmounts.notice.putRight', {
    count: num(open.value || putRight.value),
  })
);
</script>

<template>
  <Notice
    v-if="open || putRight"
    :level="open ? 'attention' : 'note'"
    :title="open ? title : undefined"
    data-test="open-amounts-notice"
  >
    <!-- A note shows no title: its count is the first sentence. -->
    <template v-if="!open">{{ title }}. </template
    >{{
      t(
        open ? 'openAmounts.notice.openText' : 'openAmounts.notice.putRightText'
      )
    }}
    <template #action
      ><router-link :to="{ name: 'open-amounts' }" class="link">{{
        t('openAmounts.notice.look')
      }}</router-link></template
    >
  </Notice>
</template>
