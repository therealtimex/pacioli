<script setup lang="ts">
/**
 * Task 70b (#70 S2-3): after a decision, one status line in the place of the
 * four boxes: "Approved by you at 16:52 · Posted 2 of 5". It follows the
 * page's own reads (a batch's posting poll), so it updates itself, with no
 * Check again and no tool names. Then the way on: Next: the oldest other
 * request waiting, or "You're all caught up". It shows what the page
 * gives it, and asks the server for nothing itself.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { when } from '../lib/format';
import { deciderName } from '../lib/decider';
import { decidedWords, postingWords } from '../lib/review';
import type { NextRequest } from '../lib/nextRequest';
import type { Decision } from '../lib/view';
import Card from './ui/Card.vue';
import Button from './ui/Button.vue';

const props = defineProps<{
  id: string;
  decision: Decision;
  action?: string;
  batch: boolean;
  posted: number;
  documents: number;
  effectiveStatus: string;
  draftedBy?: string | null;
  /**
   * Approved, but it can't post as it stands, as the page's stop says
   * (ui r187: vatWrongSide; issue 354: any reason to refuse it now).
   */
  cantPost?: boolean;
  /** Issue 359: held back by the approval rules, as their card says. */
  held?: boolean;
  /** Issue 383: a batch: some of it doesn't post, the others do. */
  others?: boolean;
  /** The decision was already recorded (a replay): said after the line. */
  replayed?: boolean;
  /**
   * The way on (the page asks: lib/nextRequest.ts): Next, false when
   * nothing else waits ("You're all caught up", not said when held or
   * lapsed: this one needs a new approval), null
   * while not known.
   */
  next: NextRequest;
}>();

const line = computed(() => {
  const who = decidedWords(
    t,
    props.decision,
    deciderName(),
    when,
    props.action
  );
  const posting =
    props.decision.decision === 'approve'
      ? postingWords(t, {
          action: props.action,
          batch: props.batch,
          posted: props.posted,
          documents: props.documents,
          effectiveStatus: props.effectiveStatus,
          draftedBy: props.draftedBy,
          cantPost: props.cantPost,
          held: props.held,
          others: props.others,
        })
      : '';
  return posting ? `${who} · ${posting}` : who;
});
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-3" data-test="after-decision">
    <p
      class="font-semibold"
      role="status"
      tabindex="-1"
      data-test="decision-status"
    >
      {{ line }}
    </p>
    <p
      class="text-sm whitespace-pre-wrap break-words"
      data-test="decision-status-reason"
    >
      {{ t('decision.reason', { reason: decision.reason }) }}
    </p>
    <p v-if="replayed" class="text-sm text-text-muted" data-test="replayed">
      {{ t('decide.replayed') }}
    </p>
    <Button
      v-if="next"
      :to="{ name: 'detail', params: { id: next.id } }"
      class="w-full justify-center text-center whitespace-normal"
      data-test="next-request"
      >{{ next.words }}</Button
    >
    <p
      v-else-if="next === false && !held && effectiveStatus !== 'lapsed'"
      class="font-medium text-status-success-fg"
      data-test="caught-up"
    >
      {{ t('after.caughtUp') }}
    </p>
    <router-link
      v-if="next === false"
      to="/approvals"
      class="link text-sm"
      data-test="to-inbox"
      >{{ t('app.back') }}</router-link
    >
  </Card>
</template>
