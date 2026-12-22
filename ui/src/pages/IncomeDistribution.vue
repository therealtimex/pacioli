<script setup lang="ts">
/**
 * task d113 (issue 113 C7 part 2; plan team/task/d113/plan.md, Product/UX
 * PRODUCTUX-1): a Vietnamese cooperative's year's income distribution, one
 * read of `GET /api/view/income-distribution?year` per year. Read only:
 * the agent drafts it, the owner approves it. A viewer reads the facts.
 *
 * In the owner's order (Product/UX's journey): the year; whether it is
 * drafted and still right (every entry of the year, S2-1); then the year's
 * income, the funds, what's left after them, each member's share with its
 * basis, and the sums that prove it (S3-2). A refusal (a loss, nothing to
 * distribute, no charter, no one to distribute to) takes the figures'
 * place. A fallback is said beside the line it changes (S3-5).
 *
 * Task ga6 (G3 area 7, issue 163): the Report template. PageHeader; the
 * year stays its own field (a filing year, not a From/To or an As at); the
 * preview an attention first under it; the read in StateBlock; "in
 * progress", the refusal and "posted entry moved" notes; an entry's warning
 * an attention at the entry. The funds and members tables are unchanged.
 */
import { computed, nextTick, provide, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { amt, day, num } from '../lib/format';
import { formatAmount } from '../lib/money';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import {
  MEMBERS_FILTER_FROM,
  filterMembers,
  memberKindKey,
} from '../lib/cooperative';
import {
  DIST_MEMBERS_SHOWN,
  FALLBACK_PLACE,
  addAmounts,
  approvalStateParts,
  byUseShown,
  entryLines,
  postedMovedEntry,
  fractionHundredths,
  notCountedLines,
  notInUseLines,
  outsideAgreementLines,
  refusalWords,
  type IncomeDistributionPageView,
} from '../lib/incomeDistribution';
import {
  closedWords,
  LAST_REASON,
  savedWords,
  type SplitSaved,
} from '../lib/splitQuestions';
import { errorWords } from '../lib/pageState';
import DistributionEntryNamed from '../components/DistributionEntryNamed.vue';
import DistributionSplitNotice from '../components/DistributionSplitNotice.vue';
import SplitAnswers from '../components/SplitAnswers.vue';
import SplitQuestions from '../components/SplitQuestions.vue';
import Alert from '../components/ui/Alert.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import WholeText from '../components/WholeText.vue';
import Badge from '../components/ui/Badge.vue';
import Card from '../components/ui/Card.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';

usePageTitle(() => t('dist.title'));

const route = useRoute();
const router = useRouter();
/** The address's year, else the server's default (the latest ended). */
const asked = computed(() => {
  const y = String(route.query.year ?? '');
  return /^\d{4}$/.test(y) ? y : '';
});
function setYear(v: string) {
  void router.replace({ query: { ...route.query, year: v } });
}

const view = useLoad<IncomeDistributionPageView>(
  async () =>
    (
      await api.view<{ incomeDistribution: IncomeDistributionPageView }>(
        token(),
        'income-distribution',
        asked.value ? { year: asked.value } : {}
      )
    ).incomeDistribution
);
/** Issue 265: what the owner just recorded about the year's entry. */
const namedNotice = ref('');
async function onNamed(words: string) {
  await view.load();
  namedNotice.value = words;
  await nextTick();
  if (typeof document !== 'undefined')
    document.getElementById('dist-named-notice')?.focus();
}
/** Issue 265 step 5: an answer about the split recorded, or taken back. What
 * was typed in the other questions stays (keep). */
const splitNotice = ref('');
/** The year was asked and is now known: the split comes first (Product/UX). */
const splitDone = ref(false);
provide(LAST_REASON, ref(''));
async function onSplit(answer: SplitSaved, back = false) {
  const asking = !!page.value?.questions;
  await view.load({ keep: true });
  splitNotice.value = savedWords(answer, back, t);
  splitDone.value = asking && !!d.value;
  // While questions are left, SplitQuestions keeps the keyboard by them; not
  // when they only come now, as after "yes" to the interest question.
  if (asking && page.value?.questions && !back) return;
  await nextTick();
  if (typeof document !== 'undefined')
    document.getElementById('dist-split-notice')?.focus();
}
const allMembers = ref(false);
const filterText = ref('');
watch(
  asked,
  () => {
    namedNotice.value = '';
    splitNotice.value = '';
    splitDone.value = false;
    allMembers.value = false;
    filterText.value = '';
    void view.load();
  },
  { immediate: true }
);

const page = computed(() => view.data.value);
const d = computed(() => page.value?.distribution ?? null);
const owner = computed(() => isOwnerSignIn());
const currency = computed(
  () => page.value?.currency ?? session.company?.currency ?? null
);
const money = (v: string) => amt(v, currency.value);
const pct = (h: number) => `${num(h / 100)}%`;
// Product/UX d113-2 S4: a column's percents with two decimals throughout,
// so it reads evenly (2.30%, 6.90%).
const colPct = (h: number) =>
  `${formatAmount((h / 100).toFixed(2), 2, session.lang)}%`;

const lines = computed(() =>
  page.value ? entryLines(page.value, t, money, day, owner.value) : []
);
/** task g113 (d113 FU 6): the approval's sentence, its link among its parts. */
const approvalLine = (a: { id: string; status: string }) => {
  const p = approvalStateParts(a, t);
  if (!p) return [{ text: t('dist.entry.approval', { id: a.id }), link: true }];
  return [
    { text: p.before, link: false },
    { text: p.link, link: true },
    { text: p.after, link: false },
  ].filter((x) => x.text);
};
/** Issue 265: the year's distribution, posted already. */
const postedEntry = computed(
  () => page.value?.entries.find((e) => e.status === 'posted')
);
/** Issue 265: the posted one was split as Pacioli did it before. */
const oldSplit = computed(
  () => postedEntry.value?.stale?.fact.what === 'split'
);
/** task g113 (d113 FU 7): posted, then the books moved. */
const postedMoved = computed(() =>
  page.value ? postedMovedEntry(page.value) : null
);
/** task g113 (d113 FU 8): no By use column when it is all zeros (NO_USE). */
const byUse = computed(() => (d.value ? byUseShown(d.value) : true));
const refusal = computed(() =>
  page.value?.refusal
    ? refusalWords(page.value.refusal, page.value, t, money, day)
    : null
);

/* ---- fallbacks, by where they sit (Product/UX S3-5) ---- */
const fallbacks = (place: string) =>
  (d.value?.fallbacks ?? []).filter((f) => FALLBACK_PLACE[f.code] === place);
const has = (code: string) =>
  (d.value?.fallbacks ?? []).some((f) => f.code === code);
const fbWords = (f: { code: string; amount?: string }) =>
  t(`dist.fb.${f.code}`, {
    amount: money(f.amount ?? '0'),
    byUse: money(d.value?.fromMembersByUse ?? '0'),
    byCapital: money(d.value?.fromMembersByCapital ?? '0'),
  });

/** Issue 265: whose invoices don't count as with members, and why. */
const notCounted = computed(() =>
  d.value ? notCountedLines(d.value, t, money, day) : []
);

/** Issue 265: members' invoices outside their written agreement. */
const outsideAgreement = computed(() =>
  d.value ? outsideAgreementLines(d.value, t, money, day) : []
);

/** Issue 265: entries' income from members that is in nobody's use. */
const notInUse = computed(() =>
  d.value ? notInUseLines(d.value, t, money, day) : []
);

/** Issue 267: the indivisible fund's own income, or '' when there is none. */
const fundIncome = computed(() => {
  const sum = addAmounts((d.value?.funds ?? []).map((f) => f.ownIncome));
  return /[1-9]/.test(sum) ? sum : '';
});
/** Whose income it is, in one line: members', others', the fund's own. */
const splitWords = computed(() =>
  t(fundIncome.value ? 'dist.splitFund' : 'dist.split', {
    members: money(d.value?.fromMembers ?? '0'),
    others: money(d.value?.fromOthers ?? '0'),
    fund: money(fundIncome.value || '0'),
  })
);

/* ---- sums (Product/UX S3-2) ---- */
const fundsSum = computed(() => {
  const f = d.value?.funds ?? [];
  return {
    fromMembers: addAmounts(f.map((x) => x.fromMembers)),
    fromOthers: addAmounts(f.map((x) => x.fromOthers)),
    amount: addAmounts(f.map((x) => x.amount)),
  };
});
const membersAll = computed(() => {
  const x = d.value;
  if (!x) return null;
  const byUse = addAmounts([x.fromMembersByUse, x.fromOthersByUse]);
  const byCapital = addAmounts([
    x.fromMembersByCapital,
    x.fromOthersByCapital,
  ]);
  return { byUse, byCapital, total: addAmounts([byUse, byCapital]) };
});

/* ---- members: a filter from 21, the first 20 then all ---- */
const findable = computed(
  () => (d.value?.members.length ?? 0) >= MEMBERS_FILTER_FROM
);
const filtered = computed(() => {
  const all = d.value?.members ?? [];
  return findable.value ? filterMembers(all, filterText.value) : all;
});
const shown = computed(() =>
  allMembers.value || filterText.value.trim()
    ? filtered.value
    : filtered.value.slice(0, DIST_MEMBERS_SHOWN)
);
const partial = computed(
  () => shown.value.length !== (d.value?.members.length ?? 0)
);
const shownSum = computed(() => ({
  byUse: addAmounts(shown.value.map((m) => m.byUse)),
  byCapital: addAmounts(shown.value.map((m) => m.byCapital)),
  total: addAmounts(shown.value.map((m) => m.total)),
}));
const kindName = (k: string) => {
  const key = memberKindKey(k);
  return key ? t(key) : k === 'left' ? t('dist.kindLeft') : k;
};
type Member = IncomeDistributionPageView extends {
  distribution: infer D | null;
}
  ? D extends { members: (infer M)[] }
    ? M
    : never
  : never;
const useBasis = (m: Member) =>
  t('dist.useBasis', {
    use: money(m.use),
    percent: colPct(fractionHundredths(m.useFraction)),
  });
const capBasis = (m: Member) =>
  t('dist.capBasis', { percent: colPct(fractionHundredths(m.capitalFraction)) });
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="income-distribution">
    <PageHeader :title="t('dist.title')" />

    <div class="space-y-1 max-w-sm">
      <Label for="dist-year">{{ t('dist.year') }}</Label>
      <Select
        id="dist-year"
        :model-value="page?.fiscalYear ?? asked"
        data-test="dist-year"
        @update:model-value="(v) => setYear(String(v))"
      >
        <option v-for="y in page?.years ?? []" :key="y.year" :value="y.year">
          {{
            t('dist.yearOption', {
              year: y.year,
              from: day(y.fromDate),
              to: day(y.toDate),
            })
          }}
        </option>
      </Select>
    </div>

    <!-- Issue 265 step 5: just answered whole: the split first, under a short
         warning; the whole of it follows. -->
    <Alert
      v-if="splitDone && d && page"
      id="dist-split-notice"
      tone="ok"
      tabindex="-1"
      data-test="dist-split-done"
    >
      <p>{{ splitNotice }}</p>
      <p class="font-semibold">
        {{ t('dist.q.done', { year: page.fiscalYear }) }}
      </p>
      <p>{{ t('dist.check.page') }}</p>
      <p class="font-semibold tnum" data-test="dist-split-done-figures">
        {{ splitWords }}
      </p>
      <p v-if="page.interest" data-test="dist-split-done-interest">
        {{ t('dist.q.doneInterest') }}
      </p>
    </Alert>

    <!-- Issue 265: a preview, whose split an accountant checks first. With
         no split (loading, an error, a refused year with no entry), the
         preview alone. -->
    <Notice
      v-if="!d && !page?.entries.length"
      level="attention"
      data-test="dist-preview"
      >{{ t('dist.preview') }}</Notice
    >
    <DistributionSplitNotice
      v-else
      context="page"
      :posted="postedEntry?.name"
      :named="!!postedEntry?.named"
      :old-split="oldSplit"
      :not-separable="page?.notSeparable"
      :reader="session.role === 'viewer'"
    />

    <StateBlock
      :state="view.error.value ? 'error' : page ? 'ready' : 'loading'"
      :rows="4"
      :error="errorWords(view.error.value)"
      @retry="view.load"
    >
      <div v-if="page" class="space-y-4">
        <Notice
          v-if="page.inProgress"
          level="note"
          data-test="dist-in-progress"
          >{{ t('dist.inProgress', { year: page.fiscalYear }) }}</Notice
        >

        <!-- Product/UX Q2 and S2-1: first, every entry of the year. -->
        <!-- Product/UX d113-2 S3-2: a refused year with no entry: the refusal
           says what applies, so no "not drafted yet". -->
        <Card
          v-if="lines.length || !page.refusal"
          class="p-4 space-y-2"
          data-test="dist-entries"
        >
          <h2 class="font-semibold">{{ t('dist.entries') }}</h2>
          <p v-if="!lines.length" data-test="dist-entry-none">
            {{ t('dist.entry.none') }}
          </p>
          <ul v-if="lines.length" class="space-y-2">
            <li
              v-for="l in lines"
              :key="l.entry.name"
              data-test="dist-entry"
              :data-entry="l.entry.name"
              :data-state="
                l.entry.status === 'posted'
                  ? 'posted'
                  : l.entry.stale
                  ? 'stale'
                  : 'current'
              "
            >
              <component
                :is="l.tone === 'warn' ? Notice : 'div'"
                v-bind="l.tone === 'warn' ? { level: 'attention' } : {}"
                class="space-y-1"
              >
                <p>
                  <WholeText :lang="l.en ? 'en' : undefined" :text="l.text" />
                </p>
                <!-- task g113 (d113 FU 6): the latest approval, a rejected
                   one too, with its status. -->
                <p
                  v-if="l.entry.status === 'draft'"
                  class="text-sm"
                  data-test="dist-entry-approval-line"
                  :data-status="l.entry.approval?.status ?? 'none'"
                >
                  <template v-if="l.entry.approval">
                    <template
                      v-for="(part, i) in approvalLine(l.entry.approval)"
                      :key="i"
                      ><RouterLink
                        v-if="part.link"
                        class="link"
                        :to="{
                          name: 'detail',
                          params: { id: l.entry.approval.id },
                        }"
                        data-test="dist-entry-approval"
                        >{{ part.text }}</RouterLink
                      ><template v-else>{{ part.text }}</template></template
                    >
                  </template>
                  <span v-else class="text-text-muted">{{
                    t('dist.entry.noApproval')
                  }}</span>
                </p>
                <!-- Issue 265: as posted beside today's figures, by name. -->
                <div v-if="l.entry.differences?.length" class="overflow-x-auto">
                  <table
                    class="tbl tbl-cards-wide"
                    role="table"
                    data-test="dist-differences"
                  >
                    <caption class="text-left text-sm">
                      {{
                        t('dist.differs.title')
                      }}
                    </caption>
                    <thead role="rowgroup">
                      <tr role="row">
                        <th role="columnheader">
                          {{ t('dist.differs.who') }}
                        </th>
                        <th class="num" role="columnheader">
                          {{ t('dist.differs.was') }}
                        </th>
                        <th class="num" role="columnheader">
                          {{ t('dist.differs.now') }}
                        </th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      <tr
                        v-for="x in l.entry.differences"
                        :key="`${x.kind} ${x.name}`"
                        role="row"
                        data-test="dist-difference"
                      >
                        <th
                          scope="row"
                          role="rowheader"
                          class="
                            th-row
                            block
                            text-left
                            sm:table-cell
                            break-words
                          "
                        >
                          {{ x.name }}
                        </th>
                        <td
                          class="num"
                          role="cell"
                          :data-label="t('dist.differs.was')"
                        >
                          {{ money(x.was) }}
                        </td>
                        <td
                          class="num"
                          role="cell"
                          :data-label="t('dist.differs.now')"
                        >
                          {{ money(x.now) }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p
                  v-if="l.wayOut"
                  class="text-sm"
                  data-test="dist-entry-way-out"
                >
                  {{ l.wayOut }}
                </p>
              </component>
            </li>
          </ul>
          <!-- Issue 265: the accountant's own entry isn't known as the
               year's distribution until the owner names it, so "not
               drafted yet" could mislead. -->
          <DistributionEntryNamed
            :page="page"
            :owner="owner"
            :notice="namedNotice"
            @saved="onNamed"
          />
        </Card>

        <!-- Issue 265 step 5: what the split waits for, where the owner
             answers it; then what they have said. -->
        <Alert
          v-if="splitNotice && !(splitDone && d)"
          id="dist-split-notice"
          tone="ok"
          tabindex="-1"
          data-test="dist-split-notice"
          >{{ splitNotice }}</Alert
        >
        <SplitQuestions
          v-if="page.questions"
          :key="page.fiscalYear"
          :questions="page.questions"
          :answers="page.answers"
          :fiscal-year="page.fiscalYear"
          :currency="currency"
          :owner="owner"
          @saved="onSplit"
        />
        <SplitAnswers
          :key="`answers-${page.fiscalYear}`"
          :answers="page.answers"
          :interest="page.interest"
          :fiscal-year="page.fiscalYear"
          :currency="currency"
          :owner="owner"
          :closed="closedWords(page.entries, page.fiscalYear, t)"
          @saved="onSplit"
        />

        <!-- A refusal takes the figures' place (Product/UX S4-5). -->
        <Notice
          v-if="refusal && !page.questions"
          level="note"
          data-test="dist-refusal"
        >
          <span :lang="refusal.en ? 'en' : undefined">{{ refusal.text }}</span>
          <template
            v-if="owner && page.refusal?.code === 'DISTRIBUTION_NO_CHARTER'"
          >
            {{ ' ' }}
            <RouterLink
              class="link"
              :to="{ path: '/settings', query: { focus: 'coop-charter' } }"
              data-test="dist-charter-link"
              >{{ t('dist.refusal.charterLink') }}</RouterLink
            >
          </template>
        </Notice>

        <template v-if="d">
          <!-- task g113 (d113 FU 7): the figures below aren't the posted
             entry once the books moved; the owner's way out. -->
          <Notice v-if="postedMoved" level="note" data-test="dist-posted-moved"
            >{{ t('dist.postedMovedNote', { entry: postedMoved.name })
            }}<template v-if="owner && !oldSplit"
              >{{ ' ' }}{{ t('dist.postedMovedAsk') }}</template
            ></Notice
          >
          <section class="space-y-1" data-test="dist-split">
            <p class="text-figure font-semibold tnum" data-test="dist-heading">
              {{
                t('dist.heading', {
                  year: page.fiscalYear,
                  amount: money(d.incomeAfterTax),
                })
              }}
            </p>
            <p class="tnum">{{ splitWords }}</p>
            <!-- Issue 265: each side before tax; one can be below zero. -->
            <p
              v-if="d.basis.beforeTax"
              class="text-sm text-text-muted"
              data-test="dist-basis"
            >
              {{
                t('dist.basis', {
                  members: money(d.basis.beforeTax.members),
                  others: money(d.basis.beforeTax.others),
                  fund: money(d.basis.beforeTax.fund),
                  tax: money(d.basis.incomeTax),
                  shared: money(d.basis.sharedCosts),
                })
              }}
            </p>
            <p
              v-for="f in fallbacks('split')"
              :key="f.code"
              class="text-sm"
              data-test="dist-fallback"
              :data-code="f.code"
            >
              {{ fbWords(f) }}
            </p>
            <ul
              v-if="outsideAgreement.length"
              class="list-disc space-y-1 pl-5 text-sm"
              data-test="dist-outside-agreement"
            >
              <li v-for="n in outsideAgreement" :key="n.party">{{ n.text }}</li>
            </ul>
            <!-- Issue 265: whose income the other members' use shares out. -->
            <div
              v-if="notInUse.length"
              class="space-y-1 text-sm"
              data-test="dist-not-in-use"
            >
              <p>{{ t('dist.notInUse') }}</p>
              <ul class="list-disc space-y-1 pl-5">
                <li v-for="n in notInUse" :key="n.party">{{ n.text }}</li>
              </ul>
            </div>
            <!-- Issue 265: the invoice or the register may be what is wrong. -->
            <div
              v-if="notCounted.length"
              class="space-y-1 text-sm"
              data-test="dist-not-counted"
            >
              <ul class="list-disc space-y-1 pl-5">
                <li v-for="n in notCounted" :key="n.party">{{ n.text }}</li>
              </ul>
              <p v-if="owner" data-test="dist-not-counted-fix">
                {{ t('dist.notCounted.fix') }}
                <RouterLink class="link" to="/members">{{
                  t('dist.notCounted.link')
                }}</RouterLink>
              </p>
            </div>
          </section>

          <!-- The funds: a table from 640 px, labelled cards below (Q5).
               Task ga8 (G3, issue 169): one table with the shared classes
               (tbl-cards-wide: the same 640 px), as wide as its columns. -->
          <section class="space-y-2" data-test="dist-funds">
            <h2 class="font-semibold">{{ t('dist.funds') }}</h2>
            <div class="overflow-x-auto" data-test="dist-funds-box">
              <table
                class="tbl tbl-cards-wide"
                role="table"
                data-test="dist-funds-table"
              >
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">{{ t('dist.col.fund') }}</th>
                    <th v-if="fundIncome" class="num" role="columnheader">
                      {{ t('dist.col.ownIncome') }}
                    </th>
                    <th class="num" role="columnheader">
                      {{ t('dist.col.fromMembers') }}
                    </th>
                    <th class="num" role="columnheader">
                      {{ t('dist.col.fromOthers') }}
                    </th>
                    <th class="num" role="columnheader">
                      {{ t('dist.col.amount') }}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="f in d.funds"
                    :key="f.name"
                    role="row"
                    data-test="dist-fund"
                  >
                    <!-- Task ga8 (verifier v1 S4): each row's name is its row
                         header again, so a figure is read with its fund or
                         member; a block in the cards below 640 px. -->
                    <th
                      scope="row"
                      role="rowheader"
                      class="th-row block text-left sm:table-cell break-words"
                    >
                      <span class="font-medium sm:font-normal">{{
                        f.name
                      }}</span
                      >{{ ' '
                      }}<Badge v-if="f.indivisible" variant="info">{{
                        t('dist.indivisible')
                      }}</Badge>
                    </th>
                    <td
                      v-if="fundIncome"
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.ownIncome')"
                    >
                      {{ money(f.ownIncome) }}
                    </td>
                    <td
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.fromMembers')"
                    >
                      {{ money(f.fromMembers) }}
                    </td>
                    <td
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.fromOthers')"
                    >
                      {{ money(f.fromOthers) }}
                    </td>
                    <td
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.amount')"
                    >
                      {{ money(f.amount) }}
                    </td>
                  </tr>
                </tbody>
                <tfoot role="rowgroup">
                  <tr role="row" class="font-medium">
                    <th
                      scope="row"
                      role="rowheader"
                      class="th-row block text-left sm:table-cell"
                    >
                      {{ t('dist.fundsTotal') }}
                    </th>
                    <td
                      v-if="fundIncome"
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.ownIncome')"
                    >
                      {{ money(fundIncome) }}
                    </td>
                    <td
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.fromMembers')"
                    >
                      {{ money(fundsSum.fromMembers) }}
                    </td>
                    <td
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.fromOthers')"
                    >
                      {{ money(fundsSum.fromOthers) }}
                    </td>
                    <td
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.amount')"
                      data-test="dist-funds-total"
                    >
                      {{ money(fundsSum.amount) }}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <!-- What's left after the funds, and how it goes. -->
          <section class="space-y-1 text-sm" data-test="dist-left">
            <p class="tnum">
              {{
                t('dist.leftMembers', {
                  total: money(d.fromMembers),
                  funds: money(fundsSum.fromMembers),
                  left: money(d.fromMembersLeft),
                })
              }}
              <template v-if="has('NO_USE')">{{
                fbWords({ code: 'NO_USE' })
              }}</template>
              <template v-else-if="has('NO_CAPITAL')">{{
                fbWords({ code: 'NO_CAPITAL' })
              }}</template>
              <template v-else>{{
                t('dist.membersSplit', {
                  useShare: pct(d.useShare),
                  capShare: pct(10000 - d.useShare),
                  byUse: money(d.fromMembersByUse),
                  byCapital: money(d.fromMembersByCapital),
                })
              }}</template>
            </p>
            <p class="tnum">
              {{
                t('dist.leftOthers', {
                  total: money(d.fromOthers),
                  funds: money(fundsSum.fromOthers),
                  left: money(d.fromOthersLeft),
                })
              }}
              <template v-if="fallbacks('others').length">{{
                fbWords(fallbacks('others')[0])
              }}</template>
              <template v-else>{{
                t(
                  d.externalBasis === 'use'
                    ? 'dist.othersByUse'
                    : 'dist.othersByCapital'
                )
              }}</template>
            </p>
          </section>

          <!-- Each member's share, with its basis under it (Product/UX Q3). -->
          <section class="space-y-2" data-test="dist-members">
            <h2 class="font-semibold">{{ t('dist.members') }}</h2>
            <div v-if="findable" class="space-y-1 max-w-sm">
              <Label for="dist-members-filter">{{
                t('coop.members.filter')
              }}</Label>
              <Input
                id="dist-members-filter"
                v-model="filterText"
                type="search"
                autocomplete="off"
                data-test="dist-members-filter"
              />
            </div>
            <p
              v-if="findable && !filtered.length"
              role="status"
              data-test="dist-members-no-match"
            >
              {{ t('coop.members.noMatch', { text: filterText.trim() }) }}
            </p>
            <!-- Task ga8 (G3, issue 169): one table with the shared classes;
                 below 640 px its rows are labelled cards (Product/UX S4-3). -->
            <div class="overflow-x-auto" data-test="dist-members-box">
              <table
                id="dist-members-table"
                class="tbl tbl-cards-wide"
                role="table"
                data-test="dist-members-table"
              >
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">{{ t('dist.col.member') }}</th>
                    <th v-if="byUse" class="num" role="columnheader">
                      {{ t('dist.col.byUse') }}
                    </th>
                    <th class="num" role="columnheader">
                      {{ t('dist.col.byCapital') }}
                    </th>
                    <th class="num" role="columnheader">
                      {{ t('dist.col.total') }}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="m in shown"
                    :key="m.party"
                    role="row"
                    class="align-top"
                    data-test="dist-member"
                    :data-party="m.party"
                  >
                    <th
                      scope="row"
                      role="rowheader"
                      class="th-row block text-left sm:table-cell font-normal"
                    >
                      <span class="break-words font-medium sm:font-normal">{{
                        m.party
                      }}</span>
                      <span class="block text-xs text-text-muted">{{
                        kindName(m.memberKind)
                      }}</span>
                    </th>
                    <td
                      v-if="byUse"
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.byUse')"
                    >
                      {{ money(m.byUse) }}
                      <span
                        class="block text-xs text-text-muted whitespace-normal"
                        >{{ useBasis(m) }}</span
                      >
                    </td>
                    <td
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.byCapital')"
                    >
                      {{ money(m.byCapital) }}
                      <span
                        class="block text-xs text-text-muted whitespace-normal"
                        >{{ capBasis(m) }}</span
                      >
                    </td>
                    <td
                      class="num font-medium"
                      role="cell"
                      :data-label="t('dist.col.total')"
                    >
                      {{ money(m.total) }}
                    </td>
                  </tr>
                </tbody>
                <tfoot v-if="membersAll" role="rowgroup">
                  <tr v-if="partial" role="row">
                    <th
                      scope="row"
                      role="rowheader"
                      class="th-row block text-left sm:table-cell"
                    >
                      {{ t('dist.rowsTotal') }}
                    </th>
                    <td
                      v-if="byUse"
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.byUse')"
                    >
                      {{ money(shownSum.byUse) }}
                    </td>
                    <td
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.byCapital')"
                    >
                      {{ money(shownSum.byCapital) }}
                    </td>
                    <td
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.total')"
                      data-test="dist-rows-total"
                    >
                      {{ money(shownSum.total) }}
                    </td>
                  </tr>
                  <tr role="row" class="font-medium align-top">
                    <th
                      scope="row"
                      role="rowheader"
                      class="th-row block text-left sm:table-cell"
                    >
                      {{ t('dist.allMembers') }}
                    </th>
                    <td
                      v-if="byUse"
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.byUse')"
                    >
                      {{ money(membersAll.byUse) }}
                    </td>
                    <td
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.byCapital')"
                    >
                      {{ money(membersAll.byCapital) }}
                    </td>
                    <td
                      class="num"
                      role="cell"
                      :data-label="t('dist.col.total')"
                      data-test="dist-members-total"
                    >
                      {{ money(membersAll.total) }}
                    </td>
                  </tr>
                  <tr role="row">
                    <td
                      :colspan="byUse ? 4 : 3"
                      class="text-right text-xs text-text-muted"
                      role="cell"
                      data-test="dist-by-capital-parts"
                    >
                      {{
                        t('dist.byCapitalParts', {
                          members: money(d.fromMembersByCapital),
                          others: money(d.fromOthersByCapital),
                        })
                      }}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <!-- Product/UX d113-2 S3-5: a toggle that stays, so focus stays on
               it (as the Members page's change list). -->
            <button
              v-if="!filterText.trim() && filtered.length > DIST_MEMBERS_SHOWN"
              type="button"
              class="link text-sm"
              aria-controls="dist-members-table"
              :aria-expanded="allMembers"
              data-test="dist-members-all"
              @click="allMembers = !allMembers"
            >
              {{
                allMembers
                  ? t('dist.showFirst', { count: num(DIST_MEMBERS_SHOWN) })
                  : t('dist.showAll', { count: num(d.members.length) })
              }}
            </button>
            <p class="text-sm text-text-muted">{{ t('dist.capitalDays') }}</p>
            <p
              v-for="f in fallbacks('members').filter(
                (x) => x.code === 'UNNAMED_CAPITAL'
              )"
              :key="f.code"
              class="text-sm"
              data-test="dist-fallback"
              :data-code="f.code"
            >
              {{ fbWords(f) }}
            </p>
          </section>

          <p class="font-medium tnum" data-test="dist-footer">
            {{
              t('dist.footer', {
                funds: money(fundsSum.amount),
                members: money(membersAll?.total ?? '0'),
                total: money(d.incomeAfterTax),
              })
            }}
          </p>
        </template>
      </div>
    </StateBlock>
  </main>
</template>
