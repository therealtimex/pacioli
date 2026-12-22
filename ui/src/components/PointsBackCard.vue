<script setup lang="ts">
/**
 * Issue 201: a return of a sale partly paid with loyalty points: what comes
 * back as money and what as points, until when they can be used, and whether
 * the customer can use them now. Asked to cancel it: what that takes back.
 * Points whose last day has passed have expired, and nothing else is said.
 */
import { computed } from 'vue';
import { amt, day } from '../lib/format';
import { pointsWords } from '../lib/points';
import { t } from '../lib/session';
import type { PointsBack } from '../lib/view';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  back: PointsBack;
  /** The return's total, as the document has it. */
  total: unknown;
  currency: string | null;
  /** A request to cancel the return. */
  cancels?: boolean;
  /** Nothing is asked any more: what the customer can do now isn't said. */
  settled?: boolean;
  /** On the credit note's own page: a card like the others there. */
  page?: boolean;
  /** In a batch: the returns before it there count as posted. */
  batch?: boolean;
  /** The return has posted: expired points are only said, not a warning. */
  posted?: boolean;
}>();
const money = computed(() => String(props.total ?? '0').replace(/^-/, ''));
const points = computed(() => pointsWords(props.back.points));
const gives = computed(() => {
  const { points: n, sale, value } = props.back;
  const key = n
    ? Number(money.value)
      ? 'pointsBack.gives'
      : 'pointsBack.givesOnly'
    : 'pointsBack.givesNone';
  return t(key, {
    money: amt(money.value, props.currency),
    value: amt(value, props.currency),
    points: points.value,
    sale,
  });
});
const stays = computed(() => {
  const { stays: left, sale } = props.back;
  return left
    ? t('pointsBack.stays', {
        sale,
        value: amt(left.value, props.currency),
        points: pointsWords(left.points),
      })
    : null;
});
/**
 * Issue 273: other returns of the sale changed what it gives back since it was
 * drafted (what is asked for), or since it was asked for (it can't post).
 */
const other = computed(() => {
  const { now, drafted, sale } = props.back;
  const was = now ?? drafted;
  if (!was || props.cancels) return null;
  return {
    moved: Boolean(now),
    text: t(
      now
        ? 'pointsBack.now'
        : props.batch
        ? 'pointsBack.draftedInBatch'
        : 'pointsBack.drafted',
      {
        money: amt(was.money, props.currency),
        points: pointsWords(was.points),
        sale,
      }
    ),
  };
});
const shown = computed(() =>
  Boolean(
    props.back.points ||
      (!props.cancels && (Number(props.back.value) !== 0 || props.back.stays))
  )
);
const expired = computed(() => props.back.today?.use === 'expired');
const today = computed(() =>
  props.settled || expired.value ? null : props.back.today
);
/** When they stop counting. */
const until = computed(() =>
  props.back.lastDay
    ? t(expired.value ? 'pointsBack.expired' : 'pointsBack.until', {
        date: day(props.back.lastDay),
      })
    : t('pointsBack.noExpiry')
);
</script>

<template>
  <component
    :is="page ? Card : 'section'"
    v-if="shown"
    class="space-y-2"
    :class="page ? 'p-4 sm:p-6' : 'rounded-md border border-border p-3'"
    data-test="points-back"
  >
    <component
      :is="page ? 'h2' : 'h3'"
      class="font-semibold break-words"
      :class="{ 'text-lg': page }"
      >{{ t('pointsBack.title') }}</component
    >
    <p v-if="cancels" class="break-words" data-test="points-back-cancel">
      {{ t('pointsBack.cancel', { points }) }}
    </p>
    <template v-else>
      <p class="break-words" data-test="points-back-gives">
        <WholeText :text="gives" />
      </p>
      <component
        :is="other.moved ? Notice : 'div'"
        v-if="other"
        :level="other.moved ? 'attention' : undefined"
        :data-test="other.moved ? 'points-back-now' : 'points-back-drafted'"
      >
        <p class="break-words"><WholeText :text="other.text" /></p>
      </component>
      <p
        v-if="page && !posted"
        class="break-words text-text-muted"
        data-test="points-back-worked-out-again"
      >
        {{ t('pointsBack.asDrafted') }}
      </p>
      <component
        :is="expired && !settled && !posted ? Notice : 'div'"
        v-if="back.points"
        :level="expired && !settled && !posted ? 'attention' : undefined"
        data-test="points-back-until"
      >
        <p class="break-words"><WholeText :text="until" /></p>
      </component>
      <p
        v-if="today && today.use === 'ok' && today.worth !== null"
        class="break-words"
        data-test="points-back-worth"
      >
        {{
          t('pointsBack.worthToday', {
            value: amt(back.value, currency),
            sale: back.sale,
            program: today.program ?? '',
            worth: amt(today.worth, currency),
          })
        }}
      </p>
      <Notice
        v-if="today && today.use !== 'ok'"
        level="attention"
        :data-use="today.use"
        data-test="points-back-unusable"
      >
        <p class="break-words">
          {{
            t(`pointsBack.use.${today.use}`, { program: today.program ?? '' })
          }}
        </p>
      </Notice>
      <p v-if="stays" class="break-words" data-test="points-back-stays">
        <WholeText :text="stays" />
      </p>
    </template>
  </component>
</template>
