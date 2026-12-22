<script setup lang="ts">
/**
 * Task fa3 (issue 246 round 3): depreciation a draft may book twice, read
 * live beside the decision (agent-tools/fixedAssetDraftWarnings.ts). A
 * warning only: Approve stays, and none of it is signed.
 *
 * Product/UX fa3 (PRODUCTUX-1):
 * - S3: per account, the first three entries, then "Show more entries (N)"
 *   (a button, keyboard-operable); past ten, the rest on the Fixed asset
 *   register. The account, the assets, the total, the risk sentence and
 *   the way out always show. The same structure at every width.
 * - S2: the heading takes focus (tabindex -1) when a re-read on Approve
 *   changes the note; the page's status line announces it once, so with
 *   `quiet` the box isn't an alert of its own (no second announcement).
 * - Unavailable is its own short note, never "no warning", with no code.
 *
 * Lead's amendments: B (the time is when this note was last checked), C
 * (a same-batch draft is marked not posted yet), D (a changed basis never
 * hides the entries naming no asset; "may" when the draft may count them),
 * E (the basis sentence per case, a negative due said exactly), F (the way
 * out: reject, discard, match, draft again). Task fa5 (issue 250): drafting
 * the month again takes depreciation dated later into account, so it is only
 * named; later drafts are discarded too only when they block a match.
 * Task ac1 (issue 246, Product/UX's v0.4.38 check, P1): entries naming no
 * asset may be for something else, so when they are all the note warns of,
 * they are checked first: the draft can be approved if none of them is this
 * asset's depreciation, and rejected only if one is.
 */
import { computed, reactive } from 'vue';
import { RouterLink } from 'vue-router';
import {
  accountGroups,
  basisCase,
  beyondAmount,
  entrySplit,
  dueByDate,
  hasLater,
  holdsLater,
  laterAssets,
  laterCase,
  listedKinds,
  laterEntries,
  type BasisWarning,
} from '../lib/fixedAssetWarnings';
import { amt, day, when } from '../lib/format';
import { t } from '../lib/session';
import type {
  FixedAssetLaterEntry,
  FixedAssetUnnamedEntry,
  FixedAssetWarning,
} from '../lib/view';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const props = withDefaults(
  defineProps<{
    warnings?: FixedAssetWarning[];
    checkedAt?: string | null;
    unavailable?: boolean;
    currency?: string | null;
    /** Where the note is: the way out and the time line differ. */
    context: 'approval' | 'batch' | 'draft';
    /** After a re-read changed it: the page's status line announces. */
    quiet?: boolean;
    /** Unique per page (a batch has a note per item). */
    idBase?: string;
  }>(),
  {
    warnings: () => [],
    checkedAt: null,
    unavailable: false,
    currency: null,
    quiet: false,
    idBase: 'fa-warnings',
  }
);

const groups = computed(() => accountGroups(props.warnings));
const hasUnlinked = computed(() =>
  props.warnings.some((w) => w.code === 'UNLINKED_DEPRECIATION')
);
const money = (v: string) => amt(v, props.currency);
const nonzero = (v: string) => /[1-9]/.test(v);
/** Each list's disclosure, by account and list position. */
const opened = reactive(new Set<string>());
function toggle(key: string) {
  if (opened.has(key)) opened.delete(key);
  else opened.add(key);
}
const listId = (gi: number, ui: number) => `${props.idBase}-more-${gi}-${ui}`;

function entryWords(e: FixedAssetUnnamedEntry): string {
  const date = day(e.date);
  if (e.inBatch)
    return t('fixedAssetWarning.entryInBatch', { date, amount: money(e.amount) });
  if (e.partial)
    return t('fixedAssetWarning.entryPartial', {
      date,
      amount: money(e.amount),
      unnamed: money(e.partial.unnamed),
      matched: money(e.partial.matched),
    });
  return t('fixedAssetWarning.entry', { date, amount: money(e.amount) });
}

