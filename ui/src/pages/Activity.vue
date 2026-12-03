<script setup lang="ts">
/** The agent's actions, newest first, paged; each links to what it touched. */
import { onMounted, ref } from 'vue';
import {
  actionError,
  referenceLink,
  type AgentAction,
  type AgentActionsView,
} from '../lib/views';
import { gstRefusalKey } from '../lib/gst';
import { orderRefusal } from '../lib/orders';
import { t } from '../lib/session';
import { when } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Button from '../components/ui/Button.vue';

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
/**
 * r40: a refused call in words where Pacioli knows the refusal (#24's
 * place-of-supply and GSTIN locks; #47's documents over an order's
 * lines, with each line's issue), its code, and the server's words.
 */
const refusal = (a: AgentAction) => {
  const e = actionError(a.error);
  if (!e) return null;
  const env = typeof a.error === 'object' ? a.error : null;
  const key = gstRefusalKey(a.tool, env);
  const order = key ? null : orderRefusal(env, a.tool);
  return {
    ...e,
    words: key ? t(key) : order ? t(order.key) : null,
    issues: order?.issues ?? [],
  };
};

const tone: Record<string, string> = {
  completed: 'text-status-success-fg',
  failed: 'text-status-danger-fg font-semibold',
  pending: 'text-status-warn-fg',
};
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="activity">
    <h1 class="text-2xl font-semibold">{{ t('activity.title') }}</h1>
    <Alert v-if="error" tone="error">{{ error }}</Alert>
    <Card as="div" class="overflow-x-auto">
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
            <td colspan="6" class="text-text-muted">{{ t('list.empty') }}</td>
          </tr>
          <tr v-for="a in actions" :key="a.idempotencyKey">
            <td class="whitespace-nowrap">{{ when(a.created) }}</td>
            <td class="whitespace-nowrap font-medium">{{ a.tool }}</td>
            <td>{{ a.agentId }}</td>
            <td class="whitespace-nowrap">
              <router-link
                v-if="referenceLink(a.referenceType, a.referenceName)"
                :to="referenceLink(a.referenceType, a.referenceName)!"
                class="link"
                data-test="activity-link"
                >{{ a.referenceName }}</router-link
              >
              <span v-else>{{ a.referenceName ?? '' }}</span>
            </td>
            <td class="max-w-md break-words">
              {{ a.reason }}
              <span
                v-if="refusal(a)"
                class="block text-sm text-status-danger-fg"
                data-test="activity-error"
              >
                <template v-if="refusal(a)!.words">{{
                  refusal(a)!.words
                }}</template>
                <template v-else>{{ refusal(a)!.message }}</template>
                <span v-if="refusal(a)!.code" class="mono text-xs">{{
                  ` ${refusal(a)!.code}`
                }}</span>
                <ul
                  v-if="refusal(a)!.issues.length"
                  class="list-disc pl-5"
                  data-test="activity-error-issues"
                >
                  <li v-for="(i, n) in refusal(a)!.issues" :key="n">
                    {{ i }}
                  </li>
                </ul>
                <details v-if="refusal(a)!.words" class="text-text-muted">
                  <summary class="cursor-pointer">
                    {{ t('lapsed.serverWords') }}
                  </summary>
                  {{ refusal(a)!.message }}
                </details>
              </span>
            </td>
            <td :class="tone[a.status] ?? ''">
              {{ t(`activity.status.${a.status}`) }}
            </td>
          </tr>
        </tbody>
      </table>
    </Card>
    <Button
      v-if="next"
      variant="outline"
      :disabled="loading"
      data-test="more"
      @click="load(next)"
    >
      {{ t('activity.more') }}
    </Button>
  </main>
</template>
