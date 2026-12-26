<script setup lang="ts">
/**
 * #91 (preview): donors and their acknowledgment letters (IRS Publication
 * 1771), for a calendar year. The check on top (contributions of 250 or
 * more with no letter, quid pro quo ones over 75 with no disclosure), then
 * each donor's contributions with the value of goods or services in return
 * and the deductible part.
 *
 * Two writes, on the approver surface, neither a posting nor an approval:
 * a line's value in return (POST /api/approvals/contribution-value) and a
 * donor's letter (POST /api/approvals/donor-letter: the PDF, recorded as
 * produced, so the check clears). The letter is US English only.
 *
 * Task ga4 (G3 area 3 part 2, issue 150): on the Report template.
 * PageHeader (back to Reports; the intro, and the Preview badge in its
 * status), not US a note, the Year form kept (Product/UX ask 4 Q3: the
 * books' first year isn't at hand for a select), the read in StateBlock
 * with no donors and nothing unattributed its empty state, the letter's
 * help a note, what the letter lacks an attention above the donors.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  checkRows,
  donorYear,
  isUs,
  letterToCorrect,
  needsLetter,
  overGift,
  validValue,
  type Donor,
  type DonorCheck,
  type DonorContribution,
  type DonorSettlementReview,
  type DonorsView,
} from '../lib/donors';
import { ApiError, isTokenRefusal } from '../lib/api';
import { downloadBytes } from '../lib/download';
import { focusAfter } from '../lib/focusHeading';
import { amt, day, today } from '../lib/format';
import { pdfBytes } from '../lib/print';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { refusalFocus, viewFieldIssues } from '../lib/fieldRefusal';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { errorWords } from '../lib/pageState';
import { reportsBack } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import CopyTag from '../components/CopyTag.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Textarea from '../components/ui/Textarea.vue';

usePageTitle(() => t('donors.title'));
const route = useRoute();
const router = useRouter();
const year = computed(() => donorYear(route.query.year, today()));
const form = ref({ year: year.value });
watch(year, (y) => (form.value = { year: y }));
function apply() {
  const query = { ...route.query, year: form.value.year || undefined };
  // Task vf1: a refusal of what the owner applied takes focus to its field
  // (the read follows the year: the same year reads nothing new).
  refusedFocus.applied(donorYear(query.year, today()) === year.value);
  void router.replace({ query });
}

// 91b (Product/UX S3 4): a US company's page, as the GST register is India's.
const us = computed(() => isUs(session.companyView?.country));
const fieldErrors = ref<Record<string, string>>({});
const refusedFocus = refusalFocus({ year: 'donors-year' }, fieldErrors);
const data = useLoad(async () => {
  fieldErrors.value = {};
  const moveFocus = refusedFocus.take();
  if (!us.value) return null;
  try {
    const [donors, check] = await Promise.all([
      api.view<{ donors: DonorsView }>(token(), 'donors', { year: year.value }),
      api.view<{ donorCheck: DonorCheck }>(token(), 'donor-check', {
        year: year.value,
      }),
    ]);
    return { donors: donors.donors, check: check.donorCheck };
  } catch (err) {
    const issues = viewFieldIssues(err);
    if (!issues) throw err;
    fieldErrors.value = issues;
    if (moveFocus) refusedFocus.focus();
    return null;
  }
});
onMounted(data.load);
watch([year, us], () => void data.load());
/**
 * The read as a StateBlock state. A year the view refuses (its field
 * error) reads nothing: no block, the error at the field.
 */
const block = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (data.error.value) return 'error';
  const d = data.data.value;
  if (!d) return data.loading.value ? 'loading' : 'ready';
  return !d.donors.donors.length && !d.donors.unattributed.count
    ? 'empty'
    : 'ready';
});

const check = computed(() => data.data.value?.check ?? null);
// 91b (Product/UX S4 1): one line per contribution.
const manualRows = computed(() =>
  checkRows(check.value).filter((row) => row.what === 'manual')
);
const missing = computed(() => {
  const heldParties = new Set(
    (check.value?.unresolvedSettlements ?? []).map((row) => row.party)
  );
  return checkRows(check.value).filter(
    (row) => row.what !== 'manual' && !heldParties.has(row.party)
  );
});
/**
 * Task vp1 (issue 154, Product/UX ga4 ask 4 S4-1): what a letter lacks
 * (the address, the EIN) is said only when a letter is due: the check lists
 * a contribution needing an acknowledgment or a disclosure (each donor's
 * "Letter due"). A year with nothing to send says nothing about letters.
 */
const letterMissing = computed(() =>
  missing.value.length ? data.data.value?.donors.letterMissing ?? [] : []
);
const checkText = (m: {
  what: string;
  valueInReturn: string;
  letterAmount?: string;
  letter?: string;
  amount: string;
}) =>
  m.what === 'manual'
    ? t('donors.check.manual', {
        letter: m.letter ?? '', prior: amt(m.letterAmount ?? '0'), current: amt(m.amount),
      })
    : m.what === 'correct'
    ? t('donors.check.toCorrect', { amount: amt(m.letterAmount ?? '0') })
    : m.what === 'ack'
    ? t('donors.check.needsAck')
    : t(
        m.what === 'ack-disclosure'
          ? 'donors.check.needsAckAndDisclosure'
          : 'donors.check.needsDisclosure',
        { value: amt(m.valueInReturn) }
      );

