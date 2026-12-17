<script setup lang="ts">
/**
 * ui r157 (issue 74 U1; agent r203c's routes): card takings waiting on a
 * clearing account until the processor's payout reaches the bank.
 * - GET /api/view/card-clearing?method&asOf: the card methods and, for the
 *   chosen one (or the only one), the clearing balance, the days still
 *   waiting oldest first with the oldest's age, the payouts drafted and
 *   what can still be paid out.
 * - "Draft the payout" from an unmatched money-in bank line (the owner or
 *   a named approver; not a viewer): POST /api/card-clearing/payout drafts
 *   and asks for approval; it never posts. Deciding is the approval page's,
 *   under the self-approval rule as it stands.
 * The method and the day are in the address; refusals are in words.
 *
 * Task ga5 (G3 area 4, issue 160): the List template. The method (with
 * several) is the page's subject, its own row; As of is the FilterBar's
 * one filter (Clear: today). The view loads in one StateBlock, whose empty
 * state says why there is no summary: no card method, none on clearing,
 * the chosen one not on it, or one to choose (Product/UX ga5 Q2).
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  cardRefusal,
  methodLabel,
  methodState,
  methodWords,
  payoutBanks,
  payoutBody,
  payoutIssues,
  payoutStep,
  type CardClearingView,
  type DraftPayout,
  type PayoutAnswer,
  type PayoutField,
  waitingDays,
} from '../lib/cardClearing';
import type { BankLinesView, BankView } from '../lib/views';
import { saveKey } from '../lib/draftForm';
import { toUnits } from '../lib/money';
import { isOwnerSignIn, session, t } from '../lib/session';
import { plain } from '../lib/ownerWords';
import { amt, day, today } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import { focusFirstFilter } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import DateField from '../components/ui/DateField.vue';
import FieldError from '../components/ui/FieldError.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Textarea from '../components/ui/Textarea.vue';

usePageTitle(() => t('cardClearing.title'));
const route = useRoute();
const router = useRouter();
const q = (k: string) =>
  typeof route.query[k] === 'string' ? (route.query[k] as string) : '';
const asOf = computed(() => q('asOf') || today());
const method = computed(() => q('method'));

const view = useLoad(() =>
  api.view<CardClearingView>(token(), 'card-clearing', {
    method: method.value || undefined,
    asOf: q('asOf') || undefined,
  })
);
onMounted(view.load);
watch([asOf, method], () => void view.load());

/**
 * Product/UX ga5 ask 2 S3-1: Clear goes back to today and leaves focus on
 * the As of field (the Filters button when the panel is folded).
 */
function clearAsOf() {
  setQuery('asOf', '');
  focusFirstFilter('card-clearing-asof');
}
function setQuery(k: 'asOf' | 'method', v: string) {
  void router.replace({ query: { ...route.query, [k]: v || undefined } });
}
const clearing = computed(() => view.data.value?.clearing ?? null);
const methods = computed(() => view.data.value?.methods ?? []);
const shown = computed(() => view.data.value?.method ?? '');
/** ui r156c: every method's name, for "Card" in the session's words. */
const names = computed(() => methods.value.map((m) => m.name));
const label = (name: string) => methodLabel(name, t, names.value);
/**
 * ui r157b (agent r204): with no clearing read, say why: the chosen
 * method isn't on card clearing, or none is, or several are and one is to
 * be chosen.
 */
const chosen = computed(
  () =>
    methods.value.find((m) => m.name === shown.value) ??
    (methods.value.length === 1 ? methods.value[0] : null)
);
const onClearing = computed(() =>
  methods.value.filter((m) => methodState(m) === 'on')
);
const why = computed<'off' | 'noneOn' | 'pick' | null>(() => {
  if (clearing.value || !methods.value.length) return null;
  if (chosen.value && methodState(chosen.value) !== 'on') return 'off';
  if (!onClearing.value.length) return 'noneOn';
  return 'pick';
});
const waiting = computed(() =>
  clearing.value ? waitingDays(clearing.value) : []
);
const money = (v: string) => amt(v);

/**
 * The methods last read: the method row and the FilterBar stay while a new
 * day or method is read (a read clears the view, so the page doesn't jump).
 */
