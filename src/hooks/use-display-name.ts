import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

// Last profile name read per user, so moving between areas does not flash the signup name.
const nameCache = new Map<string, string>();

/**
 * The signed-in user's name: profiles.full_name, then the name given at signup
 * (user_metadata.full_name), then the email name. The profile is read again on every
 * page change and when the window regains focus, so an edited name shows without a
 * new sign-in.
 */
export function useDisplayName(user: User | null): string {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const userId = user?.id;
  const [profile, setProfile] = useState<{ userId: string; name: string } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    async function read(id: string) {
      const { data, error } = await supabase.from("profiles").select("full_name").eq("id", id).maybeSingle();
      // On a failed read keep the name already shown.
      if (!active || error) return;
      const name = data?.full_name?.trim() ?? "";
      nameCache.set(id, name);
      setProfile({ userId: id, name });
    }
    const onFocus = () => void read(userId);
    onFocus();
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.removeEventListener("focus", onFocus);
    };
  }, [userId, pathname]);

  if (!user) return "";
  const profileName = profile?.userId === user.id ? profile.name : nameCache.get(user.id);
  const metadata = user.user_metadata as { full_name?: string } | undefined;
  return profileName || metadata?.full_name || user.email?.split("@")[0] || "";
}
