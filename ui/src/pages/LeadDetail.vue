<script setup lang="ts">
/**
 * r20: one lead (#13, GET /api/view/leads/:name): its status, email,
 * mobile, address, and the customer made from it (a link to its contact).
 * Reached from the leads list (Contacts, Leads tab). Read-only.
 *
 * Task ga2 (G3 area 2, issue 144): the Document template. PageHeader (the
 * lead's name from the address, so it shows while loading; its status;
 * back to where it was opened from, else the leads), then StateBlock: a
 * lead that isn't there is said in words (`page.notFound`), a failure in
 * words with Try again. No side panel: a lead has no history or decision.
 */
import { computed, onMounted, watch } from 'vue';
import type { Lead } from '../lib/lists';
import { leadStatusKey } from '../lib/reports';
import { t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { useBackLink } from '../lib/backLink';
import { errorWords, recordState } from '../lib/pageState';
import Badge from '../components/ui/Badge.vue';
import Card from '../components/ui/Card.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

const props = defineProps<{ name: string }>();
const lead = useLoad(
  async () =>
    (
      await api.view<{ lead: Lead }>(
        token(),
        `leads/${encodeURIComponent(props.name)}`
      )
    ).lead
);
const status = (s: string) => {
  const k = leadStatusKey(s);
  return k ? t(k) : s;
};
const { back } = useBackLink(() => ({
  to: { name: 'contacts', query: { tab: 'leads' } },
  label: t('contacts.tab.leads'),
}));
const state = computed(() => recordState(!!lead.data.value, lead.error.value));
onMounted(lead.load);
watch(
  () => props.name,
  () => void lead.load()
);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="lead">
    <PageHeader :title="name" :back="back">
      <template v-if="lead.data.value" #status>
        <Badge
          :variant="
            lead.data.value.status === 'Converted' ? 'success' : 'default'
          "
          data-test="lead-status-badge"
          >{{ status(lead.data.value.status) }}</Badge
        >
      </template>
    </PageHeader>
    <StateBlock
      :state="state"
      :rows="4"
      :error="errorWords(lead.error.value)"
      @retry="lead.load"
    >
      <template #empty
        ><span data-test="not-found">{{ t('page.notFound') }}</span></template
      >
      <Card v-if="lead.data.value" class="p-4 box-hug">
        <dl class="text-sm space-y-2">
          <div class="flex gap-2">
            <dt class="text-text-muted flex-shrink-0">{{ t('contacts.email') }}:</dt>
            <dd class="break-all">{{ lead.data.value.email ?? '—' }}</dd>
          </div>
          <div class="flex gap-2">
            <dt class="text-text-muted flex-shrink-0">
              {{ t('contacts.mobile') }}:
            </dt>
            <dd class="tnum">{{ lead.data.value.mobile ?? '—' }}</dd>
          </div>
          <div class="flex gap-2">
            <dt class="text-text-muted flex-shrink-0">
              {{ t('contacts.address') }}:
            </dt>
            <dd class="break-words min-w-0">
              {{ lead.data.value.address ?? '—' }}
            </dd>
          </div>
          <div class="flex gap-2">
            <dt class="text-text-muted flex-shrink-0">{{ t('lead.customer') }}:</dt>
            <dd class="break-words min-w-0" data-test="lead-customer">
              <router-link
                v-if="lead.data.value.customer"
                class="link"
                :to="{
                  name: 'contacts',
                  query: { party: lead.data.value.customer },
                }"
                >{{ lead.data.value.customer }}</router-link
              >
              <template v-else>{{ t('lead.notConverted') }}</template>
            </dd>
          </div>
        </dl>
      </Card>
    </StateBlock>
  </main>
</template>
