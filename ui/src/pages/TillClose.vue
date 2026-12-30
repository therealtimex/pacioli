<script setup lang="ts">
/**
 * #21, `#/till/close?session=` (the till routes, lib/till.ts): close a
 * till session (rule B).
 *
 * 1. Count the drawer by denomination. Expected per method (opening +
 *    taken − refunded) is the server's, from the session's drafts.
 * 2. "Check the count" (POST …/close-preview, saves nothing) shows the
 *    difference, the closing entry it will draft and the till section as
 *    the approval will show it, marked as a preview.
 * 3. "Close and ask for approval" (POST …/close, idempotent): the server
 *    drafts the closing entry and requests one batch of the session's
 *    drafts. The page then opens that batch's approval page, where the
 *    stored till section is shown and decided (DecidePanel), never this
 *    page's preview.
 * 4. An empty session (nothing sold, counted even, no cash out) closes
 *    with nothing to approve or post (`batch: null`, `closed`): said here,
 *    with the session's page linked.
 * The preview's warnings (expected cash below zero) are shown as given.
 * Issue 120 SG6b-1 (S3-1): for a registered Singapore company, the items sold
 * this session with no GST code (`sgUncoded`) are named in the same
 * warning, after them, with the way out; nothing is said during the sale.
 * Issue 120 SG9a: the items sold under customer accounting (the same list's
 * entries with a `code`) in a block of their own after them, laid out the
 * same; no refusal. The till still offers no GST code.
 *
 * Task ga5 (G3 area 4, issue 160): the List template's header, back to
 * where it was opened (else the till; Product/UX ga5 Q4), Till sessions an
 * outline action; the read in a StateBlock, "no session open" its empty
 * state with the way to the till; a session no longer open a note; the
 * expected cash as cards up to 639 px. The warnings are unchanged.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  countBody,
  countReady,
  countTotal,
  methodLabel,
  minus,
  typedMoney,
  magnitude,
  sign,
  tillLabel,
  tillStatusKey,
  type ClosePreview,
  type TillClosed,
  type OutsideBooks as OutsideRows,
  type Till,
  type TillSession,
  type TillSessionRow,
} from '../lib/till';
import { tillRefusalText, useTillSend } from '../lib/useTillSend';
import { session, t } from '../lib/session';
import { amt, when } from '../lib/format';
import { currencyDecimals } from '../lib/money';
import { api, handleError as baseError, token } from '../lib/useApi';
import { usePageTitle } from '../lib/usePageTitle';
import { useBackLink } from '../lib/backLink';
import { errorWords } from '../lib/pageState';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import TypedNumber from '../components/TypedNumber.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import OwnerRunLine from '../components/till/OwnerRunLine.vue';
import CashierMark from '../components/till/CashierMark.vue';
import CountTable from '../components/till/CountTable.vue';
import NotRecorded from '../components/till/NotRecorded.vue';
import OutsideBooks from '../components/till/OutsideBooks.vue';
import TillSectionCard from '../components/till/TillSectionCard.vue';

/** The core's till refusals in words; anything else as usual. */
const handleError = (err: unknown) => tillRefusalText(err) ?? baseError(err);

usePageTitle(() => t('till.close.title'));

const route = useRoute();
const router = useRouter();
const send = useTillSend();

const name = computed(() =>
  typeof route.query.session === 'string' ? route.query.session : ''
);
const openRows = ref<TillSessionRow[] | null>(null);
const sess = ref<TillSession | null>(null);
const till = ref<Till | null>(null);
const loadError = ref('');

async function load() {
  loadError.value = '';
  sess.value = null;
  preview.value = null;
  try {
    if (closedEmpty.value && closedEmpty.value.session !== name.value)
      closedEmpty.value = null;
    if (!name.value) {
      openRows.value = (
        await api.view<{ sessions: TillSessionRow[] }>(token(), 'till-sessions', {
          status: 'open',
        })
      ).sessions;
      if (openRows.value.length === 1)
        void router.replace({ query: { session: openRows.value[0].name } });
      return;
    }
    const [s, tills] = await Promise.all([
      api.view<{ session: TillSession }>(
        token(),
        `till-sessions/${encodeURIComponent(name.value)}`
      ),
      api.view<{ tills: Till[] }>(token(), 'tills'),
    ]);
    sess.value = s.session;
    till.value = tills.tills.find((x) => x.name === s.session.till) ?? null;
  } catch (err) {
    loadError.value = handleError(err);
  }
}
onMounted(load);
watch(name, load);
// Task ga5 (G3 area 4, issue 160): back to where it was opened, else the
// till; the read in a StateBlock (no session open: its empty state).
const { back } = useBackLink(() => ({
  to: { name: 'till' },
  label: t('till.title'),
}));
const block = computed(() => {
  if (loadError.value) return 'error';
  if (!name.value)
    return !openRows.value
      ? 'loading'
      : openRows.value.length
      ? 'ready'
      : 'empty';
  return sess.value ? 'ready' : 'loading';
});

