/* eslint-disable @typescript-eslint/no-unsafe-call */
/**
 * Issue 360: a person with a browser at the listener, played in a test: takes
 * each step of a ceremony with the devices it has. All names are made up.
 */
import type { Fyo } from 'fyo';
import {
  created,
  Here,
  letIn,
  signed,
  Start,
  startCeremony,
  Step,
  typedBack,
} from '../passkeyCeremonies';
import { readPasskeys } from '../passkeys';
import { Device, ORIGIN, RP_ID, Signing } from './passkeyDevice360';
import { withCompany } from './rulesCompany359';

export type Company = Parameters<Parameters<typeof withCompany>[1]>[1];
type Is<N extends Step['next']> = Extract<Step, { next: N }>;

export const OWNER = {
  approverCredential: 'owner',
  approverId: 'Owner (synthetic)',
};
export const MAI = {
  approverCredential: 'APC-0001',
  approverId: 'Mai (synthetic)',
};

export function is<N extends Step['next']>(step: Step, next: N): Is<N> {
  if (step.next !== next)
    throw new Error(`the next step is ${step.next}, not ${next}`);
  return step as Is<N>;
}
export const told = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return 'done';
  } catch (e) {
    const { reason } = (e as { details?: { reason?: string } }).details ?? {};
    return reason ?? String(e);
  }
};

/** A person with a browser at the listener. */
export class Person {
  clock = 0;
  signing: Partial<Signing> = {};
  counts = new Map<Device, number>();
  here: Here;
  constructor(readonly fyo: Fyo, who = OWNER) {
    this.here = {
      fyo,
      company: { id: 'main', name: 'Công ty Hoa Sen' },
      origin: ORIGIN,
      rpId: RP_ID,
      who,
      now: () => new Date(Date.now() + this.clock),
    };
  }
  start = (start: Start) => startCeremony(this.here, start);
  type = (step: Step, typed = is(step, 'type').code) =>
    typedBack(this.here, step.ceremony, typed);
  make = (step: Step, device: Device) =>
    created(
      this.here,
      step.ceremony,
      device.create({
        challenge: Buffer.from(
          is(step, 'create').options.challenge,
          'base64url'
        ),
        ...this.signing,
      })
    );
  sign = (step: Step, device: Device) =>
    signed(
      this.here,
      step.ceremony,
      device.sign({
        challenge: Buffer.from(is(step, 'sign').options.challenge, 'base64url'),
        signCount: this.counts.get(device) ?? 0,
        ...this.signing,
      })
    );
  /** The first passkey, and the code that was written down. */
  async first(device = new Device(), deviceName = 'Phone') {
    const shown = await this.start({ kind: 'first', deviceName });
    const { code } = is(shown, 'type');
    const { chain } = is(
      await this.sign(await this.make(await this.type(shown), device), device),
      'done'
    );
    return { device, code, chain };
  }
  async name(device: Device) {
    const { passkeys } = await readPasskeys(this.fyo);
    return passkeys.get(device.key.credentialId)?.name ?? '?';
  }
  /** Another one of the owner's, let in by `by`. */
  async another(by: Device, deviceName = 'Laptop') {
    const device = new Device();
    const waits = await this.make(
      await this.start({ kind: 'add', deviceName }),
      device
    );
    const ask = await letIn(this.here, waits.ceremony, await this.name(by));
    is(await this.sign(ask, by), 'done');
    return device;
  }
}
export const all = (c: Company, table: string) =>
  c.knex(table) as Promise<any[]>;
