<script setup lang="ts">
/**
 * Issue 186 (task vn11): at a fiscal year end, the balances in another
 * currency the close check found at no revaluation's rate: the accounts,
 * then the open invoices. The books can't show that a rate hasn't changed
 * (nothing is posted then), so it says "none found", never "missing", and
 * it stops nothing. The two lists start closed, unless they are short
 * (Product/UX 186 S3-3): some owners see this every year with nothing to do.
 */
import { computed, nextTick, ref } from 'vue';
import { shownRate } from '../lib/bankRate';
import { amt, day } from '../lib/format';
import { documentTypeName } from '../lib/docTypes';
import { focusAfter } from '../lib/focusHeading';
import { byHandLines, firstLine, leftOutLine } from '../lib/foreignPaidBefore';
import type { PeriodCloseCheck } from '../lib/periodClose';
import { isNamedApprover, t } from '../lib/session';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import LinkedText from './LinkedText.vue';
import WholeText from './WholeText.vue';

type List = 'accounts' | 'invoices';
/** Ten rows, then all; one or two left over are shown, not hidden. */
const SHOWN = 10;
const LEFT_OVER = 2;
/** Up to this many in all: the lists start open. */
const FEW = 5;
const props = defineProps<{
  yearEnd: NonNullable<PeriodCloseCheck['yearEnd']>;
  /** The company's currency. */
  currency: string;
  /** The day the books are closed up to, when that covers the year end. */
  lockedTo: string | null;
}>();
const accounts = computed(() => props.yearEnd.foreignAccountsNotRevalued ?? []);
const invoices = computed(() => props.yearEnd.foreignInvoicesNotRevalued ?? []);
/** Issue 432: rates leave these out, so they go to the accountant instead. */
const leftOut = computed(
  () => invoices.value.filter((one) => one.leftOut).length
);
/** Issue 432: entries that rates of these would count twice, if any. */
const byHand = computed(() =>
  props.yearEnd.foreignRatesByHand
    ? byHandLines(props.yearEnd.foreignRatesByHand, t)
    : []
);
/** Issue 439: they changed after the rates of that day: the same ones again. */
const changed = computed(
  () => invoices.value.filter((one) => one.changed || one.stillInBooks).length
);
/** Issue 439: rates of that day had them, and would change them again. */
const accountsAgain = computed(() =>
  accounts.value.some((one) => one.ratesAgain)
);
const others = computed(
  () =>
    accounts.value.length +
    invoices.value.length -
    leftOut.value -
    changed.value
);
type Invoice = typeof invoices.value[number];
function changedLine(one: Invoice) {
  if (one.stillInBooks) {
    const amount = amt(one.stillInBooks.replace('-', ''), props.currency);
    return {
      text: t('close.rates.changed.paid', {
        amount: `${amount} ${props.currency}`,
      }),
      documents: [],
    };
  }
  const { since, rate, gain, later } = one.changed!;
  const loss = gain.startsWith('-');
  const lines = [
    t(`close.rates.changed.${loss ? 'loss' : 'gain'}`, {
      rates: since,
      rate: shownRate(rate, one.currency, props.currency),
      amount: `${amt(loss ? gain.slice(1) : gain, props.currency)} ${
        props.currency
      }`,
    }),
    ...(later.length
      ? [t('close.rates.changed.later', { documents: later.join(', ') })]
      : []),
  ];
  return {
    text: lines.join(' '),
    // A later document is an entry, or a credit note of the invoice's kind.
    documents: [since, ...later].map((name) => ({
      schemaName: /^[SP]INV/.test(name) ? one.schemaName : 'JournalEntry',
      name,
    })),
  };
}
const all = ref({ accounts: false, invoices: false });
const few = accounts.value.length + invoices.value.length <= FEW;
const opened = ref({ accounts: few, invoices: few });
const shown = <T>(rows: T[], list: List) =>
  all.value[list] || rows.length <= SHOWN + LEFT_OVER
    ? rows
    : rows.slice(0, SHOWN);
