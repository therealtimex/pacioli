<script setup lang="ts">
/**
 * issue 109 (task vn11; Product/UX vn11 ask 16, S2-1): which payment is
 * this tax for? A section of its own under the "no figures yet" box, never
 * inside it (the box is an alert: a live region, and a Notice holds one
 * action at most). The owner's only; nobody else sees it.
 *
 * - One fieldset per tax entry that can be linked: its legend is the entry
 *   (date, VAT and CIT), its link beside the legend. The choices are what
 *   saving accepts (`payment.linkQuestion`), this payment first, then the
 *   newest, each with its date and amount; "Neither / not sure" last, and
 *   chosen while nothing is saved (a radio group can't be emptied).
 * - One Save: one request per entry whose choice changed. A refusal after
 *   others were saved is said at its fieldset, with focus there, and names
 *   the ones saved; the page isn't read again then, so the refusal stays in
 *   view (reading would hide the section once this payment has figures).
 *   Saving again sends the rest; the saved ones come back unchanged.
 * - `change`: B's Change, the same fieldsets in place, for the entries
 *   linked to this payment; Cancel or Esc closes it, focus back on Change.
 * - Radios, not a select, at 390 too: the date and amount are how the owner
 *   recognises a payment; each whole label is a 44 px target and wraps.
 */
