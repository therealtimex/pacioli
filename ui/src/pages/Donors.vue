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
  type DonorCheck,
  type DonorContribution,
  type DonorsView,
} from '../lib/donors';
import { ApiError, isTokenRefusal } from '../lib/api';
import { downloadBytes } from '../lib/download';
import { focusAfter } from '../lib/focusHeading';
import { amt, day, today } from '../lib/format';
import { pdfBytes } from '../lib/print';
import { session, t, tn } from '../lib/session';
import { refusalFocus, viewFieldIssues } from '../lib/fieldRefusal';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { errorWords } from '../lib/pageState';
import { reportsBack } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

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
const missing = computed(() => checkRows(check.value));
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
}) =>
  m.what === 'correct'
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

async function letter(party: string) {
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
          <ul v-else class="space-y-1" data-test="donors-check-list">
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
                v-if="needsLetter(check, d.party)"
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
                v-if="d.contributions.length"
                size="sm"
                variant="outline"
                :loading="busy === `letter:${d.party}`"
                data-test="donor-letter"
                @click="letter(d.party)"
                >{{ t('donors.letter') }}</Button
              >
            </div>
          </div>
          <!-- Issue 219: named before the letter is made; once a letter
               covers the gift, no more (Product/UX S3). -->
          <Notice
            v-for="c in d.contributions.filter(
              (x) => Number(x.writtenOff) > 0 && !x.acknowledged
            )"
            :key="`off-${c.name}`"
            level="attention"
            data-test="donor-written-off"
            >{{
              t('donors.writtenOff', {
                document: c.name,
                amount: amt(c.writtenOff!),
              })
            }}</Notice
          >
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
            v-if="d.contributions.some((c) => c.madeFor)"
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
