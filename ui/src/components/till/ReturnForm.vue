<script setup lang="ts">
/**
 * #21 §1: a return of an earlier, posted sale. The cashier gives the
 * original invoice's number; the server says what can still be returned
 * (GET api/view/till-return-source). A sale of this session isn't
 * returned (it is discarded instead), and a sale whose session isn't
 * posted yet can't be. Nor, in Singapore, one paid with loyalty points
 * (issue 180). The refund's amount is Pacioli's, from the original
 * sale's rates and taxes: the page sends the quantities and the method.
 *
 * Issue 201: elsewhere, a sale paid with points is returned on figures the
 * cashier sees first (return-preview: pay back so much, give back so many
 * points), sent back with the return; changed since, the page shows the
 * new ones here (`figuresChanged`) to confirm again. The page asks for
 * them (`check`) and drops them when what is asked changes (`edit`). None
 * while another till session holds an unposted return of the sale.
 *
 * Now every return is checked first: the goods and the refund are shown before
 * anything is recorded. Each line of the sale has a box of its own and is
 * named by its number: kept by item, two lines of one item shared a box, and
 * its quantity was sent for both.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { ReturnPreview, ReturnSource, TillMethod } from '../../lib/till';
import {
  goodsOf,
  isZero,
  methodLabel,
  returnNotFoundText,
  unitLabel,
} from '../../lib/till';
import { toUnits } from '../../lib/money';
import { focusTarget } from '../../lib/fctChoices';
import { session as signedIn, t, tn } from '../../lib/session';
import { amt, num } from '../../lib/format';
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
  /** Issue 201: the figures shown for a sale paid with points (the page's). */
  figures?: ReturnPreview | null;
  /** They changed since they were first shown (RETURN_PREVIEW_CHANGED). */
  figuresChanged?: boolean;
  checking?: boolean;
  checkError?: string;
}>();
type ReturnLine = { item: string; line: number; quantity: string };
const emit = defineEmits<{
  (
    e: 'submit',
    body: {
      returnAgainst: string;
      lines: ReturnLine[];
      refundMethod: string;
      expected?: ReturnPreview;
    }
  ): void;
  /** Issue 201: the figures asked for these quantities and method. */
  (
    e: 'check',
    body: {
      returnAgainst: string;
      lines: ReturnLine[];
      refundMethod: string;
    }
  ): void;
  /** Issue 201: what was asked changed: the figures shown no longer hold. */
  (e: 'edit'): void;
}>();

const invoice = ref('');
const source = ref<ReturnSource | null>(null);
/** By the line's number. */
const qty = ref<Record<number, string>>({});
const method = ref(props.methods.find((m) => m.type === 'Cash')?.name ?? '');
const error = ref('');
const looking = ref(false);
watch([qty, method, source], () => emit('edit'), { deep: true });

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
  // Product/UX S3-1 (issue 192), for every return refusal: the Find button
  // disables itself while it looks, and focus falls to the page. A refusal
  // takes it, in view, as the record's and the check's do: the lookup's, or
  // the box shown in place of the form (a sale paid with points, not posted,
  // of this session, or with a points return in another session).
  const refused = error.value
    ? 'till-return-lookup-error'
    : source.value && !returnable(source.value)
    ? 'till-return-refused'
    : null;
  if (refused) {
    await nextTick();
    focusTarget(document.getElementById(refused));
  }
}

/** Whether the form is shown for it, rather than a box saying why not. */
function returnable(s: ReturnSource): boolean {
  return (
    !s.sameSession &&
    !s.pointsReturnInOtherSession &&
    !s.redeemedPoints &&
    !!s.posted
  );
}

