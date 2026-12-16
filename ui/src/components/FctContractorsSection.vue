<script setup lang="ts">
/**
 * issue 128 (task fc1): the VAT return page's "Foreign contractors": the
 * owner's on/off for foreign contractor VAT in [23]/[24], with the parties
 * marked as foreign contractors (always in when on; their terms are on the
 * party, set by the owner on the Foreign contractor tax page: a term not
 * decided links there, task vn11) and the other suppliers with VAT withheld in
 * the period (ticked to include). Saved with "Save and show" (POST
 * /api/approvals/settings `fctChoices`, one approver action), for the
 * period's year and later years until changed. A named approver and a
 * viewer see it read-only.
 *
 * Product/UX fc1 ask 1: above the form; one line when settled, open when
 * something needs the owner (lib/fctChoices vatFctNeedsOwner); an outline
 * Badge for "VAT withheld this period"; a checkbox for on/off (off: the
 * lists plain, the other suppliers' boxes disabled with their ticks kept);
 * after a save, focus on the status; the tie's link opens it and focuses
 * the supplier (`focusParty`).
 */
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import { session, t } from '../lib/session';
import { day } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import {
  contractorsToSave,
  fctOn,
  fctSaveField,
  focusTarget,
  includedParties,
  listChanged,
  shortNames,
  splitCandidates,
  tickedOthers,
  vatFctNeedsOwner,
  type FctCandidate,
  type VatFctPart,
} from '../lib/fctChoices';
import { termsLink } from '../lib/fctTerms';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';

const props = defineProps<{
  ret: VatFctPart;
  /** The period's year: the list is saved for it (and later years). */
  year: string;
  owner: boolean;
  /** The return's period, for the way back from a contractor's terms. */
  period: string;
  /** Reads the return again, keeping what's shown meanwhile. */
  reload: () => Promise<unknown>;
}>();

const open = ref(vatFctNeedsOwner(props.ret));
const on = ref(fctOn(props.ret));
const ticked = ref(new Set(tickedOthers(props.ret)));
const saving = ref(false);
const savedWords = ref('');
const failed = ref('');
/**
 * Task w1215b (fc1 FU 6; Product/UX w1215b S4-1): the page's own refusal,
 * in its own words, in the same error Alert as the server's.
 */
const refusal = ref('');
const statusEl = shallowRef<HTMLElement | null>(null);
const failedEl = shallowRef<HTMLElement | null>(null);
const onBox = shallowRef<HTMLElement | null>(null);
/** The other suppliers' checkboxes, by party (the tie's link focuses one). */
const boxes = new Map<string, HTMLElement>();
function setBox(party: string, el: unknown) {
  if (el) boxes.set(party, el as HTMLElement);
  else boxes.delete(party);
}

/** A new read (another period, or after a save): the form follows it. */
function follow(r: VatFctPart, keepOpen: boolean) {
  on.value = fctOn(r);
  ticked.value = new Set(tickedOthers(r));
  open.value = keepOpen || vatFctNeedsOwner(r);
}
watch(
  () => props.ret,
  (r) => {
    // Another period: what the last save said goes with it.
    if (!saving.value) savedWords.value = '';
    follow(r, false);
  }
);

const lists = computed(() => splitCandidates(props.ret));
const source = computed(() => props.ret.choices?.fctContractors);
const fromWords = computed(() => {
  const s = source.value;
  if (!s || s.from !== 'saved') return t('fct.from.none');
  if (s.savedFor && s.savedFor !== props.year)
    return t('fct.from.savedFor', { year: s.savedFor });
  return s.savedOn
    ? t('fct.from.saved', { date: day(s.savedOn) })
    : t('fct.from.savedFor', { year: s.savedFor ?? props.year });
});
const lineWords = computed(() => {
  if (!fctOn(props.ret)) return t('fct.contractors.lineOff');
  const { names, more } = shortNames(includedParties(props.ret));
  return more
    ? t('fct.contractors.lineOnMore', { names, count: String(more) })
    : t('fct.contractors.lineOn', { names });
});

