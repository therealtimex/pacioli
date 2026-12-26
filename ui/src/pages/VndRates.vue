<script setup lang="ts">
/**
 * issue 111 (task vn11; Product/UX 3 and 3b; LEAD-OK-rates): Reports → VND
 * rates, for a Vietnamese company keeping its books in another currency:
 * the documents of a period that need the đồng for one unit of their
 * currency, from `GET /api/view/vnd-rates`, and the rates recorded. The
 * owner types them; a named approver reads; a viewer doesn't get the page.
 *
 * - Which rate (one, or one for each direction) and its source are said
 *   once above the list; nothing is chosen for the owner.
 * - What is typed stays through a change of tab or period and a refused
 *   save; leaving the page with rates not saved asks first.
 * - From a return (`?for=vat-return&period=`): the documents it named, how
 *   many are left after a save, and the way back when none are.
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { RouteLocationRaw } from 'vue-router';
import { ownerAct } from '../lib/companies';
import { NO_REASON_GIVEN } from '../lib/fctTerms';
import { day, isIsoDate, num, today } from '../lib/format';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import {
  docKey,
  edited,
  fromReturn,
  meanwhileOf,
  newDraft,
  newEdit,
  periodDays,
  rateDays,
  ratesBody,
  ratesRefusalKey,
  readFields,
  recordedGroups,
  refusedRate,
  RETURNS,
  slotsOf,
} from '../lib/vndRates';
import type { VndRatesView } from '../lib/vndRates';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Dialog from '../components/ui/Dialog.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Tabs from '../components/ui/Tabs.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import VndRateDays from '../components/VndRateDays.vue';
import VndRateSetup from '../components/VndRateSetup.vue';
import VndRatesRecorded from '../components/VndRatesRecorded.vue';
import WholeText from '../components/WholeText.vue';

const route = useRoute();
const router = useRouter();
const owner = computed(() => isOwnerSignIn());

/* ---- the period: a return's, the address's, else last month ---- */
const asked = computed(() => fromReturn(route.query));
const period = computed(() => {
  if (asked.value) return { from: asked.value.from, to: asked.value.to };
  const from = String(route.query.from ?? '');
  const to = String(route.query.to ?? '');
  if (isIsoDate(from) && isIsoDate(to) && from <= to) return { from, to };
  const [y, m] = today().split('-').map(Number);
  const last =
    m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  return periodDays(last) as { from: string; to: string };
});

type Answer = { v: VndRatesView } | { refused: string };
const view = useLoad<Answer>(async () => {
  try {
    const out = await api.view<{ vndRates: VndRatesView }>(
      token(),
      'vnd-rates',
      period.value
    );
    return { v: out.vndRates };
  } catch (err) {
    const refused = ratesRefusalKey(err);
    if (refused) return { refused };
    throw err;
  }
});
const v = computed(() =>
  // Nobody signed in: no documents, whatever answer still arrives.
  session.token && view.data.value && 'v' in view.data.value
    ? view.data.value.v
    : null
);
const refused = computed(() =>
  view.data.value && 'refused' in view.data.value
    ? view.data.value.refused
    : null
);
const block = computed(() =>
  reportState({ data: view.data.value, error: view.error.value })
);

/* ---- what is typed: kept through tabs and periods ---- */
const draft = reactive(newDraft());
const setupOpen = ref(true);
let started = false;
function start() {
  if (started || !v.value) return;
  started = true;
  const c = v.value.choice;
  if (!c) return;
  draft.method = c.method;
  Object.assign(draft.sources, c.sources);
  setupOpen.value = slotsOf(c.method).some((s) => !draft.sources[s].trim());
}

/** The return's own documents, when the link said which. */
const missing = computed(() => {
  const all = v.value?.missing ?? [];
  const docs = asked.value?.docs;
  if (docs) return all.filter((d) => docs.has(docKey(d)));
  // Only the PIT return reads an entry before it is posted.
  return asked.value?.kind === 'pit-return' ? all : all.filter((d) => !d.draft);
});
/** Documents the return named that aren't in this answer: said, by name. */
const lost = computed(() => {
  if (!v.value || !asked.value?.docs) return [];
  const here = new Set(
    [...v.value.missing, ...v.value.recorded].map((d) => docKey(d))
  );
  return [...asked.value.docs]
    .filter((k) => !here.has(k))
    .map((k) => k.slice(k.indexOf('/') + 1));
});
const left = computed(() => missing.value.length + lost.value.length);
const days = computed(() => rateDays(missing.value, draft.method, draft.sides));
const reads = computed(() =>
  readFields(
    days.value,
    draft,
    v.value ?? { recorded: [], last: [] },
    session.lang
  )
);
const filled = computed(() => [...reads.value.values()].filter((x) => x.rate));
const count = computed(() =>
  filled.value.reduce((n, x) => n + x.field.docs.length, 0)
);
const tooMany = computed(() => count.value > (v.value?.perSave ?? 500));
const groups = computed(() => recordedGroups(v.value?.recorded ?? []));
/** A recorded rate being changed. */
const edit = reactive(newEdit());
/** Rates typed and not saved, in any period: leaving asks first. */
const unsaved = computed(
  () =>
    Object.values(draft.typed).filter((x) => x?.trim()).length +
    (edited(edit, num(edit.group?.rate)) ? 1 : 0)
);

