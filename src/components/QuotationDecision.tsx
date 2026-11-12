import { useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import ApproveEvidenceDialog from "@/components/ApproveEvidenceDialog";
import RejectProjectDialog from "@/components/RejectProjectDialog";
import { canRejectProject } from "@/lib/rejectProject";
import { ON_HOLD_NOTICE } from "@/lib/projectState";

interface Props {
  quotationId: string;
  projectId: string;
  /** Status of the quotation's project; a project that is completed or already rejected cannot be rejected. */
  projectStatus: string | null | undefined;
  /** A project on hold cannot be approved or rejected until it is resumed. */
  onHold?: boolean;
  /** Called after an approval or a rejection, to refetch the list. */
  onDecided: () => void | Promise<void>;
}

/**
 * One "Decision" control per pending quotation: Approve (the existing evidence dialog) or
 * Reject (the existing confirmation, which calls reject_quotation). Both dialogs sit outside
 * the menu so they stay mounted after the menu closes.
 */
export default function QuotationDecision({
  quotationId,
  projectId,
  projectStatus,
  onHold = false,
  onDecided,
}: Props) {
  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const rejectable = canRejectProject(projectStatus) && !onHold;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            className="h-9 min-w-11 gap-1"
            disabled={onHold}
            title={onHold ? ON_HOLD_NOTICE : undefined}
          >
            Decision
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem className="min-h-10" onSelect={() => setApproveOpen(true)}>
            <Check className="mr-2 h-4 w-4" aria-hidden="true" />
            Approve
          </DropdownMenuItem>
          <DropdownMenuItem
            className="min-h-10"
            disabled={!rejectable}
            onSelect={() => setRejectOpen(true)}
          >
            <X className="mr-2 h-4 w-4" aria-hidden="true" />
            Reject
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ApproveEvidenceDialog
        open={approveOpen}
        onOpenChange={setApproveOpen}
        quotationId={quotationId}
        projectId={projectId}
        onApproved={onDecided}
      />
      <RejectProjectDialog
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        projectId={projectId}
        projectStatus={projectStatus}
        quotationId={quotationId}
        onRejected={onDecided}
      />
    </>
  );
}
