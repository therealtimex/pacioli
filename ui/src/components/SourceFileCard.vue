<script setup lang="ts">
/**
 * #36: one source file in a list (SourceFiles): its name, type, size,
 * SHA-256 and who attached it, and View (a PDF or image) or Save. A badge
 * may mark it (r27: the approved file of a pair, or the current one).
 * Presentational: SourceFiles fetches and shows the file.
 *
 * Issue 231 part 2 (Product/UX (d)): a missing file (gone from `sources/`,
 * or no longer its hash) keeps its name, type, size and SHA-256, the way to
 * find the right copy; a warn badge, no View or Save. On its drafter's own
 * draft: Remove, and, for a missing one, Put the file back.
 */
import type { SourceFile } from '../lib/sources';
import { typeName, viewable } from '../lib/sources';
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
  /** Its drafter's own draft: Remove (and Put the file back when missing). */
  own?: boolean;
  /**
   * Issue 231 part 3: a posted record, to the owner or an approver: Put
   * the file back when missing (same SHA-256 only), never Remove.
   */
  putBack?: boolean;
  /** Issue 231 part 2: the stored copy is gone. */
  missing?: boolean;
  /** Removing or putting back now. */
  working?: boolean;
  /** Sweep 12-19 item 28 (verifier v38 S4-2): who put it back, and when. */
  putBackBy?: string;
}>();
defineEmits<{
  (e: 'open', f: SourceFile): void;
  (e: 'remove', f: SourceFile): void;
  (e: 'putBack', f: SourceFile): void;
}>();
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
          v-if="missing"
          variant="warning"
          class="ml-1"
          data-test="source-missing"
          >{{ t('ownFiles.missing') }}</Badge
        >{{ ' '
        }}<Badge
          v-if="badge"
          variant="warning"
          class="ml-1"
          :data-test="badge.test"
          >{{ badge.text }}</Badge
        ></span
      >
      <div class="flex flex-wrap gap-2">
        <Button
          v-if="!missing"
          variant="outline"
          size="sm"
          :loading="busy"
          :data-test="viewable(file.mediaType) ? 'source-view' : 'source-save'"
          @click="$emit('open', file)"
        >
          {{ viewable(file.mediaType) ? t('sources.view') : t('sources.save') }}
        </Button>
        <Button
          v-if="(own || putBack) && missing"
          variant="outline"
          size="sm"
          :disabled="working"
          :aria-label="t('ownFiles.putBackNamed', { file: file.fileName })"
          data-test="source-put-back"
          @click="$emit('putBack', file)"
        >
          {{ t('ownFiles.putBack') }}
        </Button>
        <Button
          v-if="own"
          variant="ghost"
          size="sm"
          :disabled="working"
          :aria-label="t('ownFiles.removeNamed', { file: file.fileName })"
          data-test="source-remove"
          @click="$emit('remove', file)"
        >
          {{ t('ownFiles.remove') }}
        </Button>
      </div>
    </div>
    <!-- Sweep 12-19 item 28 (Product/UX 231 p3 S4-1): PDF, not application/pdf. -->
    <p class="text-sm text-text-muted" data-test="source-type">
      {{ typeName(file.mediaType) }} · {{ size }}
    </p>
    <p class="text-xs">
      <span class="text-text-muted">SHA-256:</span>{{ ' '
      }}<span class="mono break-all" data-test="source-hash">{{
        file.sha256
      }}</span>
    </p>
    <p v-if="who" class="text-sm text-text-muted break-words">{{ who }}</p>
    <p
      v-if="putBackBy"
      class="text-sm text-text-muted break-words"
      data-test="source-put-back-by"
    >
      {{ putBackBy }}
    </p>
    <p
      v-if="missing"
      class="text-sm text-status-warn-fg break-words"
      data-test="source-missing-line"
    >
      {{
        own
          ? t('ownFiles.missingOwn')
          : putBack
          ? t('ownFiles.missingPosted')
          : t('ownFiles.missingOther')
      }}
    </p>
    <Alert
      v-if="error"
      :tone="error.warn ? 'warn' : 'error'"
      data-test="source-error"
      >{{ error.text }}</Alert
    >
  </div>
</template>
