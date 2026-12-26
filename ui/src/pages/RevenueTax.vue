<script setup lang="ts">
/**
 * Task vn12 (issue 116): a micro-enterprise's VAT and corporate income tax
 * on its revenue, one quarter at a time (`GET /api/view/micro-revenue-tax`):
 * a card for each tax group in force in the quarter. A preview: nothing is
 * posted or filed, and no method is recommended.
 *
 * - The quarter is in the address; with none, today's, worked out to today.
 * - The owner sorts the business lines into kinds here, for the quarter's
 *   year, or for the year of the sale a return goes back to.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { day } from '../lib/format';
import { wordsIn } from '../lib/household';
import { quarterName } from '../lib/householdTax';
import { errorWords } from '../lib/pageState';
import { reportsBack } from '../lib/reportPage';
import { kindYears, type RevenueTaxView } from '../lib/revenueTax';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Label from '../components/ui/Label.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import RevenueTaxCard from '../components/RevenueTaxCard.vue';
import RevenueTaxKindsForm from '../components/RevenueTaxKindsForm.vue';
import WholeText from '../components/WholeText.vue';

const route = useRoute();
const router = useRouter();
const asked = computed(() =>
  typeof route.query.quarter === 'string' ? route.query.quarter : ''
);
const isMicro = computed(
  () => session.companyView?.organizationType === 'micro'
);
const view = useLoad<RevenueTaxView | null>(async () => {
  if (!isMicro.value) return null;
  return (
    await api.view<{ microRevenueTax: RevenueTaxView }>(
      token(),
      'micro-revenue-tax',
      asked.value ? { quarter: asked.value } : {}
    ).catch((err) => {
      throw new Error(errorWords(handleError(err)));
    })
  ).microRevenueTax;
});
const v = computed(() => view.data.value ?? null);
const state = computed<'loading' | 'empty' | 'error' | 'ready'>(() =>
  !isMicro.value
    ? 'empty'
    : view.error.value
    ? 'error'
    : v.value
    ? 'ready'
    : 'loading'
);

const years = computed(() =>
  v.value && isOwnerSignIn() ? kindYears(v.value) : []
);
const kindsOf = (year: number) => v.value?.kinds.find((k) => k.year === year);
/** Nothing saved yet for a year the quarter needs: the first thing to do. */
const firstChoice = computed(() =>
  v.value ? kindYears(v.value).some((y) => !kindsOf(y)?.setBy) : false
);
const formYear = ref<number | null>(null);
const form = computed(() =>
  formYear.value === null ? null : kindsOf(formYear.value) ?? null
);
const saved = ref('');
const savedEl = ref<HTMLElement | null>(null);
watch(
  asked,
  () => {
    // An open form stays: it is a year's, and what was chosen isn't lost.
    saved.value = '';
    void view.load({ keep: true });
  },
  { immediate: true }
);

const buttonWords = (year: number) =>
  t(kindsOf(year)?.setBy ? 'revenueTax.change' : 'revenueTax.choose', {
    year: String(year),
  });
function open(year: number) {
  saved.value = '';
  formYear.value = year;
}
function close() {
  const year = String(formYear.value);
  formYear.value = null;
  void nextTick(() =>
    document?.getElementById(`revenue-tax-open-${year}`)?.focus()
  );
}
async function onSaved(changed: boolean, left: number) {
  formYear.value = null;
  await view.load({ keep: true });
  saved.value = !changed
    ? t('revenueTax.unchanged')
    : left
    ? tn('revenueTax.savedPart', left)
    : t('revenueTax.saved');
  await nextTick();
  savedEl.value?.focus();
}
function onQuarter(quarter: string) {
  void router.replace({ query: { ...route.query, quarter } });
}
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="revenue-tax">
    <PageHeader
      :title="t('revenueTax.title')"
      :back="reportsBack()"
      :intro="t('revenueTax.intro')"
    />
    <BooksChangedNotice v-if="v" :up-to="v.toDate" />
    <div v-if="v" class="space-y-1">
      <Label for="revenue-tax-quarter">{{ t('revenueTax.quarter') }}</Label>
      <Select
        id="revenue-tax-quarter"
        :model-value="v.quarter"
        data-test="revenue-tax-quarter"
        @update:model-value="onQuarter"
      >
        <option v-for="q in v.quarters" :key="q.quarter" :value="q.quarter">
          {{ quarterName(q.quarter) }}
        </option>
      </Select>
      <p
        v-if="v.askedIgnored"
        class="text-sm text-text-muted"
        data-test="revenue-tax-asked-ignored"
      >
        {{
          t('revenueTax.askedIgnored', { quarter: quarterName(v.askedIgnored) })
        }}
      </p>
      <p
        v-if="!v.wholeQuarter"
        class="text-sm text-text-muted"
        data-test="revenue-tax-so-far"
      >
        <WholeText :text="t('revenueTax.soFar', { date: day(v.to) })" />
      </p>
    </div>
    <StateBlock
      :state="state"
      :rows="6"
      :error="view.error.value"
      data-test="revenue-tax-state"
      @retry="view.load"
    >
      <template #empty
        ><span data-test="revenue-tax-not-micro">{{
          t('revenueTax.notMicro')
        }}</span></template
      >
      <div v-if="v" class="space-y-4">
        <p
          v-if="saved"
          ref="savedEl"
          tabindex="-1"
          role="status"
          data-test="revenue-tax-saved"
        >
          {{ saved }}
        </p>
        <Card v-if="form" class="p-4">
          <RevenueTaxKindsForm
            :key="form.year"
            :setup="form"
            @saved="onSaved"
            @cancel="close"
          />
        </Card>
        <p v-else-if="firstChoice" data-test="revenue-tax-first-choice">
          {{
            t(
              isOwnerSignIn()
                ? 'revenueTax.mustChoose'
                : 'revenueTax.ownerChooses'
            )
          }}
        </p>
        <div v-if="!form && years.length" class="flex flex-wrap gap-2">
          <Button
            v-for="y in years"
            :id="`revenue-tax-open-${y}`"
            :key="y"
            :variant="kindsOf(y)?.setBy ? 'outline' : 'primary'"
            data-test="revenue-tax-open"
            @click="open(y)"
            >{{ buttonWords(y) }}</Button
          >
        </div>
        <RevenueTaxCard
          v-for="s in v.spans"
          :key="s.fromDate"
          :span="s"
          :several="v.spans.length > 1"
        />
        <p class="text-sm text-text-muted" data-test="revenue-tax-preview">
          <WholeText :text="wordsIn(v.preview, session.lang)" />
        </p>
      </div>
    </StateBlock>
  </main>
</template>
