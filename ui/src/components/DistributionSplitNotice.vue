<script setup lang="ts">
/**
 * Issue 265: an accountant checks the split of a cooperative's income
 * between members and others before anyone approves the year's distribution,
 * and the rules leave some points open (finance-architect's words). On the
 * Income distribution page, on the draft's approval and on its batch's.
 * Display only: Approve stays.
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
  /** On the page: that entry was split as Pacioli did it before. */
  oldSplit?: boolean;
  /** The owner stated that the year's income can't be separated. */
  notSeparable?: boolean;
  reader?: boolean;
}>();

/** What the rules leave open; only the last two when it can't be separated. */
const POINTS = ['management', 'produce', 'loss', 'tax', 'exempt'];
const points = computed(() => (props.notSeparable ? POINTS.slice(3) : POINTS));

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
    <p v-if="posted && oldSplit" data-test="dist-check-old-split">
      {{ t('dist.check.postedOldSplit', { entry: posted }) }}
    </p>
    <p data-test="dist-check-fact">
      {{ t(notSeparable ? 'dist.check.factNotSeparable' : 'dist.check.fact') }}
    </p>
    <ul class="list-disc space-y-1 pl-5" data-test="dist-check-points">
      <li v-for="p in points" :key="p">{{ t(`dist.check.point.${p}`) }}</li>
    </ul>
  </Notice>
</template>