const cur = computed(() => sess.value?.currency ?? null);
const counts = ref<Record<string, string>>({});
const counted = computed(() =>
  till.value ? countTotal(
        countBody(till.value.denominations, counts.value, till.value.currency)
      ) : '0'
);
const cashOutAccount = ref('');
const cashOutAmount = ref('');
const preview = ref<ClosePreview | null>(null);
/** Issue 120 SG6b-1: the items sold with no GST code (Singapore only). */
const sgUncoded = computed(() =>
  (preview.value?.sgUncoded ?? []).filter((u) => !u.code)
);
/** Issue 120 SG9a: the items sold under customer accounting (with a code). */
const sgCustomerAccounting = computed(() =>
  (preview.value?.sgUncoded ?? []).filter((u) => !!u.code)
);
const warnings = computed(() => preview.value?.warnings ?? []);
const checking = ref(false);
const error = ref('');
const closedEmpty = ref<{
  session: string;
  closed: TillClosed;
  outside: OutsideRows[];
} | null>(null);
watch([counts, cashOutAccount, cashOutAmount], () => (preview.value = null), {
  deep: true,
});

const cashOut = computed(() =>
  typedMoney(cashOutAmount.value, till.value?.currency)
);
const cashOutIssue = computed(() => {
  const a = cashOut.value;
  if (!a) return '';
  if (a === '?') return t('till.close.cashOutBad');
  if (!cashOutAccount.value) return t('till.close.cashOutAccount');
  if (sign(minus(counted.value, a)) < 0) return t('till.close.cashOutMore');
  return '';
});
function body() {
  return {
    closingCount: countBody(
      till.value?.denominations ?? [],
      counts.value,
      till.value?.currency
    ),
    cashOut:
      cashOut.value && cashOutAccount.value
        ? { account: cashOutAccount.value, amount: cashOut.value }
        : null,
  };
}

/** #97 v2: a count by total is checked only with a valid total. */
const countOk = computed(() =>
  till.value
    ? countReady(till.value.denominations, counts.value, till.value.currency)
    : false
);
async function check() {
  if (!sess.value || cashOutIssue.value || !countOk.value) return;
  error.value = '';
  checking.value = true;
  try {
    preview.value = (
      await api.till.closePreview(token(), sess.value.name, body())
    ).preview;
  } catch (err) {
    error.value = handleError(err);
  } finally {
    checking.value = false;
  }
}

/**
 * Issue 199: an approver counting a cashier's session is recorded with the
 * cashier, and can't approve it if a second approver is required: said before
 * they count, since the count can't be given back.
 */
const ownerCounts = computed(
  () =>
    session.role !== 'cashier' &&
    sess.value?.status === 'open' &&
    !!sess.value.cashierLogin
);
/** null: not read; the server decides either way. */
const secondRequired = ref<boolean | null>(null);
/** Read, or can't be: the notice doesn't change under the reader. */
const secondRead = ref(false);
watch(ownerCounts, async (yes) => {
  if (!yes) return;
  try {
    secondRequired.value = (
      await api.approvalSettings(token())
    ).settings.requireSecondApprover;
  } catch {
    secondRequired.value = null;
  } finally {
    secondRead.value = true;
  }
});