const docTo = (schemaName: string, name: string) => ({
  name: 'document',
  params: { schemaName, name },
});

const notice = ref('');
const sendError = ref('');
const busy = ref('');

const failed = (err: unknown) =>
  err instanceof ApiError && !isTokenRefusal(err) ? err.message : handleError(err);

// issue 220: a single settlement row is one choice for one gift. The same
// payment can appear on another gift with a different purpose.
const reviewRowsOf = (d: Donor) =>
  d.contributions.flatMap((c) =>
    (c.settlementReviews ?? []).map((review) => ({ gift: c, review }))
  );
const heldRowsOf = (d: Donor) =>
  reviewRowsOf(d).filter(({ review }) => review.purpose === 'unknown');
const held = (d: Donor) => heldRowsOf(d).length > 0;
const manualOf = (party: string) =>
  check.value?.lettersToCorrect?.find((row) => row.party === party && row.manualCorrection);
const hasPositiveGift = (d: Donor) =>
  d.contributions.some((c) => Number(c.amount) > 0);
const settlementChoices = ['processor_fee', 'forgiven'] as const;
const forgivenOf = (c: DonorContribution) =>
  (c.settlementReviews ?? [])
    .filter((r) => r.purpose === 'forgiven')
    .reduce((sum, r) => sum + Number(r.amount), 0)
    .toFixed(2);
const unresolvedOf = (d: Donor) =>
  d.contributions.reduce((sum, c) => sum + Number(c.unresolved ?? '0'), 0).toFixed(2);
const forgivenTotalOf = (d: Donor) =>
  d.contributions.reduce((sum, c) => sum + Number(forgivenOf(c)), 0).toFixed(2);
const reviewId = (gift: string, sourceType: string, row: string) =>
  `donor-review-${gift}-${sourceType}-${row}`;
const statusId = (gift: string, sourceType: string, row: string) =>
  `donor-review-status-${gift}-${sourceType}-${row}`;
const reviewButtonId = (gift: string, sourceType: string, row: string) =>
  `donor-review-button-${gift}-${sourceType}-${row}`;
const holdId = (party: string) => `donor-hold-${party}`;
function focusId(id: string) {
  void nextTick(() => {
    const target = document.getElementById(id);
    target?.scrollIntoView({ block: 'nearest' });
    target?.focus();
  });
}
function focusReview(gift: string, sourceType: string, row: string) {
  focusId(reviewId(gift, sourceType, row));
}
function focusFirstReview(d: Donor) {
  const first = heldRowsOf(d)[0];
  if (first)
    focusReview(first.gift.name, first.review.sourceType, first.review.sourceRow);
}

const settlementEditing = ref<{
  key: string;
  purpose: 'processor_fee' | 'forgiven' | null;
  evidence: string;
} | null>(null);
const settlementError = ref('');
const settlementField = ref<'purpose' | 'evidence' | 'sourceRow'>('purpose');
function openSettlement(c: DonorContribution, r: DonorSettlementReview) {
  const key = reviewId(c.name, r.sourceType, r.sourceRow);
  settlementError.value = '';
  settlementEditing.value = {
    key,
    purpose: r.purpose === 'unknown' ? null : r.purpose,
    evidence: r.evidence ?? '',
  };
  focusId(`${key}-processor_fee`);
}
function closeSettlement(c: DonorContribution, r: DonorSettlementReview) {
  settlementEditing.value = null;
  settlementError.value = '';
  focusId(reviewButtonId(c.name, r.sourceType, r.sourceRow));
}
function refuseSettlement(
  c: DonorContribution,
  r: DonorSettlementReview,
  field: 'purpose' | 'evidence' | 'sourceRow',
  message: string
) {
  settlementField.value = field;
  settlementError.value = message;
  focusId(
    field === 'sourceRow'
      ? reviewId(c.name, r.sourceType, r.sourceRow)
      : `${reviewId(c.name, r.sourceType, r.sourceRow)}-${field === 'purpose' ? 'processor_fee' : 'evidence'}`
  );
}
async function saveSettlement(
  c: DonorContribution,
  r: DonorSettlementReview,
  correction: 'unknown' | null = null
) {
  const edit = settlementEditing.value;
  if (!edit) return;
  const purpose = correction ?? edit.purpose;
  if (!purpose) {
    refuseSettlement(c, r, 'purpose', t('donors.settlement.choose'));
    return;
  }
  if (edit.evidence.trim().length < 3) {
    refuseSettlement(c, r, 'evidence', t('donors.settlement.needsEvidence'));
    return;
  }
  busy.value = `settlement:${edit.key}`;
  settlementError.value = '';
  try {
    await api.setDonorSettlementPurpose(token(), {
      invoice: r.invoice,
      sourceType: r.sourceType,
      sourceName: r.sourceName,
      sourceRow: r.sourceRow,
      purpose,
      evidence: edit.evidence.trim(),
      approverId: session.name,
      approverKind: 'human',
      reason: t('donors.settlement.reason'),
    });
    settlementEditing.value = null;
    await data.load();
    notice.value = t('donors.settlement.saved');
    focusId(statusId(c.name, r.sourceType, r.sourceRow));
  } catch (err) {
    const field =
      err instanceof ApiError
        ? (err.details as { field?: string } | undefined)?.field
        : undefined;
    refuseSettlement(
      c,
      r,
      field === 'evidence' ? 'evidence' : field === 'sourceRow' || field === 'invoice' ? 'sourceRow' : 'purpose',
      failed(err)
    );
  } finally {
    busy.value = '';
  }
}

