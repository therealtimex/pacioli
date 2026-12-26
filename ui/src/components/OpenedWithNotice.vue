<script setup lang="ts">
/**
 * Issue 398: on a till session's request that waits, what its approver should
 * know about the cashier's sign-in the session was opened with. A note, not a
 * lock, and never a confirmation: a session made up in the company file can
 * name a real cashier.
 */
import { isUsualSignIn, openedWithWords } from '../lib/cashiers';
import type { SessionSignIn } from '../lib/view';
import { t } from '../lib/session';
import Notice from './ui/Notice.vue';

defineProps<{ openedWith: SessionSignIn }>();
</script>

<template>
  <Notice
    v-if="isUsualSignIn(openedWith)"
    level="note"
    :data-why="openedWith.why"
    data-test="opened-with"
    ><span class="break-words">{{ openedWithWords(openedWith, t) }}</span
    >{{ ' ' }}<span>{{ t('openedWith.compare') }}</span></Notice
  >
  <Notice
    v-else
    level="attention"
    :data-why="openedWith.why"
    data-test="opened-with"
  >
    <template #title
      ><span tabindex="-1" data-test="opened-with-heading">{{
        t('openedWith.title')
      }}</span></template
    >
    <p class="break-words">{{ openedWithWords(openedWith, t) }}</p>
    <p>{{ t('openedWith.look') }}</p>
  </Notice>
</template>
