<script setup lang="ts">
/**
 * #21 §1: a return of an earlier, posted sale. The cashier gives the
 * original invoice's number; the server says what can still be returned
 * (GET api/view/till-return-source). A sale of this session isn't
 * returned (it is discarded instead), and a sale whose session isn't
 * posted yet can't be. Nor can one paid with loyalty points, for now (issue
 * 180). The refund's amount is Pacioli's, from the original
 * sale's rates and taxes: the page sends the quantities and the method.
 */
import { computed, ref } from 'vue';
import type { ReturnSource, TillMethod } from '../../lib/till';
import {
  isZero,
  methodLabel,
  returnNotFoundText,
  unitLabel,
} from '../../lib/till';
import { toUnits } from '../../lib/money';
import { session as signedIn, t } from '../../lib/session';
import { amt } from '../../lib/format';
import { api, handleError, token } from '../../lib/useApi';
import Alert from '../ui/Alert.vue';
import Button from '../ui/Button.vue';
import Input from '../ui/Input.vue';
import Label from '../ui/Label.vue';
import Select from '../ui/Select.vue';

const props = defineProps<{
  session: string;
  currency: string;
  methods: TillMethod[];
  sending: boolean;
}>();
const emit = defineEmits<{
  (
    e: 'submit',
    body: {
      returnAgainst: string;
      lines: { item: string; quantity: string }[];
      refundMethod: string;
    }
  ): void;
}>();

const invoice = ref('');
const source = ref<ReturnSource | null>(null);
const qty = ref<Record<string, string>>({});
const method = ref(props.methods.find((m) => m.type === 'Cash')?.name ?? '');
const error = ref('');
const looking = ref(false);

async function look() {
  error.value = '';
  source.value = null;
  if (!invoice.value.trim()) return;
  looking.value = true;
  try {
    source.value = (
      await api.view<{ source: ReturnSource }>(token(), 'till-return-source', {
        session: props.session,
        invoice: invoice.value.trim(),
      })
    ).source;
    qty.value = {};
  } catch (err) {
    error.value =
      returnNotFoundText(err, invoice.value.trim()) ?? handleError(err);
  } finally {
    looking.value = false;
  }
}

const lines = computed(() =>
  (source.value?.lines ?? [])
    .map((l) => ({ item: l.item, quantity: (qty.value[l.item] ?? '').trim() }))
    .filter((l) => l.quantity !== '' && !isZero(l.quantity))
);
const tooMany = computed(() =>
  (source.value?.lines ?? []).filter((l) => {
    const q = (qty.value[l.item] ?? '').trim();
    if (q === '') return false;
    const u = toUnits(q);
    return u === null || u < 0n || u > (toUnits(l.returnable) ?? 0n);
  })
);
const canSend = computed(
  () =>
    source.value &&
    !source.value.sameSession &&
    !source.value.redeemedPoints &&
    source.value.posted &&
    lines.value.length > 0 &&
    !tooMany.value.length &&
    method.value
);
function submit() {
  if (!canSend.value || !source.value) return;
  emit('submit', {
    returnAgainst: source.value.invoice,
    lines: lines.value,
    refundMethod: method.value,
  });
}
defineExpose({
  reset() {
    invoice.value = '';
    source.value = null;
    qty.value = {};
  },
});
</script>

<template>
  <div class="space-y-3" data-test="till-return">
    <form
      class="flex flex-wrap items-end gap-2"
      novalidate
      @submit.prevent="look"
    >
      <div class="space-y-1">
        <Label for="till-return-invoice">{{ t('till.return.invoice') }}</Label>
        <Input
          id="till-return-invoice"
          v-model="invoice"
          size="sm"
          autocomplete="off"
          data-test="till-return-invoice"
        />
      </div>
      <Button variant="outline" size="sm" type="submit" :loading="looking">{{
        t('till.return.find')
      }}</Button>
    </form>
    <Alert v-if="error" tone="error" data-test="till-return-lookup-error">{{
      error
    }}</Alert>
    <template v-if="source">
      <Alert
        v-if="source.sameSession"
        tone="info"
        data-test="till-return-same"
        >{{ t('till.return.sameSession', { invoice: source.invoice }) }}</Alert
      >
      <Alert
        v-else-if="source.redeemedPoints"
        tone="warn"
        data-test="till-return-points"
      >
        <p>
          {{ t('till.return.redeemedPoints', { invoice: source.invoice }) }}
        </p>
        <!-- Product/UX ask 2, S3-1: what to do, on its own line. -->
        <p class="font-bold">
          {{
            t(
              signedIn.role === 'cashier'
                ? 'till.return.redeemedPointsDo'
                : 'till.return.redeemedPointsDoOwner'
            )
          }}
        </p>
      </Alert>
      <Alert
        v-else-if="!source.posted"
        tone="warn"
        data-test="till-return-unposted"
        >{{ t('till.return.notPosted', { invoice: source.invoice }) }}</Alert
      >
      <form v-else class="space-y-3" novalidate @submit.prevent="submit">
        <p class="text-sm">
          {{
            t('till.return.of', {
              invoice: source.invoice,
              customer: source.customer,
            })
          }}
        </p>
        <div class="overflow-x-auto">
          <table class="tbl tbl-cards" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('till.col.item') }}</th>
                <th class="num" role="columnheader">
                  {{ t('till.return.sold') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('till.return.returnable') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('till.col.rate') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('till.return.quantity') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr v-for="(l, i) in source.lines" :key="l.item" role="row">
                <td role="cell">{{ l.itemName }}</td>
                <td class="num" role="cell" :data-label="t('till.return.sold')">
                  {{ l.sold }} {{ unitLabel(l.unit) }}
                </td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('till.return.returnable')"
                >
                  {{ l.returnable }} {{ unitLabel(l.unit) }}
                </td>
                <td class="num" role="cell" :data-label="t('till.col.rate')">
                  {{ amt(l.rate, currency) }}
                </td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('till.return.quantity')"
                >
                  <input
                    :id="`till-return-qty-${i}`"
                    v-model="qty[l.item]"
                    class="ui-input till-count-input tnum text-right"
                    data-size="sm"
                    inputmode="decimal"
                    autocomplete="off"
                    :aria-label="
                      t('till.return.quantityOf', { item: l.itemName })
                    "
                    :aria-invalid="tooMany.includes(l)"
                    data-test="till-return-qty"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p
          v-if="tooMany.length"
          class="text-sm text-status-danger-fg"
          role="alert"
        >
          {{ t('till.return.tooMany') }}
        </p>
        <div class="flex flex-wrap items-end gap-2">
          <div class="space-y-1">
            <Label for="till-return-method">{{
              t('till.return.refundBy')
            }}</Label>
            <Select
              id="till-return-method"
              v-model="method"
              data-test="till-return-method"
            >
              <option v-for="m in methods" :key="m.name" :value="m.name">
                {{ methodLabel(m.name) }}
              </option>
            </Select>
          </div>
          <Button
            type="submit"
            :disabled="!canSend"
            :loading="sending"
            data-test="till-return-send"
            >{{ t('till.return.send') }}</Button
          >
        </div>
        <p class="text-sm text-text-muted">{{ t('till.return.byPacioli') }}</p>
      </form>
    </template>
  </div>
</template>
