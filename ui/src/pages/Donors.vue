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
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  donorYear,
  needsLetter,
  validValue,
  type DonorCheck,
  type DonorContribution,
  type DonorsView,
} from '../lib/donors';
import { ApiError, isTokenRefusal } from '../lib/api';
import { downloadBytes } from '../lib/download';
import { amt, day, today } from '../lib/format';
import { pdfBytes } from '../lib/print';
import { session, t } from '../lib/session';
import { viewFieldIssues } from '../lib/stock';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Skeleton from '../components/ui/Skeleton.vue';

usePageTitle(() => t('donors.title'));
const route = useRoute();
const router = useRouter();
const year = computed(() => donorYear(route.query.year, today()));
const form = ref({ year: year.value });
watch(year, (y) => (form.value = { year: y }));
function apply() {
  void router.replace({
    query: { ...route.query, year: form.value.year || undefined },
  });
}

const fieldErrors = ref<Record<string, string>>({});
const data = useLoad(async () => {
  fieldErrors.value = {};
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
    return null;
  }
});
onMounted(data.load);
watch(year, () => void data.load());

const check = computed(() => data.data.value?.check ?? null);
const missing = computed(() =>
  check.value
    ? [
        ...check.value.missingAcknowledgments.map((x) => ({ ...x, what: 'ack' })),
        ...check.value.missingDisclosures.map((x) => ({ ...x, what: 'disclosure' })),
      ]
    : []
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
const lineKey = (c: DonorContribution, row: string) => `${c.schemaName}:${c.name}:${row}`;
function edit(c: DonorContribution, row: string) {
  const l = c.lines.find((x) => x.row === row)!;
  editError.value = '';
  editing.value = {
    key: lineKey(c, row),
    value: l.value,
    description: l.description ?? '',
  };
}
async function saveValue(c: DonorContribution, row: string) {
  const e = editing.value;
  if (!e) return;
  if (!validValue(e.value)) {
    editError.value = t('donors.value.invalid');
    return;
  }
  // v2 (Product/UX S3 1): the letter describes what was given.
  if (Number(e.value) > 0 && !e.description.trim()) {
    editError.value = t('donors.value.needsDescription');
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
    editing.value = null;
    notice.value = t('donors.value.done', { document: c.name });
    await data.load();
  } catch (err) {
    editError.value = failed(err);
  } finally {
    busy.value = '';
  }
}
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="donors">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('donors.title') }}</h1>
      <p class="text-text-muted">{{ t('donors.intro') }}</p>
      <p>
        <Badge variant="warning" data-test="donors-preview">{{
          t('donors.preview')
        }}</Badge>
      </p>
    </div>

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

    <Alert v-if="data.error.value" tone="error">{{ data.error.value }}</Alert>
    <Alert v-if="sendError" tone="error" data-test="donors-error">{{
      sendError
    }}</Alert>
    <Alert v-if="notice" tone="ok" tabindex="-1" data-test="donors-notice">{{
      notice
    }}</Alert>
    <Skeleton
      v-if="data.loading.value && !data.data.value"
      :label="t('app.loading')"
      :lines="4"
    />

    <template v-if="data.data.value">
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
            {{
              m.what === 'ack'
                ? t('donors.check.needsAck')
                : t('donors.check.needsDisclosure', {
                    value: amt(m.valueInReturn),
                  })
            }}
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

      <EmptyState
        v-if="!data.data.value.donors.donors.length"
        data-test="donors-none"
      >
        {{ t('donors.none', { year }) }}
      </EmptyState>

      <Card
        v-for="d in data.data.value.donors.donors"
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
              >{{ t('donors.status.due') }}</Badge
            >
            <Badge
              v-else-if="d.lastAcknowledgment"
              variant="success"
              data-test="donor-status"
              >{{
                t('donors.status.sent', {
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
        <p class="text-sm text-text-muted">{{ t('donors.letterHelp') }}</p>
        <dl class="grid grid-cols-3 gap-2 text-sm" data-test="donor-totals">
          <div>
            <dt class="text-text-muted">{{ t('donors.col.amount') }}</dt>
            <dd class="tnum font-semibold">{{ amt(d.total) }}</dd>
          </div>
          <div>
            <dt class="text-text-muted">{{ t('donors.col.value') }}</dt>
            <dd class="tnum font-semibold">{{ amt(d.valueInReturn) }}</dd>
          </div>
          <div>
            <dt class="text-text-muted">{{ t('donors.col.deductible') }}</dt>
            <dd class="tnum font-semibold">{{ amt(d.deductible) }}</dd>
          </div>
        </dl>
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
        <div class="overflow-x-auto">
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
                    >
                      <div class="space-y-1">
                        <Label :for="`v-${l.row}`">{{
                          t('donors.value.label')
                        }}</Label>
                        <Input
                          :id="`v-${l.row}`"
                          v-model="editing.value"
                          inputmode="decimal"
                          size="sm"
                          class="tnum w-28"
                          :aria-invalid="!!editError"
                        />
                      </div>
                      <div class="space-y-1">
                        <Label :for="`d-${l.row}`">{{
                          t('donors.value.description')
                        }}</Label>
                        <Input
                          :id="`d-${l.row}`"
                          v-model="editing.description"
                          size="sm"
                          class="w-56"
                          :placeholder="t('donors.value.placeholder')"
                        />
                      </div>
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
                        @click="editing = null"
                        >{{ t('donors.value.cancel') }}</Button
                      >
                      <FieldError v-if="editError" field="value">{{
                        editError
                      }}</FieldError>
                    </form>
                    <span
                      v-else
                      class="flex flex-wrap items-center gap-2 text-text-muted"
                    >
                      {{ l.account }} ·
                      <span class="tnum">{{ amt(l.amount) }}</span>
                      <Button
                        size="sm"
                        variant="link"
                        type="button"
                        data-test="donor-value-edit"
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
            <li v-for="a in d.adjustments" :key="a.schemaName + a.name">
              <router-link :to="docTo(a.schemaName, a.name)" class="link id">{{
                a.name
              }}</router-link>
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
          </ul>
        </div>
        <div v-if="d.inKind.length" class="text-sm" data-test="donor-inkind">
          <h3 class="font-medium">{{ t('donors.inKind.title') }}</h3>
          <p class="text-text-muted">{{ t('donors.inKind.help') }}</p>
          <ul>
            <li v-for="c in d.inKind" :key="c.schemaName + c.name">
              <router-link :to="docTo(c.schemaName, c.name)" class="link id">{{
                c.name
              }}</router-link>
              · <span class="tnum">{{ day(c.date) }}</span>
            </li>
          </ul>
        </div>
      </Card>

      <p
        v-if="data.data.value.donors.unattributed.count"
        class="text-sm text-text-muted"
        data-test="donors-unattributed"
      >
        {{
          t('donors.unattributed', {
            count: String(data.data.value.donors.unattributed.count),
            total: amt(data.data.value.donors.unattributed.total),
          })
        }}
      </p>
    </template>
  </main>
</template>
