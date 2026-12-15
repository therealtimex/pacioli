<script setup lang="ts">
/**
 * The agent's actions, newest first, paged; each links to what it touched.
 * #68 (S1-1, S3-11): above them, the calls refused before reaching the
 * books (the agent's key missing or wrong: GET /api/agent-access), in
 * words; a failed action's refusal in words where Pacioli has them, its
 * code under Details.
 *
 * Task ga6 (G3 area 7, issue 163): the List template. PageHeader (title,
 * Refresh); the refused calls stay a section of their own (a list with
 * its way out, not a sentence about one item); the actions in StateBlock,
 * whose empty state says what will show here. The view pages by a cursor
 * and gives no total, so "Older activity" appends 50 at a time instead of
 * a Pager. Product/UX ga6 S4-1: focus stays on that button while there
 * are more, and moves to the first row it added once the button goes.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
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
import { focusAfterIfStill } from '../lib/focusHeading';
import { errorWords } from '../lib/pageState';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Button from '../components/ui/Button.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

const PAGE = 50;
const actions = ref<AgentAction[]>([]);
const next = ref<string | null>(null);
const loading = ref(false);
const error = ref('');
/** The first read has answered (rows, none, or a failure). */
const read = ref(false);

async function load(before: string | null) {
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  const from = actions.value.length;
  try {
    const out = await api.view<AgentActionsView>(token(), 'agent-actions', {
      limit: String(PAGE),
      before: before ?? undefined,
    });
    actions.value = before ? [...actions.value, ...out.actions] : out.actions;
    next.value = out.nextBefore ?? null;
    // S4-1: focus was on the button (or fell to nothing while it was busy).
    // More to read: back on the button. None: the button goes, so on to
    // the first row it added.
    // A read that added nothing (a cursor at the very end): on to the last
    // row (verifier ga6 v1 S4).
    if (before) {
      await nextTick();
      const row = out.actions.length ? from : from - 1;
      void focusAfterIfStill(
        next.value
          ? '[data-test="more"]'
          : `[data-test="activity-row"][data-index="${row}"]`,
        '[data-test="more"]'
      );
    }
  } catch (err) {
    error.value = handleError(err);
    // Product/UX ga6 S4-2: an older page that failed: back on the button,
    // to read it again.
    if (before) {
      await nextTick();
      void focusAfterIfStill('[data-test="more"]', '[data-test="more"]');
    }
  } finally {
    loading.value = false;
    read.value = true;
  }
}
onMounted(() => void load(null));
const access = useLoad(() => api.agentAccess(token()));
onMounted(() => void access.load());
/** Refresh: both reads again; the rows shown stay until the answer. */
function refresh() {
  void load(null);
  void access.load();
}
/** StateBlock's state: the first read's failure, loading, none, or rows. */
const block = computed(() => {
  if (actions.value.length) return 'ready';
  if (error.value) return 'error';
  if (!read.value || loading.value) return 'loading';
  return 'empty';
});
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

/** A tool's name in pieces, each but the last ending in its underscore. */
const toolParts = (tool: string) => tool.split(/(?<=_)/);

const tone: Record<string, string> = {
  completed: 'text-status-success-fg',
  failed: 'text-status-danger-fg font-semibold',
  pending: 'text-status-warn-fg',
};
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="activity">
    <PageHeader :title="t('activity.title')">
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
    <StateBlock
      :state="block"
      :rows="6"
      :error="errorWords(error)"
      empty-icon="robot"
      retry-focus="block"
      @retry="load(null)"
    >
      <template #empty>{{ t('activity.empty') }}</template>
      <template #empty-description>{{ t('activity.emptyHelp') }}</template>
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
            <tr
              v-for="(a, row) in actions"
              :key="a.idempotencyKey"
              role="row"
              :data-index="row"
              data-test="activity-row"
            >
              <td role="cell" class="whitespace-nowrap">
                {{ when(a.created) }}
              </td>
              <!-- ga6: a tool's name breaks only after its underscores
                   (pl at 1280 px scrolled 2 px; never mid-word). -->
              <td
                role="cell"
                class="break-words font-medium"
                :data-label="t('activity.col.tool')"
              >
                <template v-for="(part, k) in toolParts(a.tool)" :key="k"
                  ><wbr v-if="k" />{{ part }}</template
                >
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
      <!-- An older page that failed: the rows shown stay, and so does the
         button to read it again. -->
      <Alert v-if="error" tone="error" class="mt-4">{{
        errorWords(error)
      }}</Alert>
      <Button
        v-if="next"
        variant="outline"
        class="mt-4"
        :loading="loading"
        data-test="more"
        @click="load(next)"
      >
        {{ t('activity.more') }}
      </Button>
    </StateBlock>
  </main>
</template>
