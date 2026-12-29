"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { useToast } from "@/components/ui/toast";
import { createDeviceGroupAction, deleteDeviceGroupAction } from "../../actions";

export function GroupsPanel({ groups }: { groups: { id: string; name: string; count: number }[] }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  const router = useRouter();

  return (
    <div className="space-y-3">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const formData = new FormData(event.currentTarget);
          const form = event.currentTarget;
          startTransition(async () => {
            const result = await createDeviceGroupAction(null, formData);
            if (result?.ok) {
              setError(null);
              toast({ title: result.message ?? "Group created", tone: "success" });
              form.reset();
              router.refresh();
            } else {
              setError(result?.message ?? "The group could not be created.");
            }
          });
        }}
      >
        <div className="min-w-[180px] flex-1">
          <Label htmlFor="groupName">New camera group</Label>
          <Input id="groupName" name="name" placeholder="Perimeter cameras" required />
        </div>
        <div className="min-w-[180px] flex-1">
          <Label htmlFor="groupDescription">Description (optional)</Label>
          <Input id="groupDescription" name="description" placeholder="North perimeter" />
        </div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving…" : "Create group"}
        </Button>
      </form>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
      {groups.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {groups.map((group) => (
            <span key={group.id} className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-700">
              {group.name}
              <span className="text-slate-400">({group.count})</span>
              <ConfirmButton
                label="×"
                title={`Delete ${group.name}?`}
                description="The group is deleted. Devices and channels are not affected."
                confirmLabel="Delete group"
                variant="ghost"
                size="sm"
                action={deleteDeviceGroupAction}
                fields={{ groupId: group.id }}
              />
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-slate-500">No groups yet. Assign devices to groups from a device page.</p>
      )}
    </div>
  );
}
