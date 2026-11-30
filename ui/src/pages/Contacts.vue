<script setup lang="ts">
/**
 * Contacts (#10) and leads (#13), read-only, on one page with two tabs.
 * Contacts: the company's email, phone and address (what documents print),
 * and a party's by name (?party=, linked from an invoice and from a lead's
 * customer), each with its change history (oldest first, as recorded).
 * Leads: by name, with status, email, mobile and the customer made from
 * each.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  contactChange,
  LEAD_STATUSES,
  type AuditChange,
  type ContactsView,
  type Lead,
} from '../lib/reports';
import { t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Tabs from '../components/ui/Tabs.vue';

const route = useRoute();
const router = useRouter();
const tab = computed<'contacts' | 'leads'>(() =>
  route.query.tab === 'leads' ? 'leads' : 'contacts'
);
const party = computed(() => String(route.query.party ?? '').trim());
const partyInput = ref(party.value);
watch(party, (p) => (partyInput.value = p));

const contacts = useLoad(
  async () =>
    await api.view<{ contacts: ContactsView; history: AuditChange[] }>(
      token(),
      'contacts',
      { party: party.value || undefined }
    )
);
const status = computed(() =>
  (LEAD_STATUSES as readonly string[]).includes(String(route.query.status))
    ? String(route.query.status)
    : ''
);
const leads = useLoad(
  async () =>
    (
      await api.view<{
        leads: { count: number; truncated: boolean; leads: Lead[] };
      }>(token(), 'leads', { status: status.value || undefined, limit: '500' })
    ).leads
);
function load() {
  void (tab.value === 'leads' ? leads.load() : contacts.load());
}
function setQuery(q: Record<string, string | undefined>) {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...route.query, ...q }))
    if (v) next[k] = String(v);
  void router.replace({ query: next });
}
onMounted(load);
watch([tab, party, status], load);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="contacts">
    <h1 class="text-2xl font-semibold">{{ t('contacts.title') }}</h1>
    <Tabs
      :model-value="tab"
      :items="[
        {
          value: 'contacts',
          label: t('contacts.tab.contacts'),
          attrs: { 'data-tab': 'contacts' },
        },
        {
          value: 'leads',
          label: t('contacts.tab.leads'),
          attrs: { 'data-tab': 'leads' },
        },
      ]"
      :label="t('contacts.title')"
      id-base="contacts-tab"
      controls="contacts-panel"
      @update:model-value="
        (v) => setQuery({ tab: v === 'contacts' ? undefined : v })
      "
    />
    <div
      id="contacts-panel"
      role="tabpanel"
      :aria-labelledby="`contacts-tab-${tab}`"
      class="space-y-4"
    >
      <template v-if="tab === 'contacts'">
        <form
          class="flex flex-wrap items-end gap-2"
          data-test="party-form"
          @submit.prevent="setQuery({ party: partyInput.trim() || undefined })"
        >
          <div class="space-y-1">
            <Label for="party-name">{{ t('contacts.party') }}</Label>
            <Input
              id="party-name"
              v-model="partyInput"
              size="sm"
              data-test="party-name"
            />
          </div>
          <Button variant="outline" size="sm" type="submit">{{
            t('period.apply')
          }}</Button>
          <Button
            v-if="party"
            variant="outline"
            size="sm"
            type="button"
            @click="setQuery({ party: undefined })"
            >{{ t('contacts.companyOnly') }}</Button
          >
        </form>
        <Alert v-if="contacts.error.value" tone="error">{{
          contacts.error.value
        }}</Alert>
        <Skeleton
          v-if="contacts.loading.value && !contacts.data.value"
          :label="t('app.loading')"
          :lines="3"
        />
        <template v-if="contacts.data.value">
          <Card
            v-for="c in [
              contacts.data.value.contacts.party
                ? {
                    key: 'party',
                    title: contacts.data.value.contacts.party.party,
                    sub: t(
                      `contacts.role.${contacts.data.value.contacts.party.role}`
                    ),
                    v: contacts.data.value.contacts.party,
                  }
                : null,
              {
                key: 'company',
                title: contacts.data.value.contacts.company.companyName,
                sub: t('contacts.company'),
                v: contacts.data.value.contacts.company,
              },
            ].filter(Boolean)"
            :key="c!.key"
            class="p-4 space-y-1"
            :data-contact="c!.key"
          >
            <h2 class="font-semibold text-lg break-words">{{ c!.title }}</h2>
            <p class="text-sm text-text-muted">{{ c!.sub }}</p>
            <dl class="text-sm space-y-1">
              <div class="flex gap-2">
                <dt class="text-text-muted shrink-0">
                  {{ t('contacts.email') }}:
                </dt>
                <dd class="break-all">{{ c!.v.email ?? '—' }}</dd>
              </div>
              <div class="flex gap-2">
                <dt class="text-text-muted shrink-0">
                  {{ t('contacts.phone') }}:
                </dt>
                <dd class="tnum">{{ c!.v.phone ?? '—' }}</dd>
              </div>
              <div class="flex gap-2">
                <dt class="text-text-muted shrink-0">
                  {{ t('contacts.address') }}:
                </dt>
                <dd class="min-w-0">
                  <template v-if="c!.v.address">
                    <span
                      v-for="(line, i) in c!.v.address.lines"
                      :key="i"
                      class="block break-words"
                      >{{ line }}</span
                    >
                  </template>
                  <template v-else>—</template>
                </dd>
              </div>
            </dl>
            <!-- r20 (#16): a customer's loyalty points. -->
            <router-link
              v-if="
                c!.key === 'party' &&
                ['Customer', 'Both'].includes(
                  contacts.data.value.contacts.party?.role ?? ''
                )
              "
              class="link text-sm inline-block"
              :to="{ name: 'customer-loyalty', params: { party: c!.title } }"
              data-test="contact-loyalty"
              >{{ t('loyalty.pointsLink') }}</router-link
            >
            <!-- r30 (#45): the party's statement. -->
            {{ ' ' }}
            <router-link
              v-if="c!.key === 'party'"
              class="link text-sm inline-block ml-3"
              :to="{ name: 'party-statement', query: { party: c!.title } }"
              data-test="contact-statement"
              >{{ t('contacts.statement') }}</router-link
            >
          </Card>
          <Card class="p-4 space-y-2" data-test="contact-history">
            <h2 class="font-semibold">
              {{
                party
                  ? t('contacts.historyOf', { name: party })
                  : t('contacts.historyCompany')
              }}
            </h2>
            <p
              v-if="!contacts.data.value.history.length"
              class="text-sm text-text-muted"
            >
              {{ t('contacts.noHistory') }}
            </p>
            <ol v-else class="text-sm space-y-2">
              <li
                v-for="h in contacts.data.value.history"
                :key="h.auditRecord"
                class="break-words"
              >
                <ul>
                  <li v-for="ch in contactChange(h)" :key="ch.field">
                    <span class="font-semibold"
                      >{{ t(`contacts.${ch.field}`) }}:</span
                    >{{ ' ' }}{{ ch.before || '—' }} → {{ ch.after || '—' }}
                  </li>
                </ul>
                <span v-if="h.note" class="block text-text-muted">{{
                  h.note
                }}</span>
              </li>
            </ol>
          </Card>
        </template>
      </template>

      <template v-else>
        <div class="space-y-1">
          <Label for="lead-status">{{ t('contacts.leadStatus') }}</Label>
          <Select
            id="lead-status"
            :model-value="status"
            data-test="lead-status"
            @update:model-value="(v) => setQuery({ status: v || undefined })"
          >
            <option value="">{{ t('quotes.filter.all') }}</option>
            <option v-for="s in LEAD_STATUSES" :key="s" :value="s">
              {{ t(`lead.status.${s}`) }}
            </option>
          </Select>
        </div>
        <Alert v-if="leads.error.value" tone="error">{{
          leads.error.value
        }}</Alert>
        <Skeleton
          v-if="leads.loading.value && !leads.data.value"
          :label="t('app.loading')"
          :lines="3"
        />
        <template v-if="leads.data.value">
          <p v-if="!leads.data.value.leads.length" class="text-text-muted">
            {{ t('contacts.noLeads') }}
          </p>
          <table
            v-else
            class="tbl tbl-cards tbl-cards-wide"
            role="table"
            data-test="leads-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('contacts.lead') }}</th>
                <th role="columnheader">{{ t('contacts.leadStatus') }}</th>
                <th role="columnheader">{{ t('contacts.email') }}</th>
                <th role="columnheader">{{ t('contacts.mobile') }}</th>
                <th role="columnheader">{{ t('contacts.customer') }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="l in leads.data.value.leads"
                :key="l.name"
                role="row"
                :data-lead="l.name"
              >
                <td class="break-words" role="cell">
                  <router-link
                    class="link"
                    :to="{ name: 'lead', params: { name: l.name } }"
                    data-test="lead-link"
                    >{{ l.name }}</router-link
                  >
                </td>
                <td role="cell" :data-label="t('contacts.leadStatus')">
                  {{ t(`lead.status.${l.status}`) }}
                </td>
                <td
                  class="break-all"
                  :class="{ 'cell-none': !l.email }"
                  role="cell"
                  :data-label="t('contacts.email')"
                >
                  {{ l.email ?? '' }}
                </td>
                <td
                  class="tnum whitespace-nowrap"
                  :class="{ 'cell-none': !l.mobile }"
                  role="cell"
                  :data-label="t('contacts.mobile')"
                >
                  {{ l.mobile ?? '' }}
                </td>
                <td
                  class="break-words"
                  role="cell"
                  :data-label="t('contacts.customer')"
                >
                  <router-link
                    v-if="l.customer"
                    :to="{ name: 'contacts', query: { party: l.customer } }"
                    class="link"
                    data-test="lead-customer"
                    >{{ l.customer }}</router-link
                  >
                  <span v-else class="text-text-muted">{{
                    t('contacts.notCustomer')
                  }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </template>
      </template>
    </div>
  </main>
</template>