const known = ref<CardClearingView['methods']>([]);
watch(
  () => view.data.value,
  (d) => {
    if (d) known.value = d.methods;
  }
);
/** A day other than today (FilterBar's count; Clear goes back to today). */
const active = computed(() => (q('asOf') && q('asOf') !== today() ? 1 : 0));
const block = computed(() => {
  if (view.error.value) return 'error';
  if (!view.data.value) return 'loading';
  return clearing.value ? 'ready' : 'empty';
});
const refresh = () =>
  view.loading.value ? undefined : view.load({ keep: true });

/* The payout: the owner and a named approver draft; a viewer reads. */
const drafts = computed(() => session.role !== 'viewer');
const banks = useLoad(() => api.view<BankView>(token(), 'bank'));
/**
 * ui r156c (Product/UX r157 S3): no card method's clearing account is
 * offered as the bank; none left is said, not an empty list.
 */
const payBanks = computed(() =>
  payoutBanks(
    banks.data.value?.accounts ?? [],
    methods.value,
    clearing.value?.clearingAccount ?? null
  )
);
const noPayBank = computed(() => !!banks.data.value && !payBanks.value.length);
const bank = ref('');
const lines = useLoad(() =>
  api.view<BankLinesView>(token(), 'bank/lines', {
    account: bank.value,
    status: 'unreconciled',
  })
);
const openIn = computed(() =>
  (lines.data.value?.lines ?? []).filter(
    (l) => l.direction === 'in' && l.status === 'Unreconciled'
  )
);
const bankLine = ref('');
const fees = ref('');
const remark = ref('');
const tried = ref(false);
const issues = computed<PayoutField[]>(() =>
  payoutIssues({
    bankLine: bankLine.value,
    fees: fees.value,
    remark: remark.value,
  })
);
const has = (f: PayoutField) => tried.value && issues.value.includes(f);
const saving = ref(false);
const refused = ref('');
const done = ref<PayoutAnswer | null>(null);
const secondRequired = ref(false);

onMounted(async () => {
  if (!drafts.value) return;
  void banks.load();
  try {
    secondRequired.value = (
      await api.approvalSettings(token())
    ).settings.requireSecondApprover;
  } catch {
    /* the notice says less; the approval page says the rule */
  }
});
watch(bank, () => {
  bankLine.value = '';
  if (bank.value) void lines.load();
});

async function focus(id: string) {
  await nextTick();
  document.getElementById(id)?.focus();
}

async function send() {
  tried.value = true;
  refused.value = '';
  done.value = null;
  if (issues.value.length)
    return focus(
      issues.value[0] === 'bankLine' ? 'card-payout-line-first' : 'card-payout-fees'
    );
  saving.value = true;
  try {
    done.value = await api.draftCardPayout(
      token(),
      payoutBody(
        shown.value,
        { bankLine: bankLine.value, fees: fees.value, remark: remark.value },
        session.name,
        saveKey(Date.now(), Math.random, 'cp')
      )
    );
    tried.value = false;
    bankLine.value = '';
    fees.value = '';
    remark.value = '';
    void view.load({ keep: true });
    void lines.load();
    await focus('card-payout-done');
  } catch (err) {
    refused.value =
      cardRefusal(err, t, (d) => day(d), money, {
        method: shown.value,
        line: bankLine.value,
      }) ?? handleError(err);
    await focus('card-payout-refused');
  } finally {
    saving.value = false;
  }
}
const donePayout = computed(() => done.value?.payout.payout ?? null);
const stepOf = (p: DraftPayout) =>
  payoutStep(p, p.approval ? byPage.value[p.approval.id] : undefined);
const feesNone = computed(
  () => !!donePayout.value && toUnits(donePayout.value.fees) === 0n
);
/**
 * ui r185 (Product/UX words-r185 S3): an approved payout's next step
 * depends on who drafted it: the approval UI posts only drafts a person
 * made here. The payout list doesn't say, so each approved one's approval
 * is read once (its `draftedBy`: set only for a person's draft).
 */
