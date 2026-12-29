"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/empty-state";
import { discoverOnvifDevicesAction, type DiscoveryState } from "../../actions";

export function DiscoveryPanel() {
  const [state, setState] = useState<DiscoveryState>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          ONVIF WS-Discovery sends a multicast probe on the device LAN. It only works when WasMan runs on the same
          network and private-network discovery is enabled.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() => startTransition(async () => setState(await discoverOnvifDevicesAction(null)))}
        >
          {pending ? "Searching…" : "Discover ONVIF devices"}
        </Button>
      </div>
      {state ? (
        <Alert tone={state.ok ? "success" : "warning"} title={state.ok ? "Discovery complete" : "Discovery unavailable"}>
          {state.message}
        </Alert>
      ) : null}
      {state?.devices && state.devices.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Address</th>
                <th className="px-3 py-2">Name / scope</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.devices.map((device) => (
                <tr key={`${device.host}:${device.port}`}>
                  <td className="px-3 py-2 font-medium text-slate-800">{device.host}:{device.port}</td>
                  <td className="px-3 py-2 text-slate-500">{device.name ?? "ONVIF device"}</td>
                  <td className="px-3 py-2 text-right">
                    <Link
                      href={`/app/integrations/hikvision/devices/new?host=${encodeURIComponent(device.host)}&port=${device.port}&method=ONVIF`}
                      className="text-sm font-medium text-brand-600 hover:underline"
                    >
                      Add device →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
