<script setup lang="ts">
/**
 * issue 111 (task vn11; Product/UX vn11 ask 1): Reports → Foreign
 * contractors, for a Vietnamese company: the foreign suppliers it withholds tax
 * for, the terms their tax is worked out from, what isn't decided yet and
 * who last changed them, from `GET /api/view/foreign-contractors`. The
 * owner changes them here (FctTermsForm); a named approver reads the page;
 * a viewer reads the contractors and their terms only.
 *
 * - Under 640 px each contractor is a card, its lines inside it, above
 *   Change (S4-3); wider, they're a full-width line under its row.
 * - Other suppliers: the likeliest first, ten and "Show all" (S3-4), each
 *   saying why it's listed (S4-1).
 * - issue 382: whether the contract prices goods and services separately:
 *   what the owner said, or that their bills have imported goods and nobody
 *   has. The owner answers in place (FctGoodsQuestion).
 * - From the VAT return or the contractor tax return
 *   (`?party=&from=vat-return|contractor-return&period=`): the owner
 *   gets the form open on the first undecided term, whoever that page
 *   named (S3-2); others, focus on the name. The way back is in the header
 *   and in the saved line (S3-1); the party leaves the address after Save.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import {
  contractorsRefusalKey,
  knownAs,
  NO_TERMS,
  OTHERS_SHOWN,
  percentWords,
  rateWords,
  returnBack,
  SECURITIES_LINE,
  type FctContractor,
  type FctNow,
  type FctOther,
  type ForeignContractors,
  saysVatCut,
} from '../lib/fctTerms';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import FctGoodsQuestion from '../components/FctGoodsQuestion.vue';
import FctTermsForm from '../components/FctTermsForm.vue';
import WholeText from '../components/WholeText.vue';

const route = useRoute();
const router = useRouter();

type Answer = { r: ForeignContractors } | { refused: string };
const view = useLoad<Answer>(async () => {
  try {
    const out = await api.view<{ foreignContractors: ForeignContractors }>(
      token(),
      'foreign-contractors'
    );
    return { r: out.foreignContractors };
  } catch (err) {
    const refused = contractorsRefusalKey(err);
    if (refused) return { refused };
    throw err;
  }
});
const r = computed(() =>
  view.data.value && 'r' in view.data.value ? view.data.value.r : null
);
const refused = computed(() =>
  view.data.value && 'refused' in view.data.value
    ? view.data.value.refused
    : null
);
const block = computed(() =>
  reportState({ data: view.data.value, error: view.error.value })
);
const owner = computed(() => isOwnerSignIn());

const toReturn = computed(() => returnBack(route.query));
const back = computed(() =>
  toReturn.value
    ? { to: toReturn.value.to, label: t(toReturn.value.label) }
    : reportsBack()
);

/* ---- words ---- */
const vatWords = (c: FctContractor) =>
  c.terms.vatGroup
    ? rateWords('vat', c.terms.vatGroup, c.vatPercent, session.lang, t)
    : '';
const citWords = (c: FctContractor) =>
  c.terms.citLine
    ? rateWords('cit', c.terms.citLine, c.citPercent, session.lang, t)
    : '';
const priceWords = (c: FctContractor) =>
  c.terms.priceIncludesTax === null
    ? ''
    : c.terms.priceIncludesTax
    ? t('fctTerms.price.includes')
    : c.terms.borneTaxAccount
    ? t('fctTerms.price.excludesOn', { account: c.terms.borneTaxAccount })
    : t('fctTerms.price.excludes');
/** Only the account to bear the tax is missing: the returns are complete. */
const onlyAccount = (c: FctContractor) =>
  c.notDecided.length === 1 && c.notDecided[0] === 'borneTaxAccount';
const undecidedNote = (c: FctContractor) =>
  !c.notDecided.length
    ? ''
    : onlyAccount(c)
    ? t('fctTerms.note.account')
    : t('fctTerms.note.undecided');
/** Reinsurance is declared on another form; not decided, it's still counted. */
const kindNote = (c: FctContractor) =>
  c.terms.citLine !== SECURITIES_LINE ||
  c.terms.securitiesKind === 'securitiesTransfer'
    ? ''
    : c.terms.securitiesKind
    ? t('fctTerms.note.reinsurance')
    : t('fctTerms.note.kind');
