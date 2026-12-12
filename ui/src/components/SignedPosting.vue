<script setup lang="ts">
/**
 * r36 (core-dev-2 r13, master d5c4621e): what a single approval signed it
 * posts, the ledger rows the approver approves, per account and party.
 * - The draft still posting exactly this (checked by the detail route):
 *   said under the table.
 * - The draft now posting differently (`postsDifferently`): a warning names
 *   the first differing account, approved against now, and says the
 *   approval is stale: ask again. The server's own words for the amounts.
 * - An approval made before postings were signed (v2/v3): "not recorded",
 *   no warning. A cancel: nothing (it reverses what posted).
 * Lists never check (`postingChecked` false); only this detail shows it.
 */
import { computed } from 'vue';
import {
  signedPartyNote,
  signedPostingState,
  type Approval,
} from '../lib/view';
import { session, t } from '../lib/session';
import { andParts, closeEntryWords } from '../lib/vnClose';
import { RouterLink } from 'vue-router';
import { amt, day } from '../lib/format';
import { driftWords, switchedOff } from '../lib/drift';
import { approvalStaleWords } from '../lib/incomeDistribution';
import { toUnits, unitsToString } from '../lib/money';
import Alert from './ui/Alert.vue';
import ClosingReason from './ClosingReason.vue';
import Card from './ui/Card.vue';
import LineDimensions from './LineDimensions.vue';

const props = defineProps<{ approval: Approval; currency?: string | null }>();

/**
 * #86 S3-5 (Product/UX r168): the drift in the page's language (its facts),
 * and S4-3: what was switched off can be switched back on.
 */
const pricingText = computed(() => {
  const a = props.approval;
  const why = driftWords(a.pricingDriftFacts, a.pricingDrift, t);
  const off = switchedOff(a.pricingDriftFacts);
  return off.length
    ? t('signedPosting.pricingSwitchOn', { why, names: off.join(', ') })
    : t('signedPosting.pricing', { why });
});
const state = computed(() => signedPostingState(props.approval));
/** task d113: an income distribution out of date, in the page's words. */
const distStale = computed(() =>
  props.approval.distributionStale
    ? approvalStaleWords(
        props.approval.distributionStale,
        t,
        (v) => amt(v, props.currency ?? session.company?.currency ?? null),
        day
      )
    : null
);
/**
 * core r125 (issue 118; Product/UX words-r125 W1/W2, words-r166 Q1): a year-end
 * close gone out of date. While it waits: what it is and the way out
 * (Reject); once approved: that it won't post and what the agent does.
 * The server's clause stays English (no facts to word it from yet).
 */
const closingApproved = computed(() => props.approval.status === 'approved');
/**
 * ui r168 (Product/UX words-r167 Q3): a Vietnamese close (it has facts)
 * names every draft its way out discards, as the server's sentence does.
 */
const closingVn = computed(() => !!props.approval.closingStale?.facts);
/**
 * ui r170 (core2 r170; Product/UX words-r170): a Vietnamese close is one
 * unit. On an entry that is itself current, the other one out of date
 * (W1); while it waits, the way out names the close's other pending
 * approvals as links (Q2: the owner's own step), this one as "it".
 */
const closeOther = computed(
  () => props.approval.closingStale?.otherEntry ?? null
);
const closeOthers = computed(() =>
  (props.approval.closingStale?.closeApprovals ?? [])
    .map((c) => c.id)
    .filter((id) => id !== props.approval.id)
);
/**
 * ui r173 (core2 r170b; Product/UX words-r173): only an approved year
 * start reads its close's staleness, through the result it carries
 * forward: the title says it won't post, then why, once. Its way out
 * names the close's approvals still pending (this one's isn't among
 * them), "for your approval"; none pending: r168's approved line.
 */
const yearStartWaits = computed(
  () => closingApproved.value && closeOther.value?.entry === 'result'
);
const unitWayOut = computed(() => {
  if (!closeOthers.value.length) return null;
  const mark = '\u0001';
  const [before, after = ''] = t(
    closingApproved.value ? 'closeUnit.wayOutApproved' : 'closeUnit.wayOut',
    { others: mark }
  ).split(mark);
  return { before, after, parts: andParts(closeOthers.value, session.lang) };
});
/**
 * #87 S4 (lead r173): an approval that can't post (an earlier key, or a
 * signature failing) says "It doesn't post as it stands" below; the check
 * mark speaks of the content then, not of posting.
 */
