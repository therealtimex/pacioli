<script setup lang="ts">
/**
 * Lead's discard rule (master c7f83aff): an approval or batch whose draft
 * was discarded after a submit under it was refused has lapsed. It posts
 * nothing; its decision and signature stay as they were. Said on the
 * approval and batch pages, with the refused submits it followed. A batch
 * lapses whole.
 */
import type { Lapse, SubmitRefusal } from '../lib/view';
import { documentTypeName } from '../lib/docTypes';
import { t } from '../lib/session';
import { when } from '../lib/format';
import Alert from './ui/Alert.vue';

defineProps<{
  lapsed: Lapse | null | undefined;
  refusals?: SubmitRefusal[];
  batch?: boolean;
}>();

const doc = (d: { schemaName: string; name: string }) =>
  `${documentTypeName(t, d.schemaName)} ${d.name}`;
</script>

<template>
  <Alert v-if="lapsed" tone="error" data-test="lapsed">
    <div class="space-y-1">
      <p class="font-semibold" data-test="lapsed-title">
        {{ t(batch ? 'lapsed.batchTitle' : 'lapsed.title') }}
      </p>
      <p data-test="lapsed-what">
        {{
          lapsed.by
            ? t('lapsed.what', {
                document: doc(lapsed.discarded),
                at: when(lapsed.at),
                by: lapsed.by,
              })
            : t('lapsed.whatAt', {
                document: doc(lapsed.discarded),
                at: when(lapsed.at),
              })
        }}
      </p>
      <p v-if="batch" data-test="lapsed-whole">{{ t('lapsed.batchWhole') }}</p>
      <p>{{ t('lapsed.next') }}</p>
      <template v-if="refusals?.length">
        <p class="font-medium">{{ t('lapsed.refusals') }}</p>
        <ul class="list-disc pl-5">
          <li
            v-for="(r, i) in refusals"
            :key="i"
            class="break-words"
            data-test="submit-refusal"
          >
            {{
              t('lapsed.refused', {
                at: when(r.at),
                document: doc(r),
                code: r.code ?? '',
                message: r.message ?? '',
              })
            }}
          </li>
        </ul>
      </template>
    </div>
  </Alert>
</template>
