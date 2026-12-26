<script setup lang="ts">
/**
 * Issue 376: on the owner's Home for 30 days after a copy was made the books:
 * what was posted while it was one is in the books now. The documents are in
 * Settings, This company file, and each says it on its own page. A read of
 * its own: the page doesn't wait for it, and says nothing if it fails.
 */
import { onMounted, ref } from 'vue';
import type { PostedAsCopyView } from '../lib/companyCopy';
import { num, when } from '../lib/format';
import { t } from '../lib/session';
import { api, token } from '../lib/useApi';
import Notice from './ui/Notice.vue';

const was = ref<PostedAsCopyView | null>(null);
onMounted(async () => {
  try {
    const { wasCopy } = await api.companyFile(token());
    was.value = wasCopy?.onHome ? wasCopy : null;
  } catch {
    was.value = null;
  }
});
</script>

<template>
  <Notice
    v-if="was"
    level="attention"
    :title="t('copy.was.title', { at: when(was.until) })"
    data-test="posted-as-copy"
  >
    {{ t('copy.was.text', { count: num(was.count) }) }}
    <template #action
      ><router-link
        :to="{ name: 'settings', query: { focus: 'company-file' } }"
        class="link"
        >{{ t('copy.was.open') }}</router-link
      ></template
    >
  </Notice>
</template>
