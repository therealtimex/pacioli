<script setup lang="ts">
/**
 * issue 112 (task vn12): the two ways a household's income tax can be
 * worked out, side by side (HouseholdMethodsSheet), one year at a time. One
 * read of `GET /api/view/household-methods?year=`; nothing is set or filed.
 *
 * - The year is in the address; with none the server opens on last year
 *   when the books hold revenue for it (a whole year is the better guide).
 * - Back goes where the owner came from: the tax card, on the period and
 *   quarter it had, or the tax status in Settings (`?from=settings`).
 * - For the owner and a named approver; not a viewer's page.
 */
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { notHouseholdWords } from '../lib/household';
import { typeWords } from '../lib/organizationType';
import { errorWords } from '../lib/pageState';
import {
  METHODS_FROM_SETTINGS,
  type HouseholdMethodsView,
} from '../lib/householdMethods';
import Label from '../components/ui/Label.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import HouseholdMethodsSheet from '../components/HouseholdMethodsSheet.vue';
import WholeText from '../components/WholeText.vue';

const route = useRoute();
const router = useRouter();
const asked = computed(() =>
  typeof route.query.year === 'string' ? route.query.year : ''
);
/** The household page as the owner left it, when they came from there. */
const before = (router.options.history.state as { back?: unknown } | null)
  ?.back;
const household =
  typeof before === 'string' && router.resolve(before).name === 'household'
    ? before
    : { name: 'household' };
const back = computed(() =>
  // Issue 247: back into Settings' row only for the owner, whose it is.
  route.query.from === METHODS_FROM_SETTINGS && isOwnerSignIn()
    ? {
        to: { name: 'settings', query: { focus: 'household-tax-status' } },
        label: t('nav.settings'),
      }
    : { to: household, label: t('household.title') }
);

/** Nothing to show, in words: not a household, or no rates for the year. */
const none = ref('');
const view = useLoad<HouseholdMethodsView>(async () => {
  none.value = '';
  try {
    const out = await api.view<{ householdMethods: HouseholdMethodsView }>(
      token(),
      'household-methods',
      asked.value ? { year: asked.value } : {}
    );
    if (!out.householdMethods.methods) none.value = t('methods.noRates');
    return out.householdMethods;
  } catch (err) {
    const words = notHouseholdWords(err, t, (x) => typeWords(x, t));
    if (words) none.value = words;
    throw new Error(words ?? errorWords(handleError(err)));
  }
});
watch(asked, () => void view.load({ keep: true }), { immediate: true });

const m = computed(() => view.data.value?.methods ?? null);
const state = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (view.error.value) return none.value ? 'empty' : 'error';
  if (!view.data.value) return 'loading';
  return m.value ? 'ready' : 'empty';
});
const yearText = (y: number) =>
  y === Number(view.data.value?.today.slice(0, 4))
    ? t('methods.yearSoFar', { year: String(y) })
    : String(y);
function onYear(y: string) {
  void router.replace({ query: { ...route.query, year: y } });
}
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="methods">
    <PageHeader
      :title="t('methods.title')"
      :intro="t('methods.intro')"
      :back="back"
    />
    <div
      v-if="view.data.value && view.data.value.years.length > 1 && m"
      class="space-y-1"
    >
      <Label for="methods-year">{{ t('methods.year') }}</Label>
      <Select
        id="methods-year"
        :model-value="String(m.year)"
        data-test="methods-year"
        @update:model-value="onYear"
      >
        <option v-for="y in view.data.value.years" :key="y" :value="String(y)">
          {{ yearText(y) }}
        </option>
      </Select>
    </div>
    <StateBlock
      :state="state"
      :rows="6"
      :error="view.error.value"
      data-test="methods-state"
      @retry="view.load"
    >
      <template #empty
        ><span data-test="methods-none"><WholeText :text="none" /></span
      ></template>
      <HouseholdMethodsSheet v-if="m" :m="m" :is-owner="isOwnerSignIn()" />
    </StateBlock>
  </main>
</template>
