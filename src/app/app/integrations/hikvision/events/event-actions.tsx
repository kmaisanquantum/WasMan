"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Label, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { acknowledgeEventAction } from "../../actions";

export function EventAckButton({
  eventId,
  status,
  note,
}: {
  eventId: string;
  status: string;
  note: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  const router = useRouter();

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        {status === "NEW" ? "Acknowledge" : "Update"}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={status === "NEW" ? "Acknowledge event" : "Update event"}
        description="Acknowledgement is recorded in the audit log with your name and time."
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" form={`ack-${eventId}`} disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </>
        }
      >
        <form
          id={`ack-${eventId}`}
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            formData.set("eventId", eventId);
            startTransition(async () => {
              const result = await acknowledgeEventAction(null, formData);
              if (result?.ok) {
                toast({ title: result.message ?? "Event updated", tone: "success" });
                setOpen(false);
                router.refresh();
              } else {
                setError(result?.message ?? "The event could not be updated.");
              }
            });
          }}
          className="space-y-3"
        >
          <div>
            <Label htmlFor={`status-${eventId}`}>Status</Label>
            <Select id={`status-${eventId}`} name="status" defaultValue={status === "NEW" ? "ACKNOWLEDGED" : status}>
              <option value="ACKNOWLEDGED">Acknowledged</option>
              <option value="RESOLVED">Resolved</option>
              <option value="DISMISSED">Dismissed</option>
            </Select>
          </div>
          <div>
            <Label htmlFor={`note-${eventId}`}>Operator note</Label>
            <Textarea id={`note-${eventId}`} name="note" defaultValue={note ?? ""} placeholder="Response, observation or action taken" />
          </div>
          {error ? <p className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
        </form>
      </Dialog>
    </>
  );
}