const tab = ref<'missing' | 'recorded'>('missing');
const tabs = computed(() => [
  {
    value: 'missing',
    label: t('rates.tab.missing', { count: String(missing.value.length) }),
  },
  {
    value: 'recorded',
    label: t('rates.tab.recorded', {
      count: String(v.value?.recorded.length ?? 0),
    }),
  },
]);

/* ---- saving ---- */
/** The days, for the focus on a refused save (VndRateDays' `show`). */
const list = ref<{
  show: (key: string, part?: string) => Promise<void>;
} | null>(null);
const tried = ref(false);
const needsSource = ref(false);
const sending = ref(false);
const error = ref('');
const refusal = ref<{ key: string; text: string } | null>(null);
const notice = ref<{ text: string; left: number } | null>(null);

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
async function setupDone() {
  setupOpen.value = false;
  needsSource.value = false;
  const first = days.value.flatMap((d) => d.fields)[0];
  await nextTick();
  if (first) await list.value?.show(first.key);
  else await focus('rates-setup-change');
}
async function change() {
  setupOpen.value = true;
  await focus(`rates-method-${draft.method || 'one'}`);
}

/**
 * A day whose documents all have their rate now keeps nothing typed (the
 * other choice's number too): it would ask about a rate nobody can see.
 */
function dropDone() {
  const { from, to } = period.value;
  const open = new Set(
    (v.value?.missing ?? []).map((d) => `${d.date}|${d.currency}`)
  );
  for (const key of Object.keys(draft.typed)) {
    const [date, currency] = key.split('|');
    if (date < from || date > to || open.has(`${date}|${currency}`)) continue;
    for (const part of [draft.typed, draft.own, draft.sure]) delete part[key];
  }
}

async function save() {
  if (sending.value) return;
  error.value = '';
  refusal.value = null;
  notice.value = null;
  tried.value = true;
  const all = [...reads.value.values()];
  const stopped = all.find((x) => x.stop);
  if (stopped) {
    if (
      stopped.stop === 'source' &&
      draft.own[stopped.field.key] === undefined
    ) {
      needsSource.value = true;
      setupOpen.value = true;
      return focus(`rates-source-${stopped.field.slot}`);
    }
    if (stopped.stop === 'source' || stopped.stop === 'long')
      return list.value?.show(
        stopped.field.key,
        draft.own[stopped.field.key] === undefined ? 'source-open' : 'source'
      );
    return list.value?.show(
      stopped.field.key,
      stopped.stop === 'doubt' ? 'sure' : 'rate'
    );
  }
  if (!count.value) {
    error.value = t('rates.r.none');
    return focus('rates-error');
  }
  if (tooMany.value) return focus('rates-limit');

  const sent = filled.value;
  const body = ratesBody(sent, draft);
  const keyOf = new Map(
    sent.flatMap((x) => x.field.docs.map((d) => [docKey(d), x.field.key]))
  );
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      vndRates: body,
      ...ownerAct(session.name, NO_REASON_GIVEN),
    });
    for (const x of sent)
      for (const part of [draft.typed, draft.own, draft.sure])
        delete part[x.field.key];
    tried.value = false;
    await view.load({ keep: true });
    dropDone();
    notice.value = {
      text: tn('rates.saved', out.vndRatesRequest?.recorded ?? 0, {
        id: out.vndRatesRequest?.actionId ?? '',
      }),
      left: left.value,
    };
    sending.value = false;
    await focus('rates-notice');
  } catch (err) {
    const other = meanwhileOf(err);
    const at = refusedRate(err);
    const key = other
      ? keyOf.get(docKey(other[0]))
      : at !== null && body.rates[at]
      ? keyOf.get(docKey(body.rates[at]))
      : undefined;
    const text = other
      ? t('rates.r.meanwhile', {
          document: other[0].referenceName,
          rate: other[0].rate ? num(other[0].rate) : '',
          source: other[0].source ?? '',
          who: other[0].recordedBy ?? '',
        })
      : handleError(err);
    // The document has its rate now: read again, with all that is typed kept.
    if (other) {
      await view.load({ keep: true });
      dropDone();
    }
    sending.value = false;
    if (key && reads.value.has(key)) {
      refusal.value = { key, text };
      await nextTick();
      await list.value?.show(key);
    } else {
      error.value = text;
      await focus('rates-error');
    }
  } finally {
    sending.value = false;
  }
}
function onTyped(key: string) {
  error.value = '';
  tried.value = false;
  if (refusal.value?.key === key) refusal.value = null;
}
async function changed(out: { count: number; actionId: string | null }) {
  await view.load({ keep: true });
  notice.value = {
    text: tn('rates.saved', out.count, { id: out.actionId ?? '' }),
    left: left.value,
  };
  await focus('rates-notice');
}

