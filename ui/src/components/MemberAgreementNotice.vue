<script setup lang="ts">
/**
 * Issue 265: a cooperative's business with a member counts as with members
 * only under the member's written agreement (Law 17/2023 Art. 4), so whoever
 * approves a sale, or a journal entry's income for members, sees the
 * agreement that covers its day, or that none does, or that the entry
 * doesn't say who it is with. The server's facts, read when the page is
 * (agent-tools/linePurpose.ts): nothing signed, and Approve stays.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { day } from '../lib/format';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** Empty when the entry names nobody; all of them when it names several. */
  party: string;
  /** The sale's or entry's day. */
  date: string;
  agreement: { began: string; ended: string | null } | null;
  /** In a batch: the document it is about. */
  name?: string;
  /** A credit note: the sale it takes back, whose day `date` then is. */
  original?: string;
  /** Income in a journal entry, and who the entry is with. */
  income?: 'party' | 'nobody' | 'several';
  /** The year for which the owner said nothing is in writing with them. */
  nothingIn?: string;
}>();

const returned = computed(() =>
  props.original
    ? t('review.memberAgreement.returned', {
        original: props.original,
        date: day(props.date),
      })
    : ''
);
const covered = computed(() => {
  const a = props.agreement;
  if (!a) return '';
  const vars = {
    party: props.party,
    began: day(a.began),
    ended: a.ended ? day(a.ended) : '',
  };
  if (props.income)
    return t(
      a.ended
        ? 'review.memberAgreement.incomeFromTo'
        : 'review.memberAgreement.incomeFrom',
      vars
    );
  return t(
    a.ended ? 'review.memberAgreement.fromTo' : 'review.memberAgreement.from',
    vars
  );
});
const missing = computed(() => {
  const vars = {
    name: props.name ?? '',
    party: props.party,
    date: day(props.date),
    year: props.nothingIn ?? '',
  };
  if (props.nothingIn)
    return t(
      props.name
        ? 'review.memberAgreement.nothingFor'
        : 'review.memberAgreement.nothing',
      vars
    );
  if (props.income === 'nobody')
    return t(
      props.name
        ? 'review.memberAgreement.nobodyIn'
        : 'review.memberAgreement.nobody',
      vars
    );
  if (props.income === 'several')
    return t(
      props.name
        ? 'review.memberAgreement.severalIn'
        : 'review.memberAgreement.several',
      vars
    );
  return t(
    props.name
      ? 'review.memberAgreement.missingIn'
      : 'review.memberAgreement.missing',
    vars
  );
});
const then = computed(() =>
  props.income === 'nobody'
    ? t('review.memberAgreement.nobodyThen')
    : props.income === 'several'
    ? t('review.memberAgreement.severalThen')
    : t('review.memberAgreement.rule')
);
</script>

<template>
  <Notice v-if="agreement" level="note" data-test="member-agreement"
    ><template v-if="returned">{{ returned }} </template>{{ covered }}</Notice
  >
  <Notice
    v-else
    level="attention"
    :title="missing"
    data-test="member-agreement-missing"
  >
    <p v-if="returned">{{ returned }}</p>
    <p>{{ then }}</p>
  </Notice>
</template>
