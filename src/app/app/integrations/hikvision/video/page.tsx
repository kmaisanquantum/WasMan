import Link from "next/link";
import { requireTenant } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { mediaGatewayConfig } from "@/modules/integrations/core/media-gateway";
import { VideoWall, type WallCamera } from "./video-wall";
import { GroupsPanel } from "./groups-panel";

export const dynamic = "force-dynamic";

export default async function VideoPage({
  searchParams,
}: {
  searchParams: { device?: string; channel?: string };
}) {
  const actor = await requireTenant();
  if (!actor.permissions.includes("video:read")) {
    return (
      <Card>
        <CardContent>
          <EmptyState title="Access restricted" description="You do not have permission to view video." />
        </CardContent>
      </Card>
    );
  }
  const companyId = actor.companyId!;
  const [devices, groups, membership] = await Promise.all([
    prisma.device.findMany({
      where: { companyId, deletedAt: null, status: { not: "DISABLED" }, integration: { key: "hikvision" } },
      include: { channels: { where: { enabled: true }, orderBy: { channelId: "asc" } } },
      orderBy: { name: "asc" },
    }),
    prisma.deviceGroup.findMany({
      where: { companyId },
      include: { members: { select: { deviceId: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.deviceGroupMember.findMany({ where: { device: { companyId } } }),
  ]);
  const gateway = mediaGatewayConfig();

  const cameras: WallCamera[] = devices.flatMap((device) =>
    device.channels.map((channel) => ({
      deviceId: device.id,
      deviceName: device.name,
      channelId: channel.channelId,
      channelName: channel.name,
      resolution: channel.resolution,
      status: channel.status,
      ptzSupported: channel.ptzSupported,
      simulated: device.isDemo || device.connectionMethod === "DEMO",
      method: device.connectionMethod,
    })),
  );
  const groupViews = groups.map((group) => ({
    id: group.id,
    name: group.name,
    deviceIds: group.members.map((member) => member.deviceId),
    count: membership.filter((member) => group.members.some((entry) => entry.deviceId === member.deviceId)).length,
  }));

  return (
    <div>
      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Camera groups</CardTitle>
        </CardHeader>
        <CardContent>
          {actor.permissions.includes("devices:write") ? (
            <GroupsPanel groups={groupViews} />
          ) : (
            <div className="flex flex-wrap gap-2">
              {groupViews.length === 0 ? (
                <p className="text-sm text-slate-500">No groups configured.</p>
              ) : (
                groupViews.map((group) => (
                  <span key={group.id} className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-700">
                    {group.name} ({group.count})
                  </span>
                ))
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {cameras.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState
              title="No camera channels available"
              description="Connect a Hikvision device and synchronise it to discover channels."
              action={
                actor.permissions.includes("devices:write") ? (
                  <Link href="/app/integrations/hikvision/devices/new">
                    <Button size="sm">Connect device</Button>
                  </Link>
                ) : undefined
              }
            />
          </CardContent>
        </Card>
      ) : (
        <VideoWall
          cameras={cameras}
          groups={groupViews}
          gatewayConfigured={gateway.configured}
          initialDevice={searchParams.device}
          initialChannel={searchParams.channel}
        />
      )}
    </div>
  );
}
