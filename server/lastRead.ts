/**
 * Issue 303: what the server answers of a company beside its write queue
 * (agent-tools/lastRead.ts), so the pages and the other companies never wait
 * for one company's large batch.
 */
import type { Fyo } from 'fyo';
import { companyTimeZone } from 'models/companyTimeZone';
import { ModelNameEnum } from 'models/types';
import { agentKeyNeed } from '../agent-tools/agentKeyAlways';
import { booksCheck } from '../agent-tools/booksCheck';
import { CompanyContext, runInCompany } from '../agent-tools/companyContext';
import { companyCopy } from '../agent-tools/companyCopy';
import { lastRead } from '../agent-tools/lastRead';
import { beginEnd } from '../agent-tools/ledgerEnd';
import { readPasskeys } from '../agent-tools/passkeys';
import { ownerApproverName } from '../agent-tools/selfApproval';

/** Its name, currency and country, and its zone (`get_company_context`'s). */
export const companyCard = (fyo: Fyo) =>
  lastRead(
    fyo,
    'card',
    async () => {
      const get = async (schema: string, field: string) =>
        ((await fyo.getValue(schema, field)) as string | undefined) ?? null;
      return {
        name: await get(ModelNameEnum.AccountingSettings, 'companyName'),
        currency: await get(ModelNameEnum.SystemSettings, 'currency'),
        country: await get(ModelNameEnum.SystemSettings, 'countryCode'),
        ...(await companyTimeZone(fyo)),
      };
    },
    [ModelNameEnum.AccountingSettings, ModelNameEnum.SystemSettings]
  );

/** Issue 414: the owner's name, to sign in with; null: not recorded. */
export const ownerName = (fyo: Fyo) =>
  lastRead(fyo, 'ownerName', () => ownerApproverName(fyo));

/** Which passkeys it has; null: none. */
export const passkeysId = (fyo: Fyo) =>
  lastRead(fyo, 'passkeys', async () => (await readPasskeys(fyo)).id);

/** Issue 361: whether there is a record of its ledger to compare with. */
export const recordKept = (fyo: Fyo) =>
  lastRead(
    fyo,
    'ledgerRecord',
    async () => (await booksCheck(fyo)).state !== 'never',
    [ModelNameEnum.SystemSettings]
  );

/** Read when a company is opened. */
const ALL = [companyCard, passkeysId, companyCopy, agentKeyNeed, recordKept];

/**
 * All of it once, when a company was opened: asked for the first time during a
 * large batch, it would wait. One that can't be read says so when it is asked
 * for; the company opens all the same.
 */
export async function readAtOpening(company: CompanyContext): Promise<void> {
  const fyo = company.fyo();
  if (!fyo) return;
  beginEnd(fyo);
  await runInCompany(company, async () => {
    for (const read of ALL)
      try {
        await read(fyo);
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error(`[pacioli] ${company.id}:`, error);
      }
  });
}