const confirming = ref(false);
const sending = ref(false);
const closer = send.sender('close', (b: Record<string, unknown>) =>
  api.till.close(token(), sess.value?.name ?? '', b)
);
async function close() {
  if (!sess.value || !preview.value || !countOk.value) return;
  error.value = '';
  // One dialog at a time: a "Not recorded" block replaces this one.
  confirming.value = false;
  sending.value = true;
  try {
    const out = await send.run(
      closer,
      {
        ...body(),
        closedBy: session.name,
        // The server refuses if its difference isn't the one shown here.
        ...(preview.value.difference === null
          ? {}
          : { expectedDifference: preview.value.difference }),
      },
      'close'
    );
    if (out.batch) {
      // #65 P2: a cashier doesn't open approvals: their session's page,
      // which says its closing waits for the approver.
      void router.push(
        session.role === 'cashier'
          ? { name: 'till-session', params: { name: out.session.name } }
          : { name: 'detail', params: { id: out.batch.id } }
      );
      return;
    }
    if (out.closed) {
      closedEmpty.value = {
        session: out.session.name,
        closed: out.closed,
        outside: out.preview.outsideBooks ?? [],
      };
      await load();
    }
  } catch (err) {
    error.value = handleError(err);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="till-close">
    <PageHeader :title="t('till.close.title')" :back="back">
      <template #actions>
        <Button
          variant="outline"
          size="sm"
          :to="{ name: 'till-sessions' }"
          data-test="till-close-to-sessions"
          >{{ t('till.toSessions') }}</Button
        >
      </template>
    </PageHeader>
    <!-- Issue 199 (Product/UX, ask 5): not over a cashier's session, where the
         notice by the count says who can approve. -->
    <OwnerRunLine v-if="block !== 'loading' && !ownerCounts" />
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(loadError)"
      empty-icon="cash-register"
      @retry="load"
    >
      <template #empty
        ><span data-test="till-close-none">{{
          t('till.close.none')
        }}</span></template
      >
      <template #empty-action>
        <Button variant="outline" size="sm" :to="{ name: 'till' }">{{
          t('till.toTill')
        }}</Button>
      </template>
      <!-- Task ga5 (verifier ga5 v1 S2-1): the blocks keep 16 px between them inside StateBlock, whose slot has no spacing of its own. -->
      <div class="space-y-4">
        <ul v-if="!name && openRows" class="space-y-1">
          <li v-for="r in openRows" :key="r.name">
            <router-link class="link" :to="{ query: { session: r.name } }">{{
              t('till.close.pick', {
                session: r.name,
                till: tillLabel(r.till),
                cashier: r.cashier,
              })
            }}</router-link
            ><CashierMark :login="r.cashierLogin" />
          </li>
        </ul>

        <template v-if="sess">
          <p class="text-sm text-text-muted" data-test="till-session-line">
            {{
              t('till.sessionLine', {
                session: sess.name,
                at: when(sess.openedAt),
                cashier: sess.cashier,
              })
            }}<CashierMark :login="sess.cashierLogin" />
          </p>
          <OutsideBooks
            v-if="closedEmpty && closedEmpty.session === sess.name"
            :rows="closedEmpty.outside"
            :currency="cur"
          />
          <Alert
            v-if="closedEmpty && closedEmpty.session === sess.name"
            tone="ok"
            data-test="till-close-empty"
          >
            {{
              t('till.close.closedEmpty', {
                session: sess.name,
                amount: amt(closedEmpty.closed.closingTotal ?? '0', cur),
              })
            }}
            {{ ' ' }}
            <router-link
              class="link"
              :to="{ name: 'till-session', params: { name: sess.name } }"
              >{{ t('till.close.toSession') }}</router-link
            >
          </Alert>
          <Notice
            v-else-if="sess.status !== 'open'"
            level="note"
            data-test="till-close-not-open"
          >
            {{
              t('till.close.notOpen', {
                status: t(tillStatusKey(sess.status) ?? sess.status),
              })
            }}
            <router-link
              v-if="session.role === 'cashier'"
              class="link ml-1"
              :to="{ name: 'till-session', params: { name: sess.name } }"
              >{{ t('till.close.toSession') }}</router-link
            >
            <router-link
              v-else-if="sess.batch"
              class="link ml-1"
              :to="{ name: 'detail', params: { id: sess.batch } }"
              >{{ t('till.close.toBatch', { batch: sess.batch }) }}</router-link
            >
          </Notice>

          <template v-else-if="till">
            <Notice
              v-if="ownerCounts && secondRead"
              :level="secondRequired ? 'attention' : 'note'"
              :title="
                secondRequired
                  ? t('till.close.ownerCounts', { cashier: sess.cashier })
                  : undefined
              "
              data-test="till-close-owner-counts"
              >{{
                t(
                  secondRequired === null
                    ? 'till.close.ownerCountsUnknown'
                    : secondRequired
                    ? 'till.close.ownerCountsSecond'
                    : 'till.close.ownerCountsSelf',
                  { cashier: sess.cashier }
                )
              }}</Notice
            >
            <Card class="p-4 sm:p-6 space-y-3">
              <h2 class="font-semibold text-lg">
                {{ t('till.close.expected') }}
              </h2>
              <div class="overflow-x-auto">
                <!-- Task ga5: cards up to 639 px (it scrolled 30 px at 480 in pl). -->
                <table
                  class="tbl tbl-cards tbl-cards-wide"
                  role="table"
                  data-test="till-expected"
                >
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader">{{ t('till.col.method') }}</th>
                      <th class="num" role="columnheader">
                        {{ t('till.col.opening') }}
                      </th>
                      <th class="num" role="columnheader">
                        {{ t('till.col.taken') }}
                      </th>
                      <th class="num" role="columnheader">
                        {{ t('till.col.refunded') }}
                      </th>
                      <th class="num" role="columnheader">
                        {{ t('till.col.expected') }}
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    <tr
                      v-for="e in sess.expected ?? []"
                      :key="e.method"
                      role="row"
                    >
                      <td role="cell">
                        {{ methodLabel(e.method) }}
                        <span class="block text-xs text-text-muted">{{
                          e.account
                        }}</span>
                      </td>
                      <td
                        class="num"
                        role="cell"
                        :data-label="t('till.col.opening')"
                      >
                        {{ amt(e.opening, cur) }}
                      </td>
                      <td
                        class="num"
                        role="cell"
                        :data-label="t('till.col.taken')"
                      >
                        {{ amt(e.taken, cur) }}
                      </td>
                      <td
                        class="num"
                        role="cell"
                        :data-label="t('till.col.refunded')"
                      >
                        {{ amt(e.refunded, cur) }}
                      </td>
                      <td
                        class="num font-medium"
                        role="cell"
                        :data-label="t('till.col.expected')"
                      >
                        {{ amt(e.expected, cur) }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <HelpText>{{ t('till.close.nonCash') }}</HelpText>
            </Card>

            <Card
              as="form"
              class="p-4 sm:p-6 space-y-3"
              novalidate
              data-test="till-close-form"
              @submit.prevent="check"
            >
              <h2 class="font-semibold text-lg">{{ t('till.close.count') }}</h2>
              <CountTable
                v-model="counts"
                :denominations="till.denominations"
                :currency="till.currency"
                id-prefix="till-close"
                :disabled="sending"
              />
              <div class="grid gap-3 sm:grid-cols-2">
                <div class="space-y-1">
                  <Label for="till-cash-out-account">{{
                    t('till.close.cashOutTo')
                  }}</Label>
                  <Select
                    id="till-cash-out-account"
                    v-model="cashOutAccount"
                    data-test="till-cash-out-account"
                  >
                    <option value="">{{ t('till.close.noCashOut') }}</option>
                    <option
                      v-for="a in till.cashOutAccounts"
                      :key="a"
                      :value="a"
                    >
                      {{ a }}
                    </option>
                  </Select>
                </div>
                <div class="space-y-1">
                  <Label for="till-cash-out-amount">{{
                    t('till.close.cashOutAmount')
                  }}</Label>
                  <Input
                    id="till-cash-out-amount"
                    v-model="cashOutAmount"
                    size="sm"
                    class="tnum text-right"
                    inputmode="decimal"
                    autocomplete="off"
                    :aria-invalid="Boolean(cashOutIssue)"
                    data-test="till-cash-out-amount"
                  />
                  <TypedNumber
                    :text="cashOutAmount"
                    :how="currencyDecimals(till?.currency ?? null)"
                    :currency="till?.currency ?? ''"
                  />
                </div>
              </div>
              <p
                v-if="cashOutIssue"
                class="text-sm text-status-danger-fg"
                role="alert"
              >
                {{ cashOutIssue }}
              </p>
              <Button
                variant="outline"
                type="submit"
                :loading="checking"
                :disabled="Boolean(cashOutIssue) || !countOk"
                data-test="till-close-check"
                >{{ t('till.close.check') }}</Button
              >
            </Card>

            <Alert v-if="error" tone="error" data-test="till-close-error">{{
              error
            }}</Alert>

            <template v-if="preview">
              <Alert
                v-if="
                  warnings.length ||
                  sgUncoded.length ||
                  sgCustomerAccounting.length
                "
                tone="warn"
                data-test="till-close-warnings"
              >
                <p>{{ t('till.close.warnings') }}</p>
                <ul v-if="warnings.length" class="list-disc pl-5">
                  <li v-for="(w, i) in warnings" :key="i">{{ w }}</li>
                </ul>
                <!-- Issue 120 SG9a (Product/UX S3-1): 12 px above each Singapore
                 block, so two read as two. -->
                <div
                  v-if="sgUncoded.length"
                  class="mt-3"
                  data-test="till-close-sg-uncoded"
                >
                  <p>{{ t('till.close.sgUncoded.title') }}</p>
                  <ul class="list-disc pl-5">
                    <li v-for="(u, i) in sgUncoded" :key="i">
                      {{
                        t('till.close.sgUncoded.item', {
                          item: u.item,
                          count: u.sales,
                        })
                      }}
                    </li>
                  </ul>
                  <p class="mt-1" data-test="till-close-sg-uncoded-way-out">
                    {{ t('till.close.sgUncoded.wayOut') }}
                  </p>
                </div>
                <div
                  v-if="sgCustomerAccounting.length"
                  class="mt-3"
                  data-test="till-close-sg-customer-accounting"
                >
                  <p>{{ t('till.close.sgCustomerAccounting.title') }}</p>
                  <ul class="list-disc pl-5">
                    <li v-for="(u, i) in sgCustomerAccounting" :key="i">
                      {{
                        t('till.close.sgUncoded.item', {
                          item: u.item,
                          count: u.sales,
                        })
                      }}
                    </li>
                  </ul>
                  <p
                    class="mt-1"
                    data-test="till-close-sg-customer-accounting-way-out"
                  >
                    {{ t('till.close.sgCustomerAccounting.wayOutOption') }}
                  </p>
                </div>
              </Alert>
              <!-- The section says it when there is one. -->
              <OutsideBooks
                v-if="!preview.section"
                :rows="preview.outsideBooks ?? []"
                :currency="cur"
              />
              <TillSectionCard
                v-if="preview.section"
                :section="preview.section"
                source="preview"
                :denominations="till?.denominations ?? null"
              />
              <Card
                v-else
                class="p-4 sm:p-6 space-y-2"
                data-test="till-close-nothing"
              >
                <p class="font-semibold">{{ t('till.close.nothing') }}</p>
                <p class="text-sm tnum">
                  {{
                    t('till.close.nothingCounted', {
                      amount: amt(preview.closingTotal ?? '0', cur),
                    })
                  }}
                </p>
              </Card>
              <Card class="p-4 sm:p-6 space-y-3" data-test="till-close-request">
                <p
                  v-if="preview.overShort"
                  class="text-sm"
                  data-test="till-close-entry"
                >
                  {{
                    t(
                      sign(preview.difference) > 0
                        ? 'till.section.entryOver'
                        : 'till.section.entryShort',
                      {
                        amount: amt(magnitude(preview.overShort.amount), cur),
                        account: preview.overShort.account,
                      }
                    )
                  }}
                </p>
                <p v-if="preview.section" class="text-sm">
                  {{ t('till.close.whoApproves') }}
                </p>
                <Button
                  data-test="till-close-send"
                  @click="confirming = true"
                  >{{
                    t(
                      preview.section
                        ? 'till.close.send'
                        : 'till.close.sendEmpty'
                    )
                  }}</Button
                >
              </Card>
            </template>
          </template>
        </template>

        <Dialog
          id="till-close-confirm"
          :open="confirming"
          dismissal="explicit"
          role="alertdialog"
          data-test="till-close-confirm"
        >
          <template #title>{{
            t('till.close.confirmTitle', { session: sess?.name ?? '' })
          }}</template>
          <template #description>{{
            t(
              preview && !preview.section
                ? 'till.close.confirmBodyEmpty'
                : 'till.close.confirmBody'
            )
          }}</template>
          <p v-if="preview" class="tnum font-semibold">
            {{
              t(
                sign(preview.difference) > 0
                  ? 'till.section.over'
                  : sign(preview.difference) < 0
                  ? 'till.section.short'
                  : 'till.section.even',
                {
                  amount: amt(
                    sign(preview.difference) < 0
                      ? minus('0', preview.difference ?? '0')
                      : preview.difference,
                    cur
                  ),
                }
              )
            }}
          </p>
          <template #footer>
            <Button
              variant="outline"
              :disabled="sending"
              @click="confirming = false"
              >{{ t('decide.cancel') }}</Button
            >
            <Button
              autofocus
              :loading="sending"
              data-test="till-close-confirm-send"
              @click="close"
              >{{ t('till.close.confirmSend') }}</Button
            >
          </template>
        </Dialog>

        <NotRecorded
          :open="send.blocked.open"
          :what="send.blocked.what"
          :why="send.blocked.why"
          :trying="send.blocked.trying"
          :detail="send.blocked.detail"
          :request-key="send.blocked.key"
          @retry="send.retry"
        />
      </div>
    </StateBlock>
  </main>
</template>
