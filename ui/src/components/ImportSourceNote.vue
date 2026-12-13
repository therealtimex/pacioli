<script setup lang="ts">
/**
 * #22: where import_csv made a document from: "Imported from {mapping},
 * source number {number}, on {date}", so the approver can check the draft
 * against the source file. It is read from the import record, not from the
 * document: never signed, never what is approved. So it sits outside the
 * document's content, muted, with a dashed edge, and says so ("not part of
 * what you approve").
 */
import { computed } from 'vue';
import { importSourceOf, importSourceParts } from '../lib/imports';
import { t } from '../lib/session';
import { when } from '../lib/format';

const props = defineProps<{ source: unknown }>();
const s = computed(() => importSourceOf(props.source));
const text = computed(() =>
  s.value
    ? importSourceParts(s.value)
        .map((p) =>
          t(
            p.key,
            p.key === 'importSource.on'
              ? { date: when(p.params.date) }
              : p.params
          )
        )
        .join(', ')
    : ''
);
</script>

<template>
  <p
    v-if="s"
    class="import-source wrap-anywhere text-sm text-text-muted"
    data-test="import-source"
    :data-mapping="s.mapping ?? undefined"
  >
    <span data-test="import-source-text">{{ text }}.</span>
    {{ ' ' }}
    <span class="text-xs">{{ t('importSource.unsigned') }}</span>
  </p>
</template>

<style>
.import-source {
  border-left: 2px dashed var(--color-border);
  padding-left: 0.5rem;
}
</style>
