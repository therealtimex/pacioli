<script setup lang="ts">
import { computed } from 'vue';
import { decisionLabel, type Decision } from '../lib/view';
import { t } from '../lib/session';
import { draftedByText } from '../lib/cashierNames';
import { when, zonedDay } from '../lib/format';
import { credentialOf } from '../lib/credentials';
import Alert from './ui/Alert.vue';
import DeciderLabel from './DeciderLabel.vue';
import Card from './ui/Card.vue';
import Badge from './ui/Badge.vue';

const props = defineProps<{
  decision: Decision;
  posted?: { at: string; by: string } | null;
  /** #11: who drafted it in the approval UI (the record's, signed). */
  draftedBy?: string | null;
  /** Issue 182: a till batch's second maker: of the two, name who approved. */
  alsoMadeBy?: string | null;
  countedBy?: string | null;
  /**
   * #87: the approval's or batch's effectiveStatus; `unverifiable` (approved
   * under a key today's can't check, not posted) says to approve it again.
   */
  effectiveStatus?: string;
  /**
   * #87 S2 (Product/UX r168): who can ask again for an `unverifiable` one,
   * so the words don't send the owner to a button that isn't there:
   * `agent` (an agent's request: ask the agent), `till` (a till session's
   * batch: its session page, `tillSession` linked), `ui` (a UI draft: its
   * page's alert already says so, with the button: no sentence here).
   * Unset: the general sentence.
   */
  againVia?: 'agent' | 'till' | 'ui' | null;
  tillSession?: string | null;
  /** Issue 182: it can't be asked for again yet (a held return goes first). */
  notYet?: boolean;
  /**
   * Product/UX r173 S4 3: a newer request already exists (an approval's
   * askedAgainAs, a batch's supersededBy): the sentence ends "…then approve
   * <id> instead", not "approve the new request".
   */
  newer?: string | null;
}>();
const label = computed(() => decisionLabel(props.decision));
/**
 * #95: the sign-in that decided: the owner's approver key, or a named
 * approver's own (its id), marked when it was revoked since. Nothing for a
 * decision from before #95 (none recorded).
 */
const credential = computed(() =>
  credentialOf(props.decision.approverCredential)
);
/**
 * #11: a self-approval is always said as one ("Drafted and approved by …
 * (self-approved)"), never as an approval by someone else.
 */
const self = computed(() => props.decision.selfApproved === true);
/**
 * #87 (lead r164): signed with an earlier approver key (or none recorded):
 * today's key can't check it, which isn't tampering. Approved and not
 * posted (`unverifiable`), it doesn't post: it says to approve it again.
 */
const uncheckableText = computed(() => {
  const check = props.decision.signatureCheck;
  if (check === 'earlierKey') return t('decision.signatureEarlierKey');
  if (check === 'noKey') return t('decision.signatureNoKey');
  // Issues 359, 414: an older Pacioli has had the company file open.
  if (check === 'browserDropped') return t('decision.signatureBrowserDropped');
  return check === 'rulesDropped' ? t('decision.signatureRulesDropped') : '';
});
/**
 * #87 S2: the sentence after it, for an approved one not posted under such
 * a key (`unverifiable`). A till batch's ends with its session, linked
 * after a space (a link glued to punctuation reads as one word: testDesign).
 * Null: no sentence.
 */
const againText = computed<string | null>(() => {
  if (!uncheckableText.value || props.effectiveStatus !== 'unverifiable')
    return null;
  if (props.againVia === 'ui' || props.notYet) return null;
  const key =
    props.againVia === 'till' && props.tillSession
      ? 'decision.approveAgainTill'
      : props.againVia === 'agent'
      ? 'decision.approveAgainAgent'
      : 'decision.approveAgain';
  return props.newer
    ? t(`${key}Newer`, { id: props.newer })
    : t(key);
});
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-2" data-test="decision">
    <div class="flex flex-wrap items-center gap-2">
      <h2 class="font-semibold text-lg">{{ t('decision.title') }}</h2>
      <DeciderLabel :decision="decision" />
      <Badge v-if="self" variant="outline" data-test="decision-self-approved">{{
        t('decision.selfBadge')
      }}</Badge>
    </div>
    <!-- #11: the drafter approved it themselves: said so, in the place of
         "Approved by …", in the same style. -->
    <p v-if="self" data-test="decision-self-text">
      <strong>{{
        t('decision.selfApproved', {
          name: (!alsoMadeBy && draftedBy) || decision.approverId,
          kind: t(label.key),
          at: when(decision.decidedAt),
        })
      }}</strong>
    </p>
    <p v-else-if="draftedBy" data-test="decision-drafted-by">
      {{ draftedByText(draftedBy, false, alsoMadeBy, countedBy) }}
    </p>
    <p v-if="!self">
      <strong>{{
        t('decision.by', {
          decision: t(`decision.${decision.decision}`),
          who: label.id,
          kind: t(label.key),
          at: when(decision.decidedAt),
        })
      }}</strong>
    </p>
    <p
      v-if="credential"
      class="text-sm text-text-muted break-words"
      :data-credential="decision.approverCredential"
      data-test="decision-credential"
    >
      {{
        credential.kind === 'owner'
          ? t('decision.credential.owner')
          : decision.approverCredentialName
          ? // r139 (core-dev's contract A): the name on the sign-in.
            t('decision.credential.named', {
              name: decision.approverCredentialName,
              id: credential.id,
            })
          : t('decision.credential.person', { id: credential.id })
      }}<template
        v-if="credential.kind === 'person' && decision.credentialRevokedAt"
        >{{ ' '
        }}<span
          class="font-semibold text-status-warn-fg"
          data-test="decision-credential-revoked"
          >{{
            t('decision.credential.revoked', {
              date: zonedDay(decision.credentialRevokedAt),
            })
          }}</span
        ></template
      >
    </p>
    <p class="whitespace-pre-wrap break-words">
      {{ t('decision.reason', { reason: decision.reason }) }}
    </p>
    <Alert v-if="decision.signatureValid === true" tone="ok">{{
      t('decision.signatureValid')
    }}</Alert>
    <Alert v-else-if="decision.signatureValid === false" tone="error">{{
      t('decision.signatureInvalid')
    }}</Alert>
    <p v-else-if="!uncheckableText" class="text-text-muted">
      {{ t('decision.signatureUnknown') }}
    </p>
    <!-- #87: an earlier approver key, or none recorded (uncheckableText). -->
    <Alert
      v-if="uncheckableText"
      tone="warn"
      data-test="decision-signature-uncheckable"
      :data-check="decision.signatureCheck"
      >{{ uncheckableText
      }}<span
        v-if="againText"
        data-test="decision-ask-again"
        :data-via="againVia ?? ''"
        >{{ ' ' }}{{ againText
        }}<template v-if="againVia === 'till' && tillSession"
          >{{ ' '
          }}<router-link
            :to="{ name: 'till-session', params: { name: tillSession } }"
            data-test="decision-till-link"
            class="link"
            >{{ tillSession }}</router-link
          ></template
        ></span
      ></Alert
    >
    <p v-if="posted" class="text-text-muted">
      {{ t('decision.posted', { at: when(posted.at), by: posted.by }) }}
    </p>
  </Card>
</template>
