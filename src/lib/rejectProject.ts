import { supabase } from "@/integrations/supabase/client";

/**
 * Rejects a project. With a quotation, the database function sets the quotation and the
 * project to 'rejected' together in one transaction. Without one, only the project is updated.
 * Throws an Error carrying the database message when the rejection is refused.
 */
export async function rejectProject(opts: {
  projectId: string;
  quotationId?: string | null;
}): Promise<void> {
  if (opts.quotationId) {
    const { error } = await supabase.rpc("reject_quotation", {
      p_quotation_id: opts.quotationId,
    });
    if (error) throw new Error(error.message || "Could not reject the project.");
    return;
  }

  const { data, error } = await supabase
    .from("projects")
    .update({ status: "rejected" })
    .eq("id", opts.projectId)
    .select("id");
  if (error) throw new Error(error.message || "Could not reject the project.");
  if (!data || data.length === 0) {
    throw new Error("You do not have permission to reject this project.");
  }
}

/** A project can be rejected until it is completed or already rejected. */
export function canRejectProject(status: string | null | undefined): boolean {
  return !!status && status !== "completed" && status !== "rejected";
}
