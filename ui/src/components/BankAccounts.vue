<script setup lang="ts">
import Card from './ui/Card.vue';
/**
 * Bank accounts: the ledger balance, the latest statement's closing balance
 * next to the books on that date, and the difference as the API states it
 * (after the reconciling items). A table from md up; cards below, so the
 * warning is never scrolled out of view on a phone.
 */
import { bankState, type BankAccountView } from '../lib/views';
import { t } from '../lib/session';
import { amt, day, drcr } from '../lib/format';

defineProps<{ accounts: BankAccountView[]; selected?: string }>();
const emit = defineEmits<{ (e: 'pick', account: string): void }>();

/** The account's own currency when it is not the company's. */
const fx = (a: BankAccountView) => (a.foreign ? a.currency : null);
/** The stated difference, in the account's currency (named when foreign). */
const difference = (a: BankAccountView) =>
  [amt(a.latestStatement?.difference, fx(a)), fx(a)].filter(Boolean).join(' ');
</script>

<template>
  <div>
    <Card as="div" class="hidden md:block overflow-x-auto box-hug">
      <table class="tbl" data-test="bank-accounts">
        <thead>
          <tr>
            <th>{{ t('bank.col.account') }}</th>
            <th class="num">{{ t('bank.col.ledger') }}</th>
            <th class="num">{{ t('bank.col.statement') }}</th>
            <th>{{ t('bank.col.state') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="a in accounts"
            :key="a.account"
            :class="a.account === selected ? 'bg-accent-subtle' : ''"
            :data-account="a.account"
          >
            <td>
              <button class="link text-left" @click="emit('pick', a.account)">
                {{ a.account }}
              </button>
              <span v-if="fx(a)" class="ml-1 text-xs text-text-muted">{{
                a.currency
              }}</span>
            </td>
            <td class="num">
              {{ drcr(a.ledgerBalance, fx(a)) }}
              <span v-if="fx(a)" class="block text-xs text-text-muted">{{
                drcr(a.baseLedgerBalance)
              }}</span>
            </td>
            <td class="num">
              <template v-if="a.latestStatement">
                {{
                  a.latestStatement.closingBalance === null
                    ? '—'
                    : amt(a.latestStatement.closingBalance, fx(a))
                }}
                <span class="block text-xs text-text-muted">{{
                  t('bank.ledgerAt', {
                    date: a.latestStatement.date,
                    balance: drcr(a.latestStatement.ledgerBalance, fx(a)),
                  })
                }}</span>
              </template>
              <span v-else class="text-text-muted">—</span>
            </td>
            <td>
              <span
                v-if="bankState(a) === 'differs'"
                class="font-semibold text-status-danger-fg"
                data-test="bank-differs"
              >
                ⚠
                {{ t('bank.differs', { difference: difference(a) }) }}
              </span>
              <span
                v-else-if="bankState(a) === 'matches'"
                class="text-status-success-fg"
                >✓ {{ t('bank.matches') }}</span
              >
              <span
                v-else-if="bankState(a) === 'noBalances'"
                class="text-status-warn-fg"
                >{{ t('bank.noBalances') }}</span
              >
              <span v-else class="text-text-muted">{{
                t('bank.noStatement')
              }}</span>
              <span
                v-if="a.unreconciledLines"
                class="block text-xs text-text-muted"
              >
                {{
                  t('bank.unreconciledCount', { count: a.unreconciledLines })
                }}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </Card>

    <ul class="md:hidden space-y-2" data-test="bank-cards">
      <Card
        v-for="a in accounts"
        :key="a.account"
        as="li"
        class="p-3 space-y-1"
        :class="a.account === selected ? 'border-accent' : ''"
      >
        <button
          class="link text-left font-medium"
          @click="emit('pick', a.account)"
        >
          {{ a.account }}
        </button>
        <p
          v-if="bankState(a) === 'differs'"
          class="font-semibold text-status-danger-fg"
          data-test="bank-differs-card"
        >
          ⚠
          {{ t('bank.differs', { difference: difference(a) }) }}
        </p>
        <p
          v-else-if="bankState(a) === 'matches'"
          class="text-status-success-fg"
        >
          ✓ {{ t('bank.matches') }}
        </p>
        <p
          v-else-if="bankState(a) === 'noBalances'"
          class="text-status-warn-fg"
        >
          {{ t('bank.noBalances') }}
        </p>
        <p v-else class="text-text-muted">{{ t('bank.noStatement') }}</p>
        <dl class="grid grid-cols-2 gap-x-2 text-sm">
          <dt class="text-text-muted">{{ t('bank.col.ledger') }}</dt>
          <dd class="num">{{ drcr(a.ledgerBalance, fx(a)) }}</dd>
          <template v-if="a.latestStatement">
            <dt class="text-text-muted">
              {{ t('bank.col.statement') }} ({{ day(a.latestStatement.date) }})
            </dt>
            <dd class="num">
              {{
                a.latestStatement.closingBalance === null
                  ? '—'
                  : amt(a.latestStatement.closingBalance, fx(a))
              }}
            </dd>
          </template>
        </dl>
        <p v-if="a.unreconciledLines" class="text-xs text-text-muted">
          {{ t('bank.unreconciledCount', { count: a.unreconciledLines }) }}
        </p>
      </Card>
    </ul>
  </div>
</template>