const sameWords = computed(() =>
  ['unverifiable', 'invalid'].includes(props.approval.effectiveStatus ?? '')
    ? t('signedPosting.sameContent')
    : t('signedPosting.same')
);
const lines = computed(() => props.approval.posting ?? []);
const total = (side: 'debit' | 'credit') =>
  unitsToString(
    lines.value.reduce((a, l) => a + (toUnits(l[side]) ?? 0n), 0n)
  );
const diff = computed(() => props.approval.postsDifferently ?? null);
/** A side as the server words it ("Dr …", "Cr …"); its "nothing" in words. */
const sideWords = (s: string) =>
  s === 'nothing' ? t('signedPosting.nothing') : s;
const diffAccount = computed(() =>
  diff.value
    ? diff.value.party
      ? t('signedPosting.accountParty', {
          account: diff.value.account,
          party: diff.value.party,
        })
      : diff.value.account
    : ''
);
</script>

<template>
  <Alert
    v-if="state === 'differs' && diff"
    tone="error"
    data-test="posts-differently"
  >
    <strong>{{ t('signedPosting.differsTitle') }}</strong>
    {{ ' ' }}
    {{
      t('signedPosting.differs', {
        account: diffAccount,
        approved: sideWords(diff.approved),
        now: sideWords(diff.now),
      })
    }}
  </Alert>
  <!-- #86: the rows are the same, but posting would refuse the draft. -->
  <Alert v-if="state === 'pricing'" tone="error" data-test="pricing-drift">
    <strong>{{ t('signedPosting.pricingTitle') }}</strong>
    {{ ' ' }}
    {{ pricingText }}
  </Alert>
  <Alert
    v-if="state === 'closing'"
    tone="error"
    data-test="closing-stale"
    :data-when="closingApproved ? 'approved' : 'pending'"
  >
    <strong>{{
      t(
        closingApproved
          ? 'signedPosting.closingApprovedTitle'
          : 'signedPosting.closingTitle'
      )
    }}</strong>
    <template v-if="closeOther"
      >{{ ' '
      }}<span v-if="yearStartWaits" data-test="close-unit-other">{{
        t('closeUnit.yearStartWaits', { name: closeOther.name })
      }}</span
      ><span v-else data-test="close-unit-other"
        >{{ t('closeUnit.notAlone', { name: approval.name }) }}
        {{
          t('closeUnit.otherEntry', {
            name: closeOther.name,
            entry: closeEntryWords(closeOther.entry),
          })
        }}</span
      ></template
    >
    {{ ' '
    }}<ClosingReason
      :stale="approval.closingStale!"
      :named="closeOther?.name"
    />{{ ' '
    }}<span v-if="unitWayOut" data-test="close-unit-way-out"
      >{{ unitWayOut.before
      }}<template v-for="(p, i) in unitWayOut.parts" :key="i"
        ><RouterLink
          v-if="p.item"
          :to="{ name: 'detail', params: { id: p.item } }"
          class="underline"
          data-test="close-unit-link"
          >{{ p.item }}</RouterLink
        ><template v-else>{{ p.text }}</template></template
      >{{ unitWayOut.after }}</span
    ><template v-else>{{
      t(
        `signedPosting.${
          closingApproved ? 'closingApprovedWayOut' : 'closingWayOut'
        }${closingVn ? 'Vn' : ''}`
      )
    }}</template>
  </Alert>
  <!-- task d113 (Product/UX d113 Q2): as a close out of date. -->
  <Alert
    v-if="state === 'distribution' && distStale"
    tone="error"
    data-test="distribution-stale"
  >
    <strong>{{ t('dist.approval.title') }}</strong>
    {{ ' '
    }}<span :lang="distStale.en ? 'en' : undefined">{{
      approval.status === 'approved' ? distStale.textApproved : distStale.text
    }}</span>
    <!-- Product/UX d113-2 S3-1: a viewer can't reject: the facts only.
         task g113 (d113 FU 9): once approved, that it won't post and the
         way out; the newer draft's link only beside its sentence. -->
    <template v-if="session.role !== 'viewer'"
      >{{ ' '
      }}<span data-test="distribution-way-out">{{
        approval.status === 'approved'
          ? distStale.wayOutApproved
          : distStale.wayOut
      }}</span
      ><template v-if="distStale.replacedBy?.approvalId"
        >{{ ' '
        }}<RouterLink
          class="link"
          :to="{
            name: 'detail',
            params: { id: distStale.replacedBy.approvalId },
          }"
          data-test="distribution-replaced-link"
          >{{
            t('dist.approval.replacedLink', {
              id: distStale.replacedBy.approvalId,
            })
          }}</RouterLink
        ></template
      ></template
    >
  </Alert>
  <Card
    v-if="state !== 'none'"
    class="p-4 sm:p-6 space-y-2"
    data-test="signed-posting"
    :data-state="state"
  >
    <h2 class="font-semibold text-lg">{{ t('signedPosting.title') }}</h2>
    <p
      v-if="state === 'notRecorded'"
      class="text-text-muted"
      data-test="signed-posting-not-recorded"
    >
      {{ t('signedPosting.notRecorded') }}
    </p>
    <template v-else>
      <p class="text-sm text-text-muted">{{ t('signedPosting.help') }}</p>
      <div class="overflow-x-auto">
        <table class="tbl tbl-cards" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">
                {{ t('signedPosting.col.account') }}
              </th>
              <th role="columnheader">{{ t('signedPosting.col.party') }}</th>
              <th class="num" role="columnheader">
                {{ t('signedPosting.col.debit') }}
              </th>
              <th class="num" role="columnheader">
                {{ t('signedPosting.col.credit') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="(l, i) in lines"
              :key="i"
              role="row"
              :class="{
                'text-status-danger-fg font-semibold':
                  diff &&
                  diff.account === l.account &&
                  (diff.party ?? null) === (l.party ?? null),
              }"
              data-test="signed-posting-line"
            >
              <td role="cell" class="break-words">
                {{ l.account }}
                <!-- #42: a row's dimensions, once the preview gives them. -->
                <LineDimensions :row="l" />
              </td>
              <!-- task w1212 (p111 FU 10, Product/UX PRODUCTUX-2): as a
                   card (below 640 px) an empty party or side is left out,
                   label and all, as DocumentContent's ledger does. -->
              <td
                role="cell"
                class="break-words"
                :class="{ 'cell-none': !l.party }"
                :data-label="t('signedPosting.col.party')"
                data-test="signed-posting-party"
              >
                {{ l.party ?? '' }}
              </td>
              <td
                role="cell"
                class="num"
                :class="{ 'cell-none': !amt(l.debit, currency, true) }"
                :data-label="t('signedPosting.col.debit')"
              >
                {{ amt(l.debit, currency, true) }}
              </td>
              <td
                role="cell"
                class="num"
                :class="{ 'cell-none': !amt(l.credit, currency, true) }"
                :data-label="t('signedPosting.col.credit')"
              >
                {{ amt(l.credit, currency, true) }}
              </td>
            </tr>
            <tr role="row" class="font-semibold">
              <td role="cell">{{ t('signedPosting.col.total') }}</td>
              <td role="cell" class="cell-none"></td>
              <td
                role="cell"
                class="num"
                :data-label="t('signedPosting.col.debit')"
              >
                {{ amt(total('debit'), currency) }}
              </td>
              <td
                role="cell"
                class="num"
                :data-label="t('signedPosting.col.credit')"
              >
                {{ amt(total('credit'), currency) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <!-- Lead r43 (verifier-2's r46 note 1): the core signs per account and
           party, so every row names the party; the document's own ledger
           rows name it on the party account only. Said, so the two tables
           aren't read as differing. -->
      <p
        v-if="signedPartyNote(approval)"
        class="text-sm text-text-muted"
        data-test="signed-posting-party-note"
      >
        {{ t('signedPosting.partyNote') }}
      </p>
      <p
        v-if="state === 'same'"
        class="text-sm text-status-success-fg"
        data-test="signed-posting-same"
      >
        ✓ {{ sameWords }}
      </p>
    </template>
  </Card>
</template>
