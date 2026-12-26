<script setup lang="ts">
/**
 * issue 109 (task vn11; Product/UX vn11 ask 5, answer 2): the paper of the
 * contractor tax return, for the accountant to hold against form 01/NTNN.
 * Part I's own table, columns (1) to (14), with the headings as printed in
 * Circular 89/2026's signed text (pp. 475–476), under them the session's
 * words when they aren't Vietnamese. The column numbers repeat on every
 * page (thead). The preview sentence and whatever makes the total less
 * than whole print with it; links and buttons don't.
 *
 * Columns (2) to (4), the contractor's tax code in Vietnam and the
 * contract, aren't in the books: left empty, and said.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import { amt, day } from '../lib/format';
import { percentWords, runWords } from '../lib/fctTerms';
import {
  ACCOUNTANT,
  differing,
  differKey,
  inReturn,
  leftOut,
  maybeReinsurers,
  onOtherForm,
  rowsOf,
  type FctReturn,
} from '../lib/fctReturn';

import { movedWords } from '../lib/fctTaxLink';

const props = defineProps<{ ret: FctReturn; companyName: string }>();
/** vn11: entries a link moved into or out of this month, under the form. */
const moved = computed(() => [
  ...(props.ret.taxLinks?.linkedIn ?? []).map((l) =>
    movedWords(l, 'in', { t, day, month: monthName })
  ),
  ...(props.ret.taxLinks?.linkedOut ?? []).map((l) =>
    movedWords(l, 'out', { t, day, month: monthName })
  ),
]);
const monthName = (m: string) => runWords({ from: m, to: m }, session.lang, t);

/** issue 382: goods with prices of their own have a row of their own. */
const rows = computed(() =>
  inReturn(props.ret).flatMap((c) => rowsOf(c).map((r) => ({ ...r, c })))
);
const out = computed(() => leftOut(props.ret));
const differs = computed(() => differing(props.ret));
const elsewhere = computed(() => onOtherForm(props.ret));
const noFigures = computed(() => props.ret.unlinked ?? []);
/** Tax with no contractor is the month's matter, not one payment's. */
const loose = computed(
  () => !props.ret.payment && props.ret.ledger.unattributed.length > 0
);
const reinsurers = computed(() => maybeReinsurers(props.ret));
const month = computed(() =>
  runWords(
    { from: props.ret.period, to: props.ret.period },
    session.lang,
    t
  )
);
const money = (v: string) => amt(v, props.ret.currency);
const percent = (n: number) => percentWords(n, session.lang);
const foreign = computed(() => session.lang !== 'vi');

/** The form's headings, as printed. */
const HEAD = {
  no: 'STT',
  1: 'Nội dung',
  2: 'Mã số thuế của NTNN tại Việt Nam (nếu có)',
  contract: 'Hợp đồng',
  3: 'Số',
  4: 'Ngày/tháng/năm',
  5: 'Số tiền thanh toán',
  6: 'Ngày thanh toán',
  vat: 'Thuế giá trị gia tăng (GTGT)',
  7: 'Doanh thu tính thuế',
  8: 'Tỷ lệ % để tính thuế GTGT',
  9: 'Thuế GTGT phải nộp',
  cit: 'Thuế thu nhập doanh nghiệp (TNDN)',
  10: 'Doanh thu tính thuế',
  11: 'Tỷ lệ (%) thuế TNDN',
  12: 'Số thuế được miễn giảm theo Hiệp định',
  13: 'Thuế TNDN phải nộp',
  14: 'Tổng số thuế phải nộp vào Ngân sách Nhà nước',
} as const;
const NUMBERS = [
  '(1)',
  '(2)',
  '(3)',
  '(4)',
  '(5)',
  '(6)',
  '(7)',
  '(8)',
  '(9=7x8)',
  '(10)',
  '(11)',
  '(12)',
  '[13=(10x11)-(12)]',
  '(14)=(9)+(13)',
];
const own = (key: string) => (foreign.value ? t(key) : '');
</script>

