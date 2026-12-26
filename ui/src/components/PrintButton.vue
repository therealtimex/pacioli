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
 * issue 120 SG6b-2 (Product/UX Q4, Q5, Q6, (e), (g), S3-3): `simplified`
 * (the document page, when the view offers it) adds "Print simplified tax
 * invoice", the ghost beside the outline full print, as the till's pair;
 * the first is then named. Each print lists its own paper's lacks; after
 * the full one, when only the customer's address is lacking, one line
 * points to the second button. Focus returns to the button that printed.
 */
import { nextTick } from 'vue';
import { ApiError, isTokenRefusal } from '../lib/api';
import { listNames } from '../lib/companies';
import { downloadBytes } from '../lib/download';
import {
  fontMissing,
  isCreditNotePrint,
  isPdf,
  onlyPartyAddress,
  pdfBytes,
  sgLacksOf,
  type PrintResult,
  type SgTaxInvoiceLack,
} from '../lib/print';
import { errorWords } from '../lib/pageState';
import { printState } from '../lib/printState';
import type { Paper, PrintState } from '../lib/printState';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { pack } from '../locales';
import Alert from './ui/Alert.vue';
import CopyTag from './CopyTag.vue';
import Button from './ui/Button.vue';

const props = withDefaults(
  defineProps<{
    schemaName: string;
    name: string;
    draft: boolean;
    /** issue 120 SG6b-2: offer "Print simplified tax invoice" too. */
    simplified?: boolean;
    /**
     * Task ga1 (Product/UX ga1 S3-3): the buttons alone (in PageHeader's
     * actions), the results alone (full width under the header), or both,
     * as before. Two parts share one `state`.
     */
    part?: 'all' | 'buttons' | 'results';
    state?: PrintState | null;
  }>(),
  { simplified: false, part: 'all', state: null }
);
const {
  busy,
  error,
  done,
  lacks,
  lacksCredit,
  lacksPaper,
  wayOut,
  confirmPage,
} =
  // eslint-disable-next-line vue/no-setup-props-destructure
  props.state ?? printState();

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
    case 'SG_TAX_INVOICE_NO_PARTY_GST_NUMBER':
      // Issue 120 L26: where the owner's confirm page lists the document,
      // the owner's words are followed by a link to it (confirmLink), and
      // anyone else's say the owner confirms it there. Else as before.
      return t(
        !onConfirmPage(w)
          ? 'print.sgLacks.partyGstNumber'
          : isOwnerSignIn()
          ? 'print.sgLacks.partyGstNumberConfirmOwner'
          : 'print.sgLacks.partyGstNumberConfirm',
        { party: String(w.party ?? '') }
      );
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

/** Issue 120 L26: print's `confirmPage` on the GST number's lack. */
const onConfirmPage = (w: SgTaxInvoiceLack) =>
  (w as SgTaxInvoiceLack & { confirmPage?: unknown }).confirmPage === true;
/** Issue 120 L26: the owner's link to the confirm page, after lack `i`. */
const confirmLink = (i: number) =>
  isOwnerSignIn() && confirmPage.value?.lack === i
    ? { name: 'invoicenow-confirm', query: { party: confirmPage.value.party } }
    : null;

