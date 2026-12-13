import { Doc } from 'fyo/model/doc';
export class UOM extends Doc {
  async beforeSync(): Promise<void> {
    await super.beforeSync();
    if (this.name === 'Unit' && !this.uneceCode) this.uneceCode = 'C62';
  }
}
