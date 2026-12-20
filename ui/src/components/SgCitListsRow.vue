<script setup lang="ts">
/**
 * Issue 120 (task cs1, c2b's D9; Product/UX PRODUCTUX-1): Singapore's three
 * Form C-S account lists, a change row in Settings' Tax group. Singapore has
 * no Form C-S page yet, so they're edited here.
 *
 * - Closed: one line per list, its names (a ticked group by its own name)
 *   and the day it was saved. A named approver or a viewer: no Change.
 * - Open: three fieldsets, each a box of the chart's accounts that list may
 *   hold (lib/sgCitLists.ts), read when the row opens; a disabled one is
 *   marked "(disabled)" (task a5l). A ticked group shows
 *   the accounts under it ticked and disabled (S3-1); an account another
 *   list holds is disabled with "In <list>" inside its label (Q2). Names the
 *   box can't show (renamed, deleted, moved) are said with Leave out.
 * - Save sends all three lists (an unchanged one records nothing) and the
 *   reason: one approver action. A refusal at a list is said at its
 *   fieldset, focused and scrolled to; the row stays open.
 */
import { computed, nextTick, ref } from 'vue';
import type { ApprovalSettings } from '../lib/api';
import { ownerAct } from '../lib/companies';
import { day } from '../lib/format';
import {
  accountWords,
  ancestorsOf,
  heldElsewhere,
  hyphenWords,
  listLine,
  notShown,
  pickable,
  refusalAt,
  SG_CIT_LISTS,
  SG_CIT_SHORT,
} from '../lib/sgCitLists';
import type { SgChartAccount, SgCitList, SgCitLists } from '../lib/sgCitLists';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import SettingsRow from './ui/SettingsRow.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  lists: NonNullable<ApprovalSettings['sgCitChoices']>;
  savedOn: ApprovalSettings['sgCitChoicesSavedOn'] | null;
  owner: boolean;
  /** After a save, the page reads the settings again. */
  reload: () => Promise<boolean>;
}>();

const saved = (): SgCitLists => ({
  nonDeductibleAccounts: [...(props.lists.nonDeductibleAccounts ?? [])],
  nonTaxableAccounts: [...(props.lists.nonTaxableAccounts ?? [])],
  separateSourceAccounts: [...(props.lists.separateSourceAccounts ?? [])],
});

const lines = computed(() =>
  SG_CIT_LISTS.map((l) => ({
    list: l,
    words: listLine(
      (k, p) => t(k, p),
      l,
      props.lists[l] ?? [],
      // Product/UX ask 2 S3-1: the day never splits at its hyphens (the
      // line is drawn by WholeText, which keeps an ISO date whole).
      props.savedOn?.[l] ? day(props.savedOn[l]) : null
    ),
  }))
);

/* ------------------------------------------------------------ the chart */
const chart = ref<SgChartAccount[] | null>(null);
const chartLoading = ref(false);
const chartFailed = ref(false);
async function loadChart() {
  if (chart.value || chartLoading.value) return;
  chartLoading.value = true;
  chartFailed.value = false;
  try {
    const out = await api.view<{ chart: { accounts: SgChartAccount[] } }>(
      token(),
      'accounts',
      { includeDisabled: 'true' }
    );
    chart.value = out.chart.accounts;
  } catch {
    chartFailed.value = true;
  } finally {
    chartLoading.value = false;
  }
}

/* ------------------------------------------------------------- the form */
const form = ref<SgCitLists>(saved());
const problems = ref<Partial<Record<SgCitList, string>>>({});
/** Task ga9: a refusal's words kept whole ("separate-source"), per list. */
const problemKeep = ref<Partial<Record<SgCitList, string[]>>>({});
const saving = ref(false);
const error = ref('');
const savedWords = ref('');

/** A name the list holds through a ticked group above it (S3-1). */
function coveredBy(list: SgCitList, name: string): string | null {
  const c = chart.value ?? [];
  return ancestorsOf(c, name).find((g) => form.value[list].includes(g)) ?? null;
}
/** What is sent: the names ticked, less those a ticked group takes in. */
const effective = computed(
  () =>
    Object.fromEntries(
      SG_CIT_LISTS.map((l) => [
        l,
        chart.value
          ? form.value[l].filter((n) => !coveredBy(l, n))
          : [...form.value[l]],
      ])
    ) as SgCitLists
);

