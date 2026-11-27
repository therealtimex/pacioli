<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { listRows, type ListRow } from '../lib/view';
import { t } from '../lib/session';
import { dateRange, when } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import Alert from '../components/Alert.vue';
import DeciderLabel from '../components/DeciderLabel.vue';
import StatusBadge from '../components/StatusBadge.vue';

const FILTERS = ['all', 'pending', 'approved', 'rejected', 'superseded'] as const;
type Filter = typeof FILTERS[number];

const route = useRoute();
const router = useRouter();
const rows = ref<ListRow[]>([]);
const loading = ref(false);
const error = ref('');

const filter = computed<Filter>(() => {
  const q = route.query.status;
  return FILTERS.includes(q as Filter) ? (q as Filter) : 'all';
});

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const status = filter.value === 'all' ? undefined : filter.value;
    const tk = token();
    // Batches have no "superseded" status.
    const [b, a] = await Promise.all([
      status === 'superseded' ? Promise.resolve({ batches: [] }) : api.listBatches(tk, status),
      api.listApprovals(tk, status),
    ]);
    rows.value = listRows(b.batches, a.approvals);
  } catch (err) {
    error.value = handleError(err);
  } finally {
    loading.value = false;
  }
}

function setFilter(f: Filter) {
  void router.replace({ query: f === 'all' ? {} : { status: f } });
}

function what(r: ListRow) {
  return r.what.map((w) => (w.name ? `${w.schemaName} ${w.name}` : `${w.count} ${w.schemaName}`)).join(', ');
}

onMounted(load);
watch(filter, load);
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4">
    <div class="flex flex-wrap items-center gap-3 justify-between">
      <h1 class="text-2xl font-semibold">{{ t('list.title') }}</h1>
      <button class="btn btn-plain" :disabled="loading" @click="load">
        {{ t('list.refresh') }}
      </button>
    </div>

    <nav
      class="flex flex-wrap gap-2"
      :aria-label="t('list.filter')"
      data-test="filters"
    >
      <button
        v-for="f in FILTERS"
        :key="f"
        class="btn"
        :class="filter === f ? 'btn-primary' : 'btn-plain'"
        :aria-pressed="filter === f"
        :data-filter="f"
        @click="setFilter(f)"
      >
        {{ t(`filter.${f}`) }}
      </button>
    </nav>

    <Alert v-if="error" tone="error">{{ error }}</Alert>
    <p v-if="loading && !rows.length" class="text-gray-600">
      {{ t('app.loading') }}
    </p>
    <p
      v-else-if="!loading && !error && !rows.length"
      class="text-gray-700"
      data-test="empty"
    >
      {{ filter === 'pending' ? t('list.emptyPending') : t('list.empty') }}
    </p>

    <!-- Wide: a table. Narrow (panel, phone): cards. -->
    <div v-if="rows.length" class="hidden md:block card overflow-x-auto">
      <table class="tbl" data-test="list">
        <thead>
          <tr>
            <th>{{ t('list.col.id') }}</th>
            <th>{{ t('list.col.status') }}</th>
            <th>{{ t('list.col.kind') }}</th>
            <th class="num">{{ t('list.col.documents') }}</th>
            <th>{{ t('list.col.dates') }}</th>
            <th>{{ t('list.col.requestedBy') }}</th>
            <th>{{ t('list.col.requestedAt') }}</th>
            <th>{{ t('list.col.reason') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="r in rows"
            :key="r.id"
            class="cursor-pointer hover:bg-gray-50"
            :class="r.status === 'pending' ? 'bg-yellow-50' : ''"
            :data-id="r.id"
            @click="router.push({ name: 'detail', params: { id: r.id } })"
          >
            <td class="whitespace-nowrap">
              <router-link
                :to="{ name: 'detail', params: { id: r.id } }"
                class="font-semibold underline"
                @click.stop
              >
                {{ r.id }}
              </router-link>
            </td>
            <td>
              <StatusBadge
                :status="r.status"
                :effective-status="r.effectiveStatus"
              />
              <span v-if="r.decision" class="block mt-1">
                <DeciderLabel :decision="r.decision" />
              </span>
              <span
                v-for="f in r.flags"
                :key="f"
                class="block mt-1 text-xs font-semibold text-red-800"
                data-test="row-flag"
                >⚠ {{ t(f) }}</span
              >
              <span
                v-if="r.notCurrent"
                class="block mt-1 text-xs font-semibold text-red-800 max-w-xs"
                data-test="row-not-current"
                >⚠ {{ t('batch.notCurrent', { count: r.notCurrent }) }}</span
              >
            </td>
            <td>
              <span class="font-medium">{{ t(`kind.${r.kind}`) }}</span>
              <span
                v-if="r.action === 'cancel'"
                class="ml-1 font-bold text-red-800"
                >{{ t('action.cancel') }}</span
              >
              <span class="block text-xs text-gray-600">{{ what(r) }}</span>
            </td>
            <td class="num">{{ r.documents }}</td>
            <td class="whitespace-nowrap">
              {{ dateRange(r.dateFrom, r.dateTo) }}
            </td>
            <td>{{ r.requestedBy }}</td>
            <td class="whitespace-nowrap">{{ when(r.requestedAt) }}</td>
            <td class="max-w-xs break-words">{{ r.reason }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <ul v-if="rows.length" class="md:hidden space-y-2" data-test="list-cards">
      <li v-for="r in rows" :key="r.id">
        <router-link
          :to="{ name: 'detail', params: { id: r.id } }"
          class="card block p-3 space-y-1"
          :class="r.status === 'pending' ? 'border-yellow-400' : ''"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="font-semibold">{{ r.id }}</span>
            <StatusBadge
              :status="r.status"
              :effective-status="r.effectiveStatus"
            />
          </div>
          <p v-if="r.decision"><DeciderLabel :decision="r.decision" /></p>
          <p
            v-for="f in r.flags"
            :key="f"
            class="text-sm font-semibold text-red-800"
          >
            ⚠ {{ t(f) }}
          </p>
          <p
            v-if="r.notCurrent"
            class="text-sm font-semibold text-red-800"
            data-test="card-not-current"
          >
            ⚠ {{ t('batch.notCurrent', { count: r.notCurrent }) }}
          </p>
          <p>
            <span class="font-medium">{{ t(`kind.${r.kind}`) }}</span>
            <span
              v-if="r.action === 'cancel'"
              class="ml-1 font-bold text-red-800"
              >{{ t('action.cancel') }}</span
            >
            · {{ what(r) }}
          </p>
          <p class="text-sm text-gray-700">
            {{ dateRange(r.dateFrom, r.dateTo) }} · {{ r.requestedBy }} ·
            {{ when(r.requestedAt) }}
          </p>
          <p class="text-sm text-gray-700 break-words">{{ r.reason }}</p>
        </router-link>
      </li>
    </ul>
    <p v-if="rows.length" class="text-sm text-gray-600">
      {{ t('list.count', { count: rows.length }) }}
    </p>
  </main>
</template>
