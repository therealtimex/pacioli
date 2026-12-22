<script setup lang="ts">
/**
 * Issue 120, task gn1: the owner corrects, or removes, a Singapore
 * customer's wrong GST registration number (Product/UX's sketch,
 * team/task/gn1/PRODUCTUX-1.md: option A, one party, one column).
 *
 * - One read, `GET /api/view/party-gst-correction?party`: the number on
 *   record, the posted sales issued with it (newest first, at most 200),
 *   and what a change reaches.
 * - The order: the "now" line, the choice, "What this does" (follows the
 *   choice; a zero count is left out; the F5's flag, as an attention, only
 *   for Remove), the reason, the line above Confirm, Confirm.
 * - The write is the owner's audited settings call,
 *   `partyGstRegistrationCorrection {party, from, to}`. `from` is the number
 *   the page read: if it moved meanwhile, the page reads again, says so at
 *   the "now" line and keeps everything typed (Product/UX point 3).
 * - Done: an ok box in place of the form, naming the next step for the
 *   sales that keep the old number (point 4).
 * - The page is in OWNER_PAGES: a viewer and a named approver are sent
 *   elsewhere by the router, with its one-line notice.
 */
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useBackLink } from '../lib/backLink';
import { ownerAct } from '../lib/companies';
import { amt, day } from '../lib/format';
import {
  changeLines,
  emptyGstEntries,
  gstKept,
  GST_LISTED,
  GST_SHOWN,
  gstRefusal,
  gstSummary,
  gstToSend,
} from '../lib/partyGstCorrection';
import type {
  GstChoice,
  GstEntries,
  IssuedSale,
  PartyGstCorrectionView,
} from '../lib/partyGstCorrection';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { wholeNumbers } from '../lib/sgIdentifiers';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import PageHeader from './ui/PageHeader.vue';
import StateBlock from './ui/StateBlock.vue';
import Textarea from './ui/Textarea.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{ party?: string }>();
const router = useRouter();
const party = computed(() => props.party ?? '');

// Back to where it was opened; from the agent's link (a fresh page), the
// party's statement, where the party lives (Product/UX).
const { back } = useBackLink(() =>
  party.value
    ? {
        to: { name: 'party-statement', query: { party: party.value } },
        label: t('statement.title'),
      }
    : null
);

const view = useLoad<PartyGstCorrectionView>(async () => {
  const out = await api.view<{ partyGstCorrection: PartyGstCorrectionView }>(
    token(),
    'party-gst-correction',
    { party: party.value }
  );
  return out.partyGstCorrection;
});
const v = computed(() => view.data.value);
const now = computed(() => v.value?.party.gstRegistrationNumber ?? null);

const entries = reactive<GstEntries>(emptyGstEntries());
watch(
  entries,
  () => {
    if (party.value) gstKept.set(party.value, { ...entries });
  },
  { deep: true }
);

const sales = computed<IssuedSale[]>(() => v.value?.issuedWithNumber ?? []);
const notListed = computed(() =>
  Math.max(0, (v.value?.issuedWithNumberCount ?? 0) - sales.value.length)
);
const showAll = ref(false);
const shownSales = computed(() =>
  showAll.value ? sales.value : sales.value.slice(0, GST_SHOWN)
);

const changes = computed(() =>
  v.value && entries.choice ? changeLines(t, v.value, entries.choice) : []
);
const summary = computed(() =>
  now.value ? gstSummary(t, now.value, entries.choice, entries.number) : null
);
const total = (d: IssuedSale) => {
  const money = amt(d.total, d.currency);
  const own = session.company?.currency ?? null;
  return d.currency && d.currency !== own ? `${money} ${d.currency}` : money;
};

/* ---------------- sending ---------------- */

const tried = ref(false);
const sending = ref(false);
const numberError = ref('');
const error = ref('');
/** The number on record moved while the page was open. */
const moved = ref(false);
const done = ref<{
  to: string | null;
  from: string;
  kept: number;
  shape: boolean;
} | null>(null);

const missingChoice = computed(() => tried.value && !entries.choice);
const missingNumber = computed(
  () => tried.value && entries.choice === 'correct' && !entries.number.trim()
);
const missingReason = computed(() => tried.value && !entries.reason.trim());

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}

watch(
  () => entries.number,
  () => (numberError.value = '')
);

function choose(c: GstChoice) {
  entries.choice = c;
  numberError.value = '';
}

