<script setup lang="ts">
/** One document, read-only: status, content, ledger entries, and the approvals it went through. */
import { computed, onMounted, watch } from 'vue';
import { documentState, type DocumentViewPayload } from '../lib/views';
import { journalSettles } from '../lib/view';
import { t } from '../lib/session';
import { amt, when } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/Alert.vue';
import DeciderLabel from '../components/DeciderLabel.vue';
import DocumentContent from '../components/DocumentContent.vue';
import SettlesList from '../components/SettlesList.vue';
import StatusBadge from '../components/StatusBadge.vue';

const props = defineProps<{ schemaName: string; name: string }>();

const doc = useLoad(() =>
  api.view<DocumentViewPayload>(
    token(),
    `document/${encodeURIComponent(props.schemaName)}/${encodeURIComponent(
      props.name
    )}`
  )
);
onMounted(doc.load);
watch(
  () => [props.schemaName, props.name],
  () => void doc.load()
);

const d = computed(() => doc.data.value?.document ?? null);
const state = computed(() => (d.value ? documentState(d.value.status) : null));
const entries = computed(() => d.value?.ledgerEntries ?? []);
/** An invoice: the posted journal entries that settle it (WP8.3), by name. */
const settledBy = computed(() =>
  Array.isArray(d.value?.settledBy)
    ? (d.value!.settledBy as unknown[]).map(String)
    : null
);
/** A journal entry: the invoices its own lines settle. */
const settles = computed(() => journalSettles(d.value));
const tone = {
  draft: 'bg-yellow-100 text-yellow-900 border-yellow-300',
  posted: 'bg-green-100 text-green-900 border-green-300',
  cancelled: 'bg-gray-200 text-gray-800 border-gray-400',
};
</script>

<template>
  <main
    class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="document-page"
  >
    <Alert v-if="doc.error.value" tone="error">{{ doc.error.value }}</Alert>
    <p v-if="doc.loading.value && !doc.data.value" class="text-gray-600">
      {{ t('app.loading') }}
    </p>

    <template v-if="doc.data.value && d && state">
      <header class="flex flex-wrap items-center gap-3">
        <h1 class="text-2xl font-semibold">{{ d.schemaName }} {{ d.name }}</h1>
        <span
          class="rounded border px-2 py-0.5 text-sm font-semibold"
          :class="tone[state]"
          data-test="doc-status"
          >{{ t(`docStatus.${d.status}`) }}</span
        >
      </header>
      <Alert v-if="state === 'draft'" tone="info">{{
        t('docPage.draft')
      }}</Alert>
      <Alert v-if="state === 'cancelled'" tone="warn">{{
        t('docPage.cancelled')
      }}</Alert>

      <section class="card p-4">
        <DocumentContent
          :snapshot="d"
          :lines="d.schemaName === 'JournalEntry'"
        />
      </section>

      <section
        v-if="settledBy !== null || settles.length"
        class="card p-4 space-y-2"
        data-test="doc-settlements"
      >
        <h2 class="font-semibold text-lg">{{ t('docPage.settlements') }}</h2>
        <SettlesList v-if="settles.length" :settles="settles" />
        <template v-if="settledBy !== null">
          <p v-if="!settledBy.length" class="text-gray-600">
            {{ t('docPage.notSettledByJe') }}
          </p>
          <ul v-else class="flex flex-wrap gap-x-3 gap-y-1">
            <li class="text-gray-600">{{ t('docPage.settledBy') }}</li>
            <li v-for="je in settledBy" :key="je" data-test="settled-by">
              <router-link
                :to="{
                  name: 'document',
                  params: { schemaName: 'JournalEntry', name: je },
                }"
                class="underline font-medium"
                >{{ je }}</router-link
              >
            </li>
          </ul>
        </template>
      </section>

      <section class="card p-4 space-y-2">
        <h2 class="font-semibold text-lg">{{ t('docPage.ledger') }}</h2>
        <p v-if="!entries.length" class="text-gray-600">
          {{ t('docPage.noLedger') }}
        </p>
        <div v-else class="overflow-x-auto">
          <table class="tbl" data-test="doc-ledger">
            <thead>
              <tr>
                <th>{{ t('ledger.col.date') }}</th>
                <th>{{ t('doc.col.account') }}</th>
                <th>{{ t('doc.col.party') }}</th>
                <th class="num">{{ t('doc.col.debit') }}</th>
                <th class="num">{{ t('doc.col.credit') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(e, i) in entries"
                :key="i"
                :class="e.reverted ? 'line-through text-gray-500' : ''"
                :data-reverted="e.reverted"
              >
                <td class="whitespace-nowrap">{{ e.date }}</td>
                <td>
                  <router-link
                    :to="{ path: '/ledger', query: { account: e.account } }"
                    class="underline"
                    >{{ e.account }}</router-link
                  >
                </td>
                <td>{{ e.party ?? '' }}</td>
                <td class="num">{{ amt(e.debit, null, true) }}</td>
                <td class="num">{{ amt(e.credit, null, true) }}</td>
              </tr>
            </tbody>
          </table>
          <p
            v-if="entries.some((e) => e.reverted)"
            class="text-sm text-gray-700 mt-1"
          >
            {{ t('docPage.reverted') }}
          </p>
        </div>
      </section>

      <section class="card p-4 space-y-2" data-test="doc-approvals">
        <h2 class="font-semibold text-lg">{{ t('docPage.approvals') }}</h2>
        <p
          v-if="
            !doc.data.value.approvals.length && !doc.data.value.batches.length
          "
          class="text-gray-600"
        >
          {{ t('docPage.noApprovals') }}
        </p>
        <ul class="divide-y divide-gray-100">
          <li
            v-for="b in doc.data.value.batches"
            :key="b.id"
            class="py-2 flex flex-wrap items-center gap-2"
          >
            <router-link
              :to="{ name: 'detail', params: { id: b.id } }"
              class="font-semibold underline"
              >{{ b.id }}</router-link
            >
            <span class="text-sm text-gray-700">{{
              t('docPage.inBatch', {
                position: b.position,
                count: b.itemCount ?? '?',
              })
            }}</span>
            <StatusBadge :status="b.status" />
            <DeciderLabel v-if="b.decision" :decision="b.decision" />
            <span v-if="b.decision" class="text-sm text-gray-600">{{
              when(b.decision.decidedAt)
            }}</span>
          </li>
          <li
            v-for="a in doc.data.value.approvals"
            :key="a.id"
            class="py-2 flex flex-wrap items-center gap-2"
          >
            <router-link
              :to="{ name: 'detail', params: { id: a.id } }"
              class="font-semibold underline"
              >{{ a.id }}</router-link
            >
            <span v-if="a.action === 'cancel'" class="font-bold text-red-800">{{
              t('action.cancel')
            }}</span>
            <span v-else class="text-sm text-gray-700">{{
              t('action.submit')
            }}</span>
            <StatusBadge
              :status="a.status"
              :effective-status="a.effectiveStatus"
            />
            <DeciderLabel v-if="a.decision" :decision="a.decision" />
            <span v-if="a.decision" class="text-sm text-gray-600">{{
              when(a.decision.decidedAt)
            }}</span>
          </li>
        </ul>
      </section>
    </template>
  </main>
</template>
