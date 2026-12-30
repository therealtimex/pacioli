<script setup lang="ts">
/**
 * Issue 77: the till's sale as one Screen, from the real parts: the scan
 * field and the items it finds (ScanField), the cart (CartTable), the
 * total, the payment (PayFields), the bar a phone keeps at the bottom
 * (PayBar) and the finished sale's receipt (TillReceipt). Find an item,
 * change a quantity, take the money and press Sale: it works as a sale
 * does, on sample items.
 *
 * The real till asks the server for every total and saves drafts; here the
 * total is worked out from the sample rates and one tax, and nothing is
 * saved.
 */
import { computed, nextTick, ref } from 'vue';
import Alert from '../../src/components/ui/Alert.vue';
import Button from '../../src/components/ui/Button.vue';
import Card from '../../src/components/ui/Card.vue';
import HelpText from '../../src/components/ui/HelpText.vue';
import Icon from '../../src/components/ui/Icon.vue';
import Input from '../../src/components/ui/Input.vue';
import Label from '../../src/components/ui/Label.vue';
import PageHeader from '../../src/components/ui/PageHeader.vue';
import CartTable from '../../src/components/till/CartTable.vue';
import OwnerRunLine from '../../src/components/till/OwnerRunLine.vue';
import PayBar from '../../src/components/till/PayBar.vue';
import PayFields from '../../src/components/till/PayFields.vue';
import ScanField from '../../src/components/till/ScanField.vue';
import TillReceipt from '../../src/components/till/TillReceipt.vue';
import { amt, when } from '../../src/lib/format';
import { currencyDecimals, toUnits, unitsToString } from '../../src/lib/money';
import { t, tn } from '../../src/lib/session';
import {
  addToCart,
  cartIssues,
  minus,
  paymentState,
  plus,
  quickCash,
  sign,
  type CartLine,
  type Receipt,
  type TillItem,
  type TillMethod,
} from '../../src/lib/till';
import { CASHIER, RECEIPT } from '../sample/till';

const props = withDefaults(
  defineProps<{
    items: TillItem[];
    currency: string;
    methods: TillMethod[];
    notes: string[];
    /** One tax on everything, percent. */
    tax: number;
    /** The lines in the cart to start with. */
    cart?: CartLine[];
    /** What is typed in the scan field to start with. */
    typed?: string;
    /** What is typed for each payment method to start with. */
    paid?: Record<string, string>;
    /** Being priced, being sent, or sold. */
    state?: 'ready' | 'updating' | 'sending' | 'sold';
    canChangeRate?: boolean;
    canEditDiscount?: boolean;
  }>(),
  {
    cart: () => [],
    typed: '',
    paid: () => ({}),
    state: 'ready',
    canChangeRate: false,
    canEditDiscount: false,
  }
);

const updating = props.state === 'updating';
const sending = props.state === 'sending';