const accountRows = computed(() => shown(accounts.value, 'accounts'));
const invoiceRows = computed(() => shown(invoices.value, 'invoices'));

const vars = computed(() => ({
  date: day(props.yearEnd.fiscalYearEnd),
  lock: day(props.lockedTo ?? ''),
}));
/** Only the owner reopens the books: a named approver asks them. */
const help = computed(() =>
  !props.lockedTo
    ? 'close.rates.help'
    : isNamedApprover()
    ? 'close.rates.helpAskOwner'
    : 'close.rates.helpLocked'
);
/** The year's closing entries posted: a revaluation needs new ones. */
const closedEntries = computed(() => props.yearEnd.closingEntries.length > 0);

/** To the first row that wasn't on screen. */
async function showAll(list: List) {
  all.value[list] = true;
  await focusAfter(`#year-end-${list}-row-${SHOWN}`);
}
function toggled(list: List, event: Event) {
  opened.value[list] = (event.target as HTMLDetailsElement).open;
}
/** See them: both lists open, the title at the top of the screen. */
async function see() {
  opened.value = { accounts: true, invoices: true };
  await nextTick();
  await focusAfter('#year-end-rates-title');
  document
    .querySelector('#year-end-rates-title')
    ?.scrollIntoView?.({ block: 'start' });
}
defineExpose({ see });

/** A debt reads as what is owed; an overdrawn bank account keeps its minus. */
function balance(value: string, code: string, liability?: boolean) {
  return liability && value.startsWith('-')
    ? t('close.rates.owes', { amount: `${amt(value.slice(1), code)} ${code}` })
    : `${amt(value, code)} ${code}`;
}
const entry = (schemaName: string, name: string) => ({
  name: 'document',
  params: { schemaName, name },
});
</script>