import { computed, nextTick, reactive, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { session, t } from '../lib/session';
import { amt, day } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import { ApiError } from '../lib/api';
import { NO_REASON_GIVEN } from '../lib/fctTerms';
import { payKey, type DocRef, type FctLinkEntry } from '../lib/fctReturn';
import {
  changedEntries,
  LINK_QUESTION_ID,
  NEITHER,
  outcomeOf,
  savedChoice,
  type LinkOutcome,
} from '../lib/fctTaxLink';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';

const props = defineProps<{
  party: string;
  /** This payment. */
  payment: DocRef;
  entries: FctLinkEntry[];
  currency: string;
  /** B's Change: in place, with Cancel; else the section under the box. */
  change?: boolean;
  /** What the last save said, kept across the page's reload. */
  notice?: { words: string; to?: DocRef; period?: string } | null;
}>();
const emit = defineEmits<{
  (e: 'saved', outcomes: LinkOutcome[]): void;
  (e: 'close'): void;
}>();

const ID = LINK_QUESTION_ID;
const idOf = (d: DocRef) =>
  `${ID}-${encodeURIComponent(payKey(d)).replace(/%/g, '_')}`;

const chosen = reactive<Record<string, string>>(
  Object.fromEntries(
    props.entries.map((e) => [payKey(e.withholding), savedChoice(e)])
  )
);
const sending = ref(false);
const same = ref(false);
/** A refusal: at its entry, with what was saved before it. */
/** A refusal, at its entry; `done`: what was saved before it. */
const refused = ref<{
  key: string;
  words: string;
  done: LinkOutcome[];
} | null>(null);
const many = computed(() => props.entries.length > 1);

const money = (v: string) => `${amt(v, props.currency)} ${props.currency}`;
const legendWords = (e: FctLinkEntry) =>
  t('fctReturn.link.entry', {
    date: day(e.withholding.date),
    vat: money(e.vat),
    cit: money(e.cit),
  });

async function focus(id: string) {
  await nextTick();
  if (typeof document === 'undefined') return;
  const el = document.getElementById(id);
  el?.scrollIntoView?.({ block: 'center' });
  el?.focus();
}
/** The chosen radio of an entry: where focus goes in it. */
const radioId = (e: FctLinkEntry, key: string) =>
  `${idOf(e.withholding)}-${key ? encodeURIComponent(key).replace(/%/g, '_') : 'neither'}`;

/**
 * The server refused one entry: the entry or the payment changed since the
 * page was read (all it offers is what saving accepts). Said in the page's
 * words; anything else as everywhere.
 */
function refusalWords(err: unknown, entry: string): string {
  const field =
    err instanceof ApiError
      ? String((err.details as { field?: string } | undefined)?.field ?? '')
      : '';
  return field.startsWith('fctTaxForPayment')
    ? t('fctReturn.link.refused', { entry })
    : handleError(err);
}
async function save() {
  if (sending.value) return;
  same.value = false;
  refused.value = null;
  const todo = changedEntries(props.entries, chosen);
  if (!todo.length) {
    same.value = true;
    return focus(`${ID}-same`);
  }
  sending.value = true;
  const done: LinkOutcome[] = [];
  try {
    for (const { entry, payment } of todo) {
      try {
        const out = await api.setApprovalSettings(token(), {
          fctTaxForPayment: {
            party: props.party,
            withholding: {
              schemaName: entry.withholding.schemaName,
              name: entry.withholding.name,
            },
            payment,
          },
          ...ownerAct(session.name, NO_REASON_GIVEN),
        });
        const r = out.fctTaxForPaymentRequest;
        if (r)
          done.push({
            ...outcomeOf(props.payment, entry.withholding, r),
            toDate: entry.choices.find(
              (c) => r.after && payKey(c) === payKey(r.after)
            )?.date,
          });
      } catch (err) {
        const saved = done.filter((d) => d.kind !== 'same');
        refused.value = {
          key: payKey(entry.withholding),
          done: saved,
          words: saved.length
            ? t('fctReturn.link.refusedAfter', {
                error: refusalWords(err, entry.withholding.name),
                names: saved.map((d) => d.withholding.name).join(', '),
              })
            : refusalWords(err, entry.withholding.name),
        };
        return focus(`${idOf(entry.withholding)}-refused`);
      }
    }
  } finally {
    sending.value = false;
  }
  if (done.every((d) => d.kind === 'same')) {
    same.value = true;
    return focus(`${ID}-same`);
  }
  emit('saved', done);
}
function close() {
  emit('close');
}
function onEsc(ev: KeyboardEvent) {
  if (!props.change) return;
  ev.preventDefault();
  close();
}
/** Change opens on the chosen radio. */
defineExpose({
  focusFirst: () => {
    const e = props.entries[0];
    if (e) void focus(radioId(e, chosen[payKey(e.withholding)] ?? NEITHER));
  },
});
</script>

<template>
  <section
    :id="change ? undefined : ID"
    :tabindex="change ? undefined : '-1'"
    class="space-y-3"
    :aria-labelledby="`${ID}-title`"
    data-test="fct-link-question"
  >
    <h2 v-if="!change" :id="`${ID}-title`" class="text-lg font-semibold">
      {{ t('fctReturn.link.title') }}
    </h2>
    <h3 v-else :id="`${ID}-title`" class="sr-only">
      {{ t('fctReturn.link.title') }}
    </h3>
    <Alert
      v-if="notice"
      :id="`${ID}-notice`"
      tone="ok"
      tabindex="-1"
      data-test="fct-link-notice"
      ><span>{{ notice.words }}</span
      ><template v-if="notice.to && notice.period"
        >{{ ' ' }}
        <router-link
          :to="{
            path: '/contractor-return',
            query: { period: notice.period, payment: payKey(notice.to) },
          }"
          class="link"
          data-test="fct-link-notice-to"
          >{{
            t('fctReturn.link.openOther', { name: notice.to.name })
          }}</router-link
        ></template
      ></Alert
    >
    <p v-if="!change" class="text-sm">{{ t('fctReturn.link.help') }}</p>
    <p
      v-if="!change"
      class="text-sm text-text-muted"
      data-test="fct-link-several"
    >
      {{ t('fctReturn.link.several') }}
    </p>
    <form
      class="space-y-4"
      novalidate
      :aria-labelledby="`${ID}-title`"
      data-test="fct-link-form"
      @submit.prevent="save"
      @keydown.esc="onEsc"
    >
      <fieldset
        v-for="e in entries"
        :id="idOf(e.withholding)"
        :key="payKey(e.withholding)"
        class="fct-link-group"
        :aria-describedby="
          refused?.key === payKey(e.withholding)
            ? `${idOf(e.withholding)}-refused`
            : undefined
        "
        :data-test="`fct-link-entry-${e.withholding.name}`"
      >
        <legend class="fct-link-legend font-semibold wrap-anywhere">
          {{ e.withholding.name }}
          <span class="font-normal">{{ legendWords(e) }}</span>
        </legend>
        <router-link
          :to="{
            name: 'document',
            params: {
              schemaName: e.withholding.schemaName,
              name: e.withholding.name,
            },
          }"
          class="link text-sm"
          :aria-label="
            t('fctReturn.link.openEntry', { name: e.withholding.name })
          "
          >{{ t('fctReturn.link.open') }}</router-link
        >
        <div class="fct-link-choices mt-2 space-y-1">
          <label
            v-for="(c, i) in e.choices"
            :key="payKey(c)"
            class="fct-link-choice"
            data-test="fct-link-choice"
          >
            <input
              :id="radioId(e, payKey(c))"
              type="radio"
              :name="idOf(e.withholding)"
              :value="payKey(c)"
              :checked="chosen[payKey(e.withholding)] === payKey(c)"
              :data-test="`fct-link-radio-${e.withholding.name}-${c.name}`"
              @change="chosen[payKey(e.withholding)] = payKey(c)"
              autocomplete="off"
            />
            <span class="min-w-0 flex-1">
              <span class="wrap-anywhere">{{ c.name }}</span
              ><template v-if="i === 0 && payKey(c) === payKey(payment)"
                >{{ ' '
                }}<strong>{{
                  t('fctReturn.link.thisPayment')
                }}</strong></template
              >
              <span class="block text-sm text-text-muted">
                {{
                  t('fctReturn.link.paid', {
                    date: day(c.date),
                    paid: money(c.paid),
                  })
                }}
              </span>
            </span>
          </label>
          <label class="fct-link-choice" data-test="fct-link-neither">
            <input
              :id="radioId(e, NEITHER)"
              type="radio"
              :name="idOf(e.withholding)"
              :value="NEITHER"
              :checked="chosen[payKey(e.withholding)] === NEITHER"
              :data-test="`fct-link-radio-${e.withholding.name}-neither`"
              @change="chosen[payKey(e.withholding)] = NEITHER"
              autocomplete="off"
            />
            <span class="min-w-0 flex-1">{{
              t(
                e.linkedTo
                  ? 'fctReturn.link.neitherNow'
                  : 'fctReturn.link.neither'
              )
            }}</span>
          </label>
        </div>
        <FieldError
          v-if="refused?.key === payKey(e.withholding)"
          :id="`${idOf(e.withholding)}-refused`"
          tabindex="-1"
          :field="`fct-link-${e.withholding.name}`"
          data-test="fct-link-refused"
          >{{ refused.words }}</FieldError
        >
        <!-- Product/UX ask 17 S3-1: the page's own reading, not the browser's. -->
        <Button
          v-if="refused?.key === payKey(e.withholding)"
          type="button"
          variant="outline"
          size="sm"
          class="mt-2"
          data-test="fct-link-read-again"
          @click="emit('saved', refused.done)"
          >{{ t('fctReturn.link.readAgain') }}</Button
        >
      </fieldset>
      <Alert
        v-if="same"
        :id="`${ID}-same`"
        tone="ok"
        tabindex="-1"
        data-test="fct-link-same"
        >{{ t('fctReturn.byMonth.same') }}</Alert
      >
      <div class="space-y-1">
        <div class="flex flex-col gap-2 sm:flex-row">
          <Button
            :id="`${ID}-save`"
            type="submit"
            variant="outline"
            class="w-full sm:w-auto"
            :loading="sending"
            data-test="fct-link-save"
            >{{
              t(many ? 'fctReturn.link.saveAll' : 'fctTerms.f.save')
            }}</Button
          >
          <Button
            v-if="change"
            type="button"
            variant="outline"
            class="w-full sm:w-auto"
            :disabled="sending"
            data-test="fct-link-cancel"
            @click="close"
            >{{ t('fctTerms.f.cancel') }}</Button
          >
        </div>
        <p class="text-sm text-text-muted">
          {{ t('fctReturn.link.postsNothing') }}
        </p>
      </div>
    </form>
  </section>
</template>

<style>
.fct-link-group {
  min-width: 0;
}
/* The entry's link beside its legend, which stays the fieldset's first
   child (PUX 16: beside, not inside). */
.fct-link-legend {
  float: left;
  margin-right: 0.75rem;
}
.fct-link-choices {
  clear: both;
}
.fct-link-choice {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  min-height: 2.75rem;
  padding: 0.5rem 0.25rem;
  cursor: pointer;
}
.fct-link-choice input {
  flex-shrink: 0;
  width: 1rem;
  height: 1rem;
  margin-top: 0.2rem;
  accent-color: var(--color-accent);
}
</style>
