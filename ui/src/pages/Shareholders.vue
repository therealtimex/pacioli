<script setup lang="ts">
/**
 * task set5 (issue 147, Settings audit §3 item 7): an S corporation's
 * shareholders register on its own page under Lists → Owners, as a
 * cooperative's members are (k113): the shareholders on a day, the changes
 * in force, record an issue or a transfer, withdraw the latest, and the
 * payroll codes (SCorpCard's register part, unchanged). One read of GET
 * /api/approvals/settings, the read Settings makes; every write is the
 * owner's, with a reason, on POST /api/approvals/settings, as before.
 *
 * - The owner gets the forms and a link to the opening AAA in Settings; a
 *   named approver reads the facts (the server lets them read the settings,
 *   never change them); a viewer isn't offered the page (VIEWER_PAGES).
 * - A company with no register (lib/sCorp keepsShareholders: not an S
 *   corporation, no S election held, no rows) says so: an empty state.
 * - `?focus=codes` (Form 1120-S's check, the distribution checks, and
 *   Settings' old ?focus=s-corp-codes) puts the payroll codes in view.
 */
import { computed, nextTick, onMounted } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import type { ApprovalSettings } from '../lib/api';
import { today } from '../lib/format';
import { focusAfter } from '../lib/focusHeading';
import { errorWords } from '../lib/pageState';
import {
  aaaFirstYear,
  keepsShareholders,
  shareholdersFirstDay,
} from '../lib/sCorp';
import { isOwnerSignIn, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useBackLink } from '../lib/backLink';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import SCorpCard from '../components/SCorpCard.vue';
import Card from '../components/ui/Card.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

usePageTitle(() => t('sCorp.shareholders.title'));
const route = useRoute();
const view = useLoad<ApprovalSettings>(
  async () => (await api.approvalSettings(token())).settings
);
const data = computed(() => view.data.value);
const owner = computed(() => isOwnerSignIn());
const block = computed(() => {
  if (view.error.value) return 'error';
  if (!data.value) return 'loading';
  return keepsShareholders(data.value) ? 'ready' : 'empty';
});
const firstDay = computed(() => shareholdersFirstDay(data.value, today()));
const firstYear = computed(() => aaaFirstYear(data.value, today()));
/**
 * Product/UX set5 S3-2 (ga1's S2-1 rule): back where it was opened from
 * (Settings' row, a Form 1120-S or 1065 check, Lists), else to Lists.
 */
const { back } = useBackLink(() => ({ to: '/lists', label: t('nav.lists') }));

onMounted(async () => {
  await view.load();
  if (route?.query.focus !== 'codes' || block.value !== 'ready') return;
  await nextTick();
  document
    .querySelector<HTMLElement>('[data-test=s-corp-codes]')
    ?.scrollIntoView?.({ block: 'start' });
  await focusAfter(owner.value ? '#s-corp-open-code' : '#s-corp-codes');
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="shareholders-page">
    <PageHeader
      :title="t('sCorp.shareholders.title')"
      :intro="t('shareholders.intro')"
      :back="back"
    />
    <p v-if="owner && block === 'ready'">
      <RouterLink
        :to="{ name: 'settings', query: { focus: 's-corp-aaa' } }"
        class="link"
        data-test="shareholders-aaa-link"
        >{{ t('shareholders.aaaLink') }}</RouterLink
      >
    </p>
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(view.error.value)"
      @retry="view.load"
    >
      <!-- task sw2 (set5 follow-up 11): a named approver can't open
           Settings, so they read who sets the type there. -->
      <template #empty
        ><span data-test="shareholders-not-s-corp">{{
          t(
            isOwnerSignIn()
              ? 'shareholders.notSCorp'
              : 'shareholders.notSCorpApprover'
          )
        }}</span></template
      >
      <Card v-if="data" class="p-4 sm:p-6">
        <SCorpCard
          part="register"
          :level="2"
          :shareholding="data.shareholding ?? null"
          :figures="data.sCorpStatedFigures ?? null"
          :owner="owner"
          :first-day="firstDay"
          :first-year="firstYear"
          @saved="view.load({ keep: true })"
        />
      </Card>
    </StateBlock>
  </main>
</template>