interface BoxRow {
  account: SgChartAccount;
  words: string;
  checked: boolean;
  disabled: boolean;
  /** The other list that holds it (said inside its label). */
  inOther: string;
  /** Task ga9: its hyphenated words, kept whole ("non-taxable"). */
  inOtherKeep: string[];
  indent: number;
}
const boxes = computed(() => {
  const c = chart.value;
  if (!c) return null;
  return Object.fromEntries(
    SG_CIT_LISTS.map((l) => {
      const accounts = pickable(c, l);
      const top = Math.min(...accounts.map((a) => a.level), 0);
      const rows: BoxRow[] = accounts.map((a) => {
        const own = form.value[l].includes(a.name);
        const group = coveredBy(l, a.name);
        // Another list's account (it, a group above it, one under it).
        const other =
          own || group ? null : heldElsewhere(c, effective.value, l, a.name);
        return {
          account: a,
          // task a5l (Product/UX Q5): a disabled account says so.
          words: a.disabled
            ? t('settings.sgCit.disabledMark', { name: accountWords(a) })
            : accountWords(a),
          checked: own || !!group,
          disabled: !!group || !!other,
          inOther: other
            ? t('settings.sgCit.inOther', {
                list: t(`settings.sgCit.listIn.${SG_CIT_SHORT[other]}`),
              })
            : '',
          // S4-1: "non-" / "taxable" never splits.
          inOtherKeep: other
            ? hyphenWords(t(`settings.sgCit.listIn.${SG_CIT_SHORT[other]}`))
            : [],
          indent: a.level - top,
        };
      });
      return [l, { rows, stale: notShown(c, l, form.value[l]) }];
    })
  ) as Record<SgCitList, { rows: BoxRow[]; stale: string[] }>;
});

/**
 * Verifier v1 FU 1: a saved list read the same way (a saved group and an
 * account under it, possible through the route, isn't a change by itself).
 */
const savedEffective = (l: SgCitList) => {
  const held = props.lists[l] ?? [];
  const c = chart.value;
  return c
    ? held.filter((n) => !ancestorsOf(c, n).some((g) => held.includes(g)))
    : [...held];
};
const dirty = computed(() =>
  SG_CIT_LISTS.some(
    (l) =>
      JSON.stringify(effective.value[l]) !== JSON.stringify(savedEffective(l))
  )
);

function toggle(list: SgCitList, name: string, on: boolean) {
  const now = form.value[list].filter((n) => n !== name);
  form.value = { ...form.value, [list]: on ? [...now, name] : now };
  problems.value = { ...problems.value, [list]: undefined };
}
async function leaveOut(list: SgCitList, names: string[]) {
  form.value = {
    ...form.value,
    [list]: form.value[list].filter((n) => !names.includes(n)),
  };
  problems.value = { ...problems.value, [list]: undefined };
  // Product/UX ask 2 S3-2: the button goes with its line; focus the list.
  await nextTick();
  focusList(list);
}

/** Names in the language's quotes ("names can hold commas"). */
const quoted = (names: string[]) =>
  names.map((name) => t('settings.sgCit.quoted', { name })).join(', ');

const fieldId = (l: SgCitList) => `sg-cit-lists-${SG_CIT_SHORT[l]}`;
function focusList(l: SgCitList) {
  const el = document.getElementById(fieldId(l)) as
    | (HTMLElement & { scrollIntoView?: (o?: unknown) => void })
    | null;
  if (!el) return;
  if (!el.hasAttribute?.('tabindex')) el.setAttribute?.('tabindex', '-1');
  el.scrollIntoView?.({ block: 'nearest' });
  el.focus?.();
}

async function onOpen() {
  form.value = saved();
  problems.value = {};
  error.value = '';
  savedWords.value = '';
  await loadChart();
  await nextTick();
  // Product/UX: once the boxes are there, the first one's first checkbox;
  // ask 2 S4-2: only while focus is still on the empty reason (or nowhere),
  // so a space typed into the reason never ticks a box.
  const at = document.activeElement as
    | (Element & { id?: string; value?: string })
    | null;
  const free =
    !at ||
    at === document.body ||
    (at.id === 'sg-cit-lists-reason' && !at.value);
  if (!free) return;
  document
    .querySelector<HTMLElement>(
      `#${fieldId('nonDeductibleAccounts')} input[type=checkbox]:not(:disabled)`
    )
    ?.focus();
}

