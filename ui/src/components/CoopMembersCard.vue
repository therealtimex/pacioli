<script setup lang="ts">
/**
 * task k113 (issue 113 C7 part 1, plan §2; words-c1 C1-3, m113 FU 1): a
 * Vietnamese cooperative's members card in Settings:
 * - the members today, each with kind, since when, capital held and share
 *   of all capital contributed (posted entries only); those who left, with
 *   any capital they still hold; capital contributed;
 * - the changes, latest first; each member's latest can be withdrawn;
 * - the owner admits a member, changes a member's kind or records their
 *   leaving (POST /api/approvals/settings `cooperativeMember`, C1 judges),
 *   one change at a time, with a reason, recorded.
 * With `owner` false the card shows no forms.
 */
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { mergeNames, partySuggester } from '../lib/partySuggest';
import { ownerAct } from '../lib/companies';
import { amt, day, num, today as todayIso } from '../lib/format';
import { serverSentence } from '../lib/partners';
import type { CooperativeSettings, CoopMemberKind } from '../lib/api';
import {
  MEMBER_KINDS,
  latestMemberDay,
  memberChangeWords,
  memberKindKey,
  memberNames,
  percentShown,
} from '../lib/cooperative';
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
  cooperative: CooperativeSettings;
  owner: boolean;
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const members = computed(() => props.cooperative.members.members);
const left = computed(() => props.cooperative.members.left);
const changes = computed(() => props.cooperative.members.changes);
const kindName = (k: string) => {
  const key = memberKindKey(k);
  return key ? t(key) : k;
};
const pct = (p: string | undefined) => percentShown(p, num);
const money = (v: string | undefined) => (v === undefined ? '—' : amt(v));
const holds = (v: string | undefined) => !!v && /[1-9]/.test(v);

const found = partySuggester(
  async (text) => (await api.partyNames(token(), text)).parties?.names ?? []
);
onBeforeUnmount(found.stop);
const suggested = computed(() =>
  mergeNames(memberNames(props.cooperative), found.names.value)
);

/* ---- what the card last did ---- */
const notice = ref('');
async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
async function said(words: string) {
  notice.value = words;
  emit('saved');
  await focus('coop-members-notice');
}

/* ---- one change: admit, change kind, record leaving ---- */
type Action = 'admit' | 'change' | 'leave';
const action = ref<Action | null>(null);
const party = ref('');
const kind = ref<CoopMemberKind>('official');
const date = ref('');
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');
const errorEn = ref(false);

const latest = computed(() =>
  action.value && action.value !== 'admit'
    ? latestMemberDay(props.cooperative, party.value)
    : null
);
const partyIssue = computed(() =>
  !party.value.trim() ? t('coop.members.partyMissing') : null
);
const dateIssue = computed(() =>
  !date.value
    ? t('coop.members.dateMissing')
    : latest.value && date.value <= latest.value
    ? t('coop.members.afterLatest', {
        date: day(latest.value),
        party: party.value,
      })
    : null
);
const formTitle = computed(() =>
  action.value === 'admit'
    ? t('coop.members.admit')
    : action.value === 'change'
    ? t('coop.members.changeKindOf', { party: party.value })
    : t('coop.members.leaveOf', { party: party.value })
);

async function openForm(a: Action, who = '') {
  action.value = a;
  party.value = who;
  const m = members.value.find((x) => x.party === who);
  kind.value =
    a === 'change' && m
      ? MEMBER_KINDS.find((k) => k !== m.kind) ?? 'official'
      : 'official';
  date.value = todayIso();
  reason.value = '';
  tried.value = false;
  error.value = '';
  notice.value = '';
  await focus(a === 'admit' ? 'coop-member-party' : 'coop-member-date');
}
async function closeForm() {
  const was = action.value;
  action.value = null;
  await focus(was === 'admit' ? 'coop-members-admit' : 'coop-members-notice');
}

