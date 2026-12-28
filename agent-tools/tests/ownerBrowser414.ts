/**
 * Issue 414: a browser in which the owner signed in with their password, put
 * into a company file as Pacioli stores it, for specs without a server.
 */
import { randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import type { Knex } from 'knex';
import { ModelNameEnum } from 'models/types';
import { endBrowsers } from '../../server/users';
import { keyIdFor } from '../approvals';
import {
  browserRows,
  browserSignature,
  loadUsers,
  noteBrowser,
  OWNER_SIGN_IN,
  sha256,
} from '../signInUsers';
import { knexOf } from './dbFailures';

export async function ownerBrowser(fyo: Fyo, key: string) {
  const random = () => randomBytes(8).toString('hex').toUpperCase();
  const id = `SIB-${random()}`;
  await loadUsers(fyo);
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SignInBrowser, {
    name: id,
    user: `USR-${random()}`,
    signIn: OWNER_SIGN_IN,
    tokenDigest: sha256(id),
    madeAt: new Date(),
    keyId: keyIdFor(key),
  });
  await doc.sync();
  const [row] = await browserRows(fyo, id);
  await doc.setAndSync('signature', browserSignature(key, row));
  noteBrowser(fyo, (await browserRows(fyo, id))[0]);
  return {
    id,
    /** The owner ends it on the Sign-ins page, with the key in use now. */
    end: () =>
      endBrowsers(fyo, String(process.env.PACIOLI_APPROVER_TOKEN), [id], {
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'synthetic',
      }),
    /**
     * As a Pacioli from before the passwords leaves the company file. What it
     * answers puts that back.
     */
    drop: async () => {
      const knex = (await knexOf(fyo)) as Knex;
      const back: (() => Promise<void>)[] = [];
      for (const table of ['AgentApproval', 'AgentApprovalBatch']) {
        const rows = (await knex(table).where({ approverDevice: id })) as {
          name: string;
        }[];
        for (const { name } of rows) {
          const put = async (approverDevice: string | null) => {
            await knex(table).where({ name }).update({ approverDevice });
            fyo.doc.removeFromCache(table, name);
          };
          await put(null);
          back.push(() => put(id));
        }
      }
      return async () => {
        for (const put of back) await put();
      };
    },
  };
}
