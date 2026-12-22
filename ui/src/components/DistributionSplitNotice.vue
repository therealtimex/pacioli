<script setup lang="ts">
/**
 * Issue 265: Pacioli's split of a cooperative's income between members and
 * others doesn't follow the rule yet, so an accountant checks it before
 * anyone approves the year's distribution. On the Income distribution page,
 * on the draft's approval and on its batch's. Display only: Approve stays.
 *
 * What to do comes first, so a phone's first screen has it (Product/UX,
 * co1), and by where the reader is; a viewer reads the fact alone.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  context: 'page' | 'approval' | 'batch';
  /** In a batch: the distribution it is about. */
  name?: string;
  /** On an approval: the year it distributes. */
  year?: string;
  /** Approved, but not posted yet. */
  approved?: boolean;
  /** On the page: the year's entry that is posted already. */
  posted?: string;
  /** That entry is the accountant's, named by the owner: nothing to check. */
  named?: boolean;
  reader?: boolean;
}>();

const act = computed(() =>
  props.posted
    ? t(props.named ? 'dist.check.named' : 'dist.check.posted', {
        entry: props.posted,
      })
    : props.approved
    ? t('dist.check.approved')
    : t(`dist.check.${props.context}`, { entry: props.name ?? '' })
);
</script>

<template>
  <Notice
    level="attention"
    :title="t('dist.check.title')"
    data-test="dist-check"
    :data-context="context"
  >
    <p v-if="name" class="id wrap-anywhere" data-test="dist-check-document">
      {{ name }}
    </p>
    <p v-if="context === 'page'" data-test="dist-check-preview">
      {{ t('dist.preview') }}
    </p>
    <p v-if="!reader" data-test="dist-check-act">{{ act }}</p>
    <p v-if="year && !reader" data-test="dist-check-done">
      {{ t('dist.check.done', { year }) }}
    </p>
    <p data-test="dist-check-fact">{{ t('dist.check.fact') }}</p>
  </Notice>
</template>
