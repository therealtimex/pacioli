<script setup lang="ts">
/**
 * ui r162 (issue 100 P5; words: team/ui-dev/words-r162.md with Product/UX's
 * notes): a partnership's partners card in Settings, as the S corporation
 * card (ui r156):
 * - the partners today (type, shares of profit and of losses, since when)
 *   and who left; the changes in force, latest first, in the server's
 *   English words (Product/UX Q1: no rows per change yet); the latest can
 *   be withdrawn;
 * - the owner records one change: every partner from a day, the shares
 *   adding up to 100%, checked here first in the owner's language
 *   (core r115 judges: POST /api/approvals/settings `partnerShares`).
 * Every write is the owner's, with a reason, recorded. With `owner` false
 * the card shows no forms, as a guard (only the owner opens Settings).
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { mergeNames, partySuggester } from '../lib/partySuggest';
import { ownerAct } from '../lib/companies';
import { day, num, today as todayIso } from '../lib/format';
import type { PartnersSettings } from '../lib/api';
import {
  PARTNER_TYPES,
  WHOLE,
  emptyRow,
  latestFrom,
  namesOf,
  partnersRefusal,
  partnersWrite,
  percentNumber,
  rowIssues,
  rowsFrom,
  serverSentence,
  totals,
  typeInKey,
  typeKey,
} from '../lib/partners';
import type { PartnerRow } from '../lib/partners';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  /** The settings' partners. */
  partners: PartnersSettings;
  /** The owner's sign-in: the forms; anyone else reads. */
  owner: boolean;
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const today = computed(() => props.partners.partners);
const changes = computed(() => props.partners.changes);
/**
 * ui r165 (core r123, Product/UX words-r123 Q1): the capital rule, once
 * under the list, only when a change in it has someone leaving.
 */
const someoneLeft = computed(() =>
  changes.value.some((c) => (c.left ?? []).length > 0)
);
type ChangeShare = NonNullable<
  PartnersSettings['changes'][number]['partners']
>[number];
/** One partner's line in a change, the percentages as the session writes them. */
const shareLine = (p: ChangeShare) =>
  p.profitPercent === p.lossPercent
    ? t('partners.change.share', {
        party: p.party,
        type: t(typeInKey(p.partnerType)),
        percent: shown(p.profitPercent),
      })
    : t('partners.change.shares', {
        party: p.party,
        type: t(typeInKey(p.partnerType)),
        profit: shown(p.profitPercent),
        loss: shown(p.lossPercent),
      });
const latest = computed(() => latestFrom(props.partners));
/** Product/UX S3-1: with no partners yet, there is nothing to change. */
const first = computed(() => !today.value.length && !changes.value.length);
const names = computed(() => namesOf(props.partners));
/**
 * ui r180 (Product/UX r156 S3-3): the company's parties too, as the owner
 * types a name (lib/partySuggest); the card's own names first.
 */
const found = partySuggester(
  async (text) => (await api.partyNames(token(), text)).parties?.names ?? []
);
onBeforeUnmount(found.stop);
const suggested = computed(() => mergeNames(names.value, found.names.value));
const pct = (h: number) =>
  t('sCorp.shareholders.pct', { percent: num(h / 100) });
const shown = (server: string) =>
  t('sCorp.shareholders.pct', { percent: num(percentNumber(server)) });

/* ---- what the card last did, said beside the form that did it ---- */
const notice = ref('');
const noticeAt = ref<'record' | 'withdraw' | null>(null);
async function said(at: 'record' | 'withdraw', words: string) {
  notice.value = words;
  noticeAt.value = at;
  if (at === 'record') open.value = false;
  emit('saved');
  await focus('partners-notice');
}
async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}

/* ---- record the partners, or a change of them ---- */
const open = ref(false);
const rows = ref<PartnerRow[]>(rowsFrom(props.partners));
const date = ref('');
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');
/** The server's English words (the closed year, not a partnership). */
const errorEn = ref(false);
const issues = computed(() => rowIssues(rows.value));
const sums = computed(() => totals(rows.value));
const notWhole = computed(() => {
  const s = sums.value;
  if (!s) return null;
  if (s.profit !== WHOLE)
    return t('partners.record.notWhole', {
      which: t('partners.record.ofProfit'),
      total: pct(s.profit),
    });
  if (s.losses !== WHOLE)
    return t('partners.record.notWhole', {
      which: t('partners.record.ofLosses'),
      total: pct(s.losses),
    });
  return null;
});
/** Product/UX Q2: out of order is caught here, before sending. */
const dateIssue = computed(() =>
  !date.value
    ? t('partners.record.fromMissing')
    : latest.value && date.value <= latest.value
    ? t('partners.record.afterLatest', { date: day(latest.value) })
    : null
);

