<script setup lang="ts">
/**
 * Bank accounts with ledger and statement balance side by side and the
 * difference as the API states it. A table from md up; cards below, so the
 * warning is never scrolled out of view on a phone.
 */
import { bankState, type BankAccountView } from '../lib/views';
import { t } from '../lib/session';
import { amt, drcr } from '../lib/format';

defineProps<{ accounts: BankAccountView[]; selected?: string }>();
const emit = defineEmits<{ (e: 'pick', account: string): void }>();
</script>

<template>
  <div>
    <div class="hidden md:block card overflow-x-auto">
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
            :class="a.account === selected ? 'bg-blue-50' : ''"
            :data-account="a.account"
          >
            <td>
              <button
                class="underline text-left"
                @click="emit('pick', a.account)"
              >
                {{ a.account }}
              </button>
              <span
                v-if="a.accountCurrency"
                class="ml-1 text-xs text-gray-600"
                >{{ a.accountCurrency }}</span
              >
            </td>
            <td class="num">
              {{ drcr(a.ledgerBalance, a.accountCurrency) }}
              <span
                v-if="a.accountCurrency"
                class="block text-xs text-gray-600"
                >{{ drcr(a.baseLedgerBalance) }}</span
              >
            </td>
            <td class="num">
              <template v-if="a.statement">
                {{ amt(a.statement.closingBalance, a.accountCurrency) }}
                <span class="block text-xs text-gray-600">{{
                  a.statement.date
                }}</span>
              </template>
              <span v-else class="text-gray-500">—</span>
            </td>
            <td>
              <span
                v-if="bankState(a) === 'differs'"
                class="font-semibold text-red-800"
                data-test="bank-differs"
              >
                ⚠
                {{
                  t('bank.differs', {
                    difference: amt(a.difference, a.accountCurrency),
                  })
                }}
              </span>
              <span
                v-else-if="bankState(a) === 'matches'"
                class="text-green-800"
                >✓ {{ t('bank.matches') }}</span
              >
              <span v-else class="text-gray-600">{{
                t('bank.noStatement')
              }}</span>
              <span
                v-if="a.unreconciledLines"
                class="block text-xs text-gray-700"
              >
                {{
                  t('bank.unreconciledCount', { count: a.unreconciledLines })
                }}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <ul class="md:hidden space-y-2" data-test="bank-cards">
      <li
        v-for="a in accounts"
        :key="a.account"
        class="card p-3 space-y-1"
        :class="a.account === selected ? 'border-blue-400' : ''"
      >
        <button
          class="underline text-left font-medium"
          @click="emit('pick', a.account)"
        >
          {{ a.account }}
        </button>
        <p
          v-if="bankState(a) === 'differs'"
          class="font-semibold text-red-800"
          data-test="bank-differs-card"
        >
          ⚠
          {{
            t('bank.differs', {
              difference: amt(a.difference, a.accountCurrency),
            })
          }}
        </p>
        <p v-else-if="bankState(a) === 'matches'" class="text-green-800">
          ✓ {{ t('bank.matches') }}
        </p>
        <p v-else class="text-gray-600">{{ t('bank.noStatement') }}</p>
        <dl class="grid grid-cols-2 gap-x-2 text-sm">
          <dt class="text-gray-600">{{ t('bank.col.ledger') }}</dt>
          <dd class="num">{{ drcr(a.ledgerBalance, a.accountCurrency) }}</dd>
          <template v-if="a.statement">
            <dt class="text-gray-600">
              {{ t('bank.col.statement') }} ({{ a.statement.date }})
            </dt>
            <dd class="num">
              {{ amt(a.statement.closingBalance, a.accountCurrency) }}
            </dd>
          </template>
        </dl>
        <p v-if="a.unreconciledLines" class="text-xs text-gray-700">
          {{ t('bank.unreconciledCount', { count: a.unreconciledLines }) }}
        </p>
      </li>
    </ul>
  </div>
</template>
