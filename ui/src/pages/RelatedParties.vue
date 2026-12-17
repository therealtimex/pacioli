<script setup lang="ts">
/**
 * issue 111 (task vn11; Product/UX vn11 ask 2): Reports → Related parties,
 * for a Vietnamese company that files a CIT return: the customers,
 * suppliers and others related to it (Decree 255/2026 Art. 5(2)), from
 * `GET /api/view/related-parties`. The owner marks one, changes it or
 * removes the mark (RelatedPartyForm); a named approver reads the page; a
 * viewer doesn't get it. A relationship that ended is listed last (S4-3).
 *
 * From the CIT return (`?mark=1&from=cit-return&year=`): the owner gets the
 * form open on the party's name; the way back is in the header and in the
 * saved line, and `mark` leaves the address after Save.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t } from '../lib/session';
import { day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import {
  citReturnBack,
  ended,
  lettersOf,
  listed,
  NOT_RELATED,
  relatedRefusalKey,
  type RelatedParties,
  type RelatedPartyRow,
  type RelatedTerms,
} from '../lib/relatedParties';
import {
  relatedDefaultYear,
  relatedYearBack,
  relatedYearLink,
  typeNotReadKey,
} from '../lib/relatedYear';
import { hiddenChartType } from '../lib/organizationType';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import RelatedPartyForm from '../components/RelatedPartyForm.vue';
import WholeText from '../components/WholeText.vue';

const route = useRoute();
const router = useRouter();

type Answer = { r: RelatedParties } | { refused: string };
const view = useLoad<Answer>(async () => {
  try {
    const out = await api.view<{ relatedParties: RelatedParties }>(
      token(),
      'related-parties'
    );
    return { r: out.relatedParties };
  } catch (err) {
    const refused = relatedRefusalKey(err);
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
const rows = computed(() => listed(r.value?.parties ?? [], today()));
const isEnded = (p: RelatedPartyRow) => ended(p, today());

const citBack = computed(() => citReturnBack(route.query));
/** From the year's transactions, on its year (Product/UX, S4-1). */
/** A type whose year isn't read: said in its words, with no link. */
const notReadFor = computed(() => hiddenChartType(session.companyView));
const yearBack = computed(() => relatedYearBack(route.query));
const back = computed(() =>
  citBack.value
    ? { to: citBack.value, label: t('nav.citReturn') }
    : yearBack.value
    ? { to: yearBack.value, label: t('relYear.title') }
    : reportsBack()
);

function datesWords(p: RelatedPartyRow) {
  const v = { since: day(p.since), until: day(p.until) };
  if (p.since && p.until) return t('related.dates.both', v);
  if (p.since) return t('related.dates.since', v);
  if (p.until) return t('related.dates.until', v);
  return t('related.dates.none');
}
function changedWords(p: RelatedPartyRow) {
  const l = p.lastChange;
  if (!l) return '';
  return t(l.reason ? 'fctTerms.changedWhy' : 'fctTerms.changed', {
    date: day(l.on),
    who: l.by ?? '',
    why: l.reason ?? '',
  });
}

