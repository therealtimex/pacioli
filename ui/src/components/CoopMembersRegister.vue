<script setup lang="ts">
/**
 * task k113 (issue 113 C7 part 1; words-c1 C1-3, m113 FU 1; Product/UX
 * PRODUCTUX-1 S2-1 and Q2): a Vietnamese cooperative's members register,
 * on its own page (CoopMembers.vue):
 * - the members on the day, each with kind, since when, capital held and
 *   share of all capital contributed (posted entries only); capital
 *   contributed in the table's foot (the shares aren't added up: rounding
 *   won't always give 100%); a name filter from 21 members on;
 * - the members who left, under the table;
 * - the changes, latest first: the latest 12, then "Show all"; each
 *   member's latest can be withdrawn;
 * - the owner admits a member (above the table), changes a member's kind or
 *   records their leaving (right under the row or card, one at a time).
 * With `owner` false: the facts only, no buttons (a viewer, say).
 * A table from 640 px, labelled cards below.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { session, t } from '../lib/session';
import { useScrollStop } from '../lib/scrollStop';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import { amt, day, num } from '../lib/format';
import { toUnits, unitsToString } from '../lib/money';
import { coopRefusal } from '../lib/coopRefusal';
import {
  CHANGES_SHOWN,
  MEMBERS_FILTER_FROM,
  filterMembers,
  memberChangeWords,
  memberKindKey,
  percentShown,
  type CoopRegister,
  type MemberAction,
} from '../lib/cooperative';
import {
  memberAgreementWords,
  type MemberAgreementLine,
} from '../lib/incomeDistribution';
import CoopMemberForm from './CoopMemberForm.vue';
import WholeText from './WholeText.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  register: CoopRegister;
  asOf: string;
  currency?: string | null;
  membersCapitalAccount?: string | null;
  owner: boolean;
  /** Issue 265: members' written agreements, from the same record. */
  agreements?: readonly MemberAgreementLine[];
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();
const agreementOf = (party: string) =>
  memberAgreementWords(props.agreements ?? [], party, t, day);

const members = computed(() => props.register.members);
const left = computed(() => props.register.left);
const changes = computed(() => props.register.changes);
const kindName = (k: string) => {
  const key = memberKindKey(k);
  return key ? t(key) : k;
};
/** Product/UX k113 v2 S4: no capital, no share: "—", not "0%". */
const pct = (p: string | undefined, capital?: string) =>
  capital !== undefined && !holds(capital) ? '—' : percentShown(p, num);
const money = (v: string | undefined) =>
  v === undefined ? '—' : amt(v, props.currency);
function holds(v: string | undefined) {
  return !!v && /[1-9]/.test(v);
}
/**
 * Product/UX k113 v2 S3-1: the foot adds up the rows above it. When that
 * isn't capital contributed (members who left still hold some, or the
 * filter hides rows), the foot says the rows' sum, what members who left
 * hold, then capital contributed.
 */
const sumOf = (list: readonly { capital?: string }[]) =>
  list.reduce((a, m) => a + (toUnits(m.capital ?? '0') ?? 0n), 0n);
const rowsSum = computed(() => sumOf(shownMembers.value));
const leftSum = computed(() => sumOf(left.value));
const footSplit = computed(
  () =>
    props.register.capitalContributed !== undefined &&
    rowsSum.value !== (toUnits(props.register.capitalContributed) ?? 0n)
);

/* ---- the table's width: the inline form goes under the row or card ---- */
/**
 * task set3 P3b (G3 S10e item 5, the S1b rule): placed by the content's
 * width (the shell's `content` container), not the window's: with the
 * sidebar open a 1024 px window has a narrower content box. The table and
 * the cards switch on the same box (`@container content` below).
 */
// Task ga6 (Product/UX ga6 S3-2): 720, so the table's dates stay whole.
const NARROW_BELOW = 720;
const root = ref<HTMLElement | null>(null);
const narrow = ref(false);
let observer: ResizeObserver | null = null;
let mq: MediaQueryList | null = null;
const onWindow = () => (narrow.value = !!mq?.matches);
onMounted(() => {
  if (typeof window === 'undefined') return;
  const el = root.value;
  const box =
    el && typeof el.closest === 'function'
      ? el.closest<HTMLElement>('.shell-content')
      : null;
  if (box && typeof ResizeObserver !== 'undefined') {
    const measure = () =>
      (narrow.value = box.getBoundingClientRect().width < NARROW_BELOW);
    measure();
    observer = new ResizeObserver(measure);
    observer.observe(box);
    return;
  }
  // No shell around it (the gallery): the window, as before.
  if (!window.matchMedia) return;
  mq = window.matchMedia(`(max-width: ${NARROW_BELOW - 1}px)`);
  onWindow();
  mq.addEventListener?.('change', onWindow);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  mq?.removeEventListener?.('change', onWindow);
});

