<script setup lang="ts">
/**
 * Issue 383: the documents of a batch that were rejected before, each with its
 * latest rejection and what changed since; those that are as they were then
 * come first. Above the decision NoticeAbove says it and jumps here.
 */
import { computed } from 'vue';
import { when } from '../lib/format';
import { rejectedInstead } from '../lib/rejectedBefore';
import { t, tn } from '../lib/session';
import type { Batch } from '../lib/view';
import ChangedSince from './ChangedSince.vue';
import DeciderLabel from './DeciderLabel.vue';
import Card from './ui/Card.vue';

const props = defineProps<{
  rejected: NonNullable<Batch['rejectedBefore']>;
}>();
defineEmits<{ (e: 'jump', name: string): void }>();
const more = computed(
  () => props.rejected.count - props.rejected.documents.length
);
</script>

<template>
  <Card class="space-y-3 p-4 sm:p-6" data-test="rejected-in-batch">
    <h2
      class="text-lg font-semibold"
      tabindex="-1"
      data-test="rejected-in-batch-heading"
    >
      {{ t('rejectedBefore.batchTitle') }}
    </h2>
    <ul class="space-y-3 text-sm">
      <li
        v-for="r in rejected.documents"
        :key="`${r.schemaName} ${r.name}`"
        class="space-y-1 break-words"
        data-test="rejected-in-batch-row"
      >
        <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button type="button" class="link id" @click="$emit('jump', r.name)">
            {{ r.name }}
          </button>
          <span>{{ r.at ? when(r.at) : t('rejectedBefore.noDate') }}</span>
          <DeciderLabel
            v-if="r.by && r.byKind"
            :decision="{ approverKind: r.byKind, approverId: r.by }"
          />
          <span v-else>{{ r.by ?? t('rejectedBefore.someone') }}</span>
          <router-link
            :to="{ name: 'detail', params: { id: r.id } }"
            class="link"
            >{{ r.id }}</router-link
          >
        </p>
        <p
          v-if="r.as || r.undoes"
          class="wrap-anywhere"
          data-test="rejected-in-batch-as"
        >
          {{ rejectedInstead(r, t) }}
        </p>
        <p class="whitespace-pre-wrap">
          {{ t('decision.reason', { reason: r.reason ?? '' }) }}
        </p>
        <ChangedSince v-if="r.changed !== undefined" :changed="r.changed" />
      </li>
    </ul>
    <p v-if="more > 0" class="text-sm">
      {{ tn('rejectedBefore.batchMore', more) }}
    </p>
  </Card>
</template>