const kindWarns = (c: FctContractor) => !c.terms.securitiesKind;
/** issue 382: the answer, or that one is needed. */
const goodsNote = (c: FctContractor) => {
  const g = c.goods;
  if (!g) return '';
  const said =
    g.apart === true
      ? t('fctGoods.note.yes')
      : g.apart === false
      ? t('fctGoods.note.no')
      : g.unanswered
      ? t('fctGoods.note.ask')
      : '';
  return [said, g.bills ? tn('fctGoods.note.bills', g.bills) : '']
    .filter(Boolean)
    .join(' ');
};
const goodsWarns = (c: FctContractor) => !!c.goods?.unanswered;
const noted = (c: FctContractor) =>
  !!(undecidedNote(c) || kindNote(c) || goodsNote(c) || changedWords(c));
function changedWords(c: FctContractor) {
  const l = c.lastChange;
  if (!l) return '';
  const p = {
    date: day(l.on),
    who: l.by ?? '',
    why: l.reason ?? '',
  };
  const key = l.byOwner ? 'fctTerms.changed' : 'fctTerms.changedByAgent';
  return t(l.reason ? `${key}Why` : key, p);
}
const reasons = (o: FctOther) => [
  ...(o.withheld ? [t('fctTerms.why.withheld')] : []),
  ...(o.onVatReturn ? [t('fctTerms.why.onVatReturn')] : []),
  ...(o.currency && o.currency !== 'VND' && o.returnMonths.length
    ? [t('fctTerms.why.currency', { currency: o.currency })]
    : []),
];
const notVndBooks = computed(
  () => !!r.value && r.value.booksCurrency !== 'VND'
);

/* ---- other suppliers: ten, then all ---- */
const showAll = ref(false);
const others = computed(() => r.value?.others ?? []);
const othersShown = computed(() =>
  showAll.value ? others.value : others.value.slice(0, OTHERS_SHOWN)
);
async function showAllOthers() {
  const next = others.value[OTHERS_SHOWN]?.party ?? '';
  showAll.value = true;
  await focus(partId('name', next));
}

/* ---- the owner's form: one open at a time ---- */
const P = 'ctax';
const open = ref<string | null>(null);
const openNow = ref<FctNow>({ party: '', terms: NO_TERMS, returnMonths: [] });
const toUndecided = ref(false);
let opener = '';
const notice = ref('');
/** Saved, but the page couldn't be read again: what shows is from before. */
const outOfDate = ref(false);

const partId = (kind: string, party: string) =>
  `${P}-${kind}-${encodeURIComponent(party).replace(/%/g, '_')}`;
const known = (party: string): FctNow =>
  r.value
    ? knownAs(r.value, party)
    : { party, terms: NO_TERMS, returnMonths: [] };

function start(kind: 'row' | 'mark' | 'other', party: string, linked = false) {
  notice.value = '';
  openNow.value = known(party);
  toUndecided.value = linked;
  opener = kind === 'other' ? `${P}-other` : partId(kind, party);
  open.value = kind === 'other' ? 'other' : `${kind}:${party}`;
}
const isOpen = (kind: string, party: string) =>
  open.value === `${kind}:${party}`;

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
/** A form closed: the address no longer asks for one. */
async function forgetParty() {
  if (route.query.party === undefined) return;
  const { party: _party, ...query } = route.query;
  await router.replace({ query });
}
async function cancel() {
  open.value = null;
  await forgetParty();
  await focus(opener);
}
async function saved(out: {
  party: string;
  changed: boolean;
  marked: boolean;
  actionId: string | null;
}) {
  open.value = null;
  notice.value = !out.changed
    ? t('fctTerms.saved.nothing')
    : t(out.marked ? 'fctTerms.saved.marked' : 'fctTerms.saved.unmarked', {
        party: out.party,
        id: out.actionId ?? '',
      });
  await forgetParty();
  if (out.changed) await readAgain();
  await focus(`${P}-notice`);
}
/* ---- issue 382: goods and services priced separately ---- */
const goodsOpener = (party: string) => partId('goods', party);
function startGoods(party: string) {
  notice.value = '';
  opener = goodsOpener(party);
  open.value = `goods:${party}`;
}
async function goodsSaved(out: {
  party: string;
  changed: boolean;
  actionId: string | null;
}) {
  open.value = null;
  notice.value = out.changed
    ? t('fctGoods.saved', { party: out.party, id: out.actionId ?? '' })
    : t('fctTerms.saved.nothing');
  if (out.changed) await readAgain();
  await focus(`${P}-notice`);
}
/** Closed; some answers can be saved already, so the page is read again. */
async function goodsCancelled(saved: boolean) {
  open.value = null;
  if (saved) await readAgain();
  await focus(opener);
}
async function readAgain() {
  await view.load({ keep: true });
  outOfDate.value = !!view.error.value;
}
async function tryAgain() {
  await readAgain();
  await focus(
    outOfDate.value
      ? `${P}-again`
      : notice.value
      ? `${P}-notice`
      : `${P}-marked-title`
  );
}

