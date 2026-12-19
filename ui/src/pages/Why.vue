<script setup lang="ts">
/**
 * Issue 239 round 4: why a figure changed (view `why`, explain_change),
 * opened from a statement's Change figure, a cash bridge step or a budget's
 * variance. The Report template (docs/design.md): PageHeader (back to the
 * statement it came from, with its period and Compare; Download CSV of
 * every driver), the sentence, then the drivers.
 *
 * Product/UX's answer to the sketch (Q2 and its S3s):
 * - a page, every narrowing an address: subject, from, to, base, budget,
 *   dimension, party, and `trail` (the subjects above this one);
 * - the trail ("Revenue › 5111 › documents") as links, the last one this;
 * - Split by: the dimensions this subject has (the view's `dimensions`);
 * - the sentence in the page's language from the answer (lib/why.ts);
 * - the drivers: a table from 640 px, cards below; split by product on
 *   income, Volume and Price columns, a totals card, the convention once;
 * - ▸ narrows: a party to its documents, a group account to its accounts,
 *   an account to its documents, a document to its page (only where this
 *   sign-in may open it, else its name as text);
 * - the first five shown, "The rest (N)" opens in place up to twenty; past
 *   that, how many more, and the CSV has them all;
 * - not worth explaining: the sentence, and "show the drivers anyway"
 *   (focus then on the drivers' heading); the rule behind it a disclosure;
 * - nothing moved: its own line, and a status line saying so.
 *
 * Product/UX on the built page:
 * - the drivers are cards below 640 px (tbl-cards-wide; S2-1), and their
 *   box hugs the table from there (box-hug; S3-1);
 * - a step's drivers split this period's cash effect and compare it with
 *   nothing: no Now, Before or %, and no "against" (S3-2);
 * - after each narrowing focus goes to the drivers' heading (S3-3);
 * - an empty cell is no label in a card (S4-3); a new or gone product has
 *   no volume or price (its all is the totals' new or gone; S4-2);
 * - the trail shows once it has two subjects, and the subject's link from
 *   a customer goes back to the split by customer (S4-5).
 */
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router';
import { session, t, isNamedApprover } from '../lib/session';
import { amt, day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { errorWords } from '../lib/pageState';
import { reportState } from '../lib/reportPage';
import { focusAfterIfStill } from '../lib/focusHeading';
import { redirectFor } from '../lib/credentials';
import { csvFileName } from '../lib/statements';
import { percentText } from '../lib/budgets';
import {
  changeSentence,
  driverLink,
  driverWords,
  ruleSentence,
  stepLabel,
  subjectWords,
  whyBack,
  type ChangeDimension,
  type ChangeDriver,
  type WhyAnswer,
} from '../lib/why';
import Card from '../components/ui/Card.vue';
import Label from '../components/ui/Label.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import CsvButton from '../components/CsvButton.vue';

const route = useRoute();
const router = useRouter();
/** Shown at first; the rest open in place (the view reads up to 20). */
const SHOWN = 5;
const READ = 20;

const q = (k: string) =>
  typeof route.query[k] === 'string' ? (route.query[k] as string) : '';
const trail = computed(() => {
  const v = route.query.trail;
  return (Array.isArray(v) ? v : v ? [v] : []).filter(
    (x): x is string => typeof x === 'string' && x !== ''
  );
});
/** What explain_change is asked, from the address. */
const asked = (format?: string) => ({
  subject: q('subject'),
  from: q('from'),
  to: q('to'),
  base: q('base') || undefined,
  budget: q('budget') || undefined,
  dimension: q('dimension') || undefined,
  party: q('party') || undefined,
  top: format ? undefined : String(READ),
  format,
});
const why = useLoad(async () =>
  api.view<WhyAnswer>(token(), 'why', asked())
);
const showAnyway = ref(false);
const showRest = ref(false);
/** Whether the page has read once: later reads are a narrowing or a step back. */
let read = false;
watch(
  () => JSON.stringify(asked()),
  async () => {
    showAnyway.value = false;
    showRest.value = false;
    const narrowed = read;
    read = true;
    await why.load();
    // S3-3: the link pressed is gone with the old table; focus goes to
    // the drivers' heading (the page's when there are no drivers shown),
    // unless the person has put it somewhere since.
    if (narrowed && c.value)
      void focusAfterIfStill(
        showDrivers.value ? '#why-drivers' : 'main h1',
        '[data-test="why"]'
      );
  },
  { immediate: true }
);
const c = computed(() => why.data.value?.change ?? null);
const block = computed(() =>
  reportState({ data: why.data.value, error: why.error.value })
);
const mayOpen = (page: string) =>
  !redirectFor(session.role, isNamedApprover(), page);

/* ------------------------------------------------------ header, trail */

const subjectName = (key: string) =>
  ['totalIncome', 'totalExpense', 'netProfit'].includes(key)
    ? t(`why.subject.${key}`)
    : key.startsWith('step:')
    ? stepLabel(key.slice(5), key.slice(5), t)
    : key;
const title = computed(() =>
  t('why.title', {
    subject: c.value ? subjectWords(c.value, t) : subjectName(q('subject')),
  })
);
const BACK_WORDS = {
  pl: 'pl.title',
  cf: 'cf.title',
  budgets: 'budgets.title',
} as const;
const back = computed(() => {
  const b = whyBack(route.query);
  return { to: b.to, label: t(b.via ? BACK_WORDS[b.via] : 'nav.reports') };
});
/** The address kept as the page narrows: the period, base and way back. */
const kept = () => {
  const out: Record<string, string> = {};
  for (const k of ['from', 'to', 'base', 'budget', 'via', 'back'])
    if (q(k)) out[k] = q(k);
  return out;
};
const at = (query: Record<string, string | string[]>): RouteLocationRaw => ({
  path: '/why',
  query,
});
/** Revenue › 5111 › Customer Q › documents: the subjects above, then this. */
const crumbs = computed(() => {
  const out: { label: string; to: RouteLocationRaw | null }[] = [];
  trail.value.forEach((s, i) =>
    out.push({
      label: subjectName(s),
      to: at({ ...kept(), subject: s, trail: trail.value.slice(0, i) }),
    })
  );
  const here = { ...kept(), subject: q('subject'), trail: trail.value };
  const party = q('party');
  const dimension = q('dimension');
  // A customer is reached from the split by customer: the subject's link
  // goes back there (S4-5).
  out.push({
    label: subjectName(q('subject')),
    to: party ? at({ ...here, dimension: 'party' }) : dimension ? at(here) : null,
  });
  if (party)
    out.push({
      label: party,
      to: dimension && dimension !== 'document'
        ? at({ ...here, party })
        : null,
    });
  if (dimension && dimension !== 'account' && !(party && dimension === 'document'))
    out.push({ label: t(`why.dimension.${dimension}`), to: null });
  else if (party && dimension === 'document')
    out.push({ label: t('why.trail.documents'), to: null });
  // The last one is this page: never a link.
  out[out.length - 1].to = null;
  return out;
});
/** A cash bridge step: this period's cash effect, compared with nothing. */
const isStep = computed(() => c.value?.subject.kind === 'step');
const against = computed(() => {
  const a = c.value?.against;
  if (!a || c.value?.noComparison) return t('why.base.none');
  if (a.base === 'budget') return t('why.base.budget', { budget: a.budget ?? '' });
  return t(`why.base.${a.base}`, {
    from: day(a.fromDate ?? ''),
    to: day(a.toDate ?? ''),
  });
});

/* -------------------------------------------------------- the answer */

const sentence = computed(() =>
  c.value ? changeSentence(c.value, session.lang, t) : ''
);
const rule = computed(() =>
  c.value ? ruleSentence(c.value, session.lang, t) : ''
);
const notWorth = computed(
  () => c.value?.worthExplaining.value === false && !c.value.noComparison
);
const showDrivers = computed(
  () => !!c.value && !c.value.noComparison && (!notWorth.value || showAnyway.value)
);
const drivers = computed(() => c.value?.drivers ?? []);
const shown = computed(() =>
  showRest.value ? drivers.value : drivers.value.slice(0, SHOWN)
);
/** The rest: those read past the first five, and those past twenty. */
const restCount = computed(
  () => Math.max(0, drivers.value.length - SHOWN) + (c.value?.rest.count ?? 0)
);
const empty = computed(
  () => !!c.value && drivers.value.length === 0 && c.value.rest.count === 0
);
const byProduct = computed(
  () =>
    c.value?.dimension === 'item' && !!c.value.items?.priceVolume
);
const budget = computed(() => c.value?.against.base === 'budget');
const dimensions = computed(() => why.data.value?.dimensions ?? []);
function setDimension(v: string) {
  void router.replace({
    query: { ...route.query, dimension: v === 'account' ? undefined : v },
  });
}
const link = (d: ChangeDriver) => {
  if (!c.value) return null;
  const to = driverLink(
    d,
    c.value,
    why.data.value?.groups ?? [],
    { ...kept(), subject: q('subject'), party: q('party') },
    mayOpen('document')
  );
  // An account narrows the subject: the one above goes on the trail.
  if (
    to &&
    typeof to === 'object' &&
    'path' in to &&
    (to.query as Record<string, string>).subject !== q('subject')
  )
    return {
      ...to,
      query: { ...to.query, trail: [...trail.value, q('subject')] },
    };
  return to;
};
const linkWords = (d: ChangeDriver, dimension: ChangeDimension) =>
  t(c.value?.dimension === 'document' ? 'why.openDocument' : 'why.narrow', {
    label: driverWords(d, dimension, t),
  });
const flagWords = (d: ChangeDriver) =>
  d.flag === 'new' || d.flag === 'gone' ? t(`why.flag.${d.flag}`) : '';
/** Volume and price: none on a new or gone product (all of it is new or gone). */
const pvOf = (d: ChangeDriver, k: 'volume' | 'price') =>
  d.priceVolume && d.flag !== 'new' && d.flag !== 'gone'
    ? amt(d.priceVolume[k])
    : '';
const heading = ref<HTMLElement | null>(null);
async function anyway() {
  showAnyway.value = true;
  await nextTick();
  heading.value?.focus();
}
async function csv() {
  return (await api.view<{ change: { csv: string } }>(token(), 'why', asked('csv')))
    .change.csv;
}
const fileName = computed(() =>
  csvFileName(
    'why',
    q('subject').replace(/^step:/, ''),
    q('from'),
    q('to'),
    q('dimension') || null
  )
);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="why">
    <PageHeader :title="title" :back="back">
      <template #actions>
        <CsvButton :fetch-csv="csv" :file-name="fileName" />
      </template>
    </PageHeader>
    <nav
      v-if="crumbs.length > 1"
      :aria-label="t('why.trail')"
      data-test="why-trail"
    >
      <ol class="flex flex-wrap gap-x-2 text-sm">
        <li
          v-for="(x, i) in crumbs"
          :key="i"
          class="flex gap-2"
          data-test="why-crumb"
        >
          <span v-if="i" aria-hidden="true" class="text-text-muted">›</span>
          <router-link v-if="x.to" :to="x.to" class="link">{{
            x.label
          }}</router-link>
          <span v-else aria-current="page" class="font-semibold">{{
            x.label
          }}</span>
        </li>
      </ol>
    </nav>
    <StateBlock
      :state="block"
      :rows="6"
      :error="errorWords(why.error.value)"
      @retry="why.load"
    >
      <div v-if="c" class="space-y-4">
        <p class="text-sm text-text-muted" data-test="why-range">
          {{ t('why.range', { from: day(c.fromDate), to: day(c.toDate) })
          }}<template v-if="!isStep"> · {{ against }}</template>
        </p>
        <p class="max-w-prose text-lg" data-test="why-sentence">
          {{ sentence }}
        </p>
        <details
          v-if="c.worthExplaining.value !== null"
          class="text-sm"
          data-test="why-rule"
        >
          <summary class="cursor-pointer link">
            ⓘ {{ t('why.rule.title') }}
          </summary>
          <p class="mt-1 max-w-prose">{{ rule }}</p>
        </details>
        <p v-if="notWorth && !showAnyway">
          <button
            type="button"
            class="link"
            data-test="why-not-worth"
            @click="anyway"
          >
            {{ t('why.showAnyway') }}
          </button>
        </p>
        <div
          v-if="dimensions.length > 1 && !c.noComparison"
          class="space-y-1 max-w-xs"
        >
          <Label for="why-split">{{ t('why.splitBy') }}</Label>
          <Select
            id="why-split"
            :model-value="c.dimension"
            data-test="why-split"
            @update:model-value="setDimension"
          >
            <option v-for="d in dimensions" :key="d" :value="d">
              {{ t(`why.dimension.${d}`) }}
            </option>
          </Select>
        </div>
        <template v-if="showDrivers">
          <h2
            id="why-drivers"
            ref="heading"
            tabindex="-1"
            class="font-semibold text-lg"
            data-test="why-drivers-heading"
          >
            {{ t('why.drivers') }}
          </h2>
          <template v-if="empty">
            <p data-test="why-empty">{{ t('why.empty') }}</p>
            <p role="status" class="sr-only" data-test="why-empty-status">
              {{ t('why.emptyStatus') }}
            </p>
          </template>
          <template v-else>
            <Card
              as="div"
              class="overflow-x-auto box-hug"
              role="region"
              tabindex="0"
              :aria-labelledby="'why-drivers'"
              data-test="why-frame"
            >
              <table
                id="why-drivers-table"
                class="tbl tbl-cards tbl-cards-wide w-full"
                role="table"
                data-test="why-table"
              >
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" class="cell-account">
                      {{ t(`why.dimension.${c.dimension}`) }}
                    </th>
                    <template v-if="!isStep">
                      <th role="columnheader" class="num">
                        {{ t(budget ? 'why.col.actual' : 'why.col.now') }}
                      </th>
                      <th role="columnheader" class="num">
                        {{ t(budget ? 'why.col.budget' : 'why.col.before') }}
                      </th>
                    </template>
                    <th role="columnheader" class="num">
                      {{ t('why.col.change') }}
                    </th>
                    <th v-if="!isStep" role="columnheader" class="num">
                      {{ t('why.col.percent') }}
                    </th>
                    <template v-if="byProduct">
                      <th role="columnheader" class="num">
                        {{ t('why.col.volume') }}
                      </th>
                      <th role="columnheader" class="num">
                        {{ t('why.col.price') }}
                      </th>
                    </template>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="(d, i) in shown"
                    :key="`${d.key ?? ''}:${i}`"
                    role="row"
                    :data-key="d.key ?? ''"
                    :data-flag="d.flag ?? ''"
                    data-test="why-driver"
                  >
                    <td role="cell" class="cell-account">
                      <router-link
                        v-if="link(d)"
                        :to="link(d)!"
                        class="link"
                        :aria-label="linkWords(d, c.dimension)"
                        data-test="why-narrow"
                        >▸ {{ driverWords(d, c.dimension, t) }}</router-link
                      >
                      <span v-else>{{ driverWords(d, c.dimension, t) }}</span
                      >{{ ' '
                      }}<span
                        v-if="flagWords(d)"
                        class="text-sm text-text-muted"
                        >{{ flagWords(d) }}</span
                      >
                    </td>
                    <template v-if="!isStep">
                      <td
                        role="cell"
                        class="num"
                        :class="{ 'cell-none': d.current === null }"
                        :data-label="
                          t(budget ? 'why.col.actual' : 'why.col.now')
                        "
                      >
                        {{ d.current === null ? '' : amt(d.current) }}
                      </td>
                      <td
                        role="cell"
                        class="num"
                        :class="{ 'cell-none': d.base === null }"
                        :data-label="
                          t(budget ? 'why.col.budget' : 'why.col.before')
                        "
                      >
                        {{ d.base === null ? '' : amt(d.base) }}
                      </td>
                    </template>
                    <td
                      role="cell"
                      class="num font-semibold"
                      :data-label="t('why.col.change')"
                    >
                      {{ amt(d.change) }}
                    </td>
                    <td
                      v-if="!isStep"
                      role="cell"
                      class="num"
                      :class="{ 'cell-none': d.percent === null }"
                      :data-label="t('why.col.percent')"
                    >
                      {{
                        d.percent === null
                          ? ''
                          : percentText(d.percent, session.lang)
                      }}
                    </td>
                    <template v-if="byProduct">
                      <td
                        role="cell"
                        class="num"
                        :class="{ 'cell-none': !pvOf(d, 'volume') }"
                        :data-label="t('why.col.volume')"
                        data-test="why-volume"
                      >
                        {{ pvOf(d, 'volume') }}
                      </td>
                      <td
                        role="cell"
                        class="num"
                        :class="{ 'cell-none': !pvOf(d, 'price') }"
                        :data-label="t('why.col.price')"
                        data-test="why-price"
                      >
                        {{ pvOf(d, 'price') }}
                      </td>
                    </template>
                  </tr>
                </tbody>
              </table>
            </Card>
            <p v-if="restCount">
              <button
                type="button"
                class="link"
                data-test="why-rest"
                :aria-expanded="showRest"
                aria-controls="why-drivers-table"
                @click="showRest = !showRest"
              >
                {{
                  showRest
                    ? t('why.restLess')
                    : t('why.rest', { count: restCount })
                }}
              </button>
            </p>
            <p
              v-if="showRest && c.rest.count"
              class="text-sm flex flex-wrap items-center gap-3"
              data-test="why-more"
            >
              {{ t('why.more', { count: c.rest.count }) }}
              <CsvButton :fetch-csv="csv" :file-name="fileName" />
            </p>
            <p class="text-sm text-text-muted" data-test="why-ups-downs">
              {{ t('why.upsDowns', { ups: amt(c.ups), downs: amt(c.downs) }) }}
            </p>
            <Card
              v-if="byProduct && c.items?.priceVolume"
              class="p-4 space-y-2 max-w-prose"
              data-test="why-pv-total"
            >
              <h3 class="font-semibold">{{ t('why.total') }}</h3>
              <dl class="grid grid-cols-2 gap-x-6 gap-y-1 max-w-xs">
                <dt>{{ t('why.col.volume') }}</dt>
                <dd class="num">{{ amt(c.items.priceVolume.volume) }}</dd>
                <dt>{{ t('why.col.price') }}</dt>
                <dd class="num">{{ amt(c.items.priceVolume.price) }}</dd>
              </dl>
              <p
                v-if="!/^-?0(\.0+)?$/.test(c.items.priceVolume.new)"
                class="text-sm"
                data-test="why-pv-new"
              >
                {{
                  t('why.pv.totalNew', { amount: amt(c.items.priceVolume.new) })
                }}
              </p>
              <p
                v-if="!/^-?0(\.0+)?$/.test(c.items.priceVolume.gone)"
                class="text-sm"
                data-test="why-pv-gone"
              >
                {{
                  t('why.pv.totalGone', {
                    amount: amt(c.items.priceVolume.gone),
                  })
                }}
              </p>
              <details class="text-sm" data-test="why-pv-note">
                <summary class="cursor-pointer link">
                  ⓘ {{ t('why.col.volume') }} · {{ t('why.col.price') }}
                </summary>
                <p class="mt-1">{{ t('why.pv.note') }}</p>
              </details>
            </Card>
          </template>
        </template>
      </div>
    </StateBlock>
  </main>
</template>
