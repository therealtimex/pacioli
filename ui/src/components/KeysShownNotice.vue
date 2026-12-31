<script setup lang="ts">
/**
 * On the owner's Home: a company's keys were shown at a web address in the last
 * 30 days (server/keyRelease.ts), as Companies says it too. An owner with one
 * company may never open that page (core-dev's FIRST-KEY 7). It goes for this
 * browser once it was read; a later showing brings it back.
 */
import { computed, ref } from 'vue';
import type { CompaniesView } from '../lib/companies';
import { when } from '../lib/format';
import { keysShownSeen, storeKeysShownSeen } from '../lib/keysShownSeen';
import { t } from '../lib/session';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  view: Pick<CompaniesView, 'companies' | 'keyRelease'>;
}>();
/** Its button is gone with it: the page moves the focus on. */
const emit = defineEmits<{ (e: 'dismissed'): void }>();
const seen = ref(keysShownSeen());
/** The newest first, as the server gives them. */
const shown = computed(() =>
  (props.view.keyRelease?.shownThroughWebServer ?? []).filter(
    (s) => s.at > seen.value
  )
);
const nameOf = (id: string) =>
  props.view.companies.find((c) => c.id === id)?.name || id;

function dismiss() {
  const newest = shown.value[0].at;
  storeKeysShownSeen(newest);
  seen.value = newest;
  emit('dismissed');
}
</script>

<template>
  <Notice v-if="shown.length" level="attention" data-test="home-keys-shown">
    <div class="space-y-2">
      <p v-for="s in shown" :key="s.at">
        {{
          t('companies.release.shown', {
            company: nameOf(s.company),
            at: when(s.at),
          })
        }}
      </p>
    </div>
    <template #action>
      <Button
        size="sm"
        variant="outline"
        data-test="home-keys-shown-dismiss"
        @click="dismiss"
        >{{ t('agentAccess.dismiss') }}</Button
      >
    </template>
  </Notice>
</template>