<template>
  <div class="fct-form" data-test="fct-form">
    <p class="fct-form-notice">{{ t('vatReturn.preview') }}</p>
    <p class="fct-form-title">{{ t('fctReturn.title') }}</p>
    <p>{{ companyName }} · {{ month }} · {{ t('fctReturn.form.unit') }}</p>
    <p>
      <template v-if="ret.payment">{{
        t('fctReturn.form.payment', {
          name: ret.payment.name,
          date: day(ret.payment.date),
          due: day(ret.payment.dueOn),
        })
      }}</template>
      <template v-else-if="ret.declareByMonth.inForce">{{
        t('fctReturn.dueByMonth', { date: day(ret.dueOn) })
      }}</template>
      <template v-else
        >{{ t('fctReturn.basis') }}{{ ' ' }}
        {{ t('fctReturn.basisMonth', { date: day(ret.dueOn) }) }}</template
      >
      {{ ' ' }}{{ t('fctReturn.holiday') }}
    </p>
    <ul
      v-if="
        out.length ||
        differs.length ||
        reinsurers.length ||
        loose ||
        noFigures.length
      "
      class="fct-form-notice"
      data-test="fct-form-not-whole"
    >
      <li v-for="c in out" :key="c.party">
        {{ t('fctReturn.leftOut') }}
        {{
          t('fctReturn.leftOutOne', {
            party: c.party,
            missing: c.missing
              .map((k) => t(`fctReturn.missing.${k}`))
              .join(', '),
            paid: `${money(c.paid)} ${ret.currency}`,
          })
        }}
      </li>
      <li v-for="c in differs" :key="c.party">
        {{ t(differKey(c), { party: c.party }) }}
      </li>
      <li v-for="c in noFigures" :key="c.party">
        {{ t('fctReturn.withoutFigures', { party: c.party }) }}
      </li>
      <li v-if="loose">
        {{ t('fctReturn.loose', { account: ret.ledger.citAccount }) }}
      </li>
      <li v-for="c in reinsurers" :key="c.party">
        {{ t('fctReturn.reinsurer', { party: c.party }) }}
      </li>
    </ul>
    <p v-if="elsewhere.length">
      {{
        t('fctReturn.elsewhere', {
          names: elsewhere.map((c) => c.party).join(', '),
        })
      }}
    </p>
    <table>
      <thead>
        <tr>
          <th rowspan="2" scope="col">{{ HEAD.no }}</th>
          <th rowspan="2" scope="col">
            {{ HEAD[1] }}{{ ' ' }}<small>{{ own('fctReturn.form.1') }}</small>
          </th>
          <th rowspan="2" scope="col">
            {{ HEAD[2] }}{{ ' ' }}<small>{{ own('fctReturn.form.2') }}</small>
          </th>
          <th colspan="2" scope="colgroup">
            {{ HEAD.contract }}{{ ' '
            }}<small>{{ own('fctReturn.form.contract') }}</small>
          </th>
          <th rowspan="2" scope="col">
            {{ HEAD[5] }}{{ ' ' }}<small>{{ own('fctReturn.col.5') }}</small>
          </th>
          <th rowspan="2" scope="col">
            {{ HEAD[6] }}{{ ' ' }}<small>{{ own('fctReturn.col.6') }}</small>
          </th>
          <th colspan="3" scope="colgroup">{{ HEAD.vat }}</th>
          <th colspan="4" scope="colgroup">{{ HEAD.cit }}</th>
          <th rowspan="2" scope="col">
            {{ HEAD[14] }}{{ ' ' }}<small>{{ own('fctReturn.col.14') }}</small>
          </th>
        </tr>
        <tr>
          <th scope="col">
            {{ HEAD[3] }}{{ ' ' }}<small>{{ own('fctReturn.form.3') }}</small>
          </th>
          <th scope="col">
            {{ HEAD[4] }}{{ ' ' }}<small>{{ own('fctReturn.form.4') }}</small>
          </th>
          <th
            v-for="n in ([7, 8, 9, 10, 11, 12, 13] as const)"
            :key="n"
            scope="col"
          >
            {{ HEAD[n] }}{{ ' ' }}<small>{{ own(`fctReturn.col.${n}`) }}</small>
          </th>
        </tr>
        <tr class="fct-form-numbers">
          <th></th>
          <th v-for="n in NUMBERS" :key="n" scope="col">{{ n }}</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="({ c, part, columns: k }, i) in rows"
          :key="`${c.party}/${part}`"
          data-test="fct-form-row"
        >
          <td>{{ i + 1 }}</td>
          <td class="fct-form-name">
            {{ c.party }}{{ ' '
            }}<small>{{
              part === 'goods'
                ? t('fctGoods.formGoods')
                : t('fctReturn.form.work', {
                    vat: t(`fctTerms.vat.${c.vatGroup}.name`),
                    cit: t(`fctTerms.cit.${c.citLine}.name`),
                  })
            }}</small>
          </td>
          <td></td>
          <td></td>
          <td></td>
          <td class="n">{{ money(k['5']) }}</td>
          <td>
            <div
              v-for="p in c.payments"
              :key="`${p.schemaName}/${p.name}`"
              class="fct-form-day"
            >
              {{ day(p.date) }}
            </div>
          </td>
          <td class="n">{{ money(k['7']) }}</td>
          <td class="n">{{ percent(k['8']) }}</td>
          <td class="n">{{ money(k['9']) }}</td>
          <td class="n">{{ money(k['10']) }}</td>
          <td class="n">{{ percent(k['11']) }}</td>
          <td class="n">{{ money(k['12']) }}</td>
          <td class="n">{{ money(k['13']) }}</td>
          <td class="n">{{ money(k['14']) }}</td>
        </tr>
        <tr class="fct-form-total" data-test="fct-form-total">
          <td></td>
          <td>
            Tổng{{ ' ' }}<small>{{ own('fctReturn.sum') }}</small>
          </td>
          <td colspan="7"></td>
          <td class="n">{{ money(ret.totals['9']) }}</td>
          <td colspan="2"></td>
          <td class="n">{{ money(ret.totals['12']) }}</td>
          <td class="n">{{ money(ret.totals['13']) }}</td>
          <td class="n">{{ money(ret.totals['14']) }}</td>
        </tr>
      </tbody>
    </table>
    <!-- vn11 (PUX 16): under the form, never inside its boxes. -->
    <ul v-if="moved.length" class="fct-form-notice" data-test="fct-form-moved">
      <li v-for="w in moved" :key="w">{{ w }}</li>
    </ul>
    <p>{{ t('fctReturn.accountant') }}</p>
    <ul class="fct-form-list">
      <li v-for="k in ACCOUNTANT" :key="k">
        {{ t(`fctReturn.accountant.${k}`) }}
      </li>
    </ul>
    <p v-if="ret.vatCut">{{ t('fctTerms.vatCut') }}</p>
  </div>