/* ---- the owner's form: one open at a time; '' marks a new one ---- */
const P = 'rel';
const open = ref<string | null>(null);
const openNow = ref<RelatedTerms>(NOT_RELATED);
let opener = '';
const notice = ref('');
/** Saved, but the page couldn't be read again: what shows is from before. */
const outOfDate = ref(false);
const asId = (party: string) => encodeURIComponent(party).replace(/%/g, '_');
const partId = (party: string) => `${P}-change-${asId(party)}`;
const nameId = (party: string) => `${P}-name-${asId(party)}`;
const thisYear = computed(() => relatedDefaultYear(today()));
const known = (party: string): RelatedTerms => {
  const p = r.value?.parties.find((x) => x.party === party);
  return p
    ? {
        relationship: p.relationship,
        also: p.also ?? [],
        since: p.since,
        until: p.until,
      }
    : NOT_RELATED;
};
function start(party: string) {
  notice.value = '';
  openNow.value = known(party);
  opener = party ? partId(party) : `${P}-mark`;
  open.value = party;
}
async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
async function forgetMark() {
  if (route.query.mark === undefined) return;
  const { mark: _mark, ...query } = route.query;
  await router.replace({ query });
}
async function cancel() {
  open.value = null;
  await forgetMark();
  await focus(opener);
}
async function saved(out: {
  party: string;
  changed: boolean;
  removed: boolean;
  added: boolean;
  actionId: string | null;
}) {
  open.value = null;
  notice.value = !out.changed
    ? t('fctTerms.saved.nothing')
    : t(
        out.removed
          ? 'related.saved.removed'
          : out.added
          ? 'related.saved.added'
          : 'related.saved.marked',
        { party: out.party, id: out.actionId ?? '' }
      );
  await forgetMark();
  if (out.changed) await readAgain();
  await focus(`${P}-notice`);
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
      : `${P}-list-title`
  );
}
/** The first read, and Try again after it failed: then the linked form. */
async function read() {
  await view.load();
  if (route.query.mark !== undefined && owner.value && r.value) start('');
  // From the year's transactions: the party whose name was pressed.
  else if (typeof route.query.party === 'string')
    await focus(nameId(route.query.party));
}
onMounted(read);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="related-parties">
    <PageHeader
      :title="t('related.title')"
      :intro="t('related.intro')"
      :back="back"
    />
    <Notice level="attention" data-test="related-preview">{{
      t('related.preview')
    }}</Notice>

    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(view.error.value)"
      :retry-focus="route.query.mark !== undefined ? 'none' : 'block'"
      @retry="read"
    >
      <Notice v-if="refused" level="note" data-test="related-refused">{{
        t(refused)
      }}</Notice>

      <div v-if="r" class="space-y-4">
        <Alert
          v-if="notice"
          :id="`${P}-notice`"
          tone="ok"
          tabindex="-1"
          data-test="related-notice"
        >
          <WholeText :text="notice" />{{ ' ' }}
          <RouterLink
            v-if="citBack"
            :to="citBack"
            class="link"
            data-test="related-notice-back"
            >{{ t('related.backToCit') }}</RouterLink
          >
        </Alert>
        <Notice v-if="outOfDate" level="attention" data-test="related-stale">
          <p>{{ t('related.stale') }}</p>
          <template #action>
            <Button
              :id="`${P}-again`"
              variant="outline"
              size="sm"
              :loading="view.loading.value"
              data-test="related-again"
              @click="tryAgain"
              >{{ t('app.retry') }}</Button
            >
          </template>
        </Notice>

        <p v-if="rows.length" class="text-sm">
          <span v-if="notReadFor" data-test="related-year-not-read">{{
            t(typeNotReadKey(notReadFor))
          }}</span>
          <RouterLink
            v-else
            :to="relatedYearLink(thisYear)"
            class="link"
            data-test="related-year-link"
            >{{ t('relYear.open', { year: thisYear }) }}</RouterLink
          >
        </p>

        <h2 :id="`${P}-list-title`" tabindex="-1" class="text-lg font-semibold">
          {{ t('related.list') }}
        </h2>
        <p
          v-if="!rows.length"
          class="text-sm text-text-muted"
          data-test="related-none"
        >
          {{ t('related.none') }}
        </p>
        <ul v-else class="space-y-3">
          <li
            v-for="p in rows"
            :key="p.party"
            class="space-y-2 border-b border-border-subtle pb-3"
            :data-test="`related-row-${p.party}`"
          >
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3
                :id="nameId(p.party)"
                tabindex="-1"
                class="wrap-anywhere min-w-0 font-medium"
              >
                <WholeText :text="p.party" />
              </h3>
              <Badge v-if="isEnded(p)" variant="outline" size="compact">{{
                t('related.ended', { until: day(p.until) })
              }}</Badge>
            </div>
            <p
              v-for="l in lettersOf(p)"
              :key="l"
              class="text-sm"
              :class="{ 'font-medium text-status-warn-fg': l === 'de' }"
              :data-test="`related-rel-of-${p.party}`"
            >
              {{ t(`related.rel.${l}`) }}
            </p>
            <p class="text-sm" :data-test="`related-dates-${p.party}`">
              <WholeText :text="datesWords(p)" />
            </p>
            <p
              v-if="changedWords(p)"
              class="text-sm text-text-muted"
              :data-test="`related-changed-${p.party}`"
            >
              <WholeText :text="changedWords(p)" />
            </p>
            <Button
              v-if="owner"
              :id="partId(p.party)"
              variant="outline"
              size="sm"
              :aria-label="t('fctTerms.changeFor', { party: p.party })"
              :disabled="open !== null"
              :data-test="`related-change-${p.party}`"
              @click="start(p.party)"
              >{{ t('fctTerms.change') }}</Button
            >
            <RelatedPartyForm
              v-if="open === p.party"
              :party="p.party"
              :now="openNow"
              :id-base="`${P}-form`"
              :relationships="r.relationships"
              :cit-years="r.citYears"
              :known="known"
              @saved="saved"
              @cancel="cancel"
            />
          </li>
        </ul>

        <template v-if="owner">
          <Button
            v-if="open !== ''"
            :id="`${P}-mark`"
            variant="outline"
            size="sm"
            class="w-full sm:w-auto"
            :disabled="open !== null"
            data-test="related-mark"
            @click="start('')"
            >{{ t('related.mark') }}</Button
          >
          <RelatedPartyForm
            v-else
            party=""
            :now="openNow"
            :id-base="`${P}-form`"
            :relationships="r.relationships"
            :cit-years="r.citYears"
            :known="known"
            @saved="saved"
            @cancel="cancel"
          />
        </template>
        <p v-else class="text-sm" data-test="related-owner-only">
          {{ t('related.ownerOnly') }}
        </p>
      </div>
    </StateBlock>
  </main>
</template>