async function openForm() {
  rows.value = rowsFrom(props.partners);
  date.value = first.value ? '' : todayIso();
  open.value = true;
  notice.value = '';
  await focus('partners-date');
}
async function closeForm() {
  open.value = false;
  tried.value = false;
  error.value = '';
  await focus('partners-open-record');
}
function setType(i: number, v: string) {
  const type = PARTNER_TYPES.find((k) => k === v);
  if (type) rows.value[i].partnerType = type;
}
async function addRow() {
  rows.value = [...rows.value, emptyRow()];
  await focus(`partners-party-${rows.value.length - 1}`);
}
async function removeRow(i: number) {
  rows.value = rows.value.filter((_, j) => j !== i);
  await focus(`partners-party-${Math.min(i, rows.value.length - 1)}`);
}

function firstBad(): string | null {
  if (dateIssue.value) return 'partners-date';
  for (const [i, x] of issues.value.entries()) {
    if (x.party) return `partners-party-${i}`;
    if (x.profit) return `partners-profit-${i}`;
    if (x.losses) return `partners-losses-${i}`;
  }
  if (notWhole.value) return 'partners-totals';
  if (!reason.value.trim()) return 'partners-reason';
  return null;
}

async function record() {
  tried.value = true;
  error.value = '';
  notice.value = '';
  const bad = firstBad();
  if (bad) return focus(bad);
  const sent = rows.value.map((r) => ({ ...r }));
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      partnerShares: { date: date.value, partners: partnersWrite(sent) },
      ...ownerAct(session.name, reason.value),
    });
    const r = out.partnerSharesRequest;
    tried.value = false;
    reason.value = '';
    if (!(r?.changed ?? out.changed))
      return said('record', t('settings.unchanged'));
    said(
      'record',
      [
        t('partners.saved.recorded', {
          date: day(date.value),
          id: r?.actionId ?? out.actionId ?? '',
        }),
        ...(r?.left ?? []).map((l) =>
          t('partners.saved.left', { party: l.party, date: day(l.lastDay) })
        ),
      ].join(' ')
    );
  } catch (err) {
    const words = partnersRefusal(err, t, sent);
    const en = words ? null : serverSentence(err);
    errorEn.value = en !== null;
    error.value = words ?? en ?? handleError(err);
    await focus('partners-record-error');
  } finally {
    sending.value = false;
  }
}

/* ---- withdraw the latest change ---- */
const withdrawing = ref<string | null>(null);
const wReason = ref('');
const wTried = ref(false);
const wError = ref('');
const wErrorEn = ref(false);
async function askWithdraw(change: string) {
  withdrawing.value = change;
  wReason.value = '';
  wTried.value = false;
  wError.value = '';
  notice.value = '';
  await focus('partners-withdraw-reason');
}
async function withdraw() {
  const c = changes.value.find((x) => x.change === withdrawing.value);
  if (!c) return;
  wTried.value = true;
  wError.value = '';
  if (!wReason.value.trim()) return focus('partners-withdraw-reason');
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      withdrawPartnerShares: { change: c.change },
      ...ownerAct(session.name, wReason.value),
    });
    const r = out.withdrawPartnerSharesRequest;
    withdrawing.value = null;
    said(
      'withdraw',
      r?.changed ?? out.changed
        ? t('partners.saved.withdrawn', {
            date: day(c.effectiveFrom),
            id: r?.actionId ?? out.actionId ?? '',
          })
        : t('settings.unchanged')
    );
  } catch (err) {
    const en = serverSentence(err);
    wErrorEn.value = en !== null;
    wError.value = en ?? handleError(err);
    await focus('partners-withdraw-error');
  } finally {
    sending.value = false;
  }
}