</template>

<style>
/* Paper: dark on white whatever the theme (a token would print the dark
   theme's light text). */
.fct-form {
  color-scheme: light;
  color: CanvasText;
  background: Canvas;
  font-size: 9pt;
  line-height: 1.35;
}
.fct-form .fct-form-title {
  font-size: 13pt;
  font-weight: 600;
  margin: 0.5rem 0 0.25rem;
}
.fct-form p,
.fct-form ul {
  margin: 0.25rem 0;
}
.fct-form-notice {
  font-weight: 600;
}
.fct-form table {
  width: 100%;
  border-collapse: collapse;
  margin: 0.5rem 0;
  font-size: 7.5pt;
}
.fct-form th,
.fct-form td {
  border: 1px solid CanvasText;
  padding: 2px 3px;
  vertical-align: top;
}
.fct-form th {
  text-align: center;
  font-weight: 600;
}
.fct-form small {
  display: block;
  font-size: 6.5pt;
  font-weight: 400;
}
.fct-form small:empty {
  display: none;
}
.fct-form td.n {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.fct-form .fct-form-name {
  min-width: 7rem;
  overflow-wrap: anywhere;
}
.fct-form .fct-form-day {
  white-space: nowrap;
}
.fct-form .fct-form-numbers th {
  font-weight: 400;
}
.fct-form .fct-form-total td {
  font-weight: 600;
}
.fct-form thead {
  display: table-header-group;
}
.fct-form tr {
  break-inside: avoid;
}
/* The form alone prints, in the page's own flow, so its heading repeats
   and no blank pages follow (pages/ContractorReturn.vue puts it in body). */
@media screen {
  .fct-form-paper {
    display: none;
  }
}
/* A named page, so no other page prints landscape for it. In the CSS: the
   server's style policy blocks a <style> added while printing. */
@page fct-form {
  size: A4 landscape;
  margin: 12mm;
}
@media print {
  .fct-form-paper {
    page: fct-form;
  }
  body.fct-return-printing > :not(.fct-form-paper) {
    display: none !important;
  }
  body:not(.fct-return-printing) > .fct-form-paper {
    display: none;
  }
}
</style>
