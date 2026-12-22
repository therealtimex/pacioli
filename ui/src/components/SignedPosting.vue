<script setup lang="ts">
/**
 * r36 (core-dev-2 r13, master d5c4621e): what a single approval signed it
 * posts, the ledger rows the approver approves, per account and party.
 * - The draft still posting exactly this (checked by the detail route):
 *   said under the table.
 * - The draft now posting differently (`postsDifferently`): its row is
 *   marked; why it can't go ahead (and the drift, a close or a
 *   distribution out of date) is said in the page's stop, by
 *   SignedPostingStop (task os1).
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
import { t } from '../lib/session';
import { amt } from '../lib/format';
import { toUnits, unitsToString } from '../lib/money';
import Card from './ui/Card.vue';
import LineDimensions from './LineDimensions.vue';

const props = defineProps<{ approval: Approval; currency?: string | null }>();

const state = computed(() => signedPostingState(props.approval));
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
</script>

<template>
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
      <!-- Issue 263: a payment's rows rounded one by one; the server has
           proved that its exact rows balance. -->
      <p
        v-if="approval.roundedApart"
        class="text-sm text-text-muted"
        data-test="signed-posting-rounded-apart"
      >
        {{
          t('signedPosting.roundedApart', {
            difference: amt(
              approval.roundedApart.difference.replace('-', ''),
              currency
            ),
          })
        }}
      </p>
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
