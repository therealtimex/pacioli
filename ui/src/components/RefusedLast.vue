<script setup lang="ts">
/**
 * v0.4.100: approved, and Pacioli refused the last try to post or cancel it:
 * when, which document, and the server's words. A batch says first how many of
 * it are posted. Shown while the approval stands (`refusedNow`,
 * lib/refusals); a lapsed one lists its refusals in LapsedNote.
 */
import { documentTypeName } from '../lib/docTypes';
import { when } from '../lib/format';
import { t } from '../lib/session';
import type { SubmitRefusal } from '../lib/view';
import Notice from './ui/Notice.vue';

defineProps<{
  refusals: SubmitRefusal[];
  /** The approval is of a cancel. */
  cancel?: boolean;
  /** An agent posts it, so the agent knows what to do. */
  byAgent?: boolean;
  /** A batch's documents, and how many of them are posted. */
  batch?: { posted: number; documents: number };
}>();
</script>

<template>
  <Notice level="attention" data-test="refused-last">
    <p v-if="batch" data-test="refused-last-posted">
      {{ t('approval.refusedLast.stands') }}
      {{
        batch.posted
          ? t('approval.refusedLast.posted', {
              posted: batch.posted,
              documents: batch.documents,
              left: batch.documents - batch.posted,
            })
          : t('approval.refusedLast.nonePosted')
      }}
    </p>
    <div
      v-for="r in refusals"
      :key="`${r.schemaName} ${r.name}`"
      class="wrap-anywhere"
      data-test="refused-last-document"
    >
      {{
        batch
          ? t('approval.refusedLast.document', {
              document: `${documentTypeName(t, r.schemaName)} ${r.name}`,
              at: when(r.at),
            })
          : t(
              cancel
                ? 'approval.refusedLast.cancel'
                : 'approval.refusedLast.submit',
              { at: when(r.at) }
            )
      }}
      <details v-if="r.message" class="text-xs">
        <summary class="cursor-pointer">{{ t('lapsed.serverWords') }}</summary>
        <span lang="en" data-test="refused-last-message">{{ r.message }}</span>
      </details>
    </div>
    <p v-if="byAgent" data-test="refused-last-next">
      {{ t('approval.refusedLast.next') }}
    </p>
  </Notice>
</template>
