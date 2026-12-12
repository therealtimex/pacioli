<script setup lang="ts">
/**
 * G3 S9, the Document template: one document's page and one approval's,
 * from the real parts (docs/design.md, Page templates):
 *
 * - PageHeader: the document's type and number (known from the address,
 *   so it shows while loading), its status, a link back to where it was
 *   opened from, and its actions (Print);
 * - StateBlock: loading, and a failure with Try again;
 * - ReviewLayout fit="content": what it says (DocumentContent, in a Card),
 *   its payments (PaymentsCredits) and what it posted in the main column;
 *   its History, or the decision, beside it from 960 px of content, after
 *   it below.
 *
 * PrintButton and DecidePanel call the server, so the gallery can't hold
 * them yet (G3 S10c): they are drawn here with Button and Card, in their
 * own words (data-standin names each). Sample data only; the real pages
 * read GET /api/view/document and /api/approvals/:id.
 */
import { computed, ref } from 'vue';
import Badge from '../../src/components/ui/Badge.vue';
import Button from '../../src/components/ui/Button.vue';
import Card from '../../src/components/ui/Card.vue';
import Label from '../../src/components/ui/Label.vue';
import PageHeader from '../../src/components/ui/PageHeader.vue';
import StateBlock from '../../src/components/ui/StateBlock.vue';
import Textarea from '../../src/components/ui/Textarea.vue';
import DocumentContent from '../../src/components/DocumentContent.vue';
import DocumentHistory from '../../src/components/DocumentHistory.vue';
import PaymentsCredits from '../../src/components/PaymentsCredits.vue';
import ReviewLayout from '../../src/components/ReviewLayout.vue';
import StatusBadge from '../../src/components/StatusBadge.vue';
import { documentTypeName } from '../../src/lib/docTypes';
import { amt, day, when } from '../../src/lib/format';
import { historyOf, settlementsOf } from '../../src/lib/settlements';
import { session, t } from '../../src/lib/session';
import { documentTone } from '../../src/lib/statusTone';
import { documentStatusKey } from '../../src/lib/views';
import type {
  SampleEntry,
  SampleHistory,
  SampleRequest,
  SampleSnapshot,
} from '../sample/documentPage';

const props = withDefaults(
  defineProps<{
    /** A posted document, an approval waiting, or one decided. */
    kind: 'invoice' | 'approval' | 'decided';
    snapshot: SampleSnapshot;
    /** The approval (kind approval or decided). */
    request?: SampleRequest | null;
    history?: SampleHistory | null;
    /** An invoice's payments and credits (the document view's fields). */
    settlements?: object | null;
    entries?: SampleEntry[];
    /** Who decides (the signed-in owner's name). */
    decider?: string;
    state?: 'ready' | 'loading' | 'error';
  }>(),
  {
    request: null,
    history: null,
    settlements: null,
    entries: () => [],
    decider: '',
    state: 'ready',
  }
);

const now = ref(props.state);
const reason = ref('');
const QUICK = ['decide.quick.checked', 'decide.quick.bank'];

const typeName = computed(() =>
  documentTypeName(t, props.snapshot.schemaName, props.snapshot)
);
const pays = computed(() =>
  props.settlements
    ? settlementsOf(
        props.settlements as Record<string, unknown>,
        session.company?.currency ?? null
      )
    : null
);
const rows = computed(() =>
  props.history ? historyOf(props.history) ?? [] : []
);
const docStatus = computed(() =>
  props.kind === 'invoice' ? 'Paid' : 'Submitted'
);
/** An approval comes back to the list; a document to the ledger it was opened from. */
const back = computed(() =>
  props.kind === 'invoice'
    ? { to: '/gl', label: t('gl.title') }
    : { to: '/approvals', label: t('app.back') }
);
/** Try again: it loads again (here, for a moment). */
function load() {
  now.value = 'loading';
  setTimeout(() => (now.value = 'ready'), 800);
}
</script>