async function save(reason: string) {
  error.value = '';
  problems.value = {};
  saving.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      sgCitChoices: { ...effective.value },
      ...ownerAct(session.name, reason),
    });
    await props.reload();
    const id = out.sgCitChoicesRequest?.actionId ?? out.actionId ?? '';
    savedWords.value =
      out.sgCitChoicesRequest?.changed ?? out.changed
        ? t('settings.sgCit.saved', { id })
        : t('settings.unchanged');
  } catch (err) {
    const at = refusalAt(err, (k, p) => t(k, p));
    if (at) {
      problems.value = { [at.list]: at.words };
      problemKeep.value = { [at.list]: at.keep };
      await nextTick();
      focusList(at.list);
    } else error.value = handleError(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <SettingsRow
    kind="change"
    id-base="sg-cit-lists"
    :label="t('settings.sgCit.title')"
    :help="t('settings.sgCit.what')"
    :read-only="!owner"
    :dirty="dirty"
    :saving="saving"
    :error="error"
    :field-error="Object.values(problems).some(Boolean)"
    :saved="savedWords"
    data-row="sg-cit-lists"
    @open="onOpen"
    @save="save"
  >
    <template #value
      ><span
        v-for="l in lines"
        :key="l.list"
        class="block break-words"
        :data-list="l.list"
        data-test="sg-cit-line"
        ><WholeText :text="l.words" /></span
      ></template
    >
    <p
      v-if="chartLoading && !chart"
      class="text-sm text-text-muted"
      data-test="sg-cit-loading"
    >
      {{ t('app.loading') }}
    </p>
    <template v-else>
      <fieldset
        v-for="l in SG_CIT_LISTS"
        :id="fieldId(l)"
        :key="l"
        class="space-y-1"
        :data-field="l"
        :aria-invalid="!!problems[l] || undefined"
        :aria-describedby="`${fieldId(l)}-help`"
        data-test="sg-cit-list"
      >
        <legend class="text-sm font-medium">
          {{ t(`settings.sgCit.list.${SG_CIT_SHORT[l]}`) }}
        </legend>
        <HelpText :id="`${fieldId(l)}-help`">{{
          t(`settings.sgCit.help.${SG_CIT_SHORT[l]}`)
        }}</HelpText>
        <p
          v-if="chartFailed || !boxes"
          class="text-sm text-text-muted"
          data-test="sg-cit-unread"
        >
          {{ t('settings.sgCit.unread') }}
        </p>
        <p
          v-else-if="!boxes[l].rows.length"
          class="text-sm text-text-muted"
          data-test="sg-cit-none"
        >
          {{ t('settings.sgCit.noAccounts') }}
        </p>
        <div
          v-else
          class="
            max-h-64
            overflow-y-auto
            scroll-reveal
            rounded
            border border-border
            p-2
          "
          :class="{ 'sm:max-h-96': l === 'nonDeductibleAccounts' }"
          data-test="sg-cit-box"
        >
          <label
            v-for="r in boxes[l].rows"
            :key="r.account.name"
            class="flex items-start gap-2 py-0.5 text-sm"
            :class="{ 'text-text-muted': r.disabled }"
            :style="{ paddingInlineStart: `${r.indent}rem` }"
            :data-account="r.account.name"
            data-test="sg-cit-account"
          >
            <input
              type="checkbox"
              class="mt-1"
              :checked="r.checked"
              :disabled="r.disabled"
              @change="
              toggle(
                l,
                r.account.name,
                ($event.target as HTMLInputElement).checked
              )
            "
            />
            <span class="wrap-anywhere"
              >{{ r.words
              }}<template v-if="r.inOther"
                >{{ ' '
                }}<span data-test="sg-cit-in-other"
                  >(<WholeText
                    :text="r.inOther"
                    :keep="r.inOtherKeep"
                  />)</span
                ></template
              ></span
            >
          </label>
        </div>
        <p
          v-if="boxes && boxes[l].stale.length"
          class="flex flex-wrap items-center gap-2 text-sm"
          data-test="sg-cit-stale"
        >
          <span>{{
            t('settings.sgCit.stale', {
              names: quoted(boxes[l].stale),
            })
          }}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-test="sg-cit-leave-out"
            @click="leaveOut(l, boxes[l].stale)"
            >{{
              t('settings.sgCit.leaveOut', {
                names: quoted(boxes[l].stale),
              })
            }}</Button
          >
        </p>
        <FieldError v-if="problems[l]" :field="l" data-test="sg-cit-problem"
          ><WholeText :text="problems[l] ?? ''" :keep="problemKeep[l] ?? []"
        /></FieldError>
      </fieldset>
    </template>
  </SettingsRow>
</template>
