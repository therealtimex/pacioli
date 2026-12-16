<script setup lang="ts">
/**
 * issue 139 (task hh5): a Vietnamese individual landlord's own page (cho
 * thuê bất động sản), a read-only preview: one read of `GET
 * /api/view/landlord` (the register, the year's and each half's 01/BĐS,
 * the owner's choices). Built to Product/UX hh5 ask 1:
 *
 * - The page head: the title, the preview Alert, and one period Select
 *   (Q2: it changes cards 1–3), the native Select, offering only the
 *   returns the owner files under the filing in force (S2-2: twice, the
 *   halves; once or at or under 1 billion, the year), each with its due
 *   date; it opens on the one due next. The period is in the address
 *   (`?period=`); the year is the view's (the table covers 2026 and 2027).
 * - Card 1, the year and the return (LandlordTaxCard), with the owner's
 *   form in place of its button (Q4); card 2, 01/BK-BĐS split
 *   (LandlordAppendixCard, S2-1); card 3, the leases the tenant files for
 *   (LandlordTenantCard); card 4, the register, last (LandlordRegisterCard).
 * - No leases yet: the page's one empty state, no other card (S4-4).
 * - Not a landlord, by address: the words with the way out, for the owner
 *   where the organization type is changed (S4-5).
 * - A viewer reads it (VIEWER_PAGES); the owner's form is the owner's.
 */
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { reportsBack } from '../lib/reportPage';
import { day } from '../lib/format';
import { wordsIn } from '../lib/household';
import { typeWords } from '../lib/organizationType';
import {
  landlordDue,
  notLandlordType,
  periodDueNext,
  periodsFiled,
  type LandlordPeriod,
  type LandlordView,
} from '../lib/landlord';
import Alert from '../components/ui/Alert.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Label from '../components/ui/Label.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import LandlordTaxCard from '../components/LandlordTaxCard.vue';
import LandlordAppendixCard from '../components/LandlordAppendixCard.vue';
import LandlordTenantCard from '../components/LandlordTenantCard.vue';
import LandlordRegisterCard from '../components/LandlordRegisterCard.vue';

const route = useRoute();
const router = useRouter();

/** Not a landlord: the type the server named ('' for none), else false. */
const notLandlord = ref<string | false>(false);
const view = useLoad<LandlordView>(async () => {
  notLandlord.value = false;
  try {
    const out = await api.view<{ landlord: LandlordView }>(
      token(),
      'landlord',
      {}
    );
    return out.landlord;
  } catch (err) {
    const type = notLandlordType(err);
    if (type !== false) {
      notLandlord.value = type;
      throw new Error(
        t('landlord.notLandlord', {
          type: type ? typeWords(type, t) : t('forms.otherType.noType'),
        })
      );
    }
    throw new Error(handleError(err));
  }
});
void view.load();

const v = computed(() => view.data.value);
const periods = computed(() => (v.value ? periodsFiled(v.value) : []));
const asked = computed(() =>
  typeof route.query.period === 'string' ? route.query.period : ''
);
/** The address's period when it is a return filed, else the one due next. */
const period = computed<LandlordPeriod | null>(() => {
  if (!v.value) return null;
  const p = asked.value as LandlordPeriod;
  if (periods.value.includes(p)) return p;
  return periodDueNext(v.value, v.value.today);
});
function onPeriod(p: string) {
  saved.value = '';
  void router.replace({ query: { ...route.query, period: p } });
}
// Product/UX hh5 ask 2 S4-1: a period the owner no longer files (H1 after
// choosing once a year) leaves the address, as the page has left it.
watch([asked, periods], () => {
  if (!asked.value || !v.value) return;
  if (periods.value.includes(asked.value as LandlordPeriod)) return;
  const query = { ...route.query };
  delete query.period;
  void router.replace({ query });
});
const periodName = (p: LandlordPeriod, year: number) =>
  t(`landlord.period.${p}`, { year: String(year) });
const optionText = (p: LandlordPeriod, year: number) =>
  t('landlord.periodOption', {
    period: periodName(p, year),
    date: day(landlordDue(year, p)),
  });
const tax = computed(() =>
  v.value?.figures && period.value ? v.value.figures[period.value] : null
);

const canEdit = computed(() => isOwnerSignIn());
const formOpen = ref(false);
const saved = ref('');
function openForm() {
  formOpen.value = true;
  saved.value = '';
}
async function onSaved(changed: boolean) {
  formOpen.value = false;
  await view.load({ keep: true });
  saved.value = t(changed ? 'landlord.saved' : 'landlord.unchanged');
}
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="landlord">
    <PageHeader :title="t('landlord.title')" :back="reportsBack()" />
    <Alert tone="warn" data-test="landlord-preview">{{
      t('landlord.preview')
    }}</Alert>

    <div
      v-if="v && v.leases.length && periods.length && period"
      class="space-y-1 ll-period"
    >
      <Label for="landlord-period">{{ t('landlord.periodLabel') }}</Label>
      <Select
        id="landlord-period"
        :model-value="period"
        data-test="landlord-period"
        @update:model-value="onPeriod"
      >
        <option v-for="p in periods" :key="p" :value="p">
          {{ optionText(p, v.year) }}
        </option>
      </Select>
    </div>

    <template v-if="view.error.value">
      <Alert tone="error" data-test="landlord-error">{{
        view.error.value
      }}</Alert>
      <p
        v-if="notLandlord !== false && canEdit"
        class="text-sm"
        data-test="landlord-not-landlord-way"
      >
        {{ t('landlord.notLandlordOwner') }}
        <router-link
          class="link"
          :to="{ name: 'settings', query: { focus: 'org-type' } }"
          data-test="landlord-to-settings"
          >{{ t('landlord.toSettings') }}</router-link
        >
      </p>
    </template>
    <Skeleton
      v-if="view.loading.value && !v"
      :lines="4"
      :label="t('app.loading')"
    />

    <template v-if="v">
      <EmptyState v-if="!v.leases.length" data-test="landlord-empty">
        {{ t('landlord.empty') }}
        <template #description>{{ t('landlord.emptyHelp') }}</template>
      </EmptyState>
      <template v-else>
        <Alert v-if="v.refusal" tone="warn" data-test="landlord-year-refused">{{
          wordsIn(v.refusal.words, session.lang)
        }}</Alert>
        <template v-if="tax && period">
          <LandlordTaxCard
            :view="v"
            :tax="tax"
            :period-name="periodName(period, v.year)"
            :can-edit="canEdit"
            :open="formOpen"
            :saved="saved"
            :busy="view.loading.value"
            @open="openForm"
            @close="formOpen = false"
            @saved="onSaved"
          />
          <LandlordAppendixCard
            :tax="tax"
            :period-name="periodName(period, v.year)"
          />
          <LandlordTenantCard
            v-if="tax.tenantFiled.length"
            :tax="tax"
            :period-name="periodName(period, v.year)"
          />
        </template>
        <LandlordRegisterCard :leases="v.leases" :properties="v.properties" />
      </template>
    </template>
  </main>
</template>

<style>
.ll-period select {
  max-width: 100%;
}
</style>
