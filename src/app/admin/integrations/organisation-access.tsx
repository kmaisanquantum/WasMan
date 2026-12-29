import { Badge, StatusBadge } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { formatDateTime } from "@/lib/utils";
import type { OrganisationAccessRow } from "@/modules/integrations/admin";
import { setOrganisationAccessAction } from "./actions";

/**
 * "Control which organisations can access each provider." Access is stored per organisation in
 * IntegrationConfiguration.enabled and is enforced server-side by the company workspace.
 */
export function OrganisationAccessTable({
  providerKey,
  rows,
}: {
  providerKey: string;
  rows: OrganisationAccessRow[];
}) {
  if (rows.length === 0) {
    return <EmptyState title="No organisations" description="No active organisations are registered on the platform yet." />;
  }

  return (
    <Table>
      <THead>
        <TR>
          <TH>Organisation</TH>
          <TH>Status</TH>
          <TH>Devices</TH>
          <TH>Access</TH>
          <TH>Last checked</TH>
          <TH className="text-right">Action</TH>
        </TR>
      </THead>
      <TBody>
        {rows.map((row) => (
          <TR key={row.companyId}>
            <TD>
              <span className="font-medium text-slate-900">{row.companyName}</span>
            </TD>
            <TD>
              <StatusBadge status={row.companyStatus} />
            </TD>
            <TD>{row.deviceCount}</TD>
            <TD>
              {row.accessEnabled ? <Badge tone="green">Granted</Badge> : <Badge tone="slate">Not granted</Badge>}
            </TD>
            <TD className="text-xs text-slate-400">{row.lastCheckedAt ? formatDateTime(row.lastCheckedAt) : "—"}</TD>
            <TD className="text-right">
              {row.accessEnabled ? (
                <ConfirmButton
                  label="Revoke"
                  title={`Revoke ${providerKey} access for ${row.companyName}?`}
                  description="The organisation will no longer be able to use this provider."
                  confirmLabel="Revoke"
                  variant="destructive"
                  size="sm"
                  action={setOrganisationAccessAction}
                  fields={{ companyId: row.companyId, providerKey, enabled: false }}
                />
              ) : (
                <ConfirmButton
                  label="Grant"
                  title={`Grant ${providerKey} access to ${row.companyName}?`}
                  description="The organisation will be able to connect devices through this provider."
                  confirmLabel="Grant"
                  variant="success"
                  size="sm"
                  action={setOrganisationAccessAction}
                  fields={{ companyId: row.companyId, providerKey, enabled: true }}
                />
              )}
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