function basisWords(b: BasisWarning): string {
  const c = basisCase(b);
  return t(`fixedAssetWarning.basis.${c}`, {
    asset: b.asset,
    drafted: money(b.drafted),
    due: money(b.due),
    date: day(b.date),
    schedule: money(b.schedule),
    booked: money(b.bookedOrDrafted),
    beyond:
      c === 'beyond' || c === 'laterOver' ? money(beyondAmount(b)) : '',
    left: money(dueByDate(b)),
    held: money(b.heldLater ?? '0'),
    inService: b.inServiceDate ? day(b.inServiceDate) : '',
    opening: b.openingDate ? day(b.openingDate) : '',
    disposalDate: b.disposal ? day(b.disposal.date) : '',
    entry: b.disposal?.entry ?? '',
  });
}
const later = computed(() => laterCase(props.warnings));
function laterList(es: FixedAssetLaterEntry[]): string {
  return es
    .map((e) =>
      t(e.match ? 'fixedAssetWarning.laterEntryMatch' : 'fixedAssetWarning.laterEntry', {
        name: e.name,
        date: day(e.date),
        amount: money(e.amount),
      })
    )
    .join(', ');
}
/**
 * The way out (Product/UX fa3 answer 2): the later-dated facts, then a
 * "What to do" label and each action on its own line. Steps are whole sentences; the facts name every warned asset and
 * each later entry once (verifier fa3 interim 2, A).
 */
const wayOut = computed((): {
  facts: string[];
  /** Before the steps: what to check, and when nothing is to be done. */
  first: string[];
  steps: string[];
} => {
  const c = props.context;
  const k = (key: string) => t(`fixedAssetWarning.wayOut.${key}`);
  const fact = (key: string, kind: 'laterDrafts' | 'laterPosted') =>
    t(`fixedAssetWarning.wayOut.${key}`, {
      assets: laterAssets(props.warnings, kind).join(', '),
      entries: laterList(laterEntries(props.warnings, kind)),
    });
  const hasDrafts = laterEntries(props.warnings, 'laterDrafts').length > 0;
  const hasPosted = laterEntries(props.warnings, 'laterPosted').length > 0;
  // Only listed posted entries are matched; this batch's own drafts are
  // corrected or taken out of the batch (agent-dev fa3 R1; verifier I1).
  const listed = listedKinds(props.warnings);
  const discard = later.value === 'discard';
  const self = c === 'draft';
  // Verifier fa5 E1: the later entry may be what is wrong, so it is checked
  // first, and this draft rejected only if it still isn't right after that.
  const check = props.warnings.some(
    (w) => w.code === 'DEPRECIATION_BASIS_CHANGED' && holdsLater(w)
  );
  const reject =
    discard && self ? 'rejectLater.draft' : `reject.${c}`;
  // Task ac1: only the entries naming no asset are in question, each as far
  // as it isn't matched yet; never the later ones named above, which are
  // this asset's. A changed basis is a fault of its own: no approving then.
  const onlyUnnamed = props.warnings.every(
    (w) => w.code === 'UNLINKED_DEPRECIATION' && w.secondTime
  );
  const assets = [
    ...new Set(groups.value.flatMap((g) => g.unlinked.flatMap((u) => u.assets))),
  ].join(', ');
  return {
    facts: [
      ...(hasPosted ? [fact('factPosted', 'laterPosted')] : []),
      ...(hasDrafts
        ? [fact(discard ? 'factDrafts' : 'factDraftsCounted', 'laterDrafts')]
        : []),
    ],
    first: onlyUnnamed
      ? [
          k('checkEntries'),
          t(`fixedAssetWarning.wayOut.ifNotTheirs.${c}`, { assets }),
        ]
      : [],
    steps: [
      ...(onlyUnnamed
        ? [k(`ifTheirs.${reject}`)]
        : check
        ? [k('checkLater'), k(`ifNotRight.${reject}`)]
        : [k(reject)]),
      k(
        discard
          ? self
            ? 'discardLaterSelf'
            : 'discardLaterAsk'
          : self
          ? 'discardSelf'
          : 'discardAsk'
      ),
      ...(listed.posted ? [k(listed.inBatch ? 'matchPosted' : 'match')] : []),
      ...(listed.inBatch ? [k('batchDrafts')] : []),
      k(discard ? 'againInOrder' : 'again'),
    ],
  };
});
const quietAttrs = computed(() =>
  props.quiet
    ? { role: 'group', 'aria-labelledby': `${props.idBase}-heading` }
    : {}
);
</script>

