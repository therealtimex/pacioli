<script setup lang="ts">
/**
 * Task os1 (ga1 FU 1): why a single approval's signed posting can't go
 * ahead, as one reason in the page's stop (ApprovalStop): the draft posting
 * differently, its pricing changed, a year-end close or an income
 * distribution out of date. Moved here from SignedPosting, which keeps the
 * ledger rows; the words and their logic are unchanged. No box of its own:
 * the stop gives the tone.
 */
import { computed } from 'vue';
import { signedPostingState, type Approval } from '../lib/view';
import { session, t } from '../lib/session';
import { andParts, closeEntryWords } from '../lib/vnClose';
import { RouterLink } from 'vue-router';
import { amt, day } from '../lib/format';
import { driftWords, switchedOff } from '../lib/drift';
import { approvalStaleWords } from '../lib/incomeDistribution';
import ClosingReason from './ClosingReason.vue';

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
 * Issue 138 (task vn9): a household's year start drafted before households
 * stopped having one. It is named, with its own way out: no new close.
 */
const householdYearStart = computed(
  () =>
    props.approval.closingStale?.code === 'CLOSING_YEAR_START_HOUSEHOLD' &&
    !closeOther.value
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
const diff = computed(() => props.approval.postsDifferently ?? null);
/** A side as the server words it ("Dr …", "Cr …"); its "nothing" in words. */
const sideWords = (s: string) =>
  s === 'nothing' ? t('signedPosting.nothing') : s;
/** Issue 263: the money now moves once, and nothing else changed. */
const moved = computed(() =>
  props.approval.schemaName === 'Payment' ? diff.value?.moved ?? null : null
);
const movedText = computed(() => {
  const m = moved.value;
  if (!m) return '';
  const key = !m.now ? 'None' : m.way === 'in' ? 'In' : 'Out';
  // The currency sign stays on its number's line.
  const together = (v: string) => v.replace(/\s/g, '\u00a0');
  return t(`signedPosting.moved${key}`, {
    account: m.account,
    whole: together(m.whole),
    back: together(m.back),
    now: together(m.now ?? ''),
  });
});
/** Issue 287: the bill's VAT went from 133 into the cost. */
const vatInCost = computed(() =>
  props.approval.schemaName === 'PurchaseInvoice'
    ? diff.value?.vatInCost ?? null
    : null
);
/** The owner's own change of the VAT method, not an update of Pacioli. */
const ownMethod = computed(
  () => props.approval.vatInCost?.who === 'direct'
);
const vatDeducted = computed(() =>
  props.approval.schemaName === 'PurchaseInvoice'
    ? diff.value?.vatDeducted ?? null
    : null
);
/** Issue 302: its discount comes off where the goods went. */
const discountMoved = computed(() =>
  props.approval.schemaName === 'PurchaseInvoice'
    ? diff.value?.discountMoved ?? null
    : null
);
/** Issue 355: its VAT goes to the goods it is for. */
const vatOnGoods = computed(() =>
  props.approval.schemaName === 'PurchaseInvoice'
    ? diff.value?.vatOnGoods ?? null
    : null
);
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
  <div v-if="state === 'differs' && moved" data-test="posts-money-moved">
    <strong>{{ t('signedPosting.movedTitle') }}</strong>
    {{ ' ' }}
    {{ movedText }}
  </div>
  <div
    v-else-if="state === 'differs' && vatInCost"
    data-test="posts-vat-in-cost"
  >
    <strong>{{
      t(
        ownMethod
          ? 'signedPosting.vatDirectTitle'
          : 'signedPosting.vatInCostTitle'
      )
    }}</strong>
    {{ ' ' }}
    {{
      t('signedPosting.vatInCost', {
        account: vatInCost.account,
        amount: vatInCost.amount.replace(/\s/g, '\u00a0'),
      })
    }}
  </div>
  <div
    v-else-if="state === 'differs' && vatDeducted"
    data-test="posts-vat-deducted"
  >
    <strong>{{ t('signedPosting.vatDeductedTitle') }}</strong>
    {{ ' ' }}
    {{
      t('signedPosting.vatDeducted', {
        account: vatDeducted.account,
        amount: vatDeducted.amount.replace(/\s/g, '\u00a0'),
      })
    }}
  </div>
  <div
    v-else-if="state === 'differs' && discountMoved"
    data-test="posts-discount-moved"
  >
    <strong>{{ t('signedPosting.discountMovedTitle') }}</strong>
    {{ ' ' }}
    {{
      t('signedPosting.discountMoved', {
        account: discountMoved.account,
        to: discountMoved.to.join(', '),
        amount: discountMoved.amount.replace(/\s/g, '\u00a0'),
      })
    }}
  </div>
  <div
    v-else-if="state === 'differs' && vatOnGoods"
    data-test="posts-vat-on-goods"
  >
    <strong>{{ t('signedPosting.vatOnGoodsTitle') }}</strong>
    {{ ' ' }}
    {{
      t('signedPosting.vatOnGoods', {
        account: vatOnGoods.account,
        to: vatOnGoods.to.join(', '),
        amount: vatOnGoods.amount.replace(/\s/g, '\u00a0'),
      })
    }}
  </div>
  <div v-else-if="state === 'differs' && diff" data-test="posts-differently">
    <strong>{{ t('signedPosting.differsTitle') }}</strong>
    {{ ' ' }}
    {{
      t('signedPosting.differs', {
        account: diffAccount,
        approved: sideWords(diff.approved),
        now: sideWords(diff.now),
      })
    }}
  </div>
  <!-- #86: the rows are the same, but posting would refuse the draft. -->
  <div v-else-if="state === 'pricing'" data-test="pricing-drift">
    <strong>{{ t('signedPosting.pricingTitle') }}</strong>
    {{ ' ' }}
    {{ pricingText }}
  </div>
  <div
    v-else-if="state === 'closing' && householdYearStart"
    data-test="household-year-start"
    :data-when="closingApproved ? 'approved' : 'pending'"
  >
    <strong>{{ t('signedPosting.householdYearStartTitle') }}</strong>
    {{ ' ' }}
    {{
      t(
        closingApproved
          ? 'signedPosting.householdYearStartWayOutApproved'
          : 'signedPosting.householdYearStartWayOut'
      )
    }}
  </div>
  <div
    v-else-if="state === 'closing'"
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
  </div>
  <!-- task d113 (Product/UX d113 Q2): as a close out of date. -->
  <div
    v-else-if="state === 'distribution' && distStale"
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
  </div>
</template>
