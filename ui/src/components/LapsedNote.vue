<script setup lang="ts">
/**
 * Lead's discard rule (master c7f83aff): an approval or batch whose draft
 * was discarded after a submit under it was refused has lapsed. It posts
 * nothing; its decision and signature stay as they were. Said on the
 * approval and batch pages, with the refused submits it followed. A batch
 * lapses whole.
 *
 * Task os1: no box of its own; it is one reason in the page's stop
 * (ApprovalStop), which gives the tone. Its dates and document numbers
 * stay whole (WholeText; Product/UX os1 S4-2).
 */
import { computed } from 'vue';
import type { Lapse, SubmitRefusal } from '../lib/view';
import { documentTypeName } from '../lib/docTypes';
import { WHO_HAS_ONE } from '../lib/credentials';
import { isOwnerSignIn, t } from '../lib/session';
import { when } from '../lib/format';
import { refusalKey } from '../lib/refusals';
import WholeText from './WholeText.vue';

const props = defineProps<{
  lapsed: Lapse | null | undefined;
  refusals?: SubmitRefusal[];
  batch?: boolean;
  /**
   * Issue 365: who asks for approval again: this page's button, the till
   * session's page, the agent, or null (not known: said in general).
   */
  again?: 'ui' | 'till' | 'agent' | null;
  /** Of a till's batch: the session whose page asks again. */
  tillSession?: string | null;
}>();
const signInGone = computed(
  () =>
    props.lapsed?.code === 'APPROVER_REVOKED' ||
    props.lapsed?.code === 'APPROVER_BROWSER_ENDED' ||
    props.lapsed?.code === 'APPROVER_CONFIRMATION_ENDED' ||
    props.lapsed?.code === 'APPROVER_SIGN_IN_UNVERIFIED'
);

const doc = (d: { schemaName: string; name: string }) =>
  `${documentTypeName(t, d.schemaName)} ${d.name}`;
</script>

<template>
  <div v-if="lapsed" class="space-y-1" data-test="lapsed">
    <p class="font-semibold" data-test="lapsed-title">
      {{
        t(
          lapsed.code === 'APPROVER_SIGN_IN_UNVERIFIED'
            ? batch
              ? 'lapsed.unverifiedBatchTitle'
              : 'lapsed.unverifiedTitle'
            : lapsed.code === 'APPROVER_REVOKED'
            ? batch
              ? 'lapsed.revokedBatchTitle'
              : 'lapsed.revokedTitle'
            : lapsed.code === 'APPROVER_BROWSER_ENDED'
            ? batch
              ? 'lapsed.browserBatchTitle'
              : 'lapsed.browserTitle'
            : lapsed.code === 'APPROVER_CONFIRMATION_ENDED'
            ? batch
              ? 'lapsed.confirmationBatchTitle'
              : 'lapsed.confirmationTitle'
            : batch && lapsed.code === 'APPROVER_KEY_REPLACED'
            ? 'lapsed.batchKeyReplacedTitle'
            : batch
            ? 'lapsed.batchTitle'
            : 'lapsed.title'
        )
      }}
    </p>
    <!-- #95: a named approver's sign-in revoked before it posted: who,
           by whom and why, in the server's words (APPROVER_REVOKED). Issue
           414: the same for a browser that the owner ended. -->
    <template
      v-if="
        lapsed.code === 'APPROVER_REVOKED' ||
        lapsed.code === 'APPROVER_BROWSER_ENDED' ||
        lapsed.code === 'APPROVER_CONFIRMATION_ENDED'
      "
    >
      <p data-test="lapsed-revoked">
        <WholeText
          :text="
            t(
              lapsed.code === 'APPROVER_REVOKED'
                ? 'lapsed.revoked'
                : lapsed.code === 'APPROVER_CONFIRMATION_ENDED'
                ? 'lapsed.confirmation'
                : 'lapsed.browser',
              { document: doc(lapsed.discarded), at: when(lapsed.at) }
            )
          "
        />
      </p>
      <!-- The server's record of it (whose sign-in, by whom, why), on
             its own line, in its words. -->
      <p v-if="lapsed.message" class="break-words">
        {{ t('lapsed.revokedRecord') }}
        <span lang="en" data-test="lapsed-message">{{ lapsed.message }}</span>
      </p>
    </template>
    <!-- Issue 365: with a sign-in that the owner's key didn't sign. -->
    <template v-else-if="lapsed.code === 'APPROVER_SIGN_IN_UNVERIFIED'">
      <p data-test="lapsed-unverified">
        {{ t('lapsed.nothingPosted') }}
        {{
          lapsed.keyReplacedAt
            ? t('lapsed.keyReplaced', { at: when(lapsed.keyReplacedAt) })
            : t('lapsed.cantTell')
        }}
        {{ t(tillSession ? 'lapsed.unverifiedTill' : 'lapsed.unverified') }}
        <router-link
          v-if="isOwnerSignIn()"
          :to="WHO_HAS_ONE"
          class="link"
          data-test="lapsed-open-sign-ins"
          >{{ t('credentials.unverified.open') }}</router-link
        >
      </p>
    </template>
    <p v-else data-test="lapsed-what">
      <WholeText
        :text="
          lapsed.by
            ? t('lapsed.what', {
                document: doc(lapsed.discarded),
                at: when(lapsed.at),
                by: lapsed.by,
              })
            : t('lapsed.whatAt', {
                document: doc(lapsed.discarded),
                at: when(lapsed.at),
              })
        "
      />
    </p>
    <p v-if="batch" data-test="lapsed-whole">{{ t('lapsed.batchWhole') }}</p>
    <p>{{ t('lapsed.next') }}</p>
    <!-- Issue 365, and a sign-in revoked since (v0.4.64's check, BN): who asks
         again, with the way there. -->
    <p v-if="signInGone" data-test="lapsed-again">
      {{
        again === 'ui'
          ? t('lapsed.againHere')
          : again === 'till'
          ? t('rules.request.againTill')
          : again === 'agent'
          ? t('rules.request.againAgent')
          : t('lapsed.againOther')
      }}<template v-if="again === 'till' && tillSession"
        >{{ ' '
        }}<router-link
          :to="{ name: 'till-session', params: { name: tillSession } }"
          class="link"
          data-test="lapsed-till-link"
          >{{ tillSession }}</router-link
        ></template
      >
    </p>
    <template v-if="refusals?.length">
      <p class="font-medium">{{ t('lapsed.refusals') }}</p>
      <ul class="list-disc pl-5">
        <li
          v-for="(r, i) in refusals"
          :key="i"
          class="break-words"
          data-test="submit-refusal"
        >
          <!-- r28: a known code in words; the server's text kept, folded. -->
          <!-- Sweep 12-19 (os1 FU 3): a code the page has no words for
               is said in the page's language too, its code and the
               server's English folded as a known one's are. -->
          <WholeText
            :text="
              refusalKey(r.code)
                ? t('lapsed.refusedKnown', {
                    at: when(r.at),
                    document: doc(r),
                    reason: t(refusalKey(r.code) ?? ''),
                  })
                : t('lapsed.refusedOther', {
                    at: when(r.at),
                    document: doc(r),
                  })
            "
          />{{ ' '
          }}<span v-if="r.code" class="mono text-xs" data-test="refusal-code">{{
            r.code
          }}</span>
          <details v-if="r.message" class="text-xs">
            <summary class="cursor-pointer">
              {{ t('lapsed.serverWords') }}
            </summary>
            <span lang="en" data-test="refusal-message">{{ r.message }}</span>
          </details>
        </li>
      </ul>
    </template>
  </div>
</template>
