<script setup lang="ts">
/**
 * task set5 (issue 147, Settings audit §3 item 7): a partnership's partners
 * register on its own page under Lists → Owners, as a cooperative's members
 * are (k113): partners today and who left, the changes in force, record a
 * change, withdraw the latest, and how Pacioli uses them (PartnersCard's
 * register part, unchanged). One read of GET /api/approvals/settings, the
 * read Settings makes; every write is the owner's, with a reason, on POST
 * /api/approvals/settings, as before.
 *
 * - The owner gets the forms, and, where it can matter, a link to how a
 *   year is split (its Settings row); a named approver reads the facts; a
 *   viewer isn't offered the page (VIEWER_PAGES).
 * - No `partners` from the server (not a partnership, no rows): an empty
 *   state says so.
 * - `?focus=record` (Form 1065's "not a recorded partner", and Settings'
 *   old ?focus=partners) puts Record in view, focused (the owner's).
 */
import { computed, nextTick, onMounted } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import type { ApprovalSettings } from '../lib/api';
import { focusAfter } from '../lib/focusHeading';
import { errorWords } from '../lib/pageState';
import { allocationMatters } from '../lib/partners';
import { isOwnerSignIn, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useBackLink } from '../lib/backLink';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import PartnersCard from '../components/PartnersCard.vue';
import Card from '../components/ui/Card.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

usePageTitle(() => t('partners.title'));
const route = useRoute();
const view = useLoad<ApprovalSettings>(
  async () => (await api.approvalSettings(token())).settings
);
const partners = computed(() => view.data.value?.partners ?? null);
const owner = computed(() => isOwnerSignIn());
const block = computed(() => {
  if (view.error.value) return 'error';
  if (!view.data.value) return 'loading';
  return partners.value ? 'ready' : 'empty';
});
/**
 * Product/UX set5 S3-2 (ga1's S2-1 rule): back where it was opened from
 * (Settings' row, a Form 1120-S or 1065 check, Lists), else to Lists.
 */
const { back } = useBackLink(() => ({ to: '/lists', label: t('nav.lists') }));

onMounted(async () => {
  await view.load();
  if (route?.query.focus !== 'record' || block.value !== 'ready') return;
  if (!owner.value) return;
  await nextTick();
  document
    .querySelector<HTMLElement>('[data-test=partners-record-part]')
    ?.scrollIntoView?.({ block: 'start' });
  await focusAfter('#partners-open-record');
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="partners-page">
    <PageHeader
      :title="t('partners.title')"
      :intro="t('partners.intro')"
      :back="back"
    />
    <p v-if="owner && partners && allocationMatters(partners)">
      <RouterLink
        :to="{ name: 'settings', query: { focus: 'partners-allocation' } }"
        class="link"
        data-test="partners-alloc-link"
        >{{ t('partners.allocLink') }}</RouterLink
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
        ><span data-test="partners-not-partnership">{{
          t(
            isOwnerSignIn()
              ? 'partners.notPartnership'
              : 'partners.notPartnershipApprover'
          )
        }}</span></template
      >
      <Card v-if="partners" class="p-4 sm:p-6">
        <PartnersCard
          part="register"
          :level="2"
          :partners="partners"
          :owner="owner"
          @saved="view.load({ keep: true })"
        />
      </Card>
    </StateBlock>
  </main>
</template>
