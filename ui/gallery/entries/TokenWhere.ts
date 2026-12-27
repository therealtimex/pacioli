import { h } from 'vue';
import TokenWhere from '../../src/components/TokenWhere.vue';
import type { SignInHelp, SignInPlace } from '../../src/lib/signin';
import { as, SIGNED_IN } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const help = (o: Partial<SignInHelp>): SignInHelp => ({
  mode: 'source',
  tokenFile: '~/Pacioli books (sample)/approver-token',
  fromEnv: false,
  setup: null,
  platform: 'darwin',
  ...o,
});
const signedOut = { ...SIGNED_IN.owner, signedOut: true, waiting: null };
const where =
  (answers: Answers, lang?: 'vi', place: SignInPlace = 'here') =>
  () =>
    as({ ...signedOut, lang }, () =>
      answered(answers, () => h(TokenWhere, { place }))
    );

export default defineEntry({
  id: 'token-where',
  title: 'Sign-in: where the approver token is',
  group: 'Setup',
  source: 'TokenWhere.vue',
  about:
    'On the sign-in page: where this Pacioli keeps the approver token (the server says, GET sign-in help), with a command that copies it for the computer’s system. A plugin install points to its setup page instead. At an address that isn’t this computer it says what the owner can do there, and that everybody else asks the owner. When the server can’t say, a plain line says where to look.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A token file on a Mac: the command that copies it',
      render: where({ signInHelp: help({}) }),
    },
    {
      id: 'linux',
      kind: 'other',
      label: 'On Linux: one command per clipboard tool',
      render: where({
        signInHelp: help({
          platform: 'linux',
          tokenFile: '~/.config/pacioli-sample/approver-token',
        }),
      }),
    },
    {
      id: 'env',
      kind: 'other',
      label: 'The token is set in the environment',
      render: where({ signInHelp: help({ tokenFile: null, fromEnv: true }) }),
    },
    {
      id: 'plugin',
      kind: 'other',
      label: 'A plugin install: its setup page',
      render: where({
        signInHelp: help({ mode: 'plugin', tokenFile: null, setup: './setup' }),
      }),
    },
    {
      id: 'elsewhere',
      kind: 'other',
      label: 'Opened at another address: what the owner can do',
      render: where({ signInHelp: help({}) }, undefined, 'elsewhere'),
    },
    {
      id: 'cloud-plugin',
      kind: 'other',
      label: 'A cloud address, a plugin install, in Vietnamese',
      render: where(
        {
          signInHelp: help({
            mode: 'plugin',
            tokenFile: null,
            setup: './setup',
          }),
        },
        'vi',
        'cloud'
      ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Copy',
      focus: '[data-test=token-command-copy]',
      render: where({ signInHelp: help({}) }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Asking the server: nothing shown yet',
      render: where({ signInHelp: WAITING }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server can’t say: where to look',
      render: where({
        signInHelp: refused(0, 'NETWORK', 'offline'),
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long path, in Vietnamese',
      alone: true,
      render: where(
        {
          signInHelp: help({
            tokenFile:
              '~/Tài liệu/Sổ sách Công ty TNHH Thương mại và Dịch vụ Mẫu Thuế (sample)/approver-token',
          }),
        },
        'vi'
      ),
    },
  ],
  notApplicable: {
    disabled: 'Nothing here is ever unavailable: it reads, and Copy copies.',
  },
});