// ------------------------------------------------------------ the scan
const scan = ref(props.typed);
const active = ref(props.typed ? 0 : -1);
const note = ref('');
const results = computed(() => {
  const q = scan.value.trim().toLowerCase();
  return q
    ? props.items.filter((i) => i.itemName.toLowerCase().includes(q))
    : [];
});
function type(v: string) {
  scan.value = v;
  if (v.trim()) note.value = '';
  active.value = results.value.length ? 0 : -1;
}
function add(item: TillItem) {
  addToCart(cart.value, item);
  sold.value = null;
  scan.value = '';
  active.value = -1;
  note.value = t('till.scan.added', { item: item.itemName });
}
function enter() {
  const at = results.value[active.value];
  if (at) add(at);
  else if (scan.value.trim())
    note.value = t('till.scan.none', { code: scan.value.trim() });
}
function key(e: KeyboardEvent) {
  const n = results.value.length;
  if (e.key === 'Escape') type('');
  else if (n && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    active.value = (active.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
  }
}

// ------------------------------------------------------------ the cart
const copy = (l: CartLine): CartLine => ({ ...l });
const cart = ref<CartLine[]>(props.cart.map(copy));
const issues = computed(() => (cart.value.length ? cartIssues(cart.value, props.currency) : []));
/** Sample pricing only: the real total is the server's. */
const priced = computed(() => {
  if (!cart.value.length || issues.value.length) return null;
  const one = toUnits('1')!;
  const step = 10n ** BigInt(currencyDecimals(props.currency));
  const round = (u: bigint) => ((u * step + one / 2n) / one) * (one / step);
  const text = (u: bigint) =>
    unitsToString(u, currencyDecimals(props.currency));
  const rows = cart.value.map((l) => {
    const gross = (toUnits(l.quantity)! * toUnits(l.rate)!) / one;
    return round(
      gross - (gross * toUnits(l.discountPercent)!) / (one * 100n)
    );
  });
  const net = rows.reduce((a, b) => a + b, 0n);
  const taxes = round((net * BigInt(props.tax)) / 100n);
  return {
    rows: rows.map(text),
    net: text(net),
    tax: text(taxes),
    total: text(net + taxes),
  };
});

// ------------------------------------------------------------ the money
const paid = ref<Record<string, string>>({ ...props.paid });
const opened = ref<string[]>([]);
const cash = props.methods.find((m) => m.type === 'Cash') ?? null;
const shown = computed(() =>
  props.methods.filter(
    (m) =>
      !cash ||
      m.type === 'Cash' ||
      opened.value.includes(m.name) ||
      (paid.value[m.name] ?? '').trim() !== ''
  )
);
const list = computed(() =>
  props.methods.map((m) => ({
    method: m.name,
    amount: paid.value[m.name] ?? '',
  }))
);
const pay = computed(() =>
  priced.value
    ? paymentState(priced.value.total, list.value, props.methods)
    : null
);
const payWords = computed(() => {
  const p = pay.value;
  if (!p) return null;
  if (p.problem === 'short')
    return t('till.pay.due', { amount: amt(p.due, props.currency) });
  if (p.problem === 'nonCashOver') return t('till.pay.nonCashOver');
  if (p.problem === 'amount') return t('till.pay.badAmount');
  return t('till.pay.change', { amount: amt(p.change, props.currency) });
});
const canSell = computed(
  () => !!pay.value && !pay.value.problem && !updating && !sending
);
function take(method: string, amount: string) {
  paid.value = { ...paid.value, [method]: amount };
}
function rest(method: string) {
  const others = list.value
    .filter((p) => p.method !== method)
    .reduce((a, p) => plus(a, p.amount.trim() || '0'), '0');
  const left = minus(priced.value?.total ?? '0', others);
  take(method, sign(left) > 0 ? left : '');
}

// ------------------------------------------------------------ the sale
const soldNow = (): Receipt => ({
  ...RECEIPT,
  currency: props.currency,
  lines: cart.value.map((l, i) => ({
    itemName: l.item.itemName,
    quantity: l.quantity,
    unit: l.item.unit ?? '',
    rate: l.rate,
    discount: '0.00',
    amount: priced.value!.rows[i],
  })),
  netTotal: priced.value!.net,
  taxTotal: priced.value!.tax,
  grandTotal: priced.value!.total,
  payments: list.value.filter((p) => p.amount.trim()),
  change: pay.value!.change,
});
const sold = ref<Receipt | null>(null);
const doneWords = computed(() =>
  sold.value
    ? t('till.done', {
        invoice: sold.value.number,
        change: amt(sold.value.change, props.currency),
      })
    : null
);
function clear() {
  cart.value = [];
  paid.value = {};
  opened.value = [];
  note.value = '';
}
function sell() {
  if (!canSell.value) return;
  sold.value = soldNow();
  clear();
  focusScan();
}
function focusScan() {
  void nextTick(() => document.getElementById('till-scan')?.focus());
}
if (props.state === 'sold') {
  sold.value = soldNow();
  clear();
}
</script>

<template>
  <main
    class="p-3 sm:p-6 space-y-4"
    :data-currency="currency"
    data-screen="till-sale"
  >
    <PageHeader :title="t('till.title')">
      <template #actions>
        <Button variant="outline" size="sm" :to="{ name: 'till-close' }">{{
          t('till.toClose')
        }}</Button>
        <Button variant="outline" size="sm" :to="{ name: 'till-sessions' }">{{
          t('till.toSessions')
        }}</Button>
      </template>
    </PageHeader>
    <OwnerRunLine />
    <p class="text-sm text-text-muted">
      {{
        t('till.sessionLine', {
          session: RECEIPT.session,
          at: when('2026-11-30T15:00:00Z'),
          cashier: CASHIER,
        })
      }}
      · {{ tn('till.salesCount', sold ? 5 : 4) }}
    </p>
    <p class="text-xs text-text-muted">{{ t('till.keys') }}</p>

    <div class="s-till-grid">
      <Card class="p-4 space-y-3">
        <ScanField
          :model-value="scan"
          :results="results"
          :active="active"
          :note="note"
          :currency="currency"
          :disabled="sending"
          @update:model-value="type"
          @enter="enter"
          @key="key"
          @add="add"
        />
        <CartTable
          :cart="cart"
          :issues="issues"
          :currency="currency"
          :can-change-rate="canChangeRate"
          :can-edit-discount="canEditDiscount"
          @remove="(i) => (cart.splice(i, 1), focusScan())"
        />
      </Card>

      <Card class="p-4 space-y-3">
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="space-y-1">
            <Label for="s-till-customer">{{ t('till.customer') }}</Label>
            <Input
              id="s-till-customer"
              model-value="Walk-in (sample)"
              size="sm"
            />
          </div>
          <div class="space-y-1">
            <Label for="s-till-coupon">{{ t('till.coupon') }}</Label>
            <Input id="s-till-coupon" model-value="" size="sm" />
          </div>
          <div class="space-y-1">
            <Label for="s-till-points">{{ t('till.points') }}</Label>
            <Input id="s-till-points" model-value="" size="sm" />
          </div>
        </div>
        <Button
          variant="outline"
          :loading="updating"
          :disabled="!cart.length || sending"
          >{{ t('till.price') }}</Button
        >
        <template v-if="cart.length">
          <p v-if="updating" class="text-sm text-text-muted" role="status">
            <Icon name="spinner" /> {{ t('till.updating') }}
          </p>
          <p
            v-else-if="issues.length"
            class="text-sm text-status-warn-fg"
            role="status"
            data-test="s-till-why"
          >
            {{ t('till.total.fixLines') }}
          </p>
          <dl
            v-if="priced"
            class="text-sm tnum space-y-1"
            :class="{ 'opacity-60': updating }"
          >
            <div class="flex justify-between gap-4">
              <dt>{{ t('till.receipt.net') }}</dt>
              <dd>{{ amt(priced.net, currency) }}</dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt>{{ t('till.receipt.tax') }}</dt>
              <dd>{{ amt(priced.tax, currency) }}</dd>
            </div>
            <div
              class="
                flex
                justify-between
                gap-4
                text-xl
                font-semibold
                border-t border-border
                pt-1
              "
            >
              <dt>{{ t('till.receipt.total') }}</dt>
              <dd data-test="s-till-total">
                {{ amt(priced.total, currency) }}
              </dd>
            </div>
          </dl>
          <PayFields
            :methods="shown"
            :paid="paid"
            :priced="!!priced"
            :quick-for="cash ? cash.name : null"
            :quick="priced ? quickCash(priced.total, notes) : []"
            :quick-disabled="updating"
            :others="methods.filter((m) => !shown.includes(m))"
            :status="payWords"
            :currency="currency"
            :can-sell="canSell"
            :sending="sending"
            @type="take"
            @rest="rest"
            @quick="(a) => cash && take(cash.name, a)"
            @other="(m) => (opened.push(m), rest(m))"
            @sell="sell"
            @clear="clear"
          />
          <HelpText>{{ t('till.draftsOnly') }}</HelpText>
        </template>
      </Card>
    </div>

    <PayBar
      v-if="cart.length || sold"
      :has-cart="cart.length > 0"
      :total="priced ? priced.total : null"
      :currency="currency"
      :updating="updating"
      :why="issues.length ? t('till.total.fixLines') : ''"
      :status="payWords"
      sale-error=""
      :done="doneWords"
      :can-sell="canSell"
      :sending="sending"
      @sell="sell"
    />

    <Card v-if="sold" class="p-4 space-y-3" data-test="s-till-done">
      <Alert tone="ok">{{ doneWords }}</Alert>
      <TillReceipt :receipt="sold" />
      <Button variant="ghost" @click="(sold = null), focusScan()">{{
        t('till.next')
      }}</Button>
    </Card>
  </main>
</template>

<style>
/* As the till's own (pages/Till.vue .till-grid): the pay box beside the
   cart from 60 rem of content, under it before that. */
.s-till-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
}
@container content (min-width: 60rem) {
  .s-till-grid {
    grid-template-columns: minmax(0, 1fr) 20rem;
    align-items: start;
  }
}
</style>
