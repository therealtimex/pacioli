<script setup lang="ts">
/**
 * Issue 265 (task co1 round 2 step 5): what the owner has said about a
 * cooperative's year, folded: what, who and when, each with Take back. The
 * year's own answers can't change once its distribution is posted or named
 * (the server refuses); then the page says so in place of the button. The
 * question about interest, which holds nothing up, is asked here too.
 */
import { computed, ref } from 'vue';
import { t } from '../lib/session';
import { amt, day, when } from '../lib/format';
import {
  answerWords,
  type SplitAnswerView,
  type SplitSaved,
  type SplitWrite,
} from '../lib/splitQuestions';
import SplitRecord from './SplitRecord.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import FieldError from './ui/FieldError.vue';

const props = defineProps<{
  answers: readonly SplitAnswerView[];
  /** The year's interest, while nobody has said whose it is. */
  interest: { amount: string } | null;
  fiscalYear: string;
  currency: string | null;
  owner: boolean;
  /** Why the year's own answers can't change; empty: they can. */
  closed: string;
}>();
const emit = defineEmits<{
  (e: 'saved', answer: SplitSaved, back: boolean): void;
}>();

const money = (v: string) => amt(v, props.currency);
const key = (a: SplitAnswerView) => JSON.stringify(a.takeBack);
const rows = computed(() =>
  props.answers.map((a) => ({
    key: key(a),
    words: answerWords(a, props.fiscalYear, { t, money, day }),
    who: t(a.at ? 'dist.a.whoWhen' : 'dist.a.who', {
      by: a.by,
      at: a.at ? when(a.at) : '',
      reason: a.reason,
    }),
    fixed: a.what === 'statement' && !!props.closed,
    back: a.takeBack as SplitWrite,
  }))
);
const taking = ref('');
function taken(answer: SplitSaved) {
  taking.value = '';
  emit('saved', answer, true);
}

const fundInterest = ref<'' | 'yes' | 'no'>('');
const tried = ref(false);
const writeInterest = (): SplitWrite | null =>
  fundInterest.value
    ? {
        cooperativeYear: {
          fiscalYear: props.fiscalYear,
          kind: 'fund-interest',
          answer: fundInterest.value,
        },
      }
    : null;
</script>

<template>
  <div
    v-if="rows.length || interest"
    class="space-y-4"
    data-test="split-answered"
  >
    <Card v-if="interest" class="space-y-3 p-4" data-test="split-interest">
      <fieldset class="space-y-2">
        <legend class="font-medium">
          {{ t('dist.q.interest.ask', { amount: money(interest.amount) }) }}
        </legend>
        <p class="max-w-prose text-sm">{{ t('dist.q.interest.what') }}</p>
        <template v-if="owner">
          <label
            v-for="v in ['yes', 'no'] as const"
            :key="v"
            class="flex items-start gap-2 text-sm"
          >
            <input
              type="radio"
              name="split-interest"
              class="mt-1"
              :value="v"
              :checked="fundInterest === v"
              :data-test="`split-interest-${v}`"
              @change="fundInterest = v"
            />
            <span>{{ t(`dist.q.interest.${v}`) }}</span>
          </label>
        </template>
      </fieldset>
      <template v-if="owner">
        <FieldError v-if="tried && !fundInterest" field="splitInterest">{{
          t('dist.q.missing')
        }}</FieldError>
        <SplitRecord
          id="split-interest"
          :write="writeInterest"
          @tried="tried = true"
          @saved="(x) => emit('saved', x, false)"
        />
      </template>
    </Card>

    <details v-if="rows.length" data-test="split-answers">
      <summary class="font-medium">
        {{ t('dist.a.title', { count: rows.length }) }}
      </summary>
      <p
        v-if="owner && closed"
        class="max-w-prose pt-2 text-sm"
        data-test="split-closed"
      >
        {{ closed }}
      </p>
      <ul class="space-y-3 pt-2">
        <li
          v-for="(r, i) in rows"
          :key="r.key"
          class="space-y-1 border-t border-border pt-2"
          data-test="split-answer"
        >
          <p class="wrap-anywhere">{{ r.words }}</p>
          <p class="text-sm text-text-muted wrap-anywhere">{{ r.who }}</p>
          <template v-if="owner && !r.fixed">
            <Button
              v-if="taking !== r.key"
              variant="outline"
              size="sm"
              :aria-label="t('dist.a.takeBackOf', { answer: r.words })"
              data-test="split-take-back"
              @click="taking = r.key"
              >{{ t('dist.a.takeBack') }}</Button
            >
            <template v-else>
              <p
                v-if="closed"
                class="max-w-prose text-sm"
                data-test="split-back-posted"
              >
                {{ t('dist.a.takeBackPosted', { year: fiscalYear }) }}
              </p>
              <SplitRecord
                :id="`split-back-${i}`"
                cancel
                :label="t('dist.a.takeBack')"
                :write="() => r.back"
                @cancel="taking = ''"
                @saved="taken"
              />
            </template>
          </template>
        </li>
      </ul>
    </details>
  </div>
</template>