async function showAllRows() {
  // Focus stays on the button's place: the first row it showed.
  showAll.value = true;
  await focus(`pgc-sale-${GST_SHOWN}`);
}

async function confirm() {
  tried.value = true;
  error.value = '';
  numberError.value = '';
  if (missingChoice.value) return focus('pgc-choice-correct');
  if (missingNumber.value) return focus('pgc-number');
  if (missingReason.value) return focus('pgc-reason');
  const from = now.value;
  if (!from) return;
  const to = entries.choice === 'remove' ? null : gstToSend(entries.number);
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      partyGstRegistrationCorrection: { party: party.value, from, to },
      ...ownerAct(session.name, entries.reason),
    });
    const r = out.partyGstRegistrationCorrectionRequest;
    done.value = {
      to: r?.after.taxId ?? to,
      from,
      kept: r?.signedSales.length ?? v.value?.issuedWithNumberCount ?? 0,
      shape: r?.warning?.code === 'SG_PARTY_GST_NUMBER_SHAPE',
    };
    moved.value = false;
    tried.value = false;
    gstKept.delete(party.value);
    Object.assign(entries, emptyGstEntries());
    await focus('pgc-done');
  } catch (err) {
    const place = gstRefusal(err);
    if (place === 'moved' || place === 'none') {
      // Read again; keep everything typed (Product/UX point 3).
      await view.load();
      tried.value = false;
      moved.value = true;
      await focus('pgc-moved');
    } else if (place === 'same') {
      numberError.value = t('partyGst.error.same');
      await focus('pgc-number');
    } else if (place === 'number') {
      numberError.value = t('partyGst.error.number');
      await focus('pgc-number');
    } else {
      error.value = handleError(err);
    }
  } finally {
    sending.value = false;
  }
}

function goBack() {
  if (back.value) void router.push(back.value.to);
}

const state = computed(() =>
  view.loading.value && !v.value
    ? 'loading'
    : view.error.value && !v.value
    ? 'error'
    : 'ready'
);

Object.assign(entries, gstKept.get(party.value) ?? emptyGstEntries());
void view.load();
</script>

