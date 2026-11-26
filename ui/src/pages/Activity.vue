<script setup lang="ts">
/** The agent's actions, newest first, paged; each links to what it touched. */
import { onMounted, ref } from 'vue';
import { referenceLink, type AgentAction, type AgentActionsView } from '../lib/views';
import { t } from '../lib/session';
import { when } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import Alert from '../components/Alert.vue';

const PAGE = 50;
const actions = ref<AgentAction[]>([]);
const next = ref<string | null>(null);
const loading = ref(false);
const error = ref('');

async function load(before: string | null) {
  loading.value = true;
  error.value = '';
  try {
    const out = await api.view<AgentActionsView>(token(), 'agent-actions', {
      limit: String(PAGE),
      before: before ?? undefined,
    });
    actions.value = before ? [...actions.value, ...out.actions] : out.actions;
    next.value = out.nextBefore ?? null;
  } catch (err) {
    error.value = handleError(err);
  } finally {
    loading.value = false;
  }
}
onMounted(() => void load(null));

const tone: Record<string, string> = {
  completed: 'text-green-800',
  failed: 'text-red-800 font-semibold',
  pending: 'text-yellow-800',
};
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="activity">
    <h1 class="text-2xl font-semibold">{{ t('activity.title') }}</h1>
    <Alert v-if="error" tone="error">{{ error }}</Alert>
    <div class="card overflow-x-auto">
      <table class="tbl" data-test="activity-table">
        <thead>
          <tr>
            <th>{{ t('activity.col.when') }}</th>
            <th>{{ t('activity.col.tool') }}</th>
            <th>{{ t('activity.col.agent') }}</th>
            <th>{{ t('activity.col.what') }}</th>
            <th>{{ t('activity.col.reason') }}</th>
            <th>{{ t('list.col.status') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!loading && !actions.length">
            <td colspan="6" class="text-gray-600">{{ t('list.empty') }}</td>
          </tr>
          <tr v-for="a in actions" :key="a.idempotencyKey">
            <td class="whitespace-nowrap">{{ when(a.created) }}</td>
            <td class="whitespace-nowrap font-medium">{{ a.tool }}</td>
            <td>{{ a.agentId }}</td>
            <td class="whitespace-nowrap">
              <router-link
                v-if="referenceLink(a.referenceType, a.referenceName)"
                :to="referenceLink(a.referenceType, a.referenceName)!"
                class="underline"
                data-test="activity-link"
                >{{ a.referenceName }}</router-link
              >
              <span v-else>{{ a.referenceName ?? '' }}</span>
            </td>
            <td class="max-w-md break-words">
              {{ a.reason }}
              <span v-if="a.error" class="block text-sm text-red-800">{{
                a.error
              }}</span>
            </td>
            <td :class="tone[a.status] ?? ''">
              {{ t(`activity.status.${a.status}`) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <button
      v-if="next"
      class="btn btn-plain"
      :disabled="loading"
      data-test="more"
      @click="load(next)"
    >
      {{ t('activity.more') }}
    </button>
  </main>
</template>