async function letter(party: string) {
  const donor = data.data.value?.donors.donors.find((d) => d.party === party);
  if (donor && held(donor)) {
    focusId(holdId(party));
    return;
  }
  busy.value = `letter:${party}`;
  notice.value = '';
  sendError.value = '';
  try {
    const out = await api.donorLetter(token(), {
      party,
      year: Number(year.value),
      approverId: session.name,
      approverKind: 'human',
      reason: t('donors.letterReason', { year: year.value }),
    });
    downloadBytes(pdfBytes(out.letter.pdfBase64), out.letter.fileName);
    notice.value = t('donors.letterDone', { party, name: out.letter.acknowledgment });
    await data.load();
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=donors-notice]')?.focus();
  } catch (err) {
    sendError.value = failed(err);
  } finally {
    busy.value = '';
  }
}

// ---- A line's value in return ----
const editing = ref<{ key: string; value: string; description: string } | null>(null);
const editError = ref('');
/** 91b (Product/UX S3 2): the field the error is about, linked to it. */
const editField = ref<'value' | 'description'>('value');
const lineKey = (c: DonorContribution, row: string) => `${c.schemaName}:${c.name}:${row}`;
// 91b (Product/UX S3 2): focus into Value on open, to the field on a
// refusal, back to the row's button after Save, Cancel or Escape.
const valueId = (row: string) => `v-${row}`;
const descriptionId = (row: string) => `d-${row}`;
const buttonId = (row: string) => `ve-${row}`;
const errorId = (row: string) => `ve-err-${row}`;
const overId = (row: string) => `ve-over-${row}`;
function edit(c: DonorContribution, row: string) {
  const l = c.lines.find((x) => x.row === row)!;
  editError.value = '';
  editing.value = {
    key: lineKey(c, row),
    value: l.value,
    description: l.description ?? '',
  };
  void focusAfter(`#${valueId(row)}`);
}
function closeForm(row: string) {
  editing.value = null;
  editError.value = '';
  void focusAfter(`#${buttonId(row)}`);
}
function refuse(row: string, field: 'value' | 'description', text: string) {
  editField.value = field;
  editError.value = text;
  void focusAfter(`#${field === 'value' ? valueId(row) : descriptionId(row)}`);
}
async function saveValue(c: DonorContribution, row: string) {
  const e = editing.value;
  if (!e) return;
  if (!validValue(e.value)) {
    refuse(row, 'value', t('donors.value.invalid'));
    return;
  }
  // v2 (Product/UX S3 1): the letter describes what was given.
  if (Number(e.value) > 0 && !e.description.trim()) {
    refuse(row, 'description', t('donors.value.needsDescription'));
    return;
  }
  busy.value = `value:${e.key}`;
  try {
    await api.setContributionValue(token(), {
      schemaName: c.schemaName,
      name: c.name,
      row,
      value: e.value.trim(),
      description: e.description.trim() || null,
      approverId: session.name,
      approverKind: 'human',
      reason: t('donors.value.reason'),
    });
    notice.value = t('donors.value.done', { document: c.name });
    await data.load();
    closeForm(row);
  } catch (err) {
    const field =
      err instanceof ApiError &&
      (err.details as { field?: string } | undefined)?.field === 'description'
        ? 'description'
        : 'value';
    refuse(row, field, failed(err));
  } finally {
    busy.value = '';
  }
}
</script>

