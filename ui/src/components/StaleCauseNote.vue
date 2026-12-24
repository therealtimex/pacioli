<script setup lang="ts">
/**
 * Issue 354: why a request no longer covers its document, when the server can
 * prove it (agent-tools/staleCause.ts): Pacioli was updated since, or an
 * account's exchange rate moved. Without this both read as an edit. A batch
 * lists its documents.
 */
import { documentTypeName } from '../lib/docTypes';
import { t } from '../lib/session';
import { staleCauseKey, type StaleCause } from '../lib/view';

/** After the title it is a sentence of its own; in a list it follows a name. */
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

defineProps<{
  cause?: StaleCause;
  /** A batch: its documents, at most 20 named. */
  items?: { schemaName: string; name: string; cause: StaleCause }[];
}>();
</script>

<template>
  <div data-test="stale-cause">
    <template v-if="cause">
      <p class="font-semibold">{{ t('staleCause.title') }}</p>
      <p :data-cause="cause">
        {{ sentence(t(staleCauseKey(cause))) }} {{ t('staleCause.askAgain') }}
      </p>
    </template>
    <template v-else-if="items?.length">
      <p class="font-semibold">
        {{ t('staleCause.titleBatch', { count: items.length }) }}
      </p>
      <ul class="list-disc pl-5">
        <li
          v-for="i in items.slice(0, 20)"
          :key="`${i.schemaName} ${i.name}`"
          class="break-words"
          :data-document="i.name"
          :data-cause="i.cause"
        >
          {{ documentTypeName(t, i.schemaName) }} {{ i.name }}:
          {{ t(staleCauseKey(i.cause)) }}
        </li>
      </ul>
      <p>{{ t('staleCause.askAgainBatch') }}</p>
    </template>
  </div>
</template>