/* ---- find ---- */
const filterText = ref('');
const findable = computed(() => members.value.length >= MEMBERS_FILTER_FROM);
const shownMembers = computed(() =>
  findable.value ? filterMembers(members.value, filterText.value) : members.value
);

/* ---- the changes: the latest 12, then all ---- */
const allChanges = ref(false);
const shownChanges = computed(() =>
  allChanges.value ? changes.value : changes.value.slice(0, CHANGES_SHOWN)
);

/* ---- what the register last did ---- */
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

/* ---- one change at a time ---- */
const action = ref<MemberAction | null>(null);
const actionParty = ref('');
/** The button that opened the form, to return focus on Cancel. */
const opener = ref('');
const buttonId = (a: MemberAction, party: string) =>
  `coop-member-${a}-${members.value.findIndex((m) => m.party === party)}`;
function openForm(a: MemberAction, party = '') {
  notice.value = '';
  withdrawing.value = null;
  action.value = a;
  actionParty.value = party;
  opener.value = a === 'admit' ? 'coop-members-admit' : buttonId(a, party);
}
async function cancelForm() {
  action.value = null;
  await focus(opener.value);
}
async function formDone(words: string) {
  action.value = null;
  await said(words);
}
const formAt = (party: string) =>
  action.value !== null && action.value !== 'admit' && actionParty.value === party;

/* ---- withdraw a member's latest change ---- */
const withdrawing = ref<string | null>(null);
const wReason = ref('');
const wTried = ref(false);
const wError = ref('');
const wErrorEn = ref(false);
const sending = ref(false);
async function askWithdraw(change: string) {
  action.value = null;
  withdrawing.value = change;
  wReason.value = '';
  wTried.value = false;
  wError.value = '';
  notice.value = '';
  await focus('coop-members-withdraw-reason');
}
async function keep(change: string) {
  withdrawing.value = null;
  await focus(`coop-members-withdraw-${change}`);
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
    // task g113 (k113 FU 2): a business rule in the page's language.
    const r = coopRefusal(err, t, { day, num });
    wErrorEn.value = !!r?.en;
    wError.value = r?.text ?? handleError(err);
    await focus('coop-members-withdraw-error');
  } finally {
    sending.value = false;
  }
}
// task set3 P3b v2 (Product/UX P3b S4-2): a Tab stop only while it scrolls.
const membersBox = shallowRef<HTMLElement | null>(null);
const membersBoxStop = useScrollStop(membersBox);
</script>

