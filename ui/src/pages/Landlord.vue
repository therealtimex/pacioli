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
 *
 * Task ga9 (issue 169; Product/UX ga9 answer 1 §4, §5): on the Report
 * template. PageHeader; the period select once the view gives periods;
 * the preview an attention Notice under it; the read in StateBlock:
 * loading, failed in words with Try again, or ready. Two empty states,
 * neither with Try again: no leases yet, and not a landlord (the reason;
 * the owner's way out to Settings as its action; the preview hidden, as
 * this company gets no rent tax here). The year's refusal an attention at
 * the cards it stops. A failed reread after the owner saves the year's
 * choice is said at the tax card, with Try again (a read, never a second
 * save); the saved line stays, since the save worked; the appendix and
 * tenant cards hold their figures back (they follow that choice) until
 * the figures are read.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { reportsBack } from '../lib/reportPage';
import { errorWords } from '../lib/pageState';
import { focusAfterIfStill } from '../lib/focusHeading';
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
import Button from '../components/ui/Button.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import LandlordTaxCard from '../components/LandlordTaxCard.vue';
import LandlordAppendixCard from '../components/LandlordAppendixCard.vue';
import LandlordTenantCard from '../components/LandlordTenantCard.vue';
import LandlordRegisterCard from '../components/LandlordRegisterCard.vue';

const route = useRoute();
const router = useRouter();

/**
 * Not a landlord, by the latest read: its sentence, else ''. An earlier
 * read answering late never sets it (useLoad drops its answer too).
 */
const notLandlord = ref('');
let started = 0;
const view = useLoad<LandlordView>(async () => {
  const n = ++started;
  notLandlord.value = '';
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
      const words = t('landlord.notLandlord', {
        type: type ? typeWords(type, t) : t('forms.otherType.noType'),
      });
      if (n === started) notLandlord.value = words;
      throw new Error(words);
    }
    throw err;
  }
});
void view.load();

const v = computed(() => view.data.value);
/**
 * StateBlock's state: no leases and not a landlord are empty (no Try
 * again); a failed reread that kept the page is said at the tax card.
 */
const pageState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (v.value) return v.value.leases.length ? 'ready' : 'empty';
  if (!view.error.value) return 'loading';
  return notLandlord.value ? 'empty' : 'error';
});
const pageError = computed(() => errorWords(view.error.value));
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
  // Product/UX ga9 answer 1 §5: a later period clears the old period's
  // error and saved line; the figures are read again, as they may still
  // follow the old choice.
  if (unresolved.value) {
    cardFailed.value = '';
    void reread();
  }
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
/**
 * Task ga9: the reread after a save failed, in words ('' none). It stays
 * through Try again until an answer replaces it, so focus on its Try again
 * isn't lost. `unresolved`: from a post-save reread's start until one
 * reads; the appendix and tenant figures wait for it.
 */
const cardFailed = ref('');
const unresolved = ref(false);
let rereads = 0;
async function reread() {
  const n = ++rereads;
  unresolved.value = true;
  await view.load({ keep: true });
  if (n !== rereads) return;
  const e = view.error.value;
  cardFailed.value = e && view.data.value ? errorWords(e) : '';
  unresolved.value = !!cardFailed.value;
}
const TAX_CARD = '[data-test="landlord-tax-card"]';
async function onSaved(changed: boolean) {
  formOpen.value = false;
  await reread();
  // The save itself worked, whatever the reread did.
  saved.value = t(changed ? 'landlord.saved' : 'landlord.unchanged');
  if (cardFailed.value) {
    // On a phone the error can sit below the screen: brought in, the
    // least needed; focus stays where the save left it.
    await nextTick();
    if (typeof document === 'undefined') return;
    const el = document.querySelector(
      `${TAX_CARD} [data-test="landlord-card-failed"]`
    ) as { scrollIntoView?(o: { block: 'nearest' }): void } | null;
    el?.scrollIntoView?.({ block: 'nearest' });
  }
}
/**
 * Try again at the tax card: a read only, never the save again. Failed
 * again: focus stays on Try again; read: on the saved line, else the
 * card's heading, once the new figures are drawn.
 */
async function retryCard() {
  await reread();
  await nextTick();
  if (cardFailed.value)
    void focusAfterIfStill(`${TAX_CARD} [data-test="landlord-card-retry"]`, TAX_CARD);
  else
    void focusAfterIfStill(
      saved.value
        ? `${TAX_CARD} [data-test="landlord-saved"]`
        : `${TAX_CARD} [data-test="landlord-tax-heading"]`,
      TAX_CARD
    );
}
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="landlord">
    <PageHeader :title="t('landlord.title')" :back="reportsBack()" />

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
    <!-- Product/UX ga8 ask 4 §2: the preview under the period; ga9 answer
         1 §4: not for a company this page isn't for. -->
    <Notice
      v-if="!notLandlord"
      level="attention"
      data-test="landlord-preview"
      >{{ t('landlord.preview') }}</Notice
    >

    <StateBlock
      :state="pageState"
      :rows="4"
      :error="pageError"
      data-test="landlord-state"
      @retry="view.load"
    >
      <template #empty
        ><span v-if="notLandlord" data-test="landlord-not-landlord">{{
          notLandlord
        }}</span
        ><span v-else data-test="landlord-empty">{{
          t('landlord.empty')
        }}</span></template
      >
      <template v-if="!notLandlord || canEdit" #empty-description
        ><span v-if="notLandlord" data-test="landlord-not-landlord-way">{{
          t('landlord.notLandlordOwner')
        }}</span
        ><template v-else>{{ t('landlord.emptyHelp') }}</template></template
      >
      <template v-if="notLandlord && canEdit" #empty-action>
        <Button
          variant="outline"
          size="sm"
          :to="{ name: 'settings', query: { focus: 'org-type' } }"
          data-test="landlord-to-settings"
          >{{ t('landlord.toSettings') }}</Button
        >
      </template>
      <div v-if="v" class="space-y-4">
        <Notice
          v-if="v.refusal"
          level="attention"
          data-test="landlord-year-refused"
          >{{ wordsIn(v.refusal.words, session.lang) }}</Notice
        >
        <template v-if="tax && period">
          <LandlordTaxCard
            :view="v"
            :tax="tax"
            :period-name="periodName(period, v.year)"
            :can-edit="canEdit"
            :open="formOpen"
            :saved="saved"
            :busy="view.loading.value"
            :failed="cardFailed"
            @open="openForm"
            @close="formOpen = false"
            @saved="onSaved"
            @retry="retryCard"
          />
          <LandlordAppendixCard
            :tax="tax"
            :period-name="periodName(period, v.year)"
            :withheld="unresolved"
          />
          <LandlordTenantCard
            v-if="tax.tenantFiled.length"
            :tax="tax"
            :period-name="periodName(period, v.year)"
            :withheld="unresolved"
          />
        </template>
        <LandlordRegisterCard :leases="v.leases" :properties="v.properties" />
      </div>
    </StateBlock>
  </main>
</template>

<style>
.ll-period select {
  max-width: 100%;
}
</style>