/** A return's link: the form for the owner, the name for others. */
async function openLinked() {
  const party =
    typeof route.query.party === 'string' ? route.query.party.trim() : '';
  if (!party || !r.value) return;
  const marked = r.value.contractors.some((c) => c.party === party);
  const at = others.value.findIndex((o) => o.party === party);
  if (at >= OTHERS_SHOWN) showAll.value = true;
  if (owner.value)
    start(marked ? 'row' : at >= 0 ? 'mark' : 'other', party, true);
  else if (marked || at >= 0) await focus(partId('name', party));
}
/** The first read, and Try again after it failed: then the linked form. */
async function read() {
  await view.load();
  await openLinked();
}
onMounted(read);
watch(
  () => route.query.party,
  (party) => {
    if (party && !view.loading.value) void openLinked();
  }
);
const columns = computed(() => (owner.value ? 6 : 5));
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="contractor-tax">
    <PageHeader
      :title="t('fctTerms.title')"
      :intro="t('fctTerms.intro')"
      :back="back"
    />
    <Notice level="attention" data-test="ctax-preview">{{
      t('fctTerms.preview')
    }}</Notice>

    <StateBlock
      :state="block"
      :rows="5"
      :error="errorWords(view.error.value)"
      :retry-focus="route.query.party ? 'none' : 'block'"
      @retry="read"
    >
      <Notice v-if="refused" level="note" data-test="ctax-refused">{{
        t(refused)
      }}</Notice>

      <div v-if="r" class="space-y-6">
        <Alert
          v-if="notice"
          :id="`${P}-notice`"
          tone="ok"
          tabindex="-1"
          data-test="ctax-notice"
        >
          {{ notice }}
          <RouterLink
            v-if="toReturn"
            :to="toReturn.to"
            class="link"
            data-test="ctax-notice-back"
            >{{ t(toReturn.back) }}</RouterLink
          >
        </Alert>
        <Notice v-if="outOfDate" level="attention" data-test="ctax-stale">
          <p>{{ t('fctTerms.stale') }}</p>
          <template #action>
            <Button
              :id="`${P}-again`"
              variant="outline"
              size="sm"
              :loading="view.loading.value"
              data-test="ctax-again"
              @click="tryAgain"
              >{{ t('app.retry') }}</Button
            >
          </template>
        </Notice>
        <Notice v-if="notVndBooks" level="note" data-test="ctax-books">{{
          t('fctTerms.notVndBooks', { currency: r.booksCurrency })
        }}</Notice>
        <!-- The lead, 2026-12-16: open question H-111-10. -->
        <p v-else class="text-sm text-text-muted" data-test="ctax-rate">
          {{ t('fctTerms.rateUsed') }}
        </p>
        <!-- The lead, 2026-12-16: open question H-111-11, for 2026 only. -->
        <p
          v-if="saysVatCut(today())"
          class="text-sm text-text-muted"
          data-test="ctax-vat-cut"
        >
          {{ t('fctTerms.vatCut') }}
        </p>

        <section
          class="space-y-2"
          :aria-labelledby="`${P}-marked-title`"
          data-test="ctax-marked"
        >
          <h2
            :id="`${P}-marked-title`"
            tabindex="-1"
            class="text-lg font-semibold"
          >
            {{ t('fctTerms.marked') }}
          </h2>
          <p
            v-if="!r.contractors.length"
            class="text-sm text-text-muted"
            data-test="ctax-none"
          >
            {{ t('fctTerms.none') }}
          </p>
          <table
            v-else
            class="ctax-table tbl tbl-cards-wide"
            data-test="ctax-table"
          >
            <thead>
              <tr>
                <th scope="col">{{ t('fctTerms.col.party') }}</th>
                <th scope="col">{{ t('fctTerms.col.vat') }}</th>
                <th scope="col">{{ t('fctTerms.col.cit') }}</th>
                <th scope="col">{{ t('fctTerms.col.price') }}</th>
                <th scope="col" class="text-right">
                  {{ t('fctTerms.col.relief') }}
                </th>
                <th v-if="owner" scope="col">
                  <span class="sr-only">{{ t('fctTerms.col.actions') }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <template v-for="c in r.contractors" :key="c.party">
                <tr
                  :class="{
                    'ctax-noted': noted(c),
                  }"
                  :data-test="`ctax-row-${c.party}`"
                >
                  <td class="font-medium">
                    <span
                      :id="partId('name', c.party)"
                      tabindex="-1"
                      class="wrap-anywhere"
                      ><WholeText :text="c.party"
                    /></span>
                  </td>
                  <td
                    v-for="[key, words] in ([
                      ['vat', vatWords(c)],
                      ['cit', citWords(c)],
                      ['price', priceWords(c)],
                    ] as const)"
                    :key="key"
                    :data-label="t(`fctTerms.col.${key}`)"
                    :data-test="`ctax-${key}-${c.party}`"
                  >
                    <template v-if="words">{{ words }}</template>
                    <span v-else class="font-medium text-status-warn-fg">{{
                      t('fctTerms.f.undecided')
                    }}</span>
                  </td>
                  <td
                    class="text-right tnum"
                    :data-label="t('fctTerms.col.relief')"
                  >
                    {{
                      percentWords(c.terms.treatyCitReliefPercent, session.lang)
                    }}
                  </td>
                  <td
                    v-if="owner || noted(c)"
                    :class="{ 'ctax-card-only': !owner }"
                  >
                    <!-- On a card, the contractor's lines are in it, above
                         Change (S4-3); wider, the row below has them. -->
                    <div class="ctax-card-only space-y-1 pb-2 text-sm">
                      <p v-if="undecidedNote(c)" class="text-status-warn-fg">
                        {{ undecidedNote(c) }}
                      </p>
                      <p
                        v-if="kindNote(c)"
                        :class="
                          kindWarns(c)
                            ? 'text-status-warn-fg'
                            : 'text-text-muted'
                        "
                      >
                        {{ kindNote(c) }}
                      </p>
                      <p
                        v-if="goodsNote(c)"
                        :class="
                          goodsWarns(c)
                            ? 'text-status-warn-fg'
                            : 'text-text-muted'
                        "
                      >
                        {{ goodsNote(c) }}
                      </p>
                      <p v-if="changedWords(c)" class="text-text-muted">
                        <WholeText :text="changedWords(c)" />
                      </p>
                    </div>
                    <Button
                      v-if="owner"
                      :id="partId('row', c.party)"
                      variant="outline"
                      size="sm"
                      :aria-label="t('fctTerms.changeFor', { party: c.party })"
                      :disabled="!!open"
                      :data-test="`ctax-change-${c.party}`"
                      @click="start('row', c.party)"
                      >{{ t('fctTerms.change') }}</Button
                    >
                    <Button
                      v-if="owner && c.goods"
                      :id="partId('goods', c.party)"
                      variant="outline"
                      size="sm"
                      class="mt-2"
                      :aria-label="
                        t(
                          goodsWarns(c)
                            ? 'fctGoods.answerFor'
                            : 'fctGoods.openFor',
                          { party: c.party }
                        )
                      "
                      :disabled="!!open"
                      :data-test="`ctax-goods-${c.party}`"
                      @click="startGoods(c.party)"
                      >{{
                        t(goodsWarns(c) ? 'fctGoods.answer' : 'fctGoods.open')
                      }}</Button
                    >
                  </td>
                </tr>
                <tr
                  v-if="noted(c)"
                  class="ctax-notes"
                  :data-test="`ctax-notes-${c.party}`"
                >
                  <td :colspan="columns" class="space-y-1 text-sm">
                    <p v-if="undecidedNote(c)" class="text-status-warn-fg">
                      {{ undecidedNote(c) }}
                    </p>
                    <p
                      v-if="kindNote(c)"
                      :class="
                        kindWarns(c) ? 'text-status-warn-fg' : 'text-text-muted'
                      "
                    >
                      {{ kindNote(c) }}
                    </p>
                    <p
                      v-if="goodsNote(c)"
                      :class="
                        goodsWarns(c)
                          ? 'text-status-warn-fg'
                          : 'text-text-muted'
                      "
                      :data-test="`ctax-goods-note-${c.party}`"
                    >
                      {{ goodsNote(c) }}
                    </p>
                    <p v-if="changedWords(c)" class="text-text-muted">
                      <WholeText :text="changedWords(c)" />
                    </p>
                  </td>
                </tr>
                <tr v-if="isOpen('goods', c.party)">
                  <td :colspan="columns">
                    <FctGoodsQuestion
                      :contractor="c"
                      :id-base="`${P}-form`"
                      @saved="goodsSaved"
                      @cancel="goodsCancelled"
                    />
                  </td>
                </tr>
                <tr v-if="isOpen('row', c.party)">
                  <td :colspan="columns">
                    <FctTermsForm
                      :now="openNow"
                      :id-base="`${P}-form`"
                      :vat-rates="r.vatRates"
                      :cit-rates="r.citRates"
                      :accounts="r.borneTaxAccounts"
                      :known="known"
                      :to-undecided="toUndecided"
                      @saved="saved"
                      @cancel="cancel"
                    />
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </section>

        <section
          v-if="others.length"
          class="space-y-2"
          :aria-labelledby="`${P}-others-title`"
          data-test="ctax-others"
        >
          <h2 :id="`${P}-others-title`" class="text-lg font-semibold">
            {{ t('fctTerms.others') }}
          </h2>
          <p class="text-sm text-text-muted">{{ t('fctTerms.othersHelp') }}</p>
          <ul class="space-y-2">
            <li
              v-for="o in othersShown"
              :key="o.party"
              :data-test="`ctax-other-${o.party}`"
            >
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span
                  :id="partId('name', o.party)"
                  tabindex="-1"
                  class="wrap-anywhere w-full min-w-0 sm:w-auto"
                  ><WholeText :text="o.party"
                /></span>
                <Badge
                  v-for="why in reasons(o)"
                  :key="why"
                  variant="outline"
                  size="compact"
                  >{{ why }}</Badge
                >
                <Button
                  v-if="owner"
                  :id="partId('mark', o.party)"
                  variant="outline"
                  size="sm"
                  :aria-label="t('fctTerms.markFor', { party: o.party })"
                  :disabled="!!open"
                  :data-test="`ctax-mark-${o.party}`"
                  @click="start('mark', o.party)"
                  >{{ t('fctTerms.mark') }}</Button
                >
              </div>
              <div v-if="isOpen('mark', o.party)" class="mt-2">
                <FctTermsForm
                  :now="openNow"
                  :id-base="`${P}-form`"
                  :vat-rates="r.vatRates"
                  :cit-rates="r.citRates"
                  :accounts="r.borneTaxAccounts"
                  :known="known"
                  :to-undecided="toUndecided"
                  @saved="saved"
                  @cancel="cancel"
                />
              </div>
            </li>
          </ul>
          <Button
            v-if="others.length > othersShown.length"
            variant="outline"
            size="sm"
            data-test="ctax-others-all"
            @click="showAllOthers"
            >{{
              t('fctTerms.showAll', { count: String(others.length) })
            }}</Button
          >
        </section>

        <template v-if="owner">
          <Button
            v-if="open !== 'other'"
            :id="`${P}-other`"
            variant="outline"
            size="sm"
            class="w-full sm:w-auto"
            :disabled="!!open"
            data-test="ctax-mark-other"
            @click="start('other', '')"
            >{{ t('fctTerms.markOther') }}</Button
          >
          <FctTermsForm
            v-else
            typed
            :now="openNow"
            :id-base="`${P}-form`"
            :vat-rates="r.vatRates"
            :cit-rates="r.citRates"
            :accounts="r.borneTaxAccounts"
            :known="known"
            :names="others.map((o) => o.party)"
            :to-undecided="toUndecided"
            @saved="saved"
            @cancel="cancel"
          />
        </template>
        <p v-else class="text-sm" data-test="ctax-owner-only">
          {{ t('fctTerms.ownerOnly') }}
        </p>
      </div>
    </StateBlock>
  </main>
</template>

<style>
/* A contractor's lines: inside its card under 640 px, a full-width line
   under its row above that (S4-3). */
.ctax-table .ctax-card-only {
  display: none;
}
.ctax-table .ctax-noted td {
  border-bottom-width: 0;
}
@media (max-width: 639px) {
  .ctax-table .ctax-card-only {
    display: block;
  }
  .ctax-table .ctax-notes {
    display: none;
  }
}
</style>