const TERM_KEYS: Record<string, string> = {
  'VAT rate': 'fct.term.vatRate',
  'CIT rate': 'fct.term.citRate',
  'contract price': 'fct.term.price',
};
/** A viewer reads only the marked contractors' terms: no link to others. */
const viewer = computed(() => session.role === 'viewer');
const undecided = (c: FctCandidate) => c.notDecided.length > 0 || !c.terms;
/** A party's terms in words, or what isn't decided yet. */
function termsWords(c: FctCandidate) {
  if (c.notDecided.length || !c.terms)
    return t('fct.contractors.undecided', {
      fields: (c.notDecided.length ? c.notDecided : Object.keys(TERM_KEYS))
        .map((f) => t(TERM_KEYS[f] ?? f))
        .join(', '),
    });
  return t('fct.contractors.terms', {
    vat: String(c.terms.vatPercent ?? ''),
    cit: String(c.terms.citPercent ?? ''),
    price: t(
      c.terms.priceIncludesTax
        ? 'fct.contractors.priceIncludes'
        : 'fct.contractors.priceExcludes'
    ),
    treaty: String(c.terms.treatyCitReliefPercent),
  });
}

function toggle(party: string, checked: boolean) {
  // Product/UX ask 2 S4-1: the last save's status goes at the first change.
  savedWords.value = '';
  refusal.value = '';
  const next = new Set(ticked.value);
  if (checked) next.add(party);
  else next.delete(party);
  ticked.value = next;
}

const titleEl = shallowRef<HTMLElement | null>(null);
/**
 * Product/UX fc1 ask 2 S3-1: for a named approver or a viewer every box is
 * disabled (not focusable), so focus goes to the section's heading.
 */
const firstTarget = () => (props.owner ? onBox.value : titleEl.value);

async function openUp() {
  open.value = true;
  await nextTick();
  focusTarget(firstTarget());
}

/** The tie's "choose the contractor above": open, focus that supplier. */
async function focusParty(party: string) {
  open.value = true;
  await nextTick();
  const box = boxes.get(party);
  focusTarget(props.owner && on.value && box ? box : firstTarget());
}
defineExpose({ focusParty });

