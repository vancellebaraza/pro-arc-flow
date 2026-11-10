import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { canRejectProject, rejectProject } from "@/lib/rejectProject";
import { errorMessage } from "@/lib/errorMessage";

interface Props {
  projectId: string;
  projectStatus: string | null | undefined;
  /** Latest quotation of the project, if any. */
  quotationId?: string | null;
  /** Called after a successful rejection; refetch project, quotation and stepper data here. */
  onRejected: () => void | Promise<void>;
  /** Optional: open it from outside (for example a menu item). It then shows no button of its own. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export default function RejectProjectDialog({
  projectId,
  projectStatus,
  quotationId,
  onRejected,
  open: openProp,
  onOpenChange,
}: Props) {
  const [innerOpen, setInnerOpen] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : innerOpen;
  const setOpen = (next: boolean) => {
    if (controlled) onOpenChange?.(next);
    else setInnerOpen(next);
  };
  const [busy, setBusy] = useState(false);

  if (!canRejectProject(projectStatus)) return null;

  async function confirm() {
    setBusy(true);
    try {
      await rejectProject({ projectId, quotationId });
      toast.success("Project rejected");
      setOpen(false);
      await onRejected();
    } catch (err) {
      // Leave the screen as it was; the dialog closes so the message is visible.
      toast.error(errorMessage(err, "Could not reject the project."));
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
      {!controlled && (
        <AlertDialogTrigger asChild>
          <Button variant="outline">
            <X className="h-4 w-4 mr-1" />
            Reject project
          </Button>
        </AlertDialogTrigger>
      )}
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Reject this project?</AlertDialogTitle>
          <AlertDialogDescription>
            Rejecting stops the project. This cannot be undone from here.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={confirm} disabled={busy}>
            {busy ? "Rejecting…" : "Reject project"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