async function print(paper: Paper, event?: Event) {
  if (busy.value) return;
  // (g): the button that printed gets the focus back. Captured before
  // awaiting: currentTarget is cleared after dispatch.
  const button = event?.currentTarget as HTMLElement | null | undefined;
  busy.value = paper;
  error.value = '';
  done.value = '';
  lacks.value = [];
  lacksCredit.value = false;
  wayOut.value = false;
  confirmPage.value = null;
  try {
    const p = (
      await api.view<{ print: PrintResult }>(
        token(),
        `print/${encodeURIComponent(props.schemaName)}/${encodeURIComponent(
          props.name
        )}`,
        paper === 'simplified' ? { simplified: 'true' } : undefined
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
    // issue 120 SG6b-2: the answer's warnings are the printed paper's.
    const listed = sgLacksOf(p);
    lacks.value = listed.map((w) => lackWords(w, credit));
    const c = listed.findIndex(
      (w) => w.code === 'SG_TAX_INVOICE_NO_PARTY_GST_NUMBER' && onConfirmPage(w)
    );
    confirmPage.value =
      c < 0 ? null : { lack: c, party: String(listed[c].party ?? '') };
    lacksCredit.value = credit;
    lacksPaper.value = paper;
    wayOut.value =
      paper === 'full' && props.simplified && onlyPartyAddress(listed);
  } catch (err) {
    const font = err instanceof ApiError ? fontMissing(err) : null;
    error.value = font
      ? t('print.fontMissing', font)
      : err instanceof ApiError && !isTokenRefusal(err)
      ? // Sweep 12-19 (ga1 FU 6): the failure's words, not its code.
        t('print.failed', { message: errorWords(err.message) })
      : handleError(err);
  } finally {
    busy.value = null;
  }
  // Once the button is enabled again; the done line (a status) is still
  // read out.
  await nextTick();
  button?.focus();
}
</script>

<template>
  <div
    :class="part === 'buttons' ? 'contents' : 'space-y-2'"
    :data-test="part === 'results' ? 'print-results' : 'print'"
  >
    <!-- issue 120 SG6b-2: the till's pair, each at its natural width. -->
    <div v-if="part !== 'results'" class="print-papers flex flex-wrap gap-2">
      <Button
        variant="outline"
        :loading="busy === 'full'"
        :disabled="busy !== null"
        data-test="print-send"
        @click="print('full', $event)"
      >
        {{
          simplified
            ? t('print.sgFull')
            : draft
            ? t('print.draft')
            : t('print.send')
        }}
      </Button>
      <Button
        v-if="simplified"
        variant="outline"
        :loading="busy === 'simplified'"
        :disabled="busy !== null"
        data-test="print-simplified"
        @click="print('simplified', $event)"
      >
        {{ t('print.sgSimplified') }}
      </Button>
      <CopyTag />
    </div>
    <template v-if="part !== 'buttons'">
      <Alert v-if="done" tone="ok" data-test="print-done">{{ done }}</Alert>
      <Alert v-if="lacks.length" tone="warn" data-test="print-lacks">
        <p class="font-semibold">
          {{
            lacksPaper === 'simplified'
              ? t('print.sgLacks.leadSimplified')
              : lacksCredit
              ? t('print.sgLacks.leadCredit')
              : t('print.sgLacks.lead')
          }}
        </p>
        <ul class="mt-1 list-disc pl-5 space-y-0.5">
          <li v-for="(lack, i) in lacks" :key="i" data-test="print-lack">
            {{ lack
            }}<span v-if="confirmLink(i)" class="block"
              ><RouterLink
                :to="confirmLink(i)!"
                class="link"
                data-test="print-confirm-page"
                >{{ t('invoiceNowConfirm.title') }}</RouterLink
              ></span
            >
          </li>
        </ul>
        <p v-if="wayOut" class="mt-2" data-test="print-way-out">
          {{ t('print.sgLacks.simplifiedWayOut') }}
        </p>
      </Alert>
      <Alert v-if="error" tone="error" data-test="print-error">{{
        error
      }}</Alert>
    </template>
  </div>
</template>

<style scoped>
/* issue 120 SG6b-2: never cut. A label wider than the row (pl's second at
   390 px, by a few px) wraps inside its button, which keeps its 40 px. */
.print-papers .ui-btn {
  max-width: 100%;
  white-space: normal;
  height: auto;
  min-height: 2.5rem;
  /* Task ga1 (Product/UX SG6b-2 S4): a two-line label (pl) in even lines. */
  text-wrap: balance;
}
</style>