async function save() {
  if (saving.value || !props.owner) return;
  failed.value = '';
  refusal.value = '';
  savedWords.value = '';
  const list = contractorsToSave(props.ret, on.value, [...ticked.value]);
  // Task w1215b (fc1 FU 6): ticked on with nobody to include would save
  // an empty list, which reads as off. Say so; send nothing.
  if (on.value && !list.length) {
    refusal.value = t('fct.contractors.nothingToInclude');
    await nextTick();
    focusTarget(failedEl.value);
    return;
  }
  const before = source.value?.from === 'saved' ? source.value.value : null;
  if (before !== null && !listChanged(before, list)) {
    savedWords.value = t('fct.unchanged');
    await nextTick();
    focusTarget(statusEl.value);
    return;
  }
  saving.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      fctChoices: { year: props.year, fctContractors: list },
      ...ownerAct(session.name, t('fct.reason.contractors')),
    });
    const id = out.fctChoicesRequest?.actionId;
    await props.reload();
    savedWords.value = id ? t('fct.saved', { id }) : t('fct.unchanged');
    await nextTick();
    focusTarget(statusEl.value);
  } catch (err) {
    const at = fctSaveField(err);
    failed.value =
      at?.choice === 'fctContractors' && at.index !== null
        ? `${list[at.index] ?? ''}: ${handleError(err)}`
        : handleError(err);
    await nextTick();
    focusTarget(failedEl.value);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <section
    id="fct-contractors"
    class="space-y-2"
    aria-labelledby="fct-contractors-title"
    data-test="fct-contractors"
    :data-open="open ? 'true' : 'false'"
  >
    <div
      v-if="!open"
      class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
      data-test="fct-contractors-line"
    >
      <p class="wrap-anywhere">
        <span id="fct-contractors-title" class="font-semibold">{{
          t('fct.contractors.title')
        }}</span
        >: {{ lineWords }}
      </p>
      <Button
        variant="outline"
        size="sm"
        data-test="fct-contractors-change"
        @click="openUp"
        >{{ owner ? t('fct.change') : t('fct.show') }}</Button
      >
    </div>
    <template v-else>
      <h2
        id="fct-contractors-title"
        ref="titleEl"
        class="text-lg font-semibold"
        tabindex="-1"
        data-test="fct-contractors-heading"
      >
        {{ t('fct.contractors.title') }}
      </h2>
      <label class="flex items-start gap-2">
        <input
          ref="onBox"
          v-model="on"
          type="checkbox"
          class="mt-1"
          :disabled="!owner"
          data-test="fct-contractors-on"
          @change="(savedWords = ''), (refusal = '')"
        />
        <span>{{ t('fct.contractors.on') }}</span>
      </label>
      <div class="space-y-3 ps-6">
        <p class="text-sm">{{ t('fct.contractors.help') }}</p>
        <p class="text-sm text-text-muted" data-test="fct-contractors-from">
          {{ fromWords }}
        </p>
        <div v-if="lists.marked.length" class="space-y-1">
          <h3 class="text-sm font-semibold">
            {{ t('fct.contractors.markedTitle') }}
          </h3>
          <ul class="space-y-1 text-sm">
            <li
              v-for="c in lists.marked"
              :key="c.party"
              :data-party="c.party"
              data-test="fct-contractors-marked"
            >
              <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span class="wrap-anywhere">{{ c.party }}</span>
                <Badge
                  v-if="c.withheldInPeriod"
                  variant="outline"
                  size="compact"
                  data-test="fct-contractors-withheld"
                  >{{ t('fct.contractors.withheldHere') }}</Badge
                >
              </span>
              <span class="block text-text-muted"
                >{{ termsWords(c) }}{{ ' '
                }}<RouterLink
                  v-if="undecided(c) && (c.marked || !viewer)"
                  :to="termsLink(c.party, period)"
                  class="link"
                  :aria-label="
                    t(
                      owner
                        ? 'fct.contractors.setTermsFor'
                        : 'fct.contractors.seeTermsFor',
                      { party: c.party }
                    )
                  "
                  :data-test="`fct-contractors-terms-${c.party}`"
                  >{{
                    t(
                      owner
                        ? 'fct.contractors.setTerms'
                        : 'fct.contractors.seeTerms'
                    )
                  }}</RouterLink
                ></span
              >
            </li>
          </ul>
        </div>
        <div v-if="lists.others.length" class="space-y-1">
          <h3 class="text-sm font-semibold">
            {{ t('fct.contractors.othersTitle') }}
          </h3>
          <div v-for="c in lists.others" :key="c.party" class="space-y-0.5">
            <label
              class="flex items-start gap-2 text-sm"
              :data-party="c.party"
              data-test="fct-contractors-other"
            >
              <input
                :ref="(el) => setBox(c.party, el)"
                type="checkbox"
                class="mt-1"
                :checked="ticked.has(c.party)"
                :disabled="!owner || !on"
                @change="
                toggle(c.party, ($event.target as HTMLInputElement).checked)
              "
              />
              <span>
                <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span class="wrap-anywhere">{{ c.party }}</span>
                  <Badge
                    v-if="c.withheldInPeriod"
                    variant="outline"
                    size="compact"
                    data-test="fct-contractors-withheld"
                    >{{ t('fct.contractors.withheldHere') }}</Badge
                  >
                </span>
                <span class="block text-text-muted">{{ termsWords(c) }}</span>
              </span>
            </label>
            <p v-if="undecided(c) && !viewer" class="pl-6 text-sm">
              <RouterLink
                :to="termsLink(c.party, period)"
                class="link"
                :aria-label="
                  t(
                    owner
                      ? 'fct.contractors.setTermsFor'
                      : 'fct.contractors.seeTermsFor',
                    { party: c.party }
                  )
                "
                :data-test="`fct-contractors-terms-${c.party}`"
                >{{
                  t(
                    owner
                      ? 'fct.contractors.setTerms'
                      : 'fct.contractors.seeTerms'
                  )
                }}</RouterLink
              >
            </p>
          </div>
        </div>
        <p
          v-if="source?.gone?.length"
          class="text-sm"
          data-test="fct-contractors-gone"
        >
          {{ t('fct.gone', { names: source.gone.join(', ') }) }}
        </p>
      </div>
      <p v-if="!owner" class="text-sm" data-test="fct-contractors-not-owner">
        {{ t('fct.notOwner') }}
      </p>
      <div v-else>
        <Button
          type="button"
          :aria-disabled="saving ? 'true' : undefined"
          data-test="fct-contractors-save"
          @click="save"
          >{{ t('fct.saveAndShow') }}</Button
        >
      </div>
      <div v-if="failed || refusal" ref="failedEl" tabindex="-1">
        <Alert tone="error" data-test="fct-contractors-save-failed">{{
          refusal || t('fct.saveFailed', { why: failed })
        }}</Alert>
      </div>
    </template>
    <!-- The live region stays mounted (open or one line); its text comes
         and goes, so it is announced. -->
    <p
      ref="statusEl"
      role="status"
      tabindex="-1"
      class="text-sm"
      :class="{ 'sr-only': !savedWords }"
    >
      <span v-if="savedWords" data-test="fct-contractors-saved">{{
        savedWords
      }}</span>
    </p>
  </section>
</template>