async function send() {
  tried.value = true;
  error.value = '';
  if (partyIssue.value) return focus('coop-member-party');
  if (dateIssue.value) return focus('coop-member-date');
  if (!reason.value.trim()) return focus('coop-member-reason');
  const a = action.value!;
  const who = party.value.trim();
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      cooperativeMember: {
        action: a,
        party: who,
        ...(a === 'leave' ? {} : { kind: kind.value }),
        date: date.value,
      },
      ...ownerAct(session.name, reason.value),
    });
    const r = out.cooperativeMemberRequest;
    const changed = r?.changed ?? out.changed;
    const id = r?.actionId ?? out.actionId ?? '';
    action.value = null;
    await said(
      !changed
        ? t('settings.unchanged')
        : a === 'leave'
        ? t('coop.members.saved.leave', {
            party: who,
            date: day(date.value),
            id,
          })
        : t(
            a === 'admit'
              ? 'coop.members.saved.admit'
              : 'coop.members.saved.change',
            {
              party: who,
              date: day(date.value),
              kind: kindName(kind.value),
              id,
            }
          )
    );
  } catch (err) {
    const en = serverSentence(err);
    errorEn.value = en !== null;
    error.value = en ?? handleError(err);
    await focus('coop-member-error');
  } finally {
    sending.value = false;
  }
}

