<script setup lang="ts">
/**
 * Contacts (#10) and leads (#13), read-only, on one page with two tabs.
 * Contacts: the company's email, phone and address (what documents print),
 * and a party's by name (?party=, linked from an invoice and from a lead's
 * customer), each with its change history (oldest first, as recorded).
 * Leads: by name, with status, email, mobile and the customer made from
 * each.
 *
 * Task ga2 (G3 area 2, issue 144): the List template. PageHeader (title,
 * Refresh), the tabs. Contacts: the party field and its Apply stay the
 * tab's own row at every width (it's a lookup: Product/UX ga2 S3-2), with
 * Clear beside it (the company's alone), the cards in StateBlock. Leads:
 * Status in a FilterBar (on change), the table in StateBlock, 25 a page
 * with Pager (the page in the address; a new tab or status starts at
 * page 1).
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  contactChange,
  changeNote,
  exemptionChange,
  LEAD_STATUSES,
  type AuditChange,
  type ContactsView,
  type Lead,
} from '../lib/reports';
import { exemptionWords } from '../lib/view';
import { t, tn } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { focusFirstFilter, useListPage, withoutPage } from '../lib/listPage';
import { errorWords, isUnknownParty } from '../lib/pageState';
import { focusAfter } from '../lib/focusHeading';
import FieldError from '../components/ui/FieldError.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Tabs from '../components/ui/Tabs.vue';

const route = useRoute();
const router = useRouter();
const tab = computed<'contacts' | 'leads'>(() =>
  route.query.tab === 'leads' ? 'leads' : 'contacts'
);
const party = computed(() => String(route.query.party ?? '').trim());
const partyInput = ref(party.value);
watch(party, (p) => (partyInput.value = p));

/** A name that isn't a party: said at the field, with nothing read. */
const partyError = ref('');
const contacts = useLoad(async () => {
  partyError.value = '';
  try {
    return await api.view<{ contacts: ContactsView; history: AuditChange[] }>(
      token(),
      'contacts',
      { party: party.value || undefined }
    );
  } catch (err) {
    if (!isUnknownParty(err)) throw err;
    partyError.value = t('statement.partyUnknown', { party: party.value });
    void focusAfter('#party-name');
    return null;
  }
});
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
/** Another tab, party or status starts at page 1 (no `page`). */
function setQuery(q: Record<string, string | undefined>) {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...withoutPage(route.query), ...q }))
    if (v) next[k] = String(v);
  void router.replace({ query: next });
}
onMounted(load);
watch([tab, party, status], load);
/** Clear removes itself: focus goes to the field (Product/UX ga2 S4-3). */
function clearParty() {
  setQuery({ party: undefined });
  focusFirstFilter('party-name');
}
function clearStatus() {
  setQuery({ status: undefined });
  focusFirstFilter('lead-status');
}