<template>
  <Card class="p-4 space-y-4" data-test="year-end-rates">
    <div class="space-y-1">
      <h3 id="year-end-rates-title" class="font-semibold">
        {{
          t('close.rates.title', {
            count: String(accounts.length + invoices.length),
          })
        }}
      </h3>
      <p v-if="lockedTo" class="text-sm" data-test="year-end-locked">
        <WholeText :text="t('close.rates.locked', vars)" />
      </p>
      <p v-if="leftOut" class="text-sm" data-test="year-end-accountant">
        {{ t('close.rates.accountant', { count: String(leftOut) }) }}
      </p>
      <p v-if="changed" class="text-sm" data-test="year-end-changed">
        {{ t('close.rates.changed', { ...vars, count: String(changed) }) }}
      </p>
      <p v-if="others" class="text-sm" data-test="year-end-help">
        <template v-if="leftOut || changed">{{
          `${t('close.rates.forTheRest')} `
        }}</template>
        <WholeText :text="t(help, vars)" />
      </p>
      <p
        v-if="accountsAgain"
        class="text-sm"
        data-test="year-end-accounts-again"
      >
        {{ t('close.rates.accountsAgain') }}
      </p>
      <p
        v-if="closedEntries && (others || changed)"
        class="text-sm"
        data-test="year-end-closed"
      >
        {{ t('close.rates.closingAgain') }}
      </p>
      <p
        v-for="(line, n) in byHand"
        :key="n"
        class="text-sm break-words"
        data-test="year-end-by-hand"
      >
        <LinkedText v-bind="line" />
      </p>
    </div>

    <details
      v-if="accounts.length"
      :open="opened.accounts"
      data-test="year-end-accounts"
      @toggle="toggled('accounts', $event)"
    >
      <summary class="cursor-pointer text-sm font-semibold">
        {{ t('close.rates.accounts', { count: String(accounts.length) }) }}
      </summary>
      <table class="tbl tbl-cards" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('doc.col.account') }}</th>
            <th class="num" role="columnheader">
              {{ t('close.rates.balance') }}
            </th>
            <th class="num" role="columnheader">
              {{ t('close.rates.inBooks') }}
            </th>
            <th role="columnheader">{{ t('close.rates.revaluation') }}</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="(a, n) in accountRows"
            :id="`year-end-accounts-row-${n}`"
            :key="a.account"
            role="row"
          >
            <td class="break-words" role="cell">{{ a.account }}</td>
            <td class="num" role="cell" :data-label="t('close.rates.balance')">
              {{ balance(a.foreignBalance, a.currency, a.liability) }}
            </td>
            <td class="num" role="cell" :data-label="t('close.rates.inBooks')">
              {{ balance(a.bookBalance, currency, a.liability) }}
            </td>
            <td
              class="break-words"
              role="cell"
              :data-label="t('close.rates.revaluation')"
            >
              <template v-if="a.changedSince"
                >{{ t('close.rates.changedSince') }}{{ ' '
                }}<router-link
                  :to="entry('JournalEntry', a.changedSince)"
                  class="link id whitespace-nowrap"
                  >{{ a.changedSince }}</router-link
                ></template
              >
              <span v-else class="whitespace-nowrap">{{
                t('close.rates.noneFound')
              }}</span>
            </td>
          </tr>
        </tbody>
      </table>
      <Button
        v-if="accountRows.length < accounts.length"
        variant="outline"
        size="sm"
        data-test="year-end-accounts-all"
        @click="showAll('accounts')"
        >{{
          t('close.rates.showAll', { count: String(accounts.length) })
        }}</Button
      >
    </details>

    <details
      v-if="invoices.length"
      :open="opened.invoices"
      data-test="year-end-invoices"
      @toggle="toggled('invoices', $event)"
    >
      <summary class="cursor-pointer text-sm font-semibold">
        {{ t('close.rates.invoices', { count: String(invoices.length) }) }}
      </summary>
      <table class="tbl tbl-cards" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('close.col.document') }}</th>
            <th role="columnheader">{{ t('doc.col.party') }}</th>
            <th class="num" role="columnheader">{{ t('close.rates.owed') }}</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="(i, n) in invoiceRows"
            :id="`year-end-invoices-row-${n}`"
            :key="i.name"
            role="row"
          >
            <td class="break-words" role="cell">
              <router-link :to="entry(i.schemaName, i.name)" class="link"
                >{{ documentTypeName(t, i.schemaName) }}
                <span class="whitespace-nowrap">{{ i.name }}</span></router-link
              >
            </td>
            <td
              class="break-words"
              role="cell"
              :data-label="t('doc.col.party')"
            >
              {{ i.party }}
              <p
                v-if="i.leftOut"
                class="mt-1 text-sm"
                data-test="year-end-left-out"
              >
                <LinkedText v-bind="leftOutLine(i.leftOut, currency, t)" />
                {{
                  t(
                    i.leftOut.atOne
                      ? 'foreignPaidBefore.closeAtOne'
                      : 'foreignPaidBefore.close'
                  )
                }}
              </p>
              <p
                v-if="i.changed || i.stillInBooks"
                class="mt-1 text-sm"
                data-test="year-end-changed-line"
              >
                <LinkedText v-bind="changedLine(i)" />
              </p>
              <p v-if="i.first" class="mt-1 text-sm" data-test="year-end-first">
                <LinkedText v-bind="firstLine(i.first, currency, t)" />
              </p>
            </td>
            <td class="num" role="cell" :data-label="t('close.rates.owed')">
              {{ amt(i.owed, i.currency) }} {{ i.currency }}
            </td>
          </tr>
        </tbody>
      </table>
      <Button
        v-if="invoiceRows.length < invoices.length"
        variant="outline"
        size="sm"
        data-test="year-end-invoices-all"
        @click="showAll('invoices')"
        >{{
          t('close.rates.showAll', { count: String(invoices.length) })
        }}</Button
      >
    </details>
  </Card>
</template>
