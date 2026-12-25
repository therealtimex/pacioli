<script setup lang="ts">
/**
 * Issue 328: the earlier rejections of this cancellation, newest first: who
 * rejected it, when and why, and what the agent had written then. Above the
 * decision NoticeAbove says it in a sentence and jumps here. Read live, not
 * part of what is signed. Issue 383: the same for a draft, with what changed
 * since each.
 */
import { computed } from 'vue';
import { when } from '../lib/format';
import { rejectedInstead, rejectedTitle } from '../lib/rejectedBefore';
import { t, tn } from '../lib/session';
import type { RejectedBeforeView } from '../lib/view';
import ChangedSince from './ChangedSince.vue';
import DeciderLabel from './DeciderLabel.vue';
import Card from './ui/Card.vue';

const props = defineProps<{
  rejected: RejectedBeforeView;
  /** Issue 383: a draft, not a cancellation. */
  draft?: boolean;
}>();
const older = computed(() => props.rejected.count - props.rejected.last.length);
/** Only while the agent still has to wait. */
const waitsUntil = computed(() => {
  const from = props.rejected.askAgainFrom;
  return from && Date.parse(from) > Date.now() ? from : null;
});
</script>

<template>
  <Card class="space-y-3 p-4 sm:p-6" data-test="rejected-before">
    <h2
      class="text-lg font-semibold"
      tabindex="-1"
      data-test="rejected-before-heading"
    >
      {{ rejectedTitle(rejected, !!draft, t) }}
    </h2>
    <ul class="space-y-3 text-sm">
      <li
        v-for="r in rejected.last"
        :key="`${r.id} ${r.as ?? ''}`"
        class="space-y-1 break-words"
        data-test="rejected-before-row"
      >
        <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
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
          data-test="rejected-before-as"
        >
          {{ rejectedInstead(r, t) }}
        </p>
        <p class="whitespace-pre-wrap">
          {{ t('decision.reason', { reason: r.reason ?? '' }) }}
        </p>
        <p class="whitespace-pre-wrap text-text-muted">
          {{ t('rejectedBefore.asked', { reason: r.asked }) }}
        </p>
        <ChangedSince v-if="r.changed !== undefined" :changed="r.changed" />
      </li>
    </ul>
    <p v-if="older > 0" class="text-sm" data-test="rejected-before-older">
      {{ tn('rejectedBefore.older', older) }}
    </p>
    <p v-if="waitsUntil" class="text-sm" data-test="rejected-before-wait">
      {{ t('rejectedBefore.wait', { at: when(waitsUntil) }) }}
    </p>
  </Card>
</template>