<template>
  <div class="max-w-2xl space-y-4" data-test="party-gst-correction">
    <PageHeader
      :back="back ?? undefined"
      :title="t('partyGst.title')"
      :intro="v?.party.name"
    />
    <StateBlock
      :state="state"
      :rows="5"
      :error="view.error.value"
      :on-retry="view.load"
    >
      <div v-if="v" class="space-y-4">
        <!-- The "now" fact line. -->
        <!-- Hidden once done: the ok box says the number now (PUX-2 S3-1). -->
        <p v-if="!done" class="break-words" data-test="pgc-now">
          <WholeText
            :text="
              now ? t('partyGst.now', { number: now }) : t('partyGst.nowNone')
            "
            :keep="wholeNumbers(now)"
          />
        </p>
        <Notice
          v-if="moved && !done"
          id="pgc-moved"
          level="attention"
          tabindex="-1"
          data-test="pgc-moved"
          >{{ t(now ? 'partyGst.moved' : 'partyGst.movedNone') }}</Notice
        >

        <!-- Done: an ok box in place of the form. -->
        <section
          v-if="done"
          class="pgc-done space-y-2"
          role="status"
          data-test="pgc-done-notice"
        >
          <h2
            id="pgc-done"
            tabindex="-1"
            class="text-lg font-semibold"
            data-test="pgc-done"
          >
            {{
              t(
                done.to
                  ? 'partyGst.done.headingCorrect'
                  : 'partyGst.done.headingRemove'
              )
            }}
          </h2>
          <p data-test="pgc-done-now">
            <WholeText
              :text="
                done.to
                  ? t('partyGst.done.now', { number: done.to })
                  : t('partyGst.done.nowNone', { party: v.party.name })
              "
              :keep="wholeNumbers(done.to)"
            />
          </p>
          <p v-if="done.shape" data-test="pgc-done-shape">
            {{ t('partyGst.done.shape') }}
          </p>
          <template v-if="done.kept">
            <p data-test="pgc-done-kept">
              <WholeText
                :text="
                  t('partyGst.done.kept', {
                    number: done.from,
                    count: done.kept,
                  })
                "
                :keep="wholeNumbers(done.from)"
              />
            </p>
            <p data-test="pgc-done-next">{{ t('partyGst.done.next') }}</p>
          </template>
          <Button v-if="back" data-test="pgc-back" @click="goBack">{{
            t('partyGst.done.back', { page: back.label })
          }}</Button>
        </section>

        <!-- No number on record: nothing to correct. -->
        <Notice v-else-if="!now" level="note" data-test="pgc-none">{{
          t('partyGst.noneNote')
        }}</Notice>

        <form
          v-else
          class="space-y-5"
          novalidate
          data-test="pgc-form"
          @submit.prevent="confirm"
        >
          <p class="text-sm" data-test="pgc-lead">{{ t('partyGst.lead') }}</p>

          <fieldset
            class="space-y-2"
            :aria-describedby="missingChoice ? 'pgc-choice-error' : undefined"
            data-test="pgc-choice"
          >
            <legend class="text-sm font-medium mb-1">
              {{ t('partyGst.choice') }}
            </legend>
            <FieldError
              v-if="missingChoice"
              id="pgc-choice-error"
              field="pgcChoice"
              >{{ t('partyGst.error.choice') }}</FieldError
            >
            <label class="radio break-words">
              <input
                id="pgc-choice-correct"
                type="radio"
                name="pgc-choice"
                value="correct"
                :checked="entries.choice === 'correct'"
                data-test="pgc-choice-correct"
                @change="choose('correct')"
              />
              <span class="min-w-0 flex-1">{{ t('partyGst.correct') }}</span>
            </label>
            <div
              v-if="entries.choice === 'correct'"
              class="space-y-1 pl-7"
              data-test="pgc-correct"
            >
              <Label for="pgc-number">{{ t('partyGst.number') }}</Label>
              <Input
                id="pgc-number"
                v-model="entries.number"
                autocomplete="off"
                maxlength="30"
                :aria-invalid="missingNumber || !!numberError"
                :aria-describedby="
                  missingNumber || numberError ? 'pgc-number-error' : undefined
                "
                data-test="pgc-number"
              />
              <FieldError
                v-if="missingNumber || numberError"
                id="pgc-number-error"
                field="pgcNumber"
                >{{ numberError || t('partyGst.error.empty') }}</FieldError
              >
            </div>
            <label class="radio break-words">
              <input
                type="radio"
                name="pgc-choice"
                value="remove"
                :checked="entries.choice === 'remove'"
                data-test="pgc-choice-remove"
                @change="choose('remove')"
              />
              <span class="min-w-0 flex-1">{{ t('partyGst.remove') }}</span>
            </label>
          </fieldset>

          <!-- What this does: follows the choice. -->
          <section
            v-if="entries.choice"
            class="space-y-3"
            aria-labelledby="pgc-effects"
            data-test="pgc-effects"
          >
            <h2 id="pgc-effects" class="text-base font-semibold">
              {{ t('partyGst.effects') }}
            </h2>
            <div class="space-y-1">
              <h3 class="text-sm font-medium">{{ t('partyGst.changes') }}</h3>
              <ul class="list-disc pl-5 text-sm space-y-1">
                <li v-for="c in changes" :key="c" data-test="pgc-change">
                  {{ c }}
                </li>
              </ul>
            </div>
            <Notice
              v-if="entries.choice === 'remove' && v.customerAccountingSales"
              level="attention"
              :title="
                t('partyGst.f5.title', { count: v.customerAccountingSales })
              "
              data-test="pgc-f5"
              >{{ t('partyGst.f5.body') }}</Notice
            >
            <div class="space-y-1" data-test="pgc-keeps">
              <h3 class="text-sm font-medium">{{ t('partyGst.keeps') }}</h3>
              <p v-if="v.issuedWithNumberCount" class="text-sm">
                <WholeText
                  :text="
                    t('partyGst.keepsLine', {
                      number: now ?? '',
                      count: v.issuedWithNumberCount,
                    })
                  "
                  :keep="wholeNumbers(now)"
                />
              </p>
              <p v-else class="text-sm" data-test="pgc-keeps-none">
                <WholeText
                  :text="t('partyGst.keepsNone', { number: now ?? '' })"
                  :keep="wholeNumbers(now)"
                />
              </p>
              <ul
                v-if="sales.length"
                class="pgc-sales text-sm"
                data-test="pgc-sales"
              >
                <li
                  v-for="(d, i) in shownSales"
                  :key="d.name"
                  class="pgc-sale"
                  data-test="pgc-sale"
                >
                  <p>
                    <router-link
                      :id="`pgc-sale-${i}`"
                      :to="{
                        name: 'document',
                        params: { schemaName: 'SalesInvoice', name: d.name },
                      }"
                      class="link font-medium whitespace-nowrap"
                      data-test="pgc-sale-link"
                      >{{ d.name }}</router-link
                    ><template v-if="d.isReturn"
                      >{{ ' '
                      }}<Badge
                        variant="outline"
                        size="compact"
                        data-test="pgc-sale-mark"
                        >{{ t('docType.SalesInvoice.return') }}</Badge
                      ></template
                    ><template v-if="d.invoiceNowPrepared"
                      >{{ ' '
                      }}<Badge
                        variant="outline"
                        size="compact"
                        data-test="pgc-sale-file"
                        >{{ t('partyGst.mark.prepared') }}</Badge
                      ></template
                    >
                  </p>
                  <p class="pgc-sale-when">
                    <span data-test="pgc-sale-date">{{
                      d.date ? day(d.date) : ''
                    }}</span
                    ><span class="pgc-narrow"> · </span
                    ><span class="pgc-narrow tabular-nums">{{ total(d) }}</span>
                  </p>
                  <p
                    class="pgc-sale-total tabular-nums"
                    data-test="pgc-sale-total"
                  >
                    {{ total(d) }}
                  </p>
                </li>
              </ul>
              <Button
                v-if="!showAll && sales.length > GST_SHOWN"
                variant="ghost"
                data-test="pgc-show-all"
                @click="showAllRows"
                >{{
                  t('gstF5.invoiceNowData.showAll', { count: sales.length })
                }}</Button
              >
              <p v-if="notListed" class="text-sm" data-test="pgc-not-listed">
                {{ t('partyGst.notListed', { count: GST_LISTED }) }}
              </p>
              <p
                v-if="v.issuedWithNumberCount"
                class="text-sm"
                data-test="pgc-fix-one"
              >
                {{ t('partyGst.fixOne') }}
              </p>
            </div>
          </section>

          <div class="space-y-1">
            <Label for="pgc-reason">{{ t('companies.act.reason') }}</Label>
            <Textarea
              id="pgc-reason"
              v-model="entries.reason"
              rows="2"
              :aria-invalid="missingReason"
              :aria-describedby="missingReason ? 'pgc-reason-error' : undefined"
              data-test="pgc-reason"
            />
            <FieldError
              v-if="missingReason"
              id="pgc-reason-error"
              field="pgcReason"
              >{{ t('credentials.reasonRequired') }}</FieldError
            >
          </div>

          <Alert v-if="error" tone="error" data-test="pgc-error">{{
            error
          }}</Alert>
          <div class="space-y-2">
            <p
              v-if="summary"
              id="pgc-summary"
              aria-live="polite"
              data-test="pgc-summary"
            >
              <WholeText
                :text="summary"
                :keep="wholeNumbers(now, gstToSend(entries.number))"
              />
            </p>
            <Button
              type="submit"
              :loading="sending"
              :aria-describedby="summary ? 'pgc-summary' : undefined"
              data-test="pgc-confirm"
              >{{
                t(
                  entries.choice === 'remove'
                    ? 'partyGst.confirmRemove'
                    : entries.choice === 'correct'
                    ? 'partyGst.confirmCorrect'
                    : 'partyGst.confirm'
                )
              }}</Button
            >
          </div>
        </form>
      </div>
    </StateBlock>
  </div>
</template>

<style scoped>
/* The kept sales: a compact table at 640 and up, two lines a row below
   (Product/UX). Plain CSS: this build has no arbitrary Tailwind values. */
.pgc-sale {
  padding-block: 0.25rem;
  line-height: 1.5rem;
}
.pgc-sale-when {
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}
.pgc-sale-total {
  display: none;
}
@media (min-width: 640px) {
  .pgc-sale {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(6.5rem, auto);
    column-gap: 1.5rem;
    align-items: baseline;
  }
  .pgc-sale-when {
    color: var(--color-text);
  }
  .pgc-narrow {
    display: none;
  }
  .pgc-sale-total {
    display: block;
    text-align: right;
  }
}
.pgc-done {
  margin-block: 0.5rem 1rem;
  padding: 1rem;
  border: 1px solid var(--color-status-success-border);
  border-radius: var(--radius-lg);
  background: var(--color-status-success-surface);
}
</style>