const byPage = ref<Record<string, boolean>>({});
watch(
  clearing,
  async (c) => {
    for (const p of c?.draftPayouts ?? []) {
      const a = p.approval;
      if (!a || a.effectiveStatus !== 'approved' || a.id in byPage.value)
        continue;
      try {
        const out = await api.getApproval(token(), a.id);
        byPage.value = {
          ...byPage.value,
          [a.id]: !!(out.approval as { draftedBy?: string | null }).draftedBy,
        };
      } catch {
        /* not known: no step said */
      }
    }
  },
  { immediate: true }
);
const doneApproval = computed(() => done.value?.approval?.approval ?? null);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="card-clearing">
    <PageHeader
      :title="t('cardClearing.title')"
      :intro="t(plain('cardClearing.what'))"
    >
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="view.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>

    <!-- The method is the page's subject (Product/UX ga5 Q2): its own row,
         with several; As of is the one filter. -->
    <div v-if="known.length > 1" class="space-y-1">
      <Label for="card-clearing-method">{{ t('cardClearing.method') }}</Label>
      <Select
        id="card-clearing-method"
        :model-value="shown || method"
        data-test="card-clearing-method"
        @update:model-value="(v: string) => setQuery('method', v)"
      >
        <option value="" disabled>
          {{ t('cardClearing.pickMethod') }}
        </option>
        <option v-for="m in known" :key="m.name" :value="m.name">
          {{
            methodLabel(
              m.name,
              t,
              known.map((x) => x.name)
            )
          }}
        </option>
      </Select>
    </div>
    <FilterBar
      v-if="known.length"
      :active="active"
      id-base="card-clearing-filters"
      @clear="clearAsOf"
    >
      <div class="space-y-1">
        <Label for="card-clearing-asof">{{ t('cardClearing.asOf') }}</Label>
        <DateField
          id="card-clearing-asof"
          :model-value="asOf"
          data-test="card-clearing-asof"
          @update:model-value="(v: string) => setQuery('asOf', v)"
        />
      </div>
    </FilterBar>

    <StateBlock
      :state="block"
      :rows="5"
      :error="errorWords(view.error.value)"
      empty-icon="coins"
      @retry="view.load"
    >
      <!-- Each "why" keeps its data-test, on what it says. -->
      <template #empty
        ><span
          :data-test="
            !methods.length
              ? 'card-clearing-none'
              : why === 'off'
              ? 'card-clearing-off'
              : why === 'noneOn'
              ? 'card-clearing-none-on'
              : 'card-clearing-pick'
          "
          >{{
            !methods.length
              ? t('cardClearing.settings.noMethods')
              : why === 'off' && chosen
              ? methodWords(chosen, t, names)
              : why === 'noneOn'
              ? t('cardClearing.noneOn')
              : t('cardClearing.pickMethod')
          }}</span
        ></template
      >
      <template v-if="block === 'empty' && why !== 'pick'" #empty-description>
        <!-- ui r156c (Product/UX r157b S4-1/S4-2): each method's state,
               then the way out, said once. -->
        <template v-if="why === 'noneOn'"
          ><span
            v-for="m in methods"
            :key="m.name"
            class="block"
            data-test="card-clearing-state"
            >{{ methodWords(m, t, names) }}</span
          ></template
        >
        <span class="block" data-test="card-clearing-turn-on"
          >{{ t('cardClearing.turnOn') }}
          <RouterLink
            v-if="isOwnerSignIn()"
            to="/settings?focus=card-clearing"
            class="link"
            data-test="card-clearing-settings-link"
            >{{ t('cardClearing.inSettings') }}</RouterLink
          ><template v-else> {{ t('cardClearing.inSettings') }}</template></span
        >
      </template>
      <!-- Task ga5 (verifier ga5 v1 S2-1): the two cards keep 16 px between
           them inside StateBlock, whose slot has no spacing of its own. -->
      <div class="space-y-4">
        <Card
          v-if="clearing"
          class="p-4 sm:p-6 space-y-4"
          data-test="card-clearing-summary"
        >
          <h2 class="font-semibold text-lg break-words">
            {{
              t('cardClearing.on', {
                method: label(shown),
                account: clearing.clearingAccount,
              })
            }}
          </h2>
          <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <div>
              <dt class="text-sm text-text-muted">
                {{ t('cardClearing.balance', { date: day(clearing.asOf) }) }}
              </dt>
              <dd
                class="text-figure font-semibold tnum"
                data-test="card-clearing-balance"
              >
                {{ money(clearing.balance) }}
              </dd>
            </div>
            <div>
              <dt class="text-sm text-text-muted">
                {{ t('cardClearing.available') }}
              </dt>
              <dd
                class="text-figure font-semibold tnum"
                data-test="card-clearing-available"
              >
                {{ money(clearing.availableForPayout) }}
              </dd>
            </div>
          </dl>
          <p data-test="card-clearing-oldest">
            {{
              clearing.oldestWaiting
                ? t('cardClearing.oldest', {
                    date: day(clearing.oldestWaiting),
                    days: clearing.oldestWaitingDays ?? 0,
                  })
                : t('cardClearing.nothingWaiting')
            }}
          </p>
          <div v-if="waiting.length" class="overflow-x-auto">
            <!-- Task ga5: cards below 480 px (it scrolled at 320). -->
            <table
              class="tbl tbl-cards"
              role="table"
              data-test="card-clearing-days"
            >
              <caption class="sr-only">
                {{
                  t('cardClearing.days')
                }}
              </caption>
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    {{ t('cardClearing.col.date') }}
                  </th>
                  <th scope="col" class="num" role="columnheader">
                    {{ t('cardClearing.col.taken') }}
                  </th>
                  <th scope="col" class="num" role="columnheader">
                    {{ t('cardClearing.col.waiting') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="d in waiting"
                  :key="d.date"
                  role="row"
                  data-test="card-clearing-day"
                >
                  <td class="whitespace-nowrap" role="cell">
                    {{ day(d.date) }}
                  </td>
                  <td
                    class="num whitespace-nowrap"
                    role="cell"
                    :data-label="t('cardClearing.col.taken')"
                  >
                    {{ money(d.taken) }}
                  </td>
                  <td
                    class="num whitespace-nowrap"
                    role="cell"
                    :data-label="t('cardClearing.col.waiting')"
                  >
                    {{ money(d.waiting) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="clearing.draftPayouts.length" class="space-y-1">
            <h3 class="font-semibold">{{ t('cardClearing.drafted') }}</h3>
            <!-- ui r157b (verifier-2 r119 S3-1): approved is not posted; the
               next step is on the payout's own page. -->
            <p
              class="text-sm text-text-muted"
              data-test="card-clearing-drafted-help"
            >
              {{ t('cardClearing.draftedHelp') }}
            </p>
            <ul class="space-y-1">
              <li
                v-for="p in clearing.draftPayouts"
                :key="p.name"
                data-test="card-clearing-drafted"
              >
                <router-link
                  :to="{
                    name: 'document',
                    params: { schemaName: 'JournalEntry', name: p.name },
                  }"
                  class="link"
                  >{{ p.name }}</router-link
                >
                {{
                  t('cardClearing.draftedLine', {
                    date: day(p.date),
                    gross: money(p.gross),
                  })
                }}
                <!-- ui r185 (words-r185 W4d/W4e): its next step, on its own
                   line, linked to its approval. -->
                <div v-if="p.approval && stepOf(p)" class="text-sm">
                  <router-link
                    :to="{ name: 'detail', params: { id: p.approval.id } }"
                    class="link"
                    data-test="card-clearing-drafted-step"
                    >{{ t(stepOf(p)!) }}</router-link
                  >
                </div>
              </li>
            </ul>
          </div>
        </Card>

        <Card
          v-if="clearing && drafts"
          class="p-4 sm:p-6 space-y-4"
          data-test="card-payout"
        >
          <h2 class="font-semibold text-lg">
            {{ t('cardClearing.payout.title') }}
          </h2>
          <p class="text-sm text-text-muted">
            {{ t('cardClearing.payout.what') }}
          </p>
          <div
            v-if="done && donePayout"
            id="card-payout-done"
            tabindex="-1"
            role="status"
            class="space-y-1"
            data-test="card-payout-done"
          >
            <Alert tone="ok">
              {{
                // ui r185 (sweep 480): no "fees 0.00" when there are none.
                t(
                  feesNone
                    ? 'cardClearing.payout.doneNoFees'
                    : 'cardClearing.payout.done',
                  {
                    name: done.payout.name ?? '',
                    gross: money(donePayout.gross),
                    account: donePayout.clearingAccount,
                    net: money(donePayout.net),
                    bank: donePayout.bankAccount,
                    fees: money(donePayout.fees),
                    date: day(donePayout.date),
                  }
                )
              }}
              <template v-if="doneApproval">
                {{ t('cardClearing.payout.waits', { id: doneApproval.id }) }}
                <router-link
                  :to="{ name: 'detail', params: { id: doneApproval.id } }"
                  class="link"
                  data-test="card-payout-approval"
                  >{{ t('cardClearing.payout.open') }}</router-link
                >
              </template>
            </Alert>
            <p v-if="secondRequired" data-test="card-payout-second">
              {{ t('cardClearing.payout.second') }}
            </p>
          </div>
          <Alert
            v-if="refused"
            id="card-payout-refused"
            tabindex="-1"
            tone="error"
            data-test="card-payout-refused"
            >{{ refused }}</Alert
          >
          <form
            class="space-y-4"
            novalidate
            data-test="card-payout-form"
            @submit.prevent="send"
          >
            <fieldset :disabled="saving" class="space-y-4">
              <!-- Task ga5: it stops this form, so an attention in it. -->
              <Notice
                v-if="noPayBank"
                level="attention"
                data-test="card-payout-no-bank"
                >{{ t('cardClearing.payout.noBank') }}</Notice
              >
              <div v-else class="space-y-1 max-w-md">
                <Label for="card-payout-bank">{{
                  t('cardClearing.payout.bank')
                }}</Label>
                <Select
                  id="card-payout-bank"
                  v-model="bank"
                  data-test="card-payout-bank"
                >
                  <option value="" disabled>
                    {{ t('cardClearing.payout.pickBank') }}
                  </option>
                  <option
                    v-for="a in payBanks"
                    :key="a.account"
                    :value="a.account"
                  >
                    {{ a.account }}
                  </option>
                </Select>
              </div>
              <fieldset
                v-if="bank"
                class="space-y-2"
                :aria-invalid="has('bankLine') || undefined"
                data-test="card-payout-lines"
              >
                <legend class="font-medium">
                  {{ t('cardClearing.payout.line') }}
                </legend>
                <p
                  v-if="lines.data.value && !openIn.length"
                  data-test="card-payout-nolines"
                >
                  {{ t('cardClearing.payout.noLines', { bank }) }}
                </p>
                <label
                  v-for="(l, i) in openIn"
                  :key="l.name"
                  class="flex items-start gap-2"
                >
                  <input
                    :id="i === 0 ? 'card-payout-line-first' : undefined"
                    type="radio"
                    name="card-payout-line"
                    class="mt-1"
                    :value="l.name"
                    :checked="bankLine === l.name"
                    :data-test="`card-payout-line-${l.name}`"
                    @change="bankLine = l.name"
                  />
                  <span class="min-w-0 flex-1 break-words">
                    {{ day(l.date) }} · <strong>{{ money(l.amount) }}</strong>
                    <span v-if="l.description"> · {{ l.description }}</span>
                  </span>
                </label>
                <FieldError v-if="has('bankLine')" field="cardPayoutLine">{{
                  t('cardClearing.payout.lineMissing')
                }}</FieldError>
              </fieldset>
              <div class="space-y-1 max-w-xs">
                <Label for="card-payout-fees">{{
                  t('cardClearing.payout.fees')
                }}</Label>
                <Input
                  id="card-payout-fees"
                  v-model="fees"
                  inputmode="decimal"
                  autocomplete="off"
                  aria-describedby="card-payout-fees-help"
                  :aria-invalid="has('fees') || undefined"
                  data-test="card-payout-fees"
                />
                <HelpText id="card-payout-fees-help">{{
                  t('cardClearing.payout.feesHelp')
                }}</HelpText>
                <FieldError v-if="has('fees')" field="cardPayoutFees">{{
                  t('cardClearing.payout.feesBad')
                }}</FieldError>
              </div>
              <div class="space-y-1">
                <Label for="card-payout-remark">{{
                  t('cardClearing.payout.remark')
                }}</Label>
                <Textarea
                  id="card-payout-remark"
                  v-model="remark"
                  rows="2"
                  data-test="card-payout-remark"
                />
              </div>
              <Button
                type="submit"
                :disabled="saving"
                data-test="card-payout-send"
                >{{ t('cardClearing.payout.send') }}</Button
              >
            </fieldset>
          </form>
        </Card>
      </div>
    </StateBlock>
  </main>
</template>
