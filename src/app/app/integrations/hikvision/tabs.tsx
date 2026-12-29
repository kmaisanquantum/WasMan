"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/app/integrations/hikvision", label: "Overview" },
  { href: "/app/integrations/hikvision/devices", label: "Devices" },
  { href: "/app/integrations/hikvision/video", label: "Video" },
  { href: "/app/integrations/hikvision/events", label: "Events" },
  { href: "/app/integrations/hikvision/health", label: "Health" },
];

export function HikvisionTabs() {
  const pathname = usePathname();
  return (
    <div className="mb-5 overflow-x-auto">
      <nav className="flex min-w-max gap-1 rounded-lg border border-slate-200 bg-white p-1">
        {TABS.map((tab) => {
          const active = tab.href === "/app/integrations/hikvision" ? pathname === tab.href : pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                "rounded-md px-3 py-2 text-sm font-medium transition-colors",
                active ? "bg-brand-600 text-white" : "text-slate-600 hover:bg-slate-100",
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