<template>
  <main class="donors p-3 sm:p-6 space-y-4" data-test="donors">
    <PageHeader
      :title="t('donors.title')"
      :intro="t('donors.intro')"
      :back="reportsBack()"
    >
      <template #status>
        <Badge variant="warning" data-test="donors-preview">{{
          t('donors.preview')
        }}</Badge>
      </template>
    </PageHeader>

    <Notice v-if="!us" level="note" data-test="donors-not-us">{{
      t('donors.notUs')
    }}</Notice>
    <form
      class="flex flex-wrap items-end gap-3"
      data-test="donors-form"
      novalidate
      @submit.prevent="apply"
    >
      <div class="space-y-1" data-field="year">
        <Label for="donors-year">{{ t('donors.year') }}</Label>
        <Input
          id="donors-year"
          v-model="form.year"
          type="number"
          inputmode="numeric"
          size="sm"
          class="tnum w-28"
          :aria-invalid="!!fieldErrors.year"
          data-test="donors-year"
        />
        <FieldError v-if="fieldErrors.year" field="year">{{
          fieldErrors.year
        }}</FieldError>
      </div>
      <Button variant="outline" size="sm" type="submit">{{
        t('period.apply')
      }}</Button>
    </form>

    <Alert v-if="sendError" tone="error" data-test="donors-error">{{
      sendError
    }}</Alert>
    <Alert v-if="notice" tone="ok" tabindex="-1" data-test="donors-notice">{{
      notice
    }}</Alert>
    <StateBlock
      v-if="us"
      :state="block"
      :rows="4"
      :error="errorWords(data.error.value)"
      retry-focus="block"
      @retry="data.load"
    >
      <template #empty
        ><span data-test="donors-none">{{
          t('donors.none', { year })
        }}</span></template
      >
      <!-- Product/UX (issue 219): StateBlock wraps its contents in a block of
           its own, so the page's space-y-4 doesn't reach them. -->
      <div v-if="data.data.value" class="space-y-4">
        <!-- The check (IRS Publication 1771). -->
        <Card class="p-4 space-y-2" data-test="donors-check">
          <h2 class="font-semibold">{{ t('donors.check.title') }}</h2>
          <p class="text-sm text-text-muted">{{ t('donors.check.help') }}</p>
          <p v-if="check?.ok" data-test="donors-check-ok">
            {{ t('donors.check.ok', { year }) }}
          </p>
          <ul v-if="!check?.ok && missing.length" class="space-y-1" data-test="donors-check-list">
            <li
              v-for="m in missing"
              :key="m.what + m.schemaName + m.name"
              :data-document="m.name"
              :data-what="m.what"
            >
              <span class="font-medium">{{ m.party }}</span>
              ·
              <router-link :to="docTo(m.schemaName, m.name)" class="link id">{{
                m.name
              }}</router-link>
              · <span class="tnum">{{ day(m.date) }}</span> ·
              <span class="tnum">{{ amt(m.amount) }}</span>
              —
              {{ checkText(m) }}
            </li>
          </ul>
          <div v-if="manualRows.length" class="space-y-1" data-test="donors-check-manual">
            <h3 class="font-medium">{{ t('donors.check.manualTitle') }}</h3>
            <ul class="space-y-1">
              <li v-for="m in manualRows" :key="m.schemaName + m.name" data-test="donors-check-manual-row">
                <span class="font-medium">{{ m.party }}</span> ·
                <router-link :to="docTo(m.schemaName, m.name)" class="link id">{{ m.name }}</router-link>
                — {{ checkText(m) }}
              </li>
            </ul>
          </div>
          <div
            v-if="check?.unresolvedSettlements?.length"
            class="space-y-1"
            data-test="donors-check-held"
          >
            <h3 class="font-medium">{{ t('donors.settlement.heldTitle') }}</h3>
            <p class="text-sm text-text-muted">{{ t('donors.settlement.heldCheck') }}</p>
            <ul class="space-y-1">
              <li
                v-for="m in check.unresolvedSettlements"
                :key="`${m.gift}:${m.sourceType}:${m.sourceRow}`"
                data-test="donors-check-hold-row"
              >
                <a
                  class="link"
                  :href="`#${reviewId(m.gift, m.sourceType, m.sourceRow)}`"
                  @click.prevent="focusReview(m.gift, m.sourceType, m.sourceRow)"
                >{{ m.party }} · {{ m.gift }} · {{ m.settlement }} ·
                  {{ amt(m.amount) }} — {{ t('donors.settlement.review') }}</a>
              </li>
            </ul>
          </div>
          <p
            v-if="check?.inKindNotChecked.length"
            class="text-sm text-text-muted"
            data-test="donors-inkind-note"
          >
            {{ t('donors.inKind.notChecked') }}
          </p>
        </Card>
        <!-- 91b (Product/UX S4 2): said once, under the check. -->
        <Notice level="note" data-test="donors-letter-help"
          >{{ t('donors.letterHelp') }} {{ t('donors.receivedOnly') }}</Notice
        >
        <!-- 91b (Product/UX S3 8): what the letter needs and the company lacks. -->
        <Notice
          v-if="letterMissing.length"
          level="attention"
          data-test="donors-letter-missing"
        >
          <!-- 91b v2 (Product/UX S4 1): one sentence, naming what is missing. -->
          {{
            t(
              letterMissing.length > 1
                ? 'donors.missing.both'
                : `donors.missing.${letterMissing[0]}`
            )
          }}
        </Notice>

        <EmptyState
          v-if="!data.data.value.donors.donors.length"
          data-test="donors-none"
        >
          {{ t('donors.none', { year }) }}
        </EmptyState>

        <Card
          v-for="(d, di) in data.data.value.donors.donors"
          :key="d.party"
          class="p-4 space-y-3"
          :data-party="d.party"
          data-test="donor"
        >
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 class="font-semibold break-words">{{ d.party }}</h2>
            <div class="flex flex-wrap items-center gap-2">
              <Badge
                v-if="held(d)"
                variant="warning"
                data-test="donor-status"
                >{{ t('donors.status.held') }}</Badge
              >
              <Badge
                v-else-if="manualOf(d.party)"
                variant="warning"
                data-test="donor-status"
                >{{ t('donors.status.manual') }}</Badge
              >
              <Badge
                v-else-if="needsLetter(check, d.party)"
                variant="warning"
                data-test="donor-status"
                >{{
                  t(
                    letterToCorrect(check, d.party)
                      ? 'donors.status.correct'
                      : 'donors.status.due'
                  )
                }}</Badge
              >
              <Badge
                v-else-if="d.lastAcknowledgment"
                variant="success"
                data-test="donor-status"
                >{{
                  // 91b v2 (Product/UX S4 4): a letter for what is now received
                  // no more (the gift is pledged again, or credited).
                  !d.contributions.length && d.lastAcknowledgment.total
                    ? t('donors.status.madeNothingNow', {
                        date: day(d.lastAcknowledgment.date),
                        amount: amt(d.lastAcknowledgment.total),
                      })
                    : t('donors.status.sent', {
                        date: day(d.lastAcknowledgment.date),
                      })
                }}</Badge
              >
              <Button
                v-if="held(d)"
                size="sm"
                variant="outline"
                data-test="donor-review-first"
                @click="focusFirstReview(d)"
                >{{ t('donors.settlement.review') }}</Button
              >
              <Button
                v-if="d.contributions.length"
                size="sm"
                variant="outline"
                :disabled="held(d) || !hasPositiveGift(d)"
                :aria-describedby="held(d) ? holdId(d.party) : undefined"
                :loading="busy === `letter:${d.party}`"
                data-test="donor-letter"
                @click="letter(d.party)"
                >{{ t('donors.letter') }}</Button
              >
              <CopyTag v-if="d.contributions.length" />
            </div>
          </div>
          <p
            v-if="held(d)"
            :id="holdId(d.party)"
            tabindex="-1"
            class="text-sm"
            data-test="donor-letter-held"
          >{{ t('donors.settlement.heldLetter') }}</p>
          <p v-if="manualOf(d.party)" class="text-sm" data-test="donor-manual-correction">
            {{ t('donors.settlement.manualCorrection', {
              gift: manualOf(d.party)?.name ?? '',
              letter: manualOf(d.party)?.letter ?? '',
              prior: amt(manualOf(d.party)?.letterAmount ?? '0'),
            }) }}
            {{ hasPositiveGift(d) ? t('donors.settlement.otherGifts') : '' }}
          </p>
          <!-- issue 220: one row per gift/settlement pair, outside the wide table. -->
          <section
            v-if="reviewRowsOf(d).length"
            class="space-y-2"
            data-test="donor-settlement-review"
          >
            <h3 class="font-semibold">{{ t('donors.settlement.title') }}</h3>
            <div
              v-for="{ gift, review } in reviewRowsOf(d)"
              :id="reviewId(gift.name, review.sourceType, review.sourceRow)"
              :key="`${gift.name}:${review.sourceType}:${review.sourceRow}`"
              tabindex="-1"
              class="rounded-md border p-3 space-y-2"
              data-test="donor-settlement-row"
              :data-gift="gift.name"
              :data-settlement="review.sourceName"
            >
              <p
                :id="statusId(gift.name, review.sourceType, review.sourceRow)"
                tabindex="-1"
                class="font-medium"
                data-test="donor-settlement-status"
              >{{ t(`donors.settlement.status.${review.purpose}`) }}</p>
              <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <div>
                  <dt class="text-text-muted">{{ t('donors.settlement.gift') }}</dt>
                  <dd><router-link :to="docTo(gift.schemaName, gift.name)" class="link id break-all">{{ gift.name }}</router-link>
                    · {{ day(gift.date) }}</dd>
                </div>
                <div>
                  <dt class="text-text-muted">{{ t('donors.settlement.source') }}</dt>
                  <dd><router-link :to="docTo(review.sourceType, review.sourceName)" class="link id break-all">{{ review.sourceName }}</router-link> · {{ day(review.date) }}</dd>
                </div>
                <div>
                  <dt class="text-text-muted">{{ t('donors.settlement.amount') }}</dt>
                  <dd class="tnum">{{ amt(review.amount) }}</dd>
                </div>
              </dl>
              <p v-if="review.evidence" class="text-sm" data-test="donor-settlement-evidence">
                {{ t('donors.settlement.evidenceShown', { evidence: review.evidence ?? '' }) }}
                <span class="text-text-muted"> · {{ review.setBy }} · {{ day(review.setAt?.slice(0, 10) ?? '') }}</span>
              </p>
              <Button
                v-if="isOwnerSignIn()"
                :id="reviewButtonId(gift.name, review.sourceType, review.sourceRow)"
                size="sm"
                variant="outline"
                data-test="donor-settlement-button"
                @click="openSettlement(gift, review)"
                >{{ t(review.purpose === 'unknown' ? 'donors.settlement.review' : 'donors.settlement.change') }}</Button
              >
              <p v-else class="text-sm text-text-muted">{{ t('donors.settlement.ownerOnly') }}</p>
              <form
                v-if="settlementEditing?.key === reviewId(gift.name, review.sourceType, review.sourceRow)"
                class="space-y-3 max-w-xl"
                novalidate
                data-test="donor-settlement-form"
                @submit.prevent="saveSettlement(gift, review)"
                @keydown.esc.prevent="closeSettlement(gift, review)"
              >
                <fieldset class="space-y-2" :aria-invalid="settlementField === 'purpose' && !!settlementError">
                  <legend class="text-sm font-medium">{{ t('donors.settlement.question', { amount: amt(review.amount) }) }}</legend>
                  <label v-for="purpose in settlementChoices" :key="purpose" class="flex items-start gap-2 text-sm">
                    <input
                      :id="`${reviewId(gift.name, review.sourceType, review.sourceRow)}-${purpose}`"
                      v-model="settlementEditing.purpose"
                      type="radio"
                      :name="`${reviewId(gift.name, review.sourceType, review.sourceRow)}-purpose`"
                      :value="purpose"
                    />
                    <span>{{ t(`donors.settlement.choice.${purpose}`) }}</span>
                  </label>
                  <FieldError v-if="settlementField === 'purpose' && settlementError" field="purpose">{{ settlementError }}</FieldError>
                </fieldset>
                <div class="space-y-1" data-field="evidence">
                  <Label :for="`${reviewId(gift.name, review.sourceType, review.sourceRow)}-evidence`">{{ t('donors.settlement.evidence') }}</Label>
                  <Textarea
                    :id="`${reviewId(gift.name, review.sourceType, review.sourceRow)}-evidence`"
                    v-model="settlementEditing.evidence"
                    class="w-full"
                    :aria-invalid="settlementField === 'evidence' && !!settlementError"
                  />
                  <p class="text-xs text-text-muted">{{ t('donors.settlement.evidenceHelp') }}</p>
                  <FieldError v-if="settlementField === 'evidence' && settlementError" field="evidence">{{ settlementError }}</FieldError>
                </div>
                <FieldError v-if="settlementField === 'sourceRow' && settlementError" field="sourceRow">{{ settlementError }}</FieldError>
                <div class="flex flex-wrap gap-2">
                  <Button type="submit" size="sm" :loading="busy === `settlement:${settlementEditing.key}`">{{ t('donors.value.save') }}</Button>
                  <Button type="button" size="sm" variant="outline" @click="closeSettlement(gift, review)">{{ t('donors.value.cancel') }}</Button>
                </div>
                <Button
                  v-if="review.purpose !== 'unknown'"
                  type="button"
                  size="sm"
                  variant="link"
                  data-test="donor-settlement-unknown"
                  @click="saveSettlement(gift, review, 'unknown')"
                  >{{ t('donors.settlement.markUnknown') }}</Button
                >
              </form>
            </div>
          </section>
          <!-- 91b (Product/UX S4 7): an in-kind-only donor has no cash totals.
             v3 (Product/UX, v0.4.6 check): the headline is the letter's. -->
          <div
            v-if="d.contributions.length || d.adjustments.length"
            class="space-y-1"
          >
            <div data-test="donor-totals">
              <p :id="`in-letter-${di}`" class="text-sm text-text-muted">
                {{ t('donors.inLetter') }}
              </p>
              <dl
                class="grid grid-cols-3 gap-2 text-sm"
                :aria-labelledby="`in-letter-${di}`"
              >
                <div>
                  <dt class="text-text-muted">{{ t('donors.col.amount') }}</dt>
                  <dd class="tnum font-semibold">
                    {{ amt((d.letter ?? d).total) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-text-muted">{{ t('donors.col.value') }}</dt>
                  <dd class="tnum font-semibold">
                    {{ amt((d.letter ?? d).valueInReturn) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-text-muted">
                    {{ t('donors.col.deductible') }}
                  </dt>
                  <dd class="tnum font-semibold">
                    {{ amt((d.letter ?? d).deductible) }}
                  </dd>
                </div>
              </dl>
            </div>
            <p v-if="Number(unresolvedOf(d)) > 0" class="text-sm" data-test="donor-unresolved-total">
              {{ t('donors.settlement.unresolvedTotal', { amount: amt(unresolvedOf(d)) }) }}
            </p>
            <p v-if="Number(forgivenTotalOf(d)) > 0" class="text-sm text-text-muted" data-test="donor-forgiven-total">
              {{ t('donors.settlement.forgivenTotal', { amount: amt(forgivenTotalOf(d)) }) }}
            </p>
            <p
              v-if="d.letter && d.letter.total !== d.total"
              class="text-sm"
              data-test="donor-net-received"
            >
              {{
                t('donors.netReceived', {
                  year: String(year),
                  amount: amt(d.total),
                })
              }}
            </p>
          </div>
          <!-- v2 addendum (lead): invoiced but not yet paid: no letter line. -->
          <div
            v-if="d.pledged && d.pledged !== '0.00'"
            class="text-sm"
            data-test="donor-pledged"
          >
            <p>
              {{ t('donors.pledged') }}:
              <span class="tnum font-semibold">{{ amt(d.pledged) }}</span>
            </p>
            <p class="text-text-muted">{{ t('donors.pledgedHelp') }}</p>
            <ul v-if="d.pledges?.length">
              <li v-for="pl in d.pledges" :key="pl.schemaName + pl.name">
                <router-link
                  :to="docTo(pl.schemaName, pl.name)"
                  class="link id"
                  >{{ pl.name }}</router-link
                >
                · <span class="tnum">{{ day(pl.date) }}</span> ·
                <span class="tnum">{{ amt(pl.pledged) }}</span>
              </li>
            </ul>
          </div>
          <!-- Issue 219: a letter sent keeps its figures; how to correct it. -->
          <p
            v-if="d.contributions.some((c) => c.madeFor && Number(c.amount) > 0)"
            class="text-sm"
            data-test="donor-changed-how"
          >
            {{ t('donors.changedHow') }}
          </p>
          <div v-if="d.contributions.length" class="overflow-x-auto">
            <table class="tbl tbl-cards" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('donors.col.document') }}</th>
                  <th role="columnheader">{{ t('donors.col.date') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('donors.col.amount') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('donors.col.value') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('donors.col.deductible') }}
                  </th>
                  <th role="columnheader">{{ t('donors.col.letter') }}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <template
                  v-for="c in d.contributions"
                  :key="c.schemaName + c.name"
                >
                  <tr
                    role="row"
                    :data-document="c.name"
                    data-test="donor-contribution"
                  >
                    <td role="cell">
                      <router-link
                        :to="docTo(c.schemaName, c.name)"
                        class="link id whitespace-nowrap"
                        >{{ c.name }}</router-link
                      >
                    </td>
                    <td
                      role="cell"
                      class="tnum whitespace-nowrap"
                      :data-label="t('donors.col.date')"
                    >
                      {{ day(c.date) }}
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('donors.col.amount')"
                    >
                      {{ amt(c.amount) }}
                      <span v-if="Number(c.unresolved ?? '0') > 0" class="block text-xs" data-test="donor-contribution-unresolved">{{ t('donors.settlement.unresolvedLine', { amount: amt(c.unresolved ?? '0') }) }}</span>
                      <span v-if="Number(forgivenOf(c)) > 0" class="block text-xs text-text-muted" data-test="donor-contribution-forgiven">{{ t('donors.settlement.forgivenLine', { amount: amt(forgivenOf(c)) }) }}</span>
                      <!-- v2: credit notes against this gift, taken off it. -->
                      <span
                        v-for="r in c.returns ?? []"
                        :key="r.name"
                        class="block text-xs text-text-muted"
                        data-test="donor-return"
                        >{{
                          t('donors.lessReturn', {
                            document: r.name,
                            amount: amt(r.amount),
                          })
                        }}</span
                      >
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('donors.col.value')"
                    >
                      {{ amt(c.valueInReturn) }}
                      <span
                        v-if="c.description"
                        class="block text-xs text-text-muted"
                        >{{ c.description }}</span
                      >
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('donors.col.deductible')"
                    >
                      {{ amt(c.deductible) }}
                    </td>
                    <td role="cell" :data-label="t('donors.col.letter')">
                      {{
                        c.acknowledged
                          ? t('donors.acknowledged.yes')
                          : c.madeFor
                          ? t('donors.acknowledged.changed', {
                              amount: amt(c.madeFor.amount),
                            })
                          : t('donors.acknowledged.no')
                      }}
                    </td>
                  </tr>
                  <tr
                    v-for="l in c.lines"
                    :key="l.row"
                    role="row"
                    class="text-sm"
                    data-test="donor-line"
                  >
                    <td role="cell" colspan="6">
                      <form
                        v-if="editing?.key === lineKey(c, l.row)"
                        class="flex flex-wrap items-end gap-2"
                        novalidate
                        data-test="donor-value-form"
                        @submit.prevent="saveValue(c, l.row)"
                        @keydown.escape.prevent.stop="closeForm(l.row)"
                      >
                        <div class="space-y-1">
                          <Label :for="`v-${l.row}`">{{
                            t('donors.value.label')
                          }}</Label>
                          <Input
                            :id="valueId(l.row)"
                            v-model="editing.value"
                            inputmode="decimal"
                            size="sm"
                            class="tnum w-28"
                            :aria-invalid="!!editError && editField === 'value'"
                            :aria-describedby="
                              [
                                editError && editField === 'value'
                                  ? errorId(l.row)
                                  : '',
                                overGift(editing.value, l.amount)
                                  ? overId(l.row)
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' ') || undefined
                            "
                          />
                        </div>
                        <div class="space-y-1">
                          <Label :for="`d-${l.row}`">{{
                            t('donors.value.description')
                          }}</Label>
                          <Input
                            :id="descriptionId(l.row)"
                            v-model="editing.description"
                            size="sm"
                            class="w-56"
                            :placeholder="t('donors.value.placeholder')"
                            :aria-invalid="
                              !!editError && editField === 'description'
                            "
                            :aria-describedby="
                              editError && editField === 'description'
                                ? errorId(l.row)
                                : undefined
                            "
                          />
                        </div>
                        <!-- 91b (Product/UX S4 5): a typo's warning, not a refusal. -->
                        <span
                          v-if="overGift(editing.value, l.amount)"
                          :id="overId(l.row)"
                          class="text-xs text-text-muted"
                          data-test="donor-value-over"
                          >{{ t('donors.value.overGift') }}</span
                        >
                        <Button
                          size="sm"
                          type="submit"
                          :loading="busy === `value:${editing.key}`"
                          >{{ t('donors.value.save') }}</Button
                        >
                        <Button
                          size="sm"
                          variant="ghost"
                          type="button"
                          data-test="donor-value-cancel"
                          @click="closeForm(l.row)"
                          >{{ t('donors.value.cancel') }}</Button
                        >
                        <FieldError
                          v-if="editError"
                          :id="errorId(l.row)"
                          :field="editField"
                          >{{ editError }}</FieldError
                        >
                      </form>
                      <span
                        v-else
                        class="
                          flex flex-wrap
                          items-center
                          gap-2
                          text-text-muted
                        "
                      >
                        {{ l.account }} ·
                        <span class="tnum">{{ amt(l.amount) }}</span>
                        <span
                          v-if="overGift(l.value, l.amount)"
                          class="text-xs"
                          data-test="donor-value-over"
                          >{{ t('donors.value.overGift') }}</span
                        >
                        <Button
                          :id="buttonId(l.row)"
                          size="sm"
                          variant="link"
                          type="button"
                          data-test="donor-value-edit"
                          :aria-label="
                            t('donors.value.editFor', { document: c.name })
                          "
                          @click="edit(c, l.row)"
                          >{{ t('donors.value.edit') }}</Button
                        >
                      </span>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
          <div
            v-if="d.adjustments.length"
            class="text-sm"
            data-test="donor-adjustments"
          >
            <h3 class="font-medium">{{ t('donors.adjustments') }}</h3>
            <p class="text-text-muted">{{ t('donors.adjustmentsHelp') }}</p>
            <ul>
              <template v-for="a in d.adjustments" :key="a.schemaName + a.name">
                <!-- 91b v2 (Product/UX S3 1): a later year's credit note on an
                 earlier gift names the credit note, not the gift. -->
                <template v-if="a.laterYear">
                  <li
                    v-for="r in a.laterYear.creditNotes"
                    :key="r.schemaName + r.name"
                    data-test="donor-later-credit-note"
                  >
                    <router-link
                      :to="docTo(r.schemaName, r.name)"
                      class="link id"
                      >{{ r.name }}</router-link
                    >
                    · <span class="tnum">{{ day(r.date) }}</span> ·
                    <!-- One text: the sentence opens with its own comma. -->
                    <span class="tnum">{{
                      amt(r.amount) +
                      t('donors.laterCreditNote', {
                        gift: a.laterYear.gift,
                        year: String(a.laterYear.giftYear),
                      })
                    }}</span>
                  </li>
                </template>
                <li v-else>
                  <router-link
                    :to="docTo(a.schemaName, a.name)"
                    class="link id"
                    >{{ a.name }}</router-link
                  >
                  · <span class="tnum">{{ day(a.date) }}</span> ·
                  <span class="tnum">{{ amt(a.amount) }}</span>
                  <template v-if="a.returnedInFull">
                    ·
                    {{ t('donors.returnedInFull') }}
                    <router-link
                      v-for="r in a.returns"
                      :key="r.name"
                      :to="docTo(r.schemaName, r.name)"
                      class="link id"
                      >{{ r.name }}</router-link
                    >
                  </template>
                  <!-- v2 (lead): a refund the books can't tie to one gift is
                   not in the letter; say so beside it. -->
                  <span
                    v-else
                    class="block text-text-muted"
                    data-test="donor-adjustment-note"
                    >{{ t('donors.notInLetter') }}</span
                  >
                </li>
              </template>
            </ul>
          </div>
          <div v-if="d.inKind.length" class="text-sm" data-test="donor-inkind">
            <h3 class="font-medium">{{ t('donors.inKind.title') }}</h3>
            <p class="text-text-muted">{{ t('donors.inKind.help') }}</p>
            <ul>
              <li v-for="c in d.inKind" :key="c.schemaName + c.name">
                <router-link
                  :to="docTo(c.schemaName, c.name)"
                  class="link id"
                  >{{ c.name }}</router-link
                >
                · <span class="tnum">{{ day(c.date) }}</span>
              </li>
            </ul>
          </div>
        </Card>

        <!-- 91b (Product/UX S3 6): the entries, as links, and what to do. -->
        <div
          v-if="data.data.value.donors.unattributed.count"
          class="text-sm text-text-muted space-y-1"
          data-test="donors-unattributed"
        >
          <p>
            {{
              tn(
                'donors.unattributed',
                data.data.value.donors.unattributed.count,
                { total: amt(data.data.value.donors.unattributed.total) }
              )
            }}
          </p>
          <ul v-if="data.data.value.donors.unattributed.entries?.length">
            <li
              v-for="e in data.data.value.donors.unattributed.entries"
              :key="e.schemaName + e.name"
            >
              <router-link :to="docTo(e.schemaName, e.name)" class="link id">{{
                e.name
              }}</router-link>
              · <span class="tnum">{{ day(e.date) }}</span> ·
              <span class="tnum">{{ amt(e.amount) }}</span>
            </li>
          </ul>
          <p>{{ t('donors.unattributedHow') }}</p>
        </div>
      </div>
    </StateBlock>
  </main>
</template>