const lines = computed(() =>
  (source.value?.lines ?? [])
    .map((l) => ({
      item: l.item,
      line: l.line,
      quantity: (qty.value[l.line] ?? '').trim(),
    }))
    .filter((l) => l.quantity !== '' && !isZero(l.quantity))
);
const tooMany = computed(() =>
  (source.value?.lines ?? []).filter((l) => {
    const q = (qty.value[l.line] ?? '').trim();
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
    !source.value.pointsReturnInOtherSession &&
    source.value.posted &&
    lines.value.length > 0 &&
    !tooMany.value.length &&
    method.value
);
function body() {
  return {
    returnAgainst: source.value?.invoice ?? '',
    lines: lines.value,
    refundMethod: method.value,
  };
}
function submit() {
  if (!canSend.value || !source.value) return;
  if (!props.figures) {
    emit('check', body());
    return;
  }
  emit('submit', { ...body(), expected: props.figures });
}
/**
 * Product/UX S3-3 (issue 201): the other till's session in the notice's
 * words, apart, so an approver (who can open and post it) gets a link to
 * its page; a cashier reads the same words, without one.
 */
const otherSessionParts = computed(() => {
  const o = source.value?.pointsReturnInOtherSession;
  if (!o || !source.value) return [];
  const mark = '\u0001';
  return t('till.return.pointsInOtherSession', {
    invoice: source.value.invoice,
    earlier: o.invoice,
    session: mark,
  })
    .split(mark)
    .flatMap((text, i) =>
      i ? [{ text: o.session, session: true }, { text }] : [{ text }]
    );
});
/** The item is on another line too, so its line is named with it. */
const onTwoLines = (l: { item: string }) =>
  (source.value?.lines ?? []).filter((x) => x.item === l.item).length > 1;
const lineOff = (l: ReturnSource['lines'][number]) =>
  l.discountPercent
    ? t('till.return.offPercent', { percent: num(Number(l.discountPercent)) })
    : l.discountAmount
    ? t('till.return.offAmount', {
        amount: amt(l.discountAmount, props.currency),
      })
    : '';
/** Which line and which batch, where the item's name doesn't say it. */
const lineMark = (l: ReturnSource['lines'][number]) =>
  [
    onTwoLines(l) ? t('till.return.line', { line: l.line }) : '',
    l.batch ? t('till.return.batch', { batch: l.batch }) : '',
  ]
    .filter(Boolean)
    .join(' · ');
/** The same inside a sentence. */
const lineWhere = (l: ReturnSource['lines'][number]) =>
  [
    onTwoLines(l) ? t('till.return.whereLine', { line: l.line }) : '',
    l.batch ? t('till.return.whereBatch', { batch: l.batch }) : '',
  ]
    .filter(Boolean)
    .join(', ');
/** The goods that come back, by line, as they will be recorded. */
const goodsText = computed(() => {
  const goods = lines.value.map((l) => {
    const its = source.value?.lines.find((x) => x.line === l.line);
    const what = [l.quantity, unitLabel(its?.unit ?? null), its?.itemName]
      .filter(Boolean)
      .join(' ');
    const where = its ? lineWhere(its) : '';
    return where ? t('till.return.goodsWhere', { goods: what, where }) : what;
  });
  return t('till.return.comesBack', { goods: goods.join('; ') });
});
/** Issue 468: of these goods the books have no delivery left. */
const notBackText = computed(() =>
  props.figures?.notBack?.length
    ? t('till.return.notBack', { goods: goodsOf(props.figures.notBack) })
    : ''
);
/** What the cashier hands over and gives back, in words. */
const figuresText = computed(() => {
  const f = props.figures;
  if (!f) return '';
  const p = Number(f.pointsBack?.points ?? 0);
  const points = tn('till.points', p, { n: num(p) });
  const withPoints = !!f.pointsBack;
  const money = f.refund && {
    amount: amt(f.refund.amount, props.currency),
    method: methodLabel(f.refund.method),
  };
  return [
    money
      ? withPoints
        ? t('till.return.figures', { ...money, points })
        : t('till.return.figuresMoney', money)
      : withPoints
      ? t('till.return.figuresNothing', { points })
      : t('till.return.figuresNoMoney'),
    isZero(f.creditedToAccount)
      ? ''
      : t('till.return.figuresCredited', {
          amount: amt(f.creditedToAccount, props.currency),
        }),
  ]
    .filter(Boolean)
    .join(' ');
});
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
    <Alert
      v-if="error"
      id="till-return-lookup-error"
      tone="error"
      tabindex="-1"
      data-test="till-return-lookup-error"
      >{{ error }}</Alert
    >
    <template v-if="source">
      <Alert
        v-if="source.sameSession"
        id="till-return-refused"
        tone="info"
        tabindex="-1"
        data-test="till-return-same"
        >{{ t('till.return.sameSession', { invoice: source.invoice }) }}</Alert
      >
      <Alert
        v-else-if="source.pointsReturnInOtherSession"
        id="till-return-refused"
        tone="info"
        tabindex="-1"
        data-test="till-return-points-in-other-session"
        ><template v-for="(p, i) in otherSessionParts" :key="i"
          ><RouterLink
            v-if="p.session && signedIn.role === 'approver'"
            :to="{ name: 'till-session', params: { name: p.text } }"
            class="link whitespace-nowrap"
            data-test="till-return-other-session-link"
            >{{ p.text }}</RouterLink
          ><template v-else>{{ p.text }}</template></template
        ></Alert
      >
      <Alert
        v-else-if="source.redeemedPoints"
        id="till-return-refused"
        tone="warn"
        tabindex="-1"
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
        id="till-return-refused"
        tone="warn"
        tabindex="-1"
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
              <tr v-for="(l, i) in source.lines" :key="l.line" role="row">
                <td role="cell">
                  {{ l.itemName }}
                  <span
                    v-if="lineMark(l)"
                    class="block break-words text-text-muted"
                    data-test="till-return-line"
                    >{{ lineMark(l) }}</span
                  >
                </td>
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
                  <span
                    v-if="lineOff(l)"
                    class="block text-text-muted"
                    data-test="till-return-line-off"
                    >{{ lineOff(l) }}</span
                  >
                </td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('till.return.quantity')"
                >
                  <input
                    :id="`till-return-qty-${i}`"
                    v-model="qty[l.line]"
                    class="ui-input till-count-input tnum text-right"
                    data-size="sm"
                    inputmode="decimal"
                    autocomplete="off"
                    :aria-label="
                      t('till.return.quantityOf', {
                        item: [l.itemName, lineWhere(l)]
                          .filter(Boolean)
                          .join(', '),
                      })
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
        <p
          v-if="source.pointsSale && !figures"
          class="text-sm"
          data-test="till-return-points-sale"
        >
          {{ t('till.return.pointsSale', { invoice: source.invoice }) }}
        </p>
        <div aria-live="polite">
          <Alert
            v-if="figures"
            :tone="figuresChanged ? 'warn' : 'info'"
            data-test="till-return-figures"
          >
            <p v-if="figuresChanged" class="font-bold">
              {{ t('till.return.figuresChanged') }}
            </p>
            <p data-test="till-return-goods">{{ goodsText }}</p>
            <p v-if="notBackText" class="font-bold" data-test="till-return-not-back">
              {{ notBackText }}
            </p>
            <p data-test="till-return-figures-text">{{ figuresText }}</p>
          </Alert>
          <Alert
            v-if="checkError"
            tone="error"
            data-test="till-return-check-error"
            >{{ checkError }}</Alert
          >
        </div>
        <div class="flex flex-wrap items-end gap-2">
          <!-- Product/UX S4-1 (issue 201): nothing is paid back (a sale paid
               wholly in points): no way to pay it back to choose. -->
          <div v-if="!figures || figures.refund" class="space-y-1">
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
            :loading="sending || !!checking"
            data-test="till-return-send"
            >{{
              t(figures ? 'till.return.confirm' : 'till.return.check')
            }}</Button
          >
        </div>
        <p class="text-sm text-text-muted">{{ t('till.return.byPacioli') }}</p>
      </form>
    </template>
  </div>
</template>
