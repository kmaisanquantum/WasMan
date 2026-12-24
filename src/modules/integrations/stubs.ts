import { StubAdapter, type IntegrationAdapter } from "./adapter";

// Phase 1 stub adapters. None are implemented and none can report CONNECTED.
class ConnectivityStubAdapter extends StubAdapter {
  constructor(
    readonly key: string,
    readonly name: string,
  ) {
    super();
  }
}

export function createStubAdapter(key: string, name: string): IntegrationAdapter {
  return new ConnectivityStubAdapter(key, name);
}
