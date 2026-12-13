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
 * PrintButton and DecidePanel are the real ones (G3 S10c): their server
 * calls are answered from the entry's sample data (ui/gallery/sampleApi.ts),
 * so Print saves a sample PDF and a decision moves the page to decided.
 * Sample data only; the real pages read GET /api/view/document and
 * /api/approvals/:id.
 */
import { computed, ref } from 'vue';
import Badge from '../../src/components/ui/Badge.vue';
import Card from '../../src/components/ui/Card.vue';
import PageHeader from '../../src/components/ui/PageHeader.vue';
import StateBlock from '../../src/components/ui/StateBlock.vue';
import DecidePanel from '../../src/components/DecidePanel.vue';
import DocumentContent from '../../src/components/DocumentContent.vue';
import DocumentHistory from '../../src/components/DocumentHistory.vue';
import PaymentsCredits from '../../src/components/PaymentsCredits.vue';
import PrintButton from '../../src/components/PrintButton.vue';
import ReviewLayout from '../../src/components/ReviewLayout.vue';
import StatusBadge from '../../src/components/StatusBadge.vue';
import { documentTypeName } from '../../src/lib/docTypes';
import { focusAfter } from '../../src/lib/focusHeading';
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
    /** After a decision here: the approval and its history, decided. */
    decidedRequest?: SampleRequest | null;
    decidedHistory?: SampleHistory | null;
    state?: 'ready' | 'loading' | 'error';
  }>(),
  {
    request: null,
    history: null,
    settlements: null,
    entries: () => [],
    decidedRequest: null,
    decidedHistory: null,
    state: 'ready',
  }
);

const now = ref(props.state);
const QUICK = ['decide.quick.checked', 'decide.quick.bank'];
/** What the page shows: an approval decided here becomes decided. */
const shown = ref(props.kind);
const req = computed(() =>
  shown.value === 'decided' && props.decidedRequest
    ? props.decidedRequest
    : props.request
);
const hist = computed(() =>
  shown.value === 'decided' && props.decidedHistory
    ? props.decidedHistory
    : props.history
);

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
const rows = computed(() => (hist.value ? historyOf(hist.value) ?? [] : []));
const docStatus = computed(() =>
  props.kind === 'invoice' ? 'Paid' : 'Submitted'
);
/** An approval comes back to the list; a document to the ledger it was opened from. */
const back = computed(() =>
  props.kind === 'invoice'
    ? { to: '/gl', label: t('gl.title') }
    : { to: '/approvals', label: t('app.back') }
);
/** Decided here: the page shows it decided, and focus goes to the decision (as ApprovalDetail does). */
function decided() {
  shown.value = 'decided';
  void focusAfter('[data-test=decided]');
}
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
        <template v-if="shown === 'invoice'"
          >{{ typeName }}{{ ' '
          }}<span class="id whitespace-nowrap">{{
            snapshot.name
          }}</span></template
        >
        <template v-else>{{
          t('single.title', { id: req?.id ?? '' })
        }}</template>
      </template>
      <template v-if="now === 'ready'" #status>
        <Badge
          v-if="shown === 'invoice'"
          :variant="documentTone('posted')"
          data-test="doc-status"
          >{{ t(documentStatusKey(docStatus) ?? '') }}</Badge
        >
        <StatusBadge
          v-else
          :status="shown === 'approval' ? 'pending' : 'approved'"
          :effective-status="shown === 'decided' ? 'posted' : undefined"
        />
      </template>
      <template v-if="now === 'ready' && shown === 'invoice'" #actions>
        <PrintButton
          :schema-name="snapshot.schemaName"
          :name="snapshot.name"
          :draft="false"
        />
      </template>
    </PageHeader>

    <StateBlock :state="now" :rows="8" @retry="load">
      <ReviewLayout fit="content">
        <!-- An approval: what is asked, then what it says and posts. -->
        <Card
          v-if="shown !== 'invoice' && req"
          class="p-4 sm:p-6 space-y-2"
          data-test="review-summary"
        >
          <p class="text-lg font-medium break-words">
            {{ typeName }}{{ ' '
            }}<span class="id whitespace-nowrap">{{ snapshot.name }}</span>
          </p>
          <p
            v-if="shown === 'approval'"
            class="font-medium"
            data-test="approving-posts"
          >
            {{ t('doc.post') }}
          </p>
          <p class="text-text-muted" data-test="requested">
            {{
              t('batch.requested', {
                who: req.requestedBy,
                at: when(req.requestedAt),
              })
            }}
          </p>
          <p class="break-words" data-test="agent-reason">
            <Badge variant="agent" size="compact">Agent</Badge>{{ ' '
            }}<span class="text-role-agent-fg">{{ req.agentReason }}</span>
          </p>
          <p
            v-if="shown === 'decided' && req.decidedBy"
            class="break-words"
            data-test="decided"
          >
            <span class="font-medium">{{
              t('inbox.approvedBy', { name: req.decidedBy })
            }}</span
            >{{ ' · '
            }}<span class="text-text-muted">{{ when(req.decidedAt) }}</span
            >{{ ' · ' }}{{ req.reason }}
          </p>
        </Card>

        <Card class="p-4 sm:p-6">
          <DocumentContent
            :snapshot="snapshot"
            :lines="shown !== 'invoice'"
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
          <DecidePanel
            v-if="shown === 'approval' && req"
            :id="req.id"
            status="pending"
            :blockers="[]"
            :confirm="{
              kind: 'single',
              schemaName: snapshot.schemaName,
              name: snapshot.name,
            }"
            :quick-reasons="QUICK"
            @decided="decided"
          />
          <DocumentHistory
            v-else-if="hist"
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
