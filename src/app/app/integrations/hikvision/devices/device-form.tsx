"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select, Textarea, FormRow, FieldError } from "@/components/ui/field";
import { Alert } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { createDeviceAction, testDeviceConnectionAction, updateDeviceAction, type ConnectionTestState } from "../../actions";

export type DeviceFormValues = {
  id?: string;
  name: string;
  manufacturer: string;
  model: string;
  host: string;
  port: number;
  connectionMethod: string;
  category: string;
  siteId: string;
  description: string;
  pollingIntervalSeconds: number;
  timeoutMs: number;
  maxRetries: number;
  useTls: boolean;
  verifyTls: boolean;
  username: string;
  hasStoredPassword: boolean;
};

const EMPTY: DeviceFormValues = {
  name: "",
  manufacturer: "Hikvision",
  model: "",
  host: "",
  port: 80,
  connectionMethod: "ISAPI",
  category: "IP_CAMERA",
  siteId: "",
  description: "",
  pollingIntervalSeconds: 300,
  timeoutMs: 8000,
  maxRetries: 1,
  useTls: true,
  verifyTls: true,
  username: "",
  hasStoredPassword: false,
};

export function DeviceForm({
  mode,
  initial,
  sites,
}: {
  mode: "create" | "edit";
  initial?: DeviceFormValues;
  sites: { id: string; name: string }[];
}) {
  const values = initial ?? EMPTY;
  const formRef = useRef<HTMLFormElement>(null);
  const [method, setMethod] = useState(values.connectionMethod);
  const [test, setTest] = useState<ConnectionTestState>(null);
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const simulation = method === "DEMO";

  function submit(intent: "test" | "save") {
    if (!formRef.current) return;
    setFormError(null);
    setFieldErrors({});
    const formData = new FormData(formRef.current);
    if (values.id) formData.set("deviceId", values.id);
    startTransition(async () => {
      setBusy(intent);
      try {
        if (intent === "test") {
          const result = await testDeviceConnectionAction(null, formData);
          setTest(result);
          toast({ title: result?.message ?? "Connection test finished", tone: result?.ok ? "success" : "error" });
          return;
        }
        const result = mode === "create" ? await createDeviceAction(null, formData) : await updateDeviceAction(null, formData);
        if (result && result.ok) {
          toast({ title: result.message ?? "Saved", tone: "success" });
          if (mode === "create" && result.deviceId) router.push(`/app/integrations/hikvision/devices/${result.deviceId}`);
          else if (result.deviceId) router.push(`/app/integrations/hikvision/devices/${result.deviceId}`);
          router.refresh();
        } else {
          setFormError(result?.message ?? "The device could not be saved.");
          setFieldErrors(result?.errors ?? {});
          toast({ title: result?.message ?? "The device could not be saved.", tone: "error" });
        }
      } finally {
        setBusy(null);
      }
    });
  }

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle>{mode === "create" ? "Connect a Hikvision device" : "Edit device"}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              ref={formRef}
              onSubmit={(event) => {
                event.preventDefault();
                submit("save");
              }}
              className="space-y-1"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <FormRow>
                  <Label htmlFor="name">Device name</Label>
                  <Input id="name" name="name" defaultValue={values.name} placeholder="Gate camera 1" required />
                  <FieldError>{fieldErrors.name}</FieldError>
                </FormRow>
                <FormRow>
                  <Label htmlFor="manufacturer">Manufacturer</Label>
                  <Input id="manufacturer" name="manufacturer" defaultValue={values.manufacturer || "Hikvision"} required />
                  <FieldError>{fieldErrors.manufacturer}</FieldError>
                </FormRow>
                <FormRow>
                  <Label htmlFor="model">Device model (optional)</Label>
                  <Input id="model" name="model" defaultValue={values.model} placeholder="DS-2CD2143G2-I" />
                </FormRow>
                <FormRow>
                  <Label htmlFor="category">Device category</Label>
                  <Select id="category" name="category" defaultValue={values.category}>
                    <option value="IP_CAMERA">IP camera</option>
                    <option value="NVR">NVR</option>
                    <option value="DVR">DVR</option>
                    <option value="ACCESS_CONTROL">Access control</option>
                  </Select>
                </FormRow>
                <FormRow>
                  <Label htmlFor="connectionMethod">Connection method</Label>
                  <Select
                    id="connectionMethod"
                    name="connectionMethod"
                    value={method}
                    onChange={(event) => setMethod(event.target.value)}
                  >
                    <option value="ISAPI">ISAPI (Hikvision native)</option>
                    <option value="ONVIF">ONVIF</option>
                    <option value="OPENAPI">Hikvision OpenAPI (partner credentials required)</option>
                    <option value="SDK">Hikvision SDK (not integrated)</option>
                    <option value="DEMO">Simulation / demo mode</option>
                  </Select>
                </FormRow>
                <FormRow>
                  <Label htmlFor="siteId">Site or location</Label>
                  <Select id="siteId" name="siteId" defaultValue={values.siteId}>
                    <option value="">No site assigned</option>
                    {sites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </Select>
                </FormRow>
              </div>

              {simulation ? (
                <div className="mb-4">
                  <Alert tone="warning" title="Simulation mode">
                    No physical device is contacted. All data is clearly labelled as simulated, health monitoring is
                    skipped and live video is not available. Use this only for demonstrations.
                  </Alert>
                  <input type="hidden" name="host" value="demo.local" />
                  <input type="hidden" name="port" value="80" />
                  <input type="hidden" name="useTls" value="false" />
                  <input type="hidden" name="verifyTls" value="false" />
                </div>
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormRow>
                      <Label htmlFor="host">IP address or hostname</Label>
                      <Input id="host" name="host" defaultValue={values.host} placeholder="192.168.1.64" required />
                      <FieldError>{fieldErrors.host}</FieldError>
                      <p className="mt-1 text-xs text-slate-400">No http://, path or credentials. SSRF policy applies.</p>
                    </FormRow>
                    <FormRow>
                      <Label htmlFor="port">Port</Label>
                      <Input id="port" name="port" type="number" min={1} max={65535} defaultValue={values.port} required />
                      <FieldError>{fieldErrors.port}</FieldError>
                      <p className="mt-1 text-xs text-slate-400">80/8000 for HTTP, 443/8443 for HTTPS.</p>
                    </FormRow>
                    <FormRow>
                      <Label htmlFor="useTls">Transport</Label>
                      <Select id="useTls" name="useTls" defaultValue={values.useTls ? "true" : "false"}>
                        <option value="true">HTTPS (TLS)</option>
                        <option value="false">HTTP (plain, private network only)</option>
                      </Select>
                    </FormRow>
                    <FormRow>
                      <Label htmlFor="verifyTls">TLS certificate verification</Label>
                      <Select id="verifyTls" name="verifyTls" defaultValue={values.verifyTls ? "true" : "false"}>
                        <option value="true">Verify certificate (recommended)</option>
                        <option value="false">Skip verification (self-signed device certificate)</option>
                      </Select>
                    </FormRow>
                    <FormRow>
                      <Label htmlFor="username">Device username</Label>
                      <Input id="username" name="username" defaultValue={values.username} autoComplete="off" required />
                      <FieldError>{fieldErrors.username}</FieldError>
                    </FormRow>
                    <FormRow>
                      <Label htmlFor="password">Device password</Label>
                      <Input
                        id="password"
                        name="password"
                        type="password"
                        autoComplete="new-password"
                        placeholder={values.hasStoredPassword ? "Leave blank to keep the stored password" : ""}
                        required={mode === "create"}
                      />
                      <FieldError>{fieldErrors.password}</FieldError>
                      <p className="mt-1 text-xs text-slate-400">Encrypted at rest with AES-256-GCM. Never returned by the API.</p>
                    </FormRow>
                  </div>
                </>
              )}

              <FormRow>
                <Label htmlFor="description">Description (optional)</Label>
                <Textarea id="description" name="description" defaultValue={values.description} />
              </FormRow>

              <div className="grid gap-4 sm:grid-cols-3">
                <FormRow>
                  <Label htmlFor="pollingIntervalSeconds">Poll interval (seconds)</Label>
                  <Input id="pollingIntervalSeconds" name="pollingIntervalSeconds" type="number" min={60} max={86400} defaultValue={values.pollingIntervalSeconds} />
                </FormRow>
                <FormRow>
                  <Label htmlFor="timeoutMs">Timeout (ms)</Label>
                  <Input id="timeoutMs" name="timeoutMs" type="number" min={1000} max={30000} defaultValue={values.timeoutMs} />
                </FormRow>
                <FormRow>
                  <Label htmlFor="maxRetries">Retries</Label>
                  <Select id="maxRetries" name="maxRetries" defaultValue={String(values.maxRetries)}>
                    {[0, 1, 2, 3].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </Select>
                </FormRow>
              </div>

              {formError ? <p className="mb-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p> : null}

              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={pending} onClick={() => submit("test")}>
                  {pending && busy === "test" ? "Testing…" : "Test connection"}
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending && busy === "save" ? "Saving…" : mode === "create" ? "Test and save device" : "Save changes"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      <div>
        <Card>
          <CardHeader>
            <CardTitle>Connection test</CardTitle>
          </CardHeader>
          <CardContent>
            {!test ? (
              <p className="text-sm text-slate-500">
                Run a connection test before saving. The test uses the supplied credentials and the same SSRF policy as
                the server, and nothing is stored until you save.
              </p>
            ) : (
              <div className="space-y-3">
                <Alert tone={test.ok ? "success" : "error"} title={test.ok ? "Connection succeeded" : "Connection failed"}>
                  {test.message}
                </Alert>
                <dl className="space-y-1 text-sm">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">State</dt>
                    <dd className="font-medium">{test.state ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Latency</dt>
                    <dd>{test.latencyMs !== undefined ? `${test.latencyMs} ms` : "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Channels</dt>
                    <dd>{test.channelCount ?? "—"}</dd>
                  </div>
                </dl>
                {test.device ? (
                  <div className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <p>{test.device.manufacturer ?? "Hikvision"}</p>
                    <p>{test.device.model ?? "Model not reported"}</p>
                    <p>Firmware: {test.device.firmwareVersion ?? "not reported"}</p>
                    <p>Serial: {test.device.serialNumber ?? "not reported"}</p>
                  </div>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Security notes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-slate-600">
            <p>• Credentials are encrypted server-side and never appear in browser payloads or logs.</p>
            <p>• Loopback, link-local and cloud-metadata addresses are always blocked.</p>
            <p>• Private ranges require operator approval through environment configuration.</p>
            <p>• Live video requires a media gateway; RTSP is never sent to the browser.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
