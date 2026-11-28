import { ConfigMap } from 'fyo/core/types';

/**
 * In-memory config. The desktop app kept these values in electron-store
 * (over IPC); the headless core keeps them for the life of the process.
 */
export class Config {
  config: Map<string, unknown>;
  constructor() {
    this.config = new Map();
  }

  get<K extends keyof ConfigMap>(
    key: K,
    defaultValue?: ConfigMap[K]
  ): ConfigMap[K] | undefined {
    const value = this.config.get(key) as ConfigMap[K] | undefined;
    return value ?? defaultValue;
  }

  set<K extends keyof ConfigMap>(key: K, value: ConfigMap[K]) {
    this.config.set(key, value);
  }

  delete(key: keyof ConfigMap) {
    this.config.delete(key);
  }
}
