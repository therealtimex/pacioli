<script setup lang="ts">
/**
 * #6: Print a sales or purchase invoice or a payment as a PDF (a draft
 * prints watermarked DRAFT). The server draws it; the page saves the file
 * and keeps nothing. A document with text the bundled font cannot show
 * (Japanese, Chinese or Korean) says which font to add, and where.
 * issue 120 SG6 (Product/UX S2-1): under the done line, what a Singapore
 * tax invoice still lacks, worded by its code in the reader's language
 * (never the answer's English `text`, which is the agent's), and never on
 * the paper. A new print clears it, as it clears the done line. A posted
 * invoice keeps the addresses it was posted with (issue 50): an address it
 * lacks then (`fixed`) is corrected by a credit note and a new invoice,
 * not by printing again. A credit note's list says "this credit note"
 * (its model's `returnAgainst`), and so do its fixed address and its GST
 * worked out before the discount (on the invoice it credits).
 */
import { ref } from 'vue';
import { ApiError, isTokenRefusal } from '../lib/api';
import { listNames } from '../lib/companies';
import { downloadBytes } from '../lib/download';
import {
  fontMissing,
  isCreditNotePrint,
  isPdf,
  pdfBytes,
  sgLacksOf,
  type PrintResult,
  type SgTaxInvoiceLack,
} from '../lib/print';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { pack } from '../locales';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';

const props = defineProps<{ schemaName: string; name: string; draft: boolean }>();
const busy = ref(false);
const error = ref('');
const done = ref('');
/** issue 120 SG6: what the printed tax invoice lacks, in words, in order. */
const lacks = ref<string[]>([]);
/** issue 120 SG6: the list leads with "this credit note" for a credit note. */
const lacksCredit = ref(false);

/**
 * issue 120 SG6: one lack in the reader's words, by its code; `credit`: the
 * print is a credit note.
 */
function lackWords(w: SgTaxInvoiceLack, credit: boolean): string {
  // An address the posted document keeps (missing: not fixed).
  const fixed = w.fixed === true;
  switch (w.code) {
    case 'SG_TAX_INVOICE_NO_COMPANY_ADDRESS':
      return !fixed
        ? t('print.sgLacks.companyAddress')
        : credit
        ? t('print.sgLacks.companyAddressFixedCredit')
        : t('print.sgLacks.companyAddressFixed');
    case 'SG_TAX_INVOICE_NO_PARTY_ADDRESS': {
      const party = String(w.party ?? '');
      return !fixed
        ? t('print.sgLacks.partyAddress', { party })
        : credit
        ? t('print.sgLacks.partyAddressFixedCredit', { party })
        : t('print.sgLacks.partyAddressFixed', { party });
    }
    case 'SG_TAX_INVOICE_UNCODED_LINES': {
      const nums = (Array.isArray(w.lines) ? w.lines : []).map(String);
      // "2 and 3", as the page lists (GstF5Sheet's boxes).
      const lines = listNames(nums, pack(session.lang).locale);
      return w.draft
        ? tn('print.sgLacks.uncodedDraft', nums.length, { lines })
        : tn('print.sgLacks.uncodedPosted', nums.length, { lines });
    }
    case 'SG_CREDIT_NOTE_NO_REASON':
      return t('print.sgLacks.reason');
    case 'SG_TAX_INVOICE_GST_BEFORE_DISCOUNT':
      // A credit note was saved after the check: the invoice it credits wasn't.
      return credit
        ? t('print.sgLacks.gstBeforeDiscountCredit')
        : t('print.sgLacks.gstBeforeDiscount');
  }
}

async function print() {
  busy.value = true;
  error.value = '';
  done.value = '';
  lacks.value = [];
  lacksCredit.value = false;
  try {
    const p = (
      await api.view<{ print: PrintResult }>(
        token(),
        `print/${encodeURIComponent(props.schemaName)}/${encodeURIComponent(
          props.name
        )}`
      )
    ).print;
    const bytes = pdfBytes(p.pdfBase64);
    if (!isPdf(bytes) || bytes.length !== p.bytes) {
      error.value = t('print.bad');
      return;
    }
    downloadBytes(bytes, p.fileName, p.contentType || 'application/pdf');
    // lead r58: "1 page", by each language's plural rules.
    done.value = tn(p.watermark ? 'print.savedDraft' : 'print.saved', p.pages, {
      file: p.fileName,
    });
    const credit = isCreditNotePrint(p);
    lacks.value = sgLacksOf(p).map((w) => lackWords(w, credit));
    lacksCredit.value = credit;
  } catch (err) {
    const font = err instanceof ApiError ? fontMissing(err) : null;
    error.value = font
      ? t('print.fontMissing', font)
      : err instanceof ApiError && !isTokenRefusal(err)
      ? t('print.failed', { message: `${err.code}: ${err.message}` })
      : handleError(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="space-y-2" data-test="print">
    <Button
      variant="outline"
      :loading="busy"
      data-test="print-send"
      @click="print"
    >
      {{ draft ? t('print.draft') : t('print.send') }}
    </Button>
    <Alert v-if="done" tone="ok" data-test="print-done">{{ done }}</Alert>
    <Alert v-if="lacks.length" tone="warn" data-test="print-lacks">
      <p class="font-semibold">
        {{
          lacksCredit ? t('print.sgLacks.leadCredit') : t('print.sgLacks.lead')
        }}
      </p>
      <ul class="mt-1 list-disc pl-5 space-y-0.5">
        <li v-for="(lack, i) in lacks" :key="i" data-test="print-lack">
          {{ lack }}
        </li>
      </ul>
    </Alert>
    <Alert v-if="error" tone="error" data-test="print-error">{{ error }}</Alert>
  </div>
</template>