/** Refresh: the tab shown, read again, keeping it shown until the answer. */
const loading = computed(() =>
  tab.value === 'leads' ? leads.loading.value : contacts.loading.value
);
function refresh() {
  if (loading.value) return;
  void (tab.value === 'leads'
    ? leads.load({ keep: true })
    : contacts.load({ keep: true }));
}
const contactsState = computed(() => {
  if (contacts.error.value) return 'error';
  return contacts.data.value ? 'ready' : 'loading';
});
/** Task ga2: the leads, 25 a page; a new page moves focus to the list. */
const { page, shown, total } = useListPage(
  () => leads.data.value?.leads ?? [],
  '#leads-list'
);
/** Issue 332: the view counts them all and gives at most 500. */
const all = computed(() => leads.data.value?.count ?? total.value);
const leadsState = computed(() => {
  if (leads.error.value) return 'error';
  if (!leads.data.value) return 'loading';
  return leads.data.value.leads.length ? 'ready' : 'empty';
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="contacts">
    <PageHeader :title="t('contacts.title')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="loading ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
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
              :aria-invalid="!!partyError"
              data-test="party-name"
            />
            <FieldError v-if="partyError" field="party">{{
              partyError
            }}</FieldError>
          </div>
          <Button variant="outline" size="sm" type="submit">{{
            t('period.apply')
          }}</Button>
          <!-- Product/UX ga2 Q5: Clear, the company's alone. Its words say
               what it shows (the verifier's ga2 S4-3): the party is the
               tab's own row, not a filter. -->
          <Button
            v-if="party"
            variant="link"
            size="sm"
            type="button"
            data-test="party-clear"
            @click="clearParty"
            >{{ t('contacts.companyOnly') }}</Button
          >
        </form>
        <StateBlock
          v-if="!partyError"
          :state="contactsState"
          :rows="3"
          :error="errorWords(contacts.error.value)"
          retry-focus="block"
          @retry="contacts.load"
        >
          <div v-if="contacts.data.value" class="space-y-4">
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
                  <dt class="text-text-muted flex-shrink-0">
                    {{ t('contacts.email') }}:
                  </dt>
                  <dd class="break-all">{{ c!.v.email ?? '—' }}</dd>
                </div>
                <div class="flex gap-2">
                  <dt class="text-text-muted flex-shrink-0">
                    {{ t('contacts.phone') }}:
                  </dt>
                  <dd class="tnum">{{ c!.v.phone ?? '—' }}</dd>
                </div>
                <div class="flex gap-2">
                  <dt class="text-text-muted flex-shrink-0">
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
                <!-- Issue 407: a US customer, as the agent marked it. -->
                <div
                  v-if="
                    c!.key === 'party' &&
                    contacts.data.value.contacts.party?.taxExemption !==
                      undefined
                  "
                  class="flex flex-col sm:flex-row sm:gap-2"
                  data-test="contact-tax-exempt"
                >
                  <dt class="text-text-muted flex-shrink-0">
                    {{ t('field.taxExempt') }}:
                  </dt>
                  <dd class="min-w-0 break-words">
                    {{
                      exemptionWords(
                        contacts.data.value.contacts.party.taxExemption,
                        t
                      )
                    }}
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
                    <!-- Issue 407. -->
                    <li v-if="exemptionChange(h)" data-test="exemption-change">
                      <span class="font-semibold"
                        >{{ t('field.taxExempt') }}:</span
                      >{{ ' '
                      }}{{ exemptionWords(exemptionChange(h)!.was, t) }} →
                      {{ exemptionWords(exemptionChange(h)!.now, t) }}
                    </li>
                  </ul>
                  <span v-if="h.note" class="block text-text-muted">{{
                    changeNote(h, t)
                  }}</span>
                </li>
              </ol>
            </Card>
          </div>
        </StateBlock>
      </template>

      <template v-else>
        <FilterBar
          :active="status ? 1 : 0"
          id-base="leads-filters"
          @clear="clearStatus"
        >
          <div class="space-y-1">
            <Label for="lead-status">{{ t('contacts.leadStatus') }}</Label>
            <Select
              id="lead-status"
              :model-value="status"
              size="sm"
              data-test="lead-status"
              @update:model-value="(v) => setQuery({ status: v || undefined })"
            >
              <option value="">{{ t('quotes.filter.all') }}</option>
              <option v-for="s in LEAD_STATUSES" :key="s" :value="s">
                {{ t(`lead.status.${s}`) }}
              </option>
            </Select>
          </div>
        </FilterBar>
        <StateBlock
          :state="leadsState"
          :rows="4"
          :error="errorWords(leads.error.value)"
          retry-focus="block"
          @retry="leads.load"
        >
          <template #empty>{{ t('contacts.noLeads') }}</template>
          <div id="leads-list">
            <table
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
                  v-for="l in shown"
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
            <Pager :total="total" :page="page" class="mt-4">
              <template #count>{{ tn('contacts.leadCount', all) }}</template>
            </Pager>
            <Notice
              v-if="all > total"
              level="note"
              class="mt-2"
              data-test="leads-cut"
              >{{ t('list.cut', { shown: total, count: all }) }}</Notice
            >
          </div>
        </StateBlock>
      </template>
    </div>
  </main>
</template>
