<script setup lang="ts">
/**
 * Issue 360: on the owner's Home: what about the passkeys waits for them.
 * What is wrong with them; that the approval pages are down, and above all
 * that another program holds their port; a passkey added lately, which the
 * owner should know; changes that wait. Nothing in a company without any of
 * it. A read that fails says nothing here: the page says it.
 */
import { computed, onMounted } from 'vue';
import { newPasskeys, pagesOff, passkeyTroubles } from '../lib/device';
import { when } from '../lib/format';
import { isOwnerSignIn, t, tn } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const load = useLoad(async () =>
  isOwnerSignIn() ? await api.passkeys(token()) : null
);
onMounted(load.load);
const troubles = computed(() =>
  load.data.value ? passkeyTroubles(t, load.data.value) : []
);
const stop = computed(
  () =>
    troubles.value.some((x) => x.level === 'stop') ||
    load.data.value?.listener?.why === 'PORT_TAKEN'
);
const lines = computed(() => {
  const s = load.data.value;
  if (!s) return [];
  return [
    ...(s.listener?.why
      ? [
          s.listener.why === 'PORT_TAKEN'
            ? t('passkeys.listener.portTaken')
            : t('passkeys.home.down'),
        ]
      : pagesOff(s)
      ? [t('passkeys.home.off')]
      : []),
    ...troubles.value.map((x) => x.words),
    ...(s.address.oldCertificate
      ? [t('passkeys.address.old', { at: when(s.address.changedAt ?? '') })]
      : []),
    ...newPasskeys(s).map((p) =>
      t('passkeys.home.new', {
        device: p.deviceName,
        at: when(p.addedAt),
        host: p.rpId,
      })
    ),
    ...(s.changes.length
      ? [tn('passkeys.home.waiting', s.changes.length)]
      : []),
  ];
});
</script>

<template>
  <Notice
    v-if="lines.length"
    :level="stop ? 'stop' : 'attention'"
    data-test="home-passkeys"
  >
    <p v-for="l in lines" :key="l">{{ l }}</p>
    <template #action>
      <Button size="sm" :to="{ name: 'passkeys' }">{{
        t('passkeys.home.open')
      }}</Button>
    </template>
  </Notice>
</template>