<template>
  <div v-if="unavailable" data-test="fa-warnings" data-state="unavailable">
    <Notice level="attention" v-bind="quietAttrs">
      <template #title
        ><span
          :id="`${idBase}-heading`"
          tabindex="-1"
          data-test="fa-warnings-unavailable-heading"
          >{{ t('fixedAssetWarning.unavailableTitle') }}</span
        ></template
      >
      <p class="break-words">{{ t('fixedAssetWarning.unavailable') }}</p>
      <p v-if="checkedAt" class="mt-1 text-sm" data-test="fa-checked">
        {{
          t(
            context === 'draft'
              ? 'fixedAssetWarning.checkedDraft'
              : 'fixedAssetWarning.checked',
            { time: when(checkedAt) }
          )
        }}
      </p>
      <template #action
        ><RouterLink
          class="link"
          :to="{ name: 'fixed-assets' }"
          data-test="fa-register"
          >{{ t('fixedAssetWarning.register') }}</RouterLink
        ></template
      >
    </Notice>
  </div>
  <div v-else-if="warnings.length" data-test="fa-warnings" data-state="warned">
    <Notice level="attention" v-bind="quietAttrs">
      <template #title
        ><span
          :id="`${idBase}-heading`"
          tabindex="-1"
          data-test="fa-warnings-heading"
          >{{
            t(
              hasUnlinked
                ? 'fixedAssetWarning.title'
                : 'fixedAssetWarning.titleBasis'
            )
          }}</span
        ></template
      >
      <section
        v-for="(g, gi) in groups"
        :key="g.account"
        class="mt-2 space-y-1 min-w-0"
        :data-account="g.account"
        data-test="fa-account"
      >
        <p class="font-medium break-words" data-test="fa-account-name">
          {{ g.account }}
        </p>
        <div
          v-for="(u, ui) in g.unlinked"
          :key="u.assets.join('|')"
          class="space-y-1"
          data-test="fa-unlinked"
        >
          <p class="break-words" data-test="fa-unlinked-lead">
            {{
              t(
                u.secondTime
                  ? 'fixedAssetWarning.unlinked'
                  : 'fixedAssetWarning.unlinkedMaybe',
                { amount: money(u.amount), assets: u.assets.join(', ') }
              )
            }}
          </p>
          <ul class="space-y-0.5 pl-4 list-disc" data-test="fa-entries">
            <li
              v-for="e in entrySplit(u.entries).first"
              :key="e.schemaName + e.name"
              class="break-words"
              :data-posted="e.posted ? 'yes' : 'no'"
              :data-in-batch="e.inBatch ? 'yes' : 'no'"
              data-test="fa-entry"
            >
              <RouterLink
                class="link id wrap-anywhere"
                :to="{
                  name: 'document',
                  params: { schemaName: e.schemaName, name: e.name },
                }"
                >{{ e.name }}</RouterLink
              >
              {{ entryWords(e) }}
            </li>
          </ul>
          <ul
            v-if="entrySplit(u.entries).more.length"
            v-show="opened.has(`${gi}-${ui}`)"
            :id="listId(gi, ui)"
            class="space-y-0.5 pl-4 list-disc"
            data-test="fa-entries-more"
          >
            <li
              v-for="e in entrySplit(u.entries).more"
              :key="e.schemaName + e.name"
              class="break-words"
              :data-posted="e.posted ? 'yes' : 'no'"
              :data-in-batch="e.inBatch ? 'yes' : 'no'"
              data-test="fa-entry"
            >
              <RouterLink
                class="link id wrap-anywhere"
                :to="{
                  name: 'document',
                  params: { schemaName: e.schemaName, name: e.name },
                }"
                >{{ e.name }}</RouterLink
              >
              {{ entryWords(e) }}
            </li>
          </ul>
          <p
            v-if="
              entrySplit(u.entries).more.length || entrySplit(u.entries).beyond
            "
            class="flex flex-wrap gap-x-3 gap-y-1"
          >
            <Button
              v-if="entrySplit(u.entries).more.length"
              variant="link"
              size="sm"
              :aria-expanded="opened.has(`${gi}-${ui}`)"
              :aria-controls="listId(gi, ui)"
              data-test="fa-show-more"
              @click="toggle(`${gi}-${ui}`)"
              >{{
                opened.has(`${gi}-${ui}`)
                  ? t('fixedAssetWarning.showFewer')
                  : t('fixedAssetWarning.showMore', {
                      count: entrySplit(u.entries).more.length,
                    })
              }}</Button
            >
            <RouterLink
              v-if="entrySplit(u.entries).beyond"
              class="link text-sm"
              :to="{ name: 'fixed-assets' }"
              data-test="fa-beyond"
              >{{
                t('fixedAssetWarning.beyond', {
                  count: entrySplit(u.entries).beyond,
                })
              }}</RouterLink
            >
          </p>
          <p
            v-if="nonzero(u.inBatchAmount)"
            class="break-words"
            data-test="fa-in-batch"
          >
            {{
              t('fixedAssetWarning.inBatch', { amount: money(u.inBatchAmount) })
            }}
          </p>
        </div>
        <template v-if="g.basis.length">
          <p
            v-for="b in g.basis"
            :key="b.asset"
            class="break-words"
            :data-case="basisCase(b)"
            data-test="fa-basis"
          >
            {{ basisWords(b) }}
          </p>
          <p
            v-if="!g.unlinked.length && g.basis.some((b) => b.unnamedAlso)"
            class="break-words"
            data-test="fa-unnamed-also"
          >
            {{ t('fixedAssetWarning.basis.unnamedAlso') }}
          </p>
          <p
            class="break-words text-sm"
            data-test="fa-basis-why"
            :data-later="g.basis.some(hasLater) ? 'yes' : 'no'"
          >
            {{
              t(
                g.basis.some(hasLater)
                  ? 'fixedAssetWarning.basis.whyLater'
                  : 'fixedAssetWarning.basis.why'
              )
            }}
          </p>
        </template>
      </section>
      <div class="mt-2" data-test="fa-way-out" :data-later="later">
        <p
          v-for="(f, i) in wayOut.facts"
          :key="i"
          class="mb-1 break-words"
          data-test="fa-way-out-fact"
        >
          {{ f }}
        </p>
        <p
          :id="`${idBase}-what`"
          class="font-medium"
          data-test="fa-way-out-label"
        >
          {{ t('fixedAssetWarning.wayOut.label') }}
        </p>
        <!-- Task ac1 (Product/UX S3): the way that ends here stands apart
             from the steps for the other. -->
        <p
          v-for="(step, i) in wayOut.first"
          :key="`first-${i}`"
          class="mb-2 break-words"
          :class="i ? 'font-medium' : ''"
          data-test="fa-way-out-step"
          data-first
        >
          {{ step }}
        </p>
        <ol
          class="list-decimal space-y-1 break-words pl-5"
          :aria-labelledby="`${idBase}-what`"
          data-test="fa-way-out-steps"
        >
          <li
            v-for="(step, i) in wayOut.steps"
            :key="i"
            data-test="fa-way-out-step"
          >
            {{ step }}
          </li>
        </ol>
      </div>
      <p v-if="checkedAt" class="mt-1 text-sm" data-test="fa-checked">
        {{
          t(
            context === 'draft'
              ? 'fixedAssetWarning.checkedDraft'
              : 'fixedAssetWarning.checked',
            { time: when(checkedAt) }
          )
        }}
      </p>
      <template #action
        ><RouterLink
          class="link"
          :to="{ name: 'fixed-assets' }"
          data-test="fa-register"
          >{{ t('fixedAssetWarning.register') }}</RouterLink
        ></template
      >
    </Notice>
  </div>
</template>
