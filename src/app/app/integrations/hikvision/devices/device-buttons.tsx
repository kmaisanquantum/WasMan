"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Label, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { ActionButton } from "../action-button";
import {
  generateEventTokenAction,
  pollEventsAction,
  ptzAction,
  runHealthCheckAction,
  setDeviceGroupsAction,
  syncDeviceAction,
  updateSamplingPolicyAction,
} from "../../actions";

export function SyncDeviceButton({ deviceId, size = "sm" }: { deviceId: string; size?: "sm" | "md" }) {
  return <ActionButton action={() => syncDeviceAction({ deviceId })} label="Synchronise" size={size} />;
}

export function HealthCheckButton({ deviceId, size = "sm" }: { deviceId: string; size?: "sm" | "md" }) {
  return <ActionButton action={() => runHealthCheckAction({ deviceId })} label="Check health" size={size} />;
}

export function PollEventsButton({ deviceId, size = "sm" }: { deviceId: string; size?: "sm" | "md" }) {
  return <ActionButton action={() => pollEventsAction({ deviceId })} label="Poll events" size={size} />;
}

export function EventTokenPanel({ deviceId, pushUrl }: { deviceId: string; pushUrl: string }) {
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  const router = useRouter();

  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Event push URL</p>
        <code className="mt-1 block break-all rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700">{pushUrl}</code>
      </div>
      <p className="text-xs text-slate-500">
        Send the token in the <code>x-hikvision-token</code> header. Only its SHA-256 hash is stored; the token is
        shown once when generated or rotated.
      </p>
      {token ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2">
          <p className="text-xs font-medium text-emerald-900">Copy this token now. It will not be shown again.</p>
          <code className="mt-1 block break-all text-xs text-emerald-900">{token}</code>
        </div>
      ) : null}
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await generateEventTokenAction({ deviceId });
            if (result.ok && result.token) {
              setToken(result.token);
              toast({ title: result.message ?? "Token created", tone: "success" });
              router.refresh();
            } else {
              setError(result.message ?? "Token generation failed.");
            }
          })
        }
      >
        {pending ? "Generating…" : token ? "Rotate token" : "Generate event token"}
      </Button>
    </div>
  );
}

export function PollingPolicyForm({
  deviceId,
  pollingIntervalSeconds,
  timeoutMs,
  maxRetries,
}: {
  deviceId: string;
  pollingIntervalSeconds: number;
  timeoutMs: number;
  maxRetries: number;
}) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const { toast } = useToast();
  const router = useRouter();

  return (
    <form
      className="grid gap-3 sm:grid-cols-4"
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        formData.set("deviceId", deviceId);
        startTransition(async () => {
          const result = await updateSamplingPolicyAction(null, formData);
          setMessage(result?.message ?? null);
          toast({ title: result?.message ?? "Saved", tone: result?.ok ? "success" : "error" });
          if (result?.ok) router.refresh();
        });
      }}
    >
      <div>
        <Label htmlFor="pollingIntervalSeconds">Poll interval (s)</Label>
        <Input id="pollingIntervalSeconds" name="pollingIntervalSeconds" type="number" min={60} max={86400} defaultValue={pollingIntervalSeconds} />
      </div>
      <div>
        <Label htmlFor="timeoutMs">Timeout (ms)</Label>
        <Input id="timeoutMs" name="timeoutMs" type="number" min={1000} max={30000} defaultValue={timeoutMs} />
      </div>
      <div>
        <Label htmlFor="maxRetries">Retries</Label>
        <Select id="maxRetries" name="maxRetries" defaultValue={String(maxRetries)}>
          {[0, 1, 2, 3].map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex items-end">
        <Button type="submit" disabled={pending} variant="outline">
          {pending ? "Saving…" : "Save policy"}
        </Button>
      </div>
      {message ? <p className="sm:col-span-4 text-xs text-slate-500">{message}</p> : null}
    </form>
  );
}

export function GroupAssignmentForm({
  deviceId,
  groups,
  selected,
}: {
  deviceId: string;
  groups: { id: string; name: string }[];
  selected: string[];
}) {
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  const router = useRouter();

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        const groupIds = formData.getAll("groupIds").map(String);
        startTransition(async () => {
          const result = await setDeviceGroupsAction({ deviceId, groupIds });
          toast({ title: result.message ?? "Updated", tone: result.ok ? "success" : "error" });
          if (result.ok) router.refresh();
        });
      }}
    >
      {groups.length === 0 ? (
        <p className="text-sm text-slate-500">No camera groups yet. Create groups on the Video page.</p>
      ) : (
        <div className="space-y-2">
          {groups.map((group) => (
            <label key={group.id} className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" name="groupIds" value={group.id} defaultChecked={selected.includes(group.id)} className="h-4 w-4 rounded border-slate-300" />
              {group.name}
            </label>
          ))}
        </div>
      )}
      <Button type="submit" variant="outline" size="sm" className="mt-3" disabled={pending}>
        {pending ? "Saving…" : "Save groups"}
      </Button>
    </form>
  );
}

export function PtzPad({ deviceId, channelId }: { deviceId: string; channelId: number }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  const send = (action: string) => {
    setError(null);
    startTransition(async () => {
      const result = await ptzAction({ deviceId, channelId, action, speed: 4 });
      if (!result.ok) setError(result.message ?? "PTZ command failed.");
      if (result.ok) toast({ title: "PTZ command sent", tone: "success" });
    });
  };

  const button = (action: string, label: string) => (
    <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => send(action)}>
      {label}
    </Button>
  );

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-1">
        <span />
        {button("UP", "↑")}
        <span />
        {button("LEFT", "←")}
        {button("STOP", "■")}
        {button("RIGHT", "→")}
        <span />
        {button("DOWN", "↓")}
        <span />
      </div>
      <div className="flex gap-1">
        {button("ZOOM_IN", "Zoom +")}
        {button("ZOOM_OUT", "Zoom −")}
      </div>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
