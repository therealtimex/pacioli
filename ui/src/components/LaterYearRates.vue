<script setup lang="ts">
/**
 * Issue 453: why a payment dated before exchange rates of a later financial
 * year can't be posted, and what to do: the steps, or to cancel nothing and
 * ask. The entries with the rates can be many (one a month), so more than two
 * are folded, and on paper they are open (Product/UX).
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { formatDay } from '../lib/i18n';
import { session, t } from '../lib/session';
import type { CantPost } from '../lib/view';
import LinkedText from './LinkedText.vue';

const props = defineProps<{ facts: NonNullable<CantPost['facts']> }>();
/** In the order to cancel them. */
const rates = computed(() => props.facts.rates ?? []);
const steps = computed(() => props.facts.why === 'laterYearRates');
const invoice = computed(() => props.facts.invoice ?? '');
const OPEN = 2;

const fold = ref<HTMLDetailsElement | null>(null);
let shut = false;
const unfold = () => {
  shut = !!fold.value && !fold.value.open;
  if (shut && fold.value) fold.value.open = true;
};
const refold = () => {
  if (shut && fold.value) fold.value.open = false;
  shut = false;
};
const win = typeof window === 'undefined' ? null : window;
onMounted(() => {
  win?.addEventListener?.('beforeprint', unfold);
  win?.addEventListener?.('afterprint', refold);
});
onBeforeUnmount(() => {
  win?.removeEventListener?.('beforeprint', unfold);
  win?.removeEventListener?.('afterprint', refold);
});
</script>

<template>
  <div data-test="cant-post-why" class="space-y-1">
    <p v-if="!steps" class="font-semibold" data-test="later-year-stop">
      {{ t('cantPost.laterYear.stop') }}
    </p>
    <p>
      {{
        t('cantPost.laterYear.why', {
          invoice,
          date: formatDay(session.lang, facts.date ?? ''),
        })
      }}
      <template v-if="!steps">
        {{
          t(
            facts.why === 'laterYearClosed'
              ? 'cantPost.laterYear.closed'
              : 'cantPost.laterYear.paid'
          )
        }}
      </template>
    </p>
    <component
      :is="steps ? 'ol' : 'div'"
      :class="{ 'list-decimal pl-5 space-y-1': steps }"
    >
      <component :is="steps ? 'li' : 'div'">
        <template v-if="steps">{{ t('cantPost.laterYear.cancel') }}</template>
        <details
          ref="fold"
          :open="rates.length <= OPEN"
          data-test="later-year-rates"
        >
          <summary class="link cursor-pointer">
            {{ t('cantPost.laterYear.entries', { count: rates.length }) }}
          </summary>
          <ol class="list-decimal pl-5">
            <li v-for="r in rates" :key="r.name" class="break-words">
              <LinkedText
                :text="`${r.name} (${formatDay(session.lang, r.date)})`"
                :documents="[{ schemaName: 'JournalEntry', name: r.name }]"
              />
            </li>
          </ol>
        </details>
      </component>
      <template v-if="steps">
        <li>{{ t('cantPost.laterYear.post') }}</li>
        <li>{{ t('cantPost.laterYear.again') }}</li>
      </template>
    </component>
  </div>
</template>
