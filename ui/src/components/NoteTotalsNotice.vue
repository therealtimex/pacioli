<script setup lang="ts">
/**
 * Issue 413: credit and debit notes from Frappe Books with a wrong total, on
 * the owner's Home until each is answered. A read of its own: the page doesn't
 * wait for it, and says nothing if it fails. Most companies have none.
 */
import { computed, onMounted, ref } from 'vue';
import type { NoteOnList } from '../../../agent-tools/viewTypes';
import { num } from '../lib/format';
import { t } from '../lib/session';
import { api, token } from '../lib/useApi';
import Notice from './ui/Notice.vue';

const notes = ref<NoteOnList[]>([]);
onMounted(async () => {
  try {
    notes.value = (await api.noteTotals(token())).notes ?? [];
  } catch {
    notes.value = [];
  }
});
const waiting = computed(() => notes.value.filter((n) => !n.answer));
const open = computed(
  () => waiting.value.filter(({ state }) => state !== 'mended').length
);
const mended = computed(() => waiting.value.length - open.value);
const title = computed(() =>
  t(open.value ? 'noteTotals.notice.open' : 'noteTotals.notice.mended', {
    count: num(open.value || mended.value),
  })
);
</script>

<template>
  <Notice
    v-if="open || mended"
    :level="open ? 'attention' : 'note'"
    :title="open ? title : undefined"
    data-test="note-totals-notice"
  >
    <!-- A note shows no title: its count is the first sentence. -->
    <template v-if="!open">{{ title }}. </template
    >{{
      t(open ? 'noteTotals.notice.openText' : 'noteTotals.notice.mendedText')
    }}
    <template #action
      ><router-link :to="{ name: 'note-totals' }" class="link">{{
        t('noteTotals.notice.look')
      }}</router-link></template
    >
  </Notice>
</template>