<template>
  <section ref="root" class="space-y-5" data-test="coop-members">
    <p class="text-sm text-text-muted">
      {{ owner ? t('coop.members.what') : t('coop.members.viewerWhat') }}
    </p>

    <Alert
      v-if="notice"
      id="coop-members-notice"
      tone="ok"
      tabindex="-1"
      data-test="coop-members-notice"
      >{{ notice }}</Alert
    >

    <!-- Admit (the owner), above the table. -->
    <div v-if="owner" class="space-y-3">
      <Button
        v-if="action !== 'admit'"
        id="coop-members-admit"
        variant="outline"
        data-test="coop-members-admit"
        @click="openForm('admit')"
        >{{ t('coop.members.admit') }}</Button
      >
      <CoopMemberForm
        v-else
        :register="register"
        action="admit"
        @done="formDone"
        @cancel="cancelForm"
      />
    </div>

    <!-- The members on the day. -->
    <section class="space-y-2" data-test="coop-members-today">
      <template v-if="members.length">
        <div v-if="findable" class="space-y-1 max-w-sm">
          <Label for="coop-members-filter">{{
            t('coop.members.filter')
          }}</Label>
          <Input
            id="coop-members-filter"
            v-model="filterText"
            type="search"
            autocomplete="off"
            data-test="coop-members-filter"
          />
        </div>
        <p
          v-if="findable && !shownMembers.length"
          role="status"
          data-test="coop-members-no-match"
        >
          {{ t('coop.members.noMatch', { text: filterText.trim() }) }}
        </p>
        <!-- task set3 P3b (G3 S10e items 1-2): a named box the keyboard can
             scroll when the table can't fit; as wide as its columns. -->
        <div
          v-if="shownMembers.length"
          ref="membersBox"
          class="coop-members-wide overflow-x-auto"
          role="region"
          :tabindex="membersBoxStop ? 0 : undefined"
          :aria-label="t('coop.members.title')"
          data-test="coop-members-table-box"
        >
          <table class="w-auto text-sm" data-test="coop-members-table">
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
              <template v-for="m in shownMembers" :key="m.party">
                <tr
                  class="border-t border-border align-top"
                  data-test="coop-member-row"
                  :data-party="m.party"
                >
                  <th
                    scope="row"
                    class="py-1 pr-3 text-left font-normal wrap-anywhere"
                  >
                    {{ m.party }}
                    <span
                      v-if="agreementOf(m.party)"
                      class="block text-xs text-text-muted"
                      data-test="coop-member-agreement"
                      >{{ agreementOf(m.party) }}</span
                    >
                    <span
                      v-if="m.capitalNote"
                      class="block text-xs text-status-warn-fg"
                      lang="en"
                      >{{ m.capitalNote }}</span
                    >
                  </th>
                  <td class="py-1 pr-3" :data-kind="m.kind">
                    {{ kindName(m.kind) }}
                  </td>
                  <!-- Product/UX ga6 S3-2: a date is never split. -->
                  <td class="py-1 pr-3 tnum whitespace-nowrap">
                    {{ day(m.since) }}
                  </td>
                  <td class="py-1 pr-3 text-right tnum">
                    {{ money(m.capital) }}
                  </td>
                  <td class="py-1 pr-3 text-right tnum">
                    {{ pct(m.capitalPercent, m.capital) }}
                  </td>
                  <td v-if="owner" class="py-1">
                    <div
                      v-if="!narrow"
                      class="flex flex-wrap gap-1 justify-end"
                    >
                      <Button
                        :id="buttonId('change', m.party)"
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
                        :id="buttonId('leave', m.party)"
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
                <tr v-if="owner && !narrow && formAt(m.party)">
                  <td colspan="6" class="py-2">
                    <CoopMemberForm
                      :register="register"
                      :action="action!"
                      :party="m.party"
                      @done="formDone"
                      @cancel="cancelForm"
                    />
                  </td>
                </tr>
              </template>
            </tbody>
            <tfoot>
              <template v-if="footSplit">
                <tr class="border-t border-border">
                  <th
                    scope="row"
                    colspan="3"
                    class="py-1 pr-3 text-left font-normal"
                  >
                    {{ t('coop.members.rowsTotal') }}
                  </th>
                  <td
                    class="py-1 pr-3 text-right tnum"
                    data-test="coop-members-rows-total"
                  >
                    {{ money(unitsToString(rowsSum)) }}
                  </td>
                  <td :colspan="owner ? 2 : 1"></td>
                </tr>
                <tr v-if="leftSum > 0n">
                  <th
                    scope="row"
                    colspan="3"
                    class="py-1 pr-3 text-left font-normal"
                  >
                    {{ t('coop.members.leftHeld') }}
                  </th>
                  <td
                    class="py-1 pr-3 text-right tnum"
                    data-test="coop-members-left-total"
                  >
                    {{ money(unitsToString(leftSum)) }}
                  </td>
                  <td :colspan="owner ? 2 : 1"></td>
                </tr>
              </template>
              <tr class="border-t border-border font-medium">
                <th scope="row" colspan="3" class="py-1 pr-3 text-left">
                  {{ t('coop.members.totalOn', { date: day(asOf) }) }}
                </th>
                <td
                  class="py-1 pr-3 text-right tnum"
                  data-test="coop-members-total"
                >
                  {{ money(register.capitalContributed) }}
                </td>
                <td :colspan="owner ? 2 : 1"></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <ul
          v-if="shownMembers.length"
          class="coop-members-narrow space-y-3"
          data-test="coop-members-cards"
        >
          <li
            v-for="m in shownMembers"
            :key="m.party"
            class="border-t border-border pt-2 space-y-1"
            :data-party="m.party"
          >
            <p class="font-medium wrap-anywhere">{{ m.party }}</p>
            <p v-if="agreementOf(m.party)" class="text-xs text-text-muted">
              {{ agreementOf(m.party) }}
            </p>
            <dl class="grid grid-cols-2 gap-x-3 text-sm">
              <dt class="text-text-muted">{{ t('coop.members.kind') }}</dt>
              <dd class="text-right">{{ kindName(m.kind) }}</dd>
              <dt class="text-text-muted">{{ t('coop.members.since') }}</dt>
              <dd class="text-right tnum">{{ day(m.since) }}</dd>
              <dt class="text-text-muted">{{ t('coop.members.capital') }}</dt>
              <dd class="text-right tnum">{{ money(m.capital) }}</dd>
              <dt class="text-text-muted">{{ t('coop.members.share') }}</dt>
              <dd class="text-right tnum">
                {{ pct(m.capitalPercent, m.capital) }}
              </dd>
            </dl>
            <p
              v-if="m.capitalNote"
              class="text-xs text-status-warn-fg"
              lang="en"
            >
              {{ m.capitalNote }}
            </p>
            <div v-if="owner && narrow" class="flex flex-wrap gap-2">
              <Button
                :id="buttonId('change', m.party)"
                variant="outline"
                size="sm"
                :aria-label="t('coop.members.changeKindOf', { party: m.party })"
                @click="openForm('change', m.party)"
                >{{ t('coop.members.changeKind') }}</Button
              >
              <Button
                :id="buttonId('leave', m.party)"
                variant="outline"
                size="sm"
                :aria-label="t('coop.members.leaveOf', { party: m.party })"
                @click="openForm('leave', m.party)"
                >{{ t('coop.members.leave') }}</Button
              >
            </div>
            <CoopMemberForm
              v-if="owner && narrow && formAt(m.party)"
              :register="register"
              :action="action!"
              :party="m.party"
              @done="formDone"
              @cancel="cancelForm"
            />
          </li>
        </ul>
        <p
          v-if="leftSum > 0n"
          class="coop-members-narrow text-sm tnum"
          data-test="coop-members-left-total-narrow"
        >
          {{ t('coop.members.leftHeld') }}:
          {{ money(unitsToString(leftSum)) }}
        </p>
        <p
          class="coop-members-narrow text-sm font-medium tnum"
          data-test="coop-members-total-narrow"
        >
          {{
            t('coop.members.total', {
              date: day(asOf),
              amount: money(register.capitalContributed),
            })
          }}
        </p>
      </template>
      <p v-else data-test="coop-members-none">{{ t('coop.members.none') }}</p>
      <p
        v-if="membersCapitalAccount"
        class="text-xs text-text-muted break-words"
      >
        {{ t('coop.members.account', { account: membersCapitalAccount }) }}
      </p>
    </section>

    <!-- The members who left, under the table. -->
    <section v-if="left.length" class="space-y-1" data-test="coop-members-left">
      <h2 class="font-semibold">{{ t('coop.members.left') }}</h2>
      <ul class="text-sm space-y-1">
        <li
          v-for="l in left"
          :key="l.party"
          class="break-words"
          data-test="coop-member-left"
        >
          <WholeText
            :text="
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
            "
          />
        </li>
      </ul>
    </section>

    <!-- The changes, latest first; each member's latest can be withdrawn. -->
    <section
      v-if="changes.length"
      class="space-y-2"
      data-test="coop-members-changes"
    >
      <h2 class="font-semibold">{{ t('coop.members.changes') }}</h2>
      <ul id="coop-members-change-list" class="space-y-2 text-sm">
        <li
          v-for="c in shownChanges"
          :key="c.change"
          class="space-y-2"
          data-test="coop-members-change"
          :data-change="c.change"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="min-w-0 flex-1 break-words">
              <WholeText :text="memberChangeWords(c, t, day)" />
              <span class="text-text-muted">
                · {{ t('coop.members.decidedBy', { who: c.decidedBy }) }}</span
              >
            </span>
            <Button
              v-if="owner && c.withdrawable && withdrawing !== c.change"
              :id="`coop-members-withdraw-${c.change}`"
              variant="outline"
              size="sm"
              :aria-label="
                t('coop.members.withdrawOf', {
                  party: c.party,
                  date: day(c.effectiveFrom),
                })
              "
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
              <Button variant="outline" @click="keep(c.change)">{{
                t('coop.keep')
              }}</Button>
            </div>
          </div>
        </li>
      </ul>
      <button
        v-if="changes.length > CHANGES_SHOWN"
        type="button"
        class="link text-sm"
        aria-controls="coop-members-change-list"
        :aria-expanded="allChanges"
        data-test="coop-members-show-all"
        @click="allChanges = !allChanges"
      >
        {{
          allChanges
            ? t('coop.members.showLatest', { count: num(CHANGES_SHOWN) })
            : t('coop.members.showAll', { count: num(changes.length) })
        }}
      </button>
    </section>
  </section>
</template>

<style>
/* task set3 P3b (G3 S10e item 5): the table or the cards by the content
   box's width, as `narrow` above; the window's when there is no shell.
   Task ga6 (Product/UX ga6 S3-2): cards under 720 px, not 640, so the
   table's dates stay whole (pl and vi needed up to 13 px more at 640). */
.coop-members-wide {
  display: none;
}
@media (min-width: 720px) {
  .coop-members-wide {
    display: block;
  }
  .coop-members-narrow {
    display: none;
  }
}
@container content (max-width: 719px) {
  .coop-members-wide {
    display: none;
  }
  .coop-members-narrow {
    display: block;
  }
}
</style>
