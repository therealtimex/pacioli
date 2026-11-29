<script setup lang="ts">
/**
 * r20: one lead (#13, GET /api/view/leads/:name): its status, email,
 * mobile, address, and the customer made from it (a link to its contact).
 * Reached from the leads list (Contacts, Leads tab). Read-only.
 */
import { onMounted, watch } from 'vue';
import type { Lead } from '../lib/lists';
import { leadStatusKey } from '../lib/reports';
import { t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Card from '../components/ui/Card.vue';
import Skeleton from '../components/ui/Skeleton.vue';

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
onMounted(lead.load);
watch(
  () => props.name,
  () => void lead.load()
);
</script>

<template>
  <main class="mx-auto max-w-3xl p-3 sm:p-6 space-y-4" data-test="lead">
    <p class="text-sm">
      <router-link
        class="link"
        :to="{ name: 'contacts', query: { tab: 'leads' } }"
        >{{ t('contacts.tab.leads') }}</router-link
      >
    </p>
    <Alert v-if="lead.error.value" tone="error">{{ lead.error.value }}</Alert>
    <Skeleton
      v-if="lead.loading.value && !lead.data.value"
      :label="t('app.loading')"
      :lines="3"
    />
    <template v-if="lead.data.value">
      <div class="flex flex-wrap items-center gap-2">
        <h1 class="text-2xl font-semibold break-words">
          {{ lead.data.value.name }}
        </h1>
        <Badge
          :variant="
            lead.data.value.status === 'Converted' ? 'success' : 'default'
          "
          data-test="lead-status-badge"
          >{{ status(lead.data.value.status) }}</Badge
        >
      </div>
      <Card class="p-4">
        <dl class="text-sm space-y-2">
          <div class="flex gap-2">
            <dt class="text-text-muted shrink-0">{{ t('contacts.email') }}:</dt>
            <dd class="break-all">{{ lead.data.value.email ?? '—' }}</dd>
          </div>
          <div class="flex gap-2">
            <dt class="text-text-muted shrink-0">
              {{ t('contacts.mobile') }}:
            </dt>
            <dd class="tnum">{{ lead.data.value.mobile ?? '—' }}</dd>
          </div>
          <div class="flex gap-2">
            <dt class="text-text-muted shrink-0">
              {{ t('contacts.address') }}:
            </dt>
            <dd class="break-words min-w-0">
              {{ lead.data.value.address ?? '—' }}
            </dd>
          </div>
          <div class="flex gap-2">
            <dt class="text-text-muted shrink-0">{{ t('lead.customer') }}:</dt>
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
    </template>
  </main>
</template>
