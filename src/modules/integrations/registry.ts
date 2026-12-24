import type { IntegrationAdapter } from "./adapter";

const registry = new Map<string, IntegrationAdapter>();

export function registerAdapter(adapter: IntegrationAdapter): void {
  registry.set(adapter.key, adapter);
}

export function getAdapter(key: string): IntegrationAdapter | undefined {
  return registry.get(key);
}

export function listAdapters(): IntegrationAdapter[] {
  return [...registry.values()];
}
