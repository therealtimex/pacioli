<script setup lang="ts">
/**
 * #36: one source file in a list (SourceFiles): its name, type, size,
 * SHA-256 and who attached it, and View (a PDF or image) or Save. A badge
 * may mark it (r27: the approved file of a pair, or the current one).
 * Presentational: SourceFiles fetches and shows the file.
 */
import type { SourceFile } from '../lib/sources';
import { viewable } from '../lib/sources';
import { t } from '../lib/session';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';

defineProps<{
  file: SourceFile;
  size: string;
  who: string;
  busy: boolean;
  error: { text: string; warn: boolean } | null;
  badge?: { text: string; test: string } | null;
}>();
defineEmits<{ (e: 'open', f: SourceFile): void }>();
</script>

<template>
  <div
    class="rounded-md border border-border p-3 space-y-1 min-w-0"
    :data-source="file.fileName"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span class="font-semibold break-all"
        >{{ file.fileName }}{{ ' '
        }}<Badge
          v-if="badge"
          variant="warning"
          class="ml-1"
          :data-test="badge.test"
          >{{ badge.text }}</Badge
        ></span
      >
      <Button
        variant="outline"
        size="sm"
        :loading="busy"
        :data-test="viewable(file.mediaType) ? 'source-view' : 'source-save'"
        @click="$emit('open', file)"
      >
        {{ viewable(file.mediaType) ? t('sources.view') : t('sources.save') }}
      </Button>
    </div>
    <p class="text-sm text-text-muted">{{ file.mediaType }} · {{ size }}</p>
    <p class="text-xs">
      <span class="text-text-muted">SHA-256:</span>{{ ' '
      }}<span class="mono break-all" data-test="source-hash">{{
        file.sha256
      }}</span>
    </p>
    <p v-if="who" class="text-sm text-text-muted break-words">{{ who }}</p>
    <Alert
      v-if="error"
      :tone="error.warn ? 'warn' : 'error'"
      data-test="source-error"
      >{{ error.text }}</Alert
    >
  </div>
</template>
