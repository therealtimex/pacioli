<script setup lang="ts">
/**
 * The agent's actions, newest first, paged; each links to what it touched.
 * #68 (S1-1, S3-11): above them, the calls refused before reaching the
 * books (the agent's key missing or wrong: GET /api/agent-access), in
 * words; a failed action's refusal in words where Pacioli has them, its
 * code under Details.
 */
import { computed, onMounted, ref } from 'vue';
import {
  closedByNewKey,
  entryShortKey,
  recentRefusals,
} from '../lib/agentAccess';
import { refusalKey } from '../lib/refusals';
import { useLoad } from '../lib/useLoad';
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
const access = useLoad(() => api.agentAccess(token()));
onMounted(() => void access.load());
const refused = computed(() => recentRefusals(access.data.value));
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
  // S3-11: the common refusals in words too (lib/refusals).
  const common = key || order ? null : refusalKey(e.code);
  return {
    ...e,
    words: key ? t(key) : order ? t(order.key) : common ? t(common) : null,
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
    <Card
      v-if="refused.length"
      class="p-4 sm:p-6 space-y-2"
      data-test="activity-refused"
    >
      <h2 class="font-semibold text-lg">{{ t('agentAccess.refusedTitle') }}</h2>
      <p class="text-sm text-text-muted">
        {{ t('agentAccess.refusedIntro') }}
        <router-link :to="{ name: 'agent-key' }" class="link">{{
          t('agentAccess.do.connect')
        }}</router-link>
      </p>
      <table class="tbl tbl-cards tbl-cards-content" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('activity.col.when') }}</th>
            <th role="columnheader">{{ t('activity.col.tool') }}</th>
            <th role="columnheader">{{ t('agentAccess.col.what') }}</th>
            <th role="columnheader">{{ t('agentAccess.col.times') }}</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="(e, i) in refused"
            :key="`${e.scope}-${e.at}-${i}`"
            role="row"
            :data-reason="e.reason"
            :data-scope="e.scope"
            data-test="activity-refused-row"
          >
            <td role="cell" class="whitespace-nowrap">{{ when(e.at) }}</td>
            <td role="cell" :data-label="t('activity.col.tool')">
              {{ e.tool ?? '—' }}
            </td>
            <td
              role="cell"
              class="break-words"
              :data-label="t('agentAccess.col.what')"
            >
              {{ t(entryShortKey(e)!, { name: e.name }) }}
              <details class="text-sm text-text-muted">
                <summary class="cursor-pointer">
                  {{ t('agentAccess.details') }}
                </summary>
                <span class="mono text-xs" data-test="activity-refused-code">{{
                  e.code
                }}</span>
              </details>
              <!-- ui r171 (#68 S4-1; Product/UX words-r171 A): the
                   approver key's alert closed by itself on a new key. -->
              <p
                v-if="closedByNewKey(access.data.value, e)"
                class="text-sm text-text-muted"
                data-test="activity-refused-closed"
              >
                {{ t('agentAccess.closedByNewKey') }}
              </p>
            </td>
            <td
              role="cell"
              class="tnum"
              :data-label="t('agentAccess.col.times')"
            >
              {{ e.count }}
            </td>
          </tr>
        </tbody>
      </table>
    </Card>
    <Alert v-if="error" tone="error">{{ error }}</Alert>
    <!-- lead r90 (Product/UX S3 7): cards when the content is narrow (the
         sidebar open at 1024 px, or a phone), as the general ledger does. -->
    <Card as="div" class="overflow-x-auto">
      <table
        class="tbl tbl-cards tbl-cards-wide tbl-cards-content"
        role="table"
        data-test="activity-table"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('activity.col.when') }}</th>
            <th role="columnheader">{{ t('activity.col.tool') }}</th>
            <th role="columnheader">{{ t('activity.col.agent') }}</th>
            <th role="columnheader">{{ t('activity.col.what') }}</th>
            <th role="columnheader">{{ t('activity.col.reason') }}</th>
            <th role="columnheader">{{ t('list.col.status') }}</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr v-if="!loading && !actions.length" role="row">
            <td role="cell" colspan="6" class="text-text-muted">
              {{ t('list.empty') }}
            </td>
          </tr>
          <tr v-for="a in actions" :key="a.idempotencyKey" role="row">
            <td role="cell" class="whitespace-nowrap">
              {{ when(a.created) }}
            </td>
            <td
              role="cell"
              class="break-words font-medium"
              :data-label="t('activity.col.tool')"
            >
              {{ a.tool }}
            </td>
            <td
              role="cell"
              class="break-words"
              :data-label="t('activity.col.agent')"
            >
              {{ a.agentId }}
            </td>
            <td
              role="cell"
              class="break-words"
              :class="{ 'cell-none': !a.referenceName }"
              :data-label="t('activity.col.what')"
            >
              <router-link
                v-if="referenceLink(a.referenceType, a.referenceName)"
                :to="referenceLink(a.referenceType, a.referenceName)!"
                class="link"
                data-test="activity-link"
                >{{ a.referenceName }}</router-link
              >
              <span v-else>{{ a.referenceName ?? '' }}</span>
            </td>
            <td
              role="cell"
              class="max-w-md break-words"
              :data-label="t('activity.col.reason')"
            >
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
                <ul
                  v-if="refusal(a)!.issues.length"
                  class="list-disc pl-5"
                  data-test="activity-error-issues"
                >
                  <li v-for="(i, n) in refusal(a)!.issues" :key="n">
                    {{ i }}
                  </li>
                </ul>
                <details
                  v-if="refusal(a)!.words || refusal(a)!.code"
                  class="text-text-muted"
                  data-test="activity-error-details"
                >
                  <summary class="cursor-pointer">
                    {{ t('agentAccess.details') }}
                  </summary>
                  <span v-if="refusal(a)!.words" class="block">{{
                    refusal(a)!.message
                  }}</span>
                  <span
                    v-if="refusal(a)!.code"
                    class="mono text-xs"
                    data-test="activity-error-code"
                    >{{ refusal(a)!.code }}</span
                  >
                </details>
              </span>
            </td>
            <td
              role="cell"
              :class="tone[a.status] ?? ''"
              :data-label="t('list.col.status')"
            >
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