/* ---- leaving with rates not saved ---- */
const leaving = ref<RouteLocationRaw | null>(null);
let leaveAnyway = false;
const stopGuard = router.beforeEach((to, from) => {
  // Nobody is signed in any more: the page goes, with what it shows
  // (Product/UX 4, S2).
  if (!session.token) return true;
  if (to.path === from.path || !unsaved.value || leaveAnyway) return true;
  leaving.value = to.fullPath;
  return false;
});
function leave() {
  const to = leaving.value;
  leaveAnyway = true;
  leaving.value = null;
  if (to) void router.push(to);
}
function beforeUnload(e: BeforeUnloadEvent) {
  if (unsaved.value) e.preventDefault();
}

/** "2026-Q3" as the page's language writes it. */
const periodName = (p: string) => {
  const [year, part] = p.split('-');
  if (!part) return year;
  return part.startsWith('Q')
    ? t('rates.quarter', { n: part.slice(1), year })
    : t('rates.month', { n: part, year });
};
// Signed out, or the sign-in expired: nothing of the company stays here.
watch(
  () => session.token,
  (token) => {
    if (token) return;
    view.data.value = null;
    Object.assign(draft, newDraft());
    Object.assign(edit, newEdit());
    error.value = '';
    refusal.value = null;
    notice.value = null;
    leaving.value = null;
  }
);