<template>
  <main
    class="p-3 sm:p-6 space-y-4"
    :data-currency="session.company?.currency"
    data-screen="document"
  >
    <PageHeader :back="back">
      <template #title>
        <template v-if="kind === 'invoice'"
          >{{ typeName }}{{ ' '
          }}<span class="id whitespace-nowrap">{{
            snapshot.name
          }}</span></template
        >
        <template v-else>{{
          t('single.title', { id: request?.id ?? '' })
        }}</template>
      </template>
      <template v-if="now === 'ready'" #status>
        <Badge
          v-if="kind === 'invoice'"
          :variant="documentTone('posted')"
          data-test="doc-status"
          >{{ t(documentStatusKey(docStatus) ?? '') }}</Badge
        >
        <StatusBadge
          v-else
          :status="kind === 'approval' ? 'pending' : 'approved'"
          :effective-status="kind === 'decided' ? 'posted' : undefined"
        />
      </template>
      <template v-if="now === 'ready' && kind === 'invoice'" #actions>
        <!-- PrintButton as drawn (it fetches the PDF; G3 S10c). -->
        <Button variant="outline" data-standin="PrintButton">{{
          t('print.send')
        }}</Button>
      </template>
    </PageHeader>

    <StateBlock :state="now" :rows="8" @retry="load">
      <ReviewLayout fit="content">
        <!-- An approval: what is asked, then what it says and posts. -->
        <Card
          v-if="kind !== 'invoice' && request"
          class="p-4 sm:p-6 space-y-2"
          data-test="review-summary"
        >
          <p class="text-lg font-medium break-words">
            {{ typeName }}{{ ' '
            }}<span class="id whitespace-nowrap">{{ snapshot.name }}</span>
          </p>
          <p
            v-if="kind === 'approval'"
            class="font-medium"
            data-test="approving-posts"
          >
            {{ t('doc.post') }}
          </p>
          <p class="text-text-muted" data-test="requested">
            {{
              t('batch.requested', {
                who: request.requestedBy,
                at: when(request.requestedAt),
              })
            }}
          </p>
          <p class="break-words" data-test="agent-reason">
            <Badge variant="agent" size="compact">Agent</Badge>{{ ' '
            }}<span class="text-role-agent-fg">{{ request.agentReason }}</span>
          </p>
          <p
            v-if="kind === 'decided' && request.decidedBy"
            class="break-words"
            data-test="decided"
          >
            <span class="font-medium">{{
              t('inbox.approvedBy', { name: request.decidedBy })
            }}</span
            >{{ ' · '
            }}<span class="text-text-muted">{{ when(request.decidedAt) }}</span
            >{{ ' · ' }}{{ request.reason }}
          </p>
        </Card>

        <Card class="p-4 sm:p-6">
          <DocumentContent
            :snapshot="snapshot"
            :lines="kind !== 'invoice'"
            :hide-outstanding="Boolean(pays)"
          />
        </Card>

        <PaymentsCredits
          v-if="pays"
          :s="pays"
          :schema-name="snapshot.schemaName"
        />

        <Card
          v-if="entries.length"
          class="p-4 sm:p-6 space-y-2"
          data-test="doc-ledger-card"
        >
          <h2 class="font-semibold text-lg">{{ t('docPage.ledger') }}</h2>
          <div class="overflow-x-auto">
            <table
              class="tbl tbl-cards tbl-cards-wide"
              role="table"
              data-test="doc-ledger"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('ledger.col.date') }}</th>
                  <th role="columnheader">{{ t('doc.col.account') }}</th>
                  <th role="columnheader">{{ t('doc.col.party') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('doc.col.debit') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('doc.col.credit') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr v-for="(e, i) in entries" :key="i" role="row">
                  <td class="whitespace-nowrap" role="cell">
                    {{ day(e.date) }}
                  </td>
                  <td role="cell" :data-label="t('doc.col.account')">
                    <router-link
                      :to="{ path: '/ledger', query: { account: e.account } }"
                      class="link"
                      >{{ e.account }}</router-link
                    >
                  </td>
                  <td
                    class="cell-text"
                    :class="{ 'cell-none': !e.party }"
                    role="cell"
                    :data-label="t('doc.col.party')"
                  >
                    {{ e.party ?? '' }}
                  </td>
                  <td
                    class="num"
                    :class="{ 'cell-none': !amt(e.debit, null, true) }"
                    role="cell"
                    :data-label="t('doc.col.debit')"
                  >
                    {{ amt(e.debit, null, true) }}
                  </td>
                  <td
                    class="num"
                    :class="{ 'cell-none': !amt(e.credit, null, true) }"
                    role="cell"
                    :data-label="t('doc.col.credit')"
                  >
                    {{ amt(e.credit, null, true) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>

        <template #aside>
          <!-- DecidePanel as drawn (it sends the decision; G3 S10c). -->
          <Card
            v-if="kind === 'approval'"
            class="p-4 sm:p-6 space-y-4"
            data-test="decide"
            data-standin="DecidePanel"
          >
            <h2 class="font-semibold text-lg">{{ t('decide.title') }}</h2>
            <p class="font-medium break-words" data-test="deciding-as">
              {{ t('decide.decidingAs', { name: decider }) }}
            </p>
            <div class="space-y-2">
              <Label for="s-doc-reason">{{ t('decide.reason') }}</Label>
              <div
                class="flex flex-wrap gap-2"
                role="group"
                :aria-label="t('decide.quickLabel')"
                data-test="quick-reasons"
              >
                <Button
                  v-for="k in QUICK"
                  :key="k"
                  variant="outline"
                  size="sm"
                  @click="reason = t(k)"
                  >{{ t(k) }}</Button
                >
              </div>
              <Textarea
                id="s-doc-reason"
                v-model="reason"
                rows="3"
                maxlength="2000"
                autocomplete="off"
                data-test="reason"
              />
            </div>
            <div class="flex flex-wrap gap-2">
              <Button data-test="approve">{{ t('decide.approve') }}</Button>
              <Button variant="destructive" data-test="reject">{{
                t('decide.reject')
              }}</Button>
            </div>
          </Card>
          <DocumentHistory
            v-else-if="history"
            :rows="rows"
            :schema-name="snapshot.schemaName"
            :name="snapshot.name"
            :label="`${typeName} ${snapshot.name}`"
            :document-status="docStatus"
          />
        </template>
      </ReviewLayout>
    </StateBlock>
  </main>
</template>