watch(
  () => props.partners,
  () => {
    if (!open.value) rows.value = rowsFrom(props.partners);
  }
);
</script>

<template>
  <section class="space-y-6" data-test="partners">
    <p class="text-sm text-text-muted">{{ t('partners.what') }}</p>

    <!-- The partners today, and who left. -->
    <section class="space-y-2" data-test="partners-today">
      <h3 class="font-semibold">{{ t('partners.today.title') }}</h3>
      <div v-if="today.length" class="overflow-x-auto">
        <table class="w-full text-sm" data-test="partners-table">
          <thead>
            <tr class="text-left">
              <th scope="col" class="py-1 pr-3">
                {{ t('partners.today.partner') }}
              </th>
              <th scope="col" class="py-1 pr-3">
                {{ t('partners.today.type') }}
              </th>
              <th scope="col" class="py-1 pr-3 text-right">
                {{ t('partners.today.profit') }}
              </th>
              <th scope="col" class="py-1 pr-3 text-right">
                {{ t('partners.today.losses') }}
              </th>
              <th scope="col" class="py-1">
                {{ t('partners.today.since') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="p in today"
              :key="p.party"
              class="border-t border-border"
              data-test="partners-row"
              :data-party="p.party"
            >
              <td class="py-1 pr-3 break-words">{{ p.party }}</td>
              <td class="py-1 pr-3" :data-type="p.partnerType">
                {{ t(typeKey(p.partnerType)) }}
              </td>
              <td class="py-1 pr-3 text-right tabular-nums">
                {{ shown(p.profitPercent) }}
              </td>
              <td class="py-1 pr-3 text-right tabular-nums">
                {{ shown(p.lossPercent) }}
              </td>
              <td class="py-1 tabular-nums">{{ day(p.since) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else data-test="partners-none">{{ t('partners.today.none') }}</p>
      <ul v-if="partners.left.length" class="text-sm space-y-1">
        <li
          v-for="l in partners.left"
          :key="l.party"
          class="break-words"
          data-test="partners-left"
        >
          {{
            t('partners.today.left', { party: l.party, date: day(l.lastDay) })
          }}
        </li>
      </ul>
    </section>

    <!-- The changes in force, latest first, in the server's words. -->
    <section
      v-if="changes.length"
      class="space-y-2"
      data-test="partners-changes"
    >
      <h3 class="font-semibold">{{ t('partners.changes.title') }}</h3>
      <ul class="space-y-2">
        <li
          v-for="c in changes"
          :key="c.change"
          class="space-y-2"
          data-test="partners-change"
          :data-change="c.change"
        >
          <div class="flex flex-wrap items-center gap-2">
            <!-- ui r165 (core r123, Product/UX words-r123 Q2): lines under
                 the date, in the session's words; an older server's
                 change in its English words. -->
            <div
              v-if="c.partners"
              class="min-w-0 flex-1 space-y-0.5 break-words"
              data-test="partners-change-lines"
            >
              <p class="font-semibold">
                {{ t('partners.change.from', { date: day(c.effectiveFrom) }) }}
              </p>
              <p
                v-for="p in c.partners"
                :key="p.party"
                data-test="partners-change-share"
              >
                {{ shareLine(p) }}
              </p>
              <p
                v-for="l in c.left ?? []"
                :key="l.party"
                data-test="partners-change-left"
              >
                {{
                  t('partners.change.left', {
                    party: l.party,
                    date: day(l.lastDay),
                    from: day(c.effectiveFrom),
                  })
                }}
              </p>
            </div>
            <span v-else class="min-w-0 flex-1 break-words" lang="en">{{
              c.words
            }}</span>
            <Button
              v-if="owner && c.withdrawable && withdrawing !== c.change"
              variant="outline"
              size="sm"
              data-test="partners-withdraw"
              @click="askWithdraw(c.change)"
              >{{ t('partners.changes.withdraw') }}</Button
            >
          </div>
          <div
            v-if="owner && withdrawing === c.change"
            class="space-y-2 border-l-2 border-border pl-3"
            data-test="partners-withdraw-form"
          >
            <p class="text-sm">{{ t('partners.changes.withdrawWhat') }}</p>
            <Label for="partners-withdraw-reason">{{
              t('companies.act.reason')
            }}</Label>
            <Textarea
              id="partners-withdraw-reason"
              v-model="wReason"
              rows="2"
              maxlength="2000"
              :aria-invalid="wTried && !wReason.trim()"
              data-test="partners-withdraw-reason"
            />
            <FieldError
              v-if="wTried && !wReason.trim()"
              field="partnersWithdrawReason"
              >{{ t('decide.needReason') }}</FieldError
            >
            <Alert
              v-if="wError"
              id="partners-withdraw-error"
              tone="error"
              tabindex="-1"
              :lang="wErrorEn ? 'en' : undefined"
              data-test="partners-withdraw-error"
              >{{ wError }}</Alert
            >
            <div class="flex flex-wrap gap-2">
              <Button
                :loading="sending"
                data-test="partners-withdraw-send"
                @click="withdraw"
                >{{ t('partners.changes.withdrawSend') }}</Button
              >
              <Button
                variant="outline"
                data-test="partners-withdraw-cancel"
                @click="withdrawing = null"
                >{{ t('partners.changes.keep') }}</Button
              >
            </div>
          </div>
        </li>
      </ul>
      <p
        v-if="someoneLeft"
        class="text-sm"
        data-test="partners-changes-capital"
      >
        {{ t('partners.changes.capital') }}
      </p>
      <HelpText>{{ t('partners.changes.help') }}</HelpText>
    </section>

    <p
      v-if="notice && noticeAt === 'withdraw'"
      id="partners-notice"
      class="font-medium"
      role="status"
      tabindex="-1"
      data-test="partners-notice"
    >
      {{ notice }}
    </p>

    <!-- How Pacioli uses them: the server's notes. -->
    <section class="space-y-1" data-test="partners-notes">
      <h3 class="font-semibold">{{ t('partners.notes.title') }}</h3>
      <ul class="text-sm text-text-muted space-y-1 list-disc pl-5" lang="en">
        <li data-note="accounts">{{ partners.notes.accounts }}</li>
        <li data-note="guaranteedPayments">
          {{ partners.notes.guaranteedPayments }}
        </li>
        <li data-note="split">{{ partners.notes.split }}</li>
      </ul>
    </section>

    <!-- Record the partners, or a change (the owner), behind its button. -->
    <section
      v-if="owner"
      class="space-y-3 border-t border-border pt-3"
      data-test="partners-record-part"
    >
      <Button
        v-if="!open"
        id="partners-open-record"
        variant="outline"
        data-test="partners-open-record"
        @click="openForm"
        >{{
          t(first ? 'partners.record.openFirst' : 'partners.record.open')
        }}</Button
      >
      <p
        v-if="notice && noticeAt === 'record'"
        id="partners-notice"
        class="font-medium"
        role="status"
        tabindex="-1"
        data-test="partners-notice"
      >
        {{ notice }}
      </p>
      <form
        v-if="open"
        class="space-y-3"
        novalidate
        data-test="partners-record"
        @submit.prevent="record"
      >
        <h3 class="font-semibold">
          {{
            t(first ? 'partners.record.titleFirst' : 'partners.record.title')
          }}
        </h3>
        <div class="space-y-1 max-w-xs">
          <Label for="partners-date">{{ t('partners.record.from') }}</Label>
          <DateField
            id="partners-date"
            v-model="date"
            :error="tried && dateIssue ? dateIssue : null"
            data-test="partners-date"
          />
          <HelpText data-test="partners-date-help">{{
            latest
              ? t('partners.record.fromHelp', { date: day(latest) })
              : t('partners.record.fromHelpFirst')
          }}</HelpText>
        </div>
        <datalist id="partners-names">
          <option v-for="n in suggested" :key="n" :value="n" />
        </datalist>
        <ul class="space-y-3">
          <li
            v-for="(r, i) in rows"
            :key="i"
            class="grid gap-2 sm:grid-cols-2 border-l-2 border-border pl-3"
            data-test="partners-form-row"
          >
            <div class="space-y-1 sm:col-span-2 max-w-md">
              <Label :for="`partners-party-${i}`">{{
                t('partners.record.partner')
              }}</Label>
              <Input
                :id="`partners-party-${i}`"
                v-model="r.party"
                list="partners-names"
                @update:model-value="(v: string) => found.ask(v)"
                autocomplete="off"
                :aria-invalid="tried && !!issues[i]?.party"
                aria-describedby="partners-party-help"
                data-test="partners-party"
              />
              <FieldError
                v-if="tried && issues[i]?.party"
                :field="`partnersParty${i}`"
                >{{
                  issues[i].party === 'twice'
                    ? t('partners.record.twice', { party: r.party.trim() })
                    : t('partners.record.partyMissing')
                }}</FieldError
              >
            </div>
            <div class="space-y-1">
              <Label :for="`partners-type-${i}`">{{
                t('partners.record.type')
              }}</Label>
              <Select
                :id="`partners-type-${i}`"
                :model-value="r.partnerType"
                data-test="partners-type"
                @update:model-value="setType(i, $event)"
              >
                <option v-for="k in PARTNER_TYPES" :key="k" :value="k">
                  {{ t(typeKey(k)) }}
                </option>
              </Select>
            </div>
            <div class="space-y-1">
              <Label :for="`partners-profit-${i}`">{{
                t('partners.record.profit')
              }}</Label>
              <Input
                :id="`partners-profit-${i}`"
                v-model="r.profit"
                inputmode="decimal"
                autocomplete="off"
                :aria-invalid="tried && !!issues[i]?.profit"
                data-test="partners-profit"
              />
              <FieldError
                v-if="tried && issues[i]?.profit"
                :field="`partnersProfit${i}`"
                >{{ t('partners.record.shareBad') }}</FieldError
              >
            </div>
            <div class="space-y-1">
              <Label :for="`partners-losses-${i}`">{{
                t('partners.record.losses')
              }}</Label>
              <Input
                :id="`partners-losses-${i}`"
                v-model="r.losses"
                inputmode="decimal"
                autocomplete="off"
                :placeholder="t('partners.record.sameAsProfit')"
                :aria-invalid="tried && !!issues[i]?.losses"
                data-test="partners-losses"
              />
              <FieldError
                v-if="tried && issues[i]?.losses"
                :field="`partnersLosses${i}`"
                >{{ t('partners.record.shareBad') }}</FieldError
              >
            </div>
            <div v-if="rows.length > 1" class="sm:col-span-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                :aria-label="
                  t('partners.record.removeOne', {
                    party: r.party.trim() || String(i + 1),
                  })
                "
                data-test="partners-remove"
                @click="removeRow(i)"
                >{{ t('partners.record.remove') }}</Button
              >
            </div>
          </li>
        </ul>
        <HelpText id="partners-party-help" data-test="partners-party-help"
          >{{ t('partners.record.help') }}{{ ' '
          }}{{ t('partners.record.partyHelp') }}</HelpText
        >
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-test="partners-add"
          @click="addRow"
          >{{ t('partners.record.add') }}</Button
        >
        <p
          id="partners-totals"
          class="text-sm tabular-nums"
          tabindex="-1"
          data-test="partners-totals"
        >
          {{
            sums
              ? t('partners.record.totals', {
                  profit: pct(sums.profit),
                  losses: pct(sums.losses),
                })
              : ''
          }}
        </p>
        <FieldError v-if="tried && notWhole" field="partnersTotals">{{
          notWhole
        }}</FieldError>
        <div class="space-y-1">
          <Label for="partners-reason">{{ t('companies.act.reason') }}</Label>
          <Textarea
            id="partners-reason"
            v-model="reason"
            rows="2"
            maxlength="2000"
            :aria-invalid="tried && !reason.trim()"
            data-test="partners-reason"
          />
          <FieldError v-if="tried && !reason.trim()" field="partnersReason">{{
            t('decide.needReason')
          }}</FieldError>
        </div>
        <Alert
          v-if="error"
          id="partners-record-error"
          tone="error"
          tabindex="-1"
          :lang="errorEn ? 'en' : undefined"
          data-test="partners-record-error"
          >{{ error }}</Alert
        >
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="sending"
            data-test="partners-record-save"
            >{{ t('partners.record.save') }}</Button
          >
          <Button
            type="button"
            variant="outline"
            data-test="partners-record-cancel"
            @click="closeForm"
            >{{ t('sCorp.form.cancel') }}</Button
          >
        </div>
      </form>
    </section>
  </section>
</template>
