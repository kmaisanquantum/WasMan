import { CONNECTIVITY_OPTIONS } from "@/lib/capabilities";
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

export function createStubAdapters(): IntegrationAdapter[] {
  return CONNECTIVITY_OPTIONS.map((option) => new ConnectivityStubAdapter(option.key, option.name));
}