const back = computed(() =>
  asked.value
    ? { to: asked.value.back, label: t(RETURNS[asked.value.kind].key) }
    : reportsBack()
);
async function read() {
  await view.load();
  start();
}
watch(
  () => `${period.value.from} ${period.value.to}`,
  () => {
    notice.value = null;
    error.value = '';
    refusal.value = null;
    void read();
  }
);
onMounted(() => {
  if (typeof window !== 'undefined' && window.addEventListener)
    window.addEventListener('beforeunload', beforeUnload);
  void read();
});
onBeforeUnmount(() => {
  stopGuard();
  if (typeof window !== 'undefined' && window.removeEventListener)
    window.removeEventListener('beforeunload', beforeUnload);
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="vnd-rates">
    <PageHeader
      :title="t('rates.title')"
      :intro="
        t('rates.intro', {
          currency: v?.booksCurrency ?? session.company?.currency ?? '',
        })
      "
      :back="back"
    />
    <Notice level="attention" data-test="rates-preview">{{
      t('rates.preview')
    }}</Notice>
    <p v-if="asked && v" class="text-sm font-medium" data-test="rates-for">
      {{
        tn(asked.docs ? 'rates.forReturn' : 'rates.forPeriod', left, {
          page: t(RETURNS[asked.kind].key),
          period: periodName(asked.period),
          from: day(period.from),
          to: day(period.to),
        })
      }}
    </p>
    <PeriodPicker v-else-if="!asked" :from="period.from" :to="period.to" />

    <StateBlock
      :state="block"
      :rows="6"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="read"
    >
      <Notice v-if="refused" level="note" data-test="rates-refused">{{
        t(refused)
      }}</Notice>
      <div v-if="v" class="space-y-4">
        <Alert
          v-if="notice"
          id="rates-notice"
          tone="ok"
          tabindex="-1"
          data-test="rates-notice"
        >
          <WholeText :text="notice.text" />{{ ' ' }}
          <span v-if="notice.left">{{ tn('rates.left', notice.left) }}</span>
          <span v-else>{{ t('rates.noneLeft') }}</span>
        </Alert>
        <Notice
          v-if="asked && lost.length"
          level="attention"
          data-test="rates-lost"
          ><WholeText
            :text="
              tn('rates.lost', lost.length, {
                page: t(RETURNS[asked.kind].key),
                documents:
                  lost.slice(0, 10).join(', ') + (lost.length > 10 ? '…' : ''),
              })
            "
        /></Notice>
        <Button
          v-if="asked && !left"
          :to="asked.back"
          data-test="rates-open-return"
          >{{
            t('rates.openReturn', { page: t(RETURNS[asked.kind].key) })
          }}</Button
        >

        <Tabs
          v-model="tab"
          :items="tabs"
          :label="t('rates.title')"
          id-base="rates-tab"
          controls="rates-panel"
        />
        <div
          id="rates-panel"
          role="tabpanel"
          class="space-y-4"
          :aria-labelledby="`rates-tab-${tab}`"
        >
          <div v-show="tab === 'missing'" class="space-y-4">
            <p
              v-if="!left"
              class="text-sm text-text-muted"
              data-test="rates-none"
            >
              {{
                asked?.docs
                  ? t('rates.noneNamed')
                  : t('rates.none', {
                      from: day(period.from),
                      to: day(period.to),
                    })
              }}
            </p>
            <template v-else-if="missing.length">
              <template v-if="owner">
                <VndRateSetup
                  :draft="draft"
                  :open="setupOpen"
                  :needs-source="needsSource"
                  @done="setupDone"
                  @change="change"
                />
                <p
                  v-if="!draft.method"
                  class="text-sm"
                  data-test="rates-choose-first"
                >
                  {{ t('rates.chooseFirst') }}
                </p>
              </template>
              <p v-else class="text-sm" data-test="rates-owner-only">
                {{ t('rates.ownerOnly') }}
              </p>
              <VndRateDays
                ref="list"
                :days="days"
                :reads="reads"
                :draft="draft"
                :books-currency="v.booksCurrency"
                :owner="owner"
                :tried="tried"
                :refusal="refusal"
                @typed="onTyped"
              />
              <p
                class="max-w-prose text-sm text-text-muted"
                data-test="rates-fct"
              >
                {{ t('rates.contractorTax') }}
              </p>
              <div
                v-if="owner && draft.method"
                class="
                  sticky
                  rates-bar
                  z-10
                  -mx-3
                  space-y-2
                  border-t border-border
                  bg-bg
                  px-3
                  py-3
                  sm:mx-0 sm:px-0
                "
                data-test="rates-bar"
              >
                <Alert
                  v-if="error"
                  id="rates-error"
                  tone="error"
                  tabindex="-1"
                  data-test="rates-error"
                  ><WholeText :text="error"
                /></Alert>
                <p
                  v-if="tooMany"
                  id="rates-limit"
                  tabindex="-1"
                  class="text-sm text-status-warn-fg"
                  data-test="rates-limit"
                >
                  {{
                    t('rates.limit', {
                      max: String(v.perSave),
                      count: String(count),
                    })
                  }}
                </p>
                <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Button
                    id="rates-save"
                    :loading="sending"
                    data-test="rates-save"
                    @click="save"
                    >{{ t('rates.save') }}</Button
                  >
                  <p class="text-sm" role="status" data-test="rates-count">
                    {{
                      tn('rates.willHave', missing.length, {
                        ready: String(count),
                      })
                    }}
                  </p>
                </div>
              </div>
            </template>
          </div>
          <div v-show="tab === 'recorded'" class="space-y-4">
            <p
              v-if="!groups.length"
              class="text-sm text-text-muted"
              data-test="rates-none-recorded"
            >
              {{
                t('rates.noneRecorded', {
                  from: day(period.from),
                  to: day(period.to),
                })
              }}
            </p>
            <VndRatesRecorded
              v-else
              :groups="groups"
              :books-currency="v.booksCurrency"
              :owner="owner"
              :edit="edit"
              @saved="changed"
            />
          </div>
        </div>
      </div>
    </StateBlock>

    <Dialog
      id="rates-leave"
      :open="leaving !== null"
      dismissal="explicit"
      role="alertdialog"
      data-test="rates-leave"
    >
      <template #title>{{ t('rates.leave.title') }}</template>
      <template #description
        ><p>{{ tn('rates.leave.what', unsaved) }}</p></template
      >
      <template #footer>
        <Button variant="outline" data-test="rates-leave-yes" @click="leave">{{
          t('rates.leave.yes')
        }}</Button>
        <Button
          autofocus
          data-test="rates-leave-stay"
          @click="leaving = null"
          >{{ t('rates.leave.stay') }}</Button
        >
      </template>
    </Dialog>
  </main>
</template>

<style>
/* Issue 303: above the band that says a large batch is running. */
.rates-bar {
  bottom: var(--busy-band);
}
</style>