/* ---- withdraw a member's latest change ---- */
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
  await focus('coop-members-withdraw-reason');
}
async function withdraw() {
  const c = changes.value.find((x) => x.change === withdrawing.value);
  if (!c) return;
  wTried.value = true;
  wError.value = '';
  if (!wReason.value.trim()) return focus('coop-members-withdraw-reason');
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      withdrawCooperativeMember: { change: c.change },
      ...ownerAct(session.name, wReason.value),
    });
    const r = out.withdrawCooperativeMemberRequest;
    withdrawing.value = null;
    await said(
      r?.changed ?? out.changed
        ? t('coop.members.withdrawn', {
            party: c.party,
            date: day(c.effectiveFrom),
            id: r?.actionId ?? out.actionId ?? '',
          })
        : t('settings.unchanged')
    );
  } catch (err) {
    const en = serverSentence(err);
    wErrorEn.value = en !== null;
    wError.value = en ?? handleError(err);
    await focus('coop-members-withdraw-error');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <section class="space-y-5" data-test="coop-members">
    <p class="text-sm text-text-muted">{{ t('coop.members.what') }}</p>

    <!-- The members today. A table from 640 px; labelled cards below. -->
    <section class="space-y-2" data-test="coop-members-today">
      <template v-if="members.length">
        <div class="hidden sm:block overflow-x-auto">
          <table class="w-full text-sm" data-test="coop-members-table">
            <thead>
              <tr class="text-left">
                <th scope="col" class="py-1 pr-3">
                  {{ t('coop.members.member') }}
                </th>
                <th scope="col" class="py-1 pr-3">
                  {{ t('coop.members.kind') }}
                </th>
                <th scope="col" class="py-1 pr-3">
                  {{ t('coop.members.since') }}
                </th>
                <th scope="col" class="py-1 pr-3 text-right">
                  {{ t('coop.members.capital') }}
                </th>
                <th scope="col" class="py-1 pr-3 text-right">
                  {{ t('coop.members.share') }}
                </th>
                <th v-if="owner" scope="col" class="py-1">
                  <span class="sr-only">{{ t('coop.members.actions') }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="m in members"
                :key="m.party"
                class="border-t border-border align-top"
                data-test="coop-member-row"
                :data-party="m.party"
              >
                <td class="py-1 pr-3 break-words">
                  {{ m.party }}
                  <span
                    v-if="m.capitalNote"
                    class="block text-xs text-status-warn-fg"
                    lang="en"
                    >{{ m.capitalNote }}</span
                  >
                </td>
                <td class="py-1 pr-3" :data-kind="m.kind">
                  {{ kindName(m.kind) }}
                </td>
                <td class="py-1 pr-3 tnum">{{ day(m.since) }}</td>
                <td class="py-1 pr-3 text-right tnum">
                  {{ money(m.capital) }}
                </td>
                <td class="py-1 pr-3 text-right tnum">
                  {{ pct(m.capitalPercent) }}
                </td>
                <td v-if="owner" class="py-1">
                  <div class="flex flex-wrap gap-1 justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      :aria-label="
                        t('coop.members.changeKindOf', { party: m.party })
                      "
                      data-test="coop-member-change"
                      @click="openForm('change', m.party)"
                      >{{ t('coop.members.changeKind') }}</Button
                    >
                    <Button
                      variant="outline"
                      size="sm"
                      :aria-label="
                        t('coop.members.leaveOf', { party: m.party })
                      "
                      data-test="coop-member-leave"
                      @click="openForm('leave', m.party)"
                      >{{ t('coop.members.leave') }}</Button
                    >
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="sm:hidden space-y-3" data-test="coop-members-cards">
          <li
            v-for="m in members"
            :key="m.party"
            class="border-t border-border pt-2 space-y-1"
            :data-party="m.party"
          >
            <p class="font-medium break-words">{{ m.party }}</p>
            <dl class="grid grid-cols-2 gap-x-3 text-sm">
              <dt class="text-text-muted">{{ t('coop.members.kind') }}</dt>
              <dd class="text-right">{{ kindName(m.kind) }}</dd>
              <dt class="text-text-muted">{{ t('coop.members.since') }}</dt>
              <dd class="text-right tnum">{{ day(m.since) }}</dd>
              <dt class="text-text-muted">{{ t('coop.members.capital') }}</dt>
              <dd class="text-right tnum">{{ money(m.capital) }}</dd>
              <dt class="text-text-muted">{{ t('coop.members.share') }}</dt>
              <dd class="text-right tnum">{{ pct(m.capitalPercent) }}</dd>
            </dl>
            <p
              v-if="m.capitalNote"
              class="text-xs text-status-warn-fg"
              lang="en"
            >
              {{ m.capitalNote }}
            </p>
            <div v-if="owner" class="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                :aria-label="t('coop.members.changeKindOf', { party: m.party })"
                @click="openForm('change', m.party)"
                >{{ t('coop.members.changeKind') }}</Button
              >
              <Button
                variant="outline"
                size="sm"
                :aria-label="t('coop.members.leaveOf', { party: m.party })"
                @click="openForm('leave', m.party)"
                >{{ t('coop.members.leave') }}</Button
              >
            </div>
          </li>
        </ul>
        <p
          v-if="cooperative.members.capitalContributed !== undefined"
          class="text-sm font-medium tnum"
          data-test="coop-members-total"
        >
          {{
            t('coop.members.total', {
              date: day(cooperative.asOf),
              amount: amt(cooperative.members.capitalContributed),
            })
          }}
        </p>
      </template>
      <p v-else data-test="coop-members-none">{{ t('coop.members.none') }}</p>
      <div v-if="left.length" class="space-y-1">
        <h3 class="font-semibold">{{ t('coop.members.left') }}</h3>
        <ul class="text-sm space-y-1">
          <li
            v-for="l in left"
            :key="l.party"
            class="break-words"
            data-test="coop-member-left"
          >
            {{
              holds(l.capital)
                ? t('coop.members.leftHolds', {
                    party: l.party,
                    date: day(l.lastDay),
                    amount: money(l.capital),
                  })
                : t('coop.members.leftLine', {
                    party: l.party,
                    date: day(l.lastDay),
                  })
            }}
          </li>
        </ul>
      </div>
      <p
        v-if="cooperative.accounts.membersCapital"
        class="text-xs text-text-muted break-words"
      >
        {{
          t('coop.members.account', {
            account: cooperative.accounts.membersCapital,
          })
        }}
      </p>
    </section>

    <p
      v-if="notice"
      id="coop-members-notice"
      class="font-medium"
      role="status"
      tabindex="-1"
      data-test="coop-members-notice"
    >
      {{ notice }}
    </p>

    <!-- One change (the owner): admit, change kind, record leaving. -->
    <section v-if="owner" class="space-y-3 border-t border-border pt-3">
      <Button
        v-if="action !== 'admit'"
        id="coop-members-admit"
        variant="outline"
        data-test="coop-members-admit"
        @click="openForm('admit')"
        >{{ t('coop.members.admit') }}</Button
      >
      <form
        v-if="action"
        class="space-y-3 max-w-xl"
        novalidate
        data-test="coop-member-form"
        :data-action="action"
        @submit.prevent="send"
      >
        <h3 class="font-semibold break-words">{{ formTitle }}</h3>
        <div v-if="action === 'admit'" class="space-y-1">
          <Label for="coop-member-party">{{ t('coop.members.member') }}</Label>
          <datalist id="coop-member-names">
            <option v-for="n in suggested" :key="n" :value="n" />
          </datalist>
          <Input
            id="coop-member-party"
            v-model="party"
            list="coop-member-names"
            autocomplete="off"
            maxlength="140"
            :aria-invalid="tried && !!partyIssue"
            data-test="coop-member-party"
            @update:model-value="(v: string) => found.ask(v)"
          />
          <FieldError v-if="tried && partyIssue" field="coopMemberParty">{{
            partyIssue
          }}</FieldError>
        </div>
        <div v-if="action !== 'leave'" class="space-y-1">
          <Label for="coop-member-kind">{{ t('coop.members.kind') }}</Label>
          <Select
            id="coop-member-kind"
            v-model="kind"
            data-test="coop-member-kind"
          >
            <option v-for="k in MEMBER_KINDS" :key="k" :value="k">
              {{ kindName(k) }}
            </option>
          </Select>
        </div>
        <div class="space-y-1 max-w-xs">
          <Label for="coop-member-date">{{
            action === 'leave'
              ? t('coop.members.lastDay')
              : t('coop.charter.from')
          }}</Label>
          <DateField
            id="coop-member-date"
            v-model="date"
            :error="tried && dateIssue ? dateIssue : null"
            data-test="coop-member-date"
          />
          <HelpText v-if="action === 'leave'">{{
            t('coop.members.lastDayHelp')
          }}</HelpText>
        </div>
        <div class="space-y-1">
          <Label for="coop-member-reason">{{
            t('companies.act.reason')
          }}</Label>
          <Textarea
            id="coop-member-reason"
            v-model="reason"
            rows="2"
            maxlength="2000"
            :aria-invalid="tried && !reason.trim()"
            data-test="coop-member-reason"
          />
          <FieldError v-if="tried && !reason.trim()" field="coopMemberReason">{{
            t('decide.needReason')
          }}</FieldError>
        </div>
        <Alert
          v-if="error"
          id="coop-member-error"
          tone="error"
          tabindex="-1"
          :lang="errorEn ? 'en' : undefined"
          data-test="coop-member-error"
          >{{ error }}</Alert
        >
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="sending"
            data-test="coop-member-save"
            >{{ t('coop.members.save') }}</Button
          >
          <Button type="button" variant="outline" @click="closeForm">{{
            t('sCorp.form.cancel')
          }}</Button>
        </div>
      </form>
    </section>

    <!-- The changes, latest first; each member's latest can be withdrawn. -->
    <section
      v-if="changes.length"
      class="space-y-2"
      data-test="coop-members-changes"
    >
      <h3 class="font-semibold">{{ t('coop.members.changes') }}</h3>
      <ul class="space-y-2 text-sm">
        <li
          v-for="c in changes"
          :key="c.change"
          class="space-y-2"
          data-test="coop-members-change"
          :data-change="c.change"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="min-w-0 flex-1 break-words">
              {{ memberChangeWords(c, t, day) }}
              <span class="text-text-muted">
                · {{ t('coop.members.decidedBy', { who: c.decidedBy }) }}</span
              >
            </span>
            <Button
              v-if="owner && c.withdrawable && withdrawing !== c.change"
              variant="outline"
              size="sm"
              data-test="coop-members-withdraw"
              @click="askWithdraw(c.change)"
              >{{ t('coop.members.withdraw') }}</Button
            >
          </div>
          <div
            v-if="owner && withdrawing === c.change"
            class="space-y-2 border-l-2 border-border pl-3"
            data-test="coop-members-withdraw-form"
          >
            <p>{{ t('coop.members.withdrawWhat') }}</p>
            <Label for="coop-members-withdraw-reason">{{
              t('companies.act.reason')
            }}</Label>
            <Textarea
              id="coop-members-withdraw-reason"
              v-model="wReason"
              rows="2"
              maxlength="2000"
              :aria-invalid="wTried && !wReason.trim()"
              data-test="coop-members-withdraw-reason"
            />
            <FieldError
              v-if="wTried && !wReason.trim()"
              field="coopMembersWithdrawReason"
              >{{ t('decide.needReason') }}</FieldError
            >
            <Alert
              v-if="wError"
              id="coop-members-withdraw-error"
              tone="error"
              tabindex="-1"
              :lang="wErrorEn ? 'en' : undefined"
              >{{ wError }}</Alert
            >
            <div class="flex flex-wrap gap-2">
              <Button
                :loading="sending"
                data-test="coop-members-withdraw-send"
                @click="withdraw"
                >{{ t('coop.withdrawSend') }}</Button
              >
              <Button variant="outline" @click="withdrawing = null">{{
                t('coop.keep')
              }}</Button>
            </div>
          </div>
        </li>
      </ul>
    </section>
  </section>
</template>
