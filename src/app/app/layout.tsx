import { requireTenant } from "@/lib/tenant";
import { getPlatformSettings } from "@/lib/platform";
import { getActiveSubscription } from "@/lib/subscription";
import { ROLE_NAMES, type RoleKey } from "@/lib/permissions";
import { AppShell, type NavItem } from "@/components/shell/app-shell";
import { logoutAction } from "@/app/(auth)/actions";

export const metadata = { title: "Workspace — WasMan" };

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireTenant();
  const settings = await getPlatformSettings();
  const subscription = await getActiveSubscription(actor.companyId!);
  const modules = subscription?.plan.modules ?? [];
  const perms = actor.permissions;

  const sections: { label?: string; items: NavItem[] }[] = [
    {
      label: "Overview",
      items: [
        { href: "/app", label: "Dashboard" },
        { href: "/app/capabilities", label: "Capabilities" },
        { href: "/app/notifications", label: "Notifications" },
      ],
    },
    {
      label: "Operations",
      items: [
        ...(modules.includes("customers") ? [{ href: "/app/customers", label: "Customers" }] : []),
        ...(modules.includes("sites") ? [{ href: "/app/sites", label: "Sites" }] : []),
        ...(perms.includes("reports:read") && modules.includes("reports")
          ? [{ href: "/app/reports", label: "Reports" }]
          : []),
        ...(perms.includes("incidents:read") && modules.includes("incidents")
          ? [{ href: "/app/incidents", label: "Incidents" }]
          : []),
      ],
    },
    {
      label: "Integrations",
      items:
        modules.includes("integrations") && (perms.includes("devices:read") || perms.includes("integrations:read"))
          ? [
              { href: "/app/integrations/hikvision", label: "Hikvision" },
              { href: "/app/integrations/genetec", label: "Genetec", soon: true },
              { href: "/app/integrations/milestone", label: "Milestone", soon: true },
              { href: "/app/integrations/axis", label: "Axis", soon: true },
              { href: "/app/integrations/other-integrations", label: "Other integrations", soon: true },
            ]
          : [],
    },
    {
      label: "Administration",
      items: [
        ...(perms.includes("users:read") ? [{ href: "/app/users", label: "Users" }] : []),
        ...(perms.includes("integrations:read") && modules.includes("integrations")
          ? [{ href: "/app/integrations", label: "Integration directory" }]
          : []),
      ],
    },
    {
      label: "Account",
      items: [
        ...(perms.includes("company:read") ? [{ href: "/app/profile", label: "Company profile" }] : []),
        ...(perms.includes("subscriptions:read") ? [{ href: "/app/subscription", label: "Subscription" }] : []),
        ...(perms.includes("company:read") ? [{ href: "/app/settings", label: "Company settings" }] : []),
        ...(perms.includes("audit:read") ? [{ href: "/app/audit", label: "Audit log" }] : []),
      ],
    },
  ];

  const roleLabel = actor.roleKey ? ROLE_NAMES[actor.roleKey as RoleKey] ?? actor.roleKey : "Member";

  return (
    <AppShell
      brand={actor.companyName ?? "Company workspace"}
      brandHref="/app"
      sections={sections}
      user={{ name: actor.name, role: roleLabel }}
      logoutAction={logoutAction}
      banner={settings.maintenanceMode ? "Maintenance mode is active. Some features may be temporarily unavailable." : null}
    >
      {children}
    </AppShell>
  );
}
