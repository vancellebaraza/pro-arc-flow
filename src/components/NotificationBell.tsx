import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { formatDistanceToNowStrict } from "date-fns";
import {
  Bell,
  BellRing,
  CheckCheck,
  CheckCircle2,
  ClipboardPlus,
  FileText,
  PauseCircle,
  PlayCircle,
  Receipt,
  RefreshCw,
  Send,
  ThumbsUp,
  Trash2,
  UserCheck,
  Wallet,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { AppRole } from "@/lib/auth";
import { errorMessage } from "@/lib/errorMessage";
import { NOTIF_COLUMNS, NOTIF_LIMIT, notificationTarget, type Notif } from "@/lib/notifications";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const KIND_ICON: Record<string, LucideIcon> = {
  project_requested: ClipboardPlus,
  project_status: RefreshCw,
  project_completed: CheckCircle2,
  engineer_assigned: UserCheck,
  project_on_hold: PauseCircle,
  project_resumed: PlayCircle,
  quotation_sent: Send,
  quotation_approved: ThumbsUp,
  quotation_rejected: XCircle,
  ready_to_invoice: FileText,
  bill_awaiting_approval: Receipt,
  bill_approved: Receipt,
  payment_received: Wallet,
};

/**
 * The user's latest notifications, the unread count, and one realtime channel for new rows.
 * Called once (in AppShell) so there is only ever one channel per signed-in user.
 */
export function useNotifications(userId: string | undefined) {
  const [items, setItems] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  const [arrivals, setArrivals] = useState(0);

  useEffect(() => {
    setItems([]);
    setUnread(0);
    if (!userId) return;
    let cancelled = false;

    void (async () => {
      const [list, count] = await Promise.all([
        supabase
          .from("notifications")
          .select(NOTIF_COLUMNS)
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(NOTIF_LIMIT),
        supabase
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .is("read_at", null),
      ]);
      if (cancelled) return;
      if (list.error || count.error) {
        toast.error(errorMessage(list.error ?? count.error, "Could not load notifications."));
        return;
      }
      const rows = (list.data ?? []) as Notif[];
      // Keep anything the realtime channel delivered while this was loading.
      setItems((current) => {
        const seen = new Set(rows.map((r) => r.id));
        return [...current.filter((c) => !seen.has(c.id)), ...rows]
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, NOTIF_LIMIT);
      });
      setUnread((u) => Math.max(u, count.count ?? 0));
    })();

    const channel = supabase
      .channel(`notifications:${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        (payload) => {
          const row = payload.new as Notif;
          setItems((current) =>
            current.some((c) => c.id === row.id)
              ? current
              : [row, ...current].slice(0, NOTIF_LIMIT),
          );
          if (!row.read_at) {
            setUnread((u) => u + 1);
            setArrivals((a) => a + 1);
          }
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  const markRead = useCallback(
    async (n: Notif) => {
      if (n.read_at) return;
      const now = new Date().toISOString();
      setItems((cur) => cur.map((c) => (c.id === n.id ? { ...c, read_at: now } : c)));
      setUnread((u) => Math.max(0, u - 1));
      const { error } = await supabase.from("notifications").update({ read_at: now }).eq("id", n.id);
      if (error) {
        setItems((cur) => cur.map((c) => (c.id === n.id ? { ...c, read_at: null } : c)));
        setUnread((u) => u + 1);
        toast.error(errorMessage(error, "Could not mark the notification as read."));
      }
    },
    [],
  );

  const markAllRead = useCallback(async () => {
    if (!userId) return;
    const now = new Date().toISOString();
    const before = items;
    const beforeUnread = unread;
    setItems((cur) => cur.map((c) => (c.read_at ? c : { ...c, read_at: now })));
    setUnread(0);
    const { error } = await supabase
      .from("notifications")
      .update({ read_at: now })
      .eq("user_id", userId)
      .is("read_at", null);
    if (error) {
      setItems(before);
      setUnread(beforeUnread);
      toast.error(errorMessage(error, "Could not mark all as read."));
    }
  }, [userId, items, unread]);

  const clearAll = useCallback(async () => {
    if (!userId) return;
    const { error } = await supabase.from("notifications").delete().eq("user_id", userId);
    if (error) {
      toast.error(errorMessage(error, "Could not clear notifications."));
      return;
    }
    setItems([]);
    setUnread(0);
  }, [userId]);

  return { items, unread, arrivals, markRead, markAllRead, clearAll };
}

type State = ReturnType<typeof useNotifications>;

/** The bell, its unread badge and the glass dropdown panel. State comes from useNotifications. */
export function NotificationBell({ role, state }: { role: AppRole; state: State }) {
  const { items, unread, arrivals, markRead, markAllRead, clearAll } = state;
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [ringing, setRinging] = useState(false);
  const first = useRef(true);

  // A short shake when a new notification arrives (CSS turns it off for reduced motion).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (arrivals === 0) return;
    setRinging(true);
    const t = setTimeout(() => setRinging(false), 700);
    return () => clearTimeout(t);
  }, [arrivals]);

  function openItem(n: Notif) {
    void markRead(n);
    const to = notificationTarget(role, n);
    if (to) {
      setOpen(false);
      navigate({ to: to as string });
    }
  }

  const badge = unread > 9 ? "9+" : String(unread);
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
            title="Notifications"
            className="tile-light press relative grid h-10 w-10 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className={cn("grid place-items-center", ringing && "bell-ring")}>
              {unread > 0 ? <BellRing className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
            </span>
            {unread > 0 && (
              <span
                key={unread}
                className="bell-pop absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground"
              >
                {badge}
              </span>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={10}
          collisionPadding={12}
          className="hold-glass notif-panel w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-[22px] border-0 bg-transparent p-0"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/20 px-4 py-3">
            <h2 className="text-sm font-semibold">Notifications</h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={unread === 0}
                onClick={() => void markAllRead()}
                className="press inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium hover:bg-black/5 disabled:opacity-40 dark:hover:bg-white/10"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden />
                Mark all as read
              </button>
              <button
                type="button"
                disabled={items.length === 0}
                onClick={() => {
                  setOpen(false);
                  setConfirmClear(true);
                }}
                className="press inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-500/10 disabled:opacity-40 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                Clear all
              </button>
            </div>
          </div>

          {items.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p>
          ) : (
            <ul className="max-h-[min(26rem,70vh)] overflow-y-auto py-1" data-testid="notification-list">
              {items.map((n) => {
                const Icon = (n.kind && KIND_ICON[n.kind]) || Bell;
                const unreadItem = !n.read_at;
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openItem(n)}
                      className="flex w-full items-start gap-3 px-4 py-2.5 text-left outline-none transition-colors hover:bg-black/5 focus-visible:bg-black/5 dark:hover:bg-white/10 dark:focus-visible:bg-white/10"
                    >
                      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-black/5 dark:bg-white/10">
                        <Icon className="h-4 w-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("block text-sm leading-snug", unreadItem ? "font-bold" : "font-medium")}>
                          {n.title}
                        </span>
                        {n.body && (
                          <span className={cn("mt-0.5 line-clamp-2 block text-[13px] leading-snug text-muted-foreground", unreadItem && "font-semibold")}>
                            {n.body}
                          </span>
                        )}
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {formatDistanceToNowStrict(new Date(n.created_at), { addSuffix: true })}
                        </span>
                      </span>
                      {unreadItem && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </PopoverContent>
      </Popover>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear all notifications?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes all {items.length} of your notifications. It cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void clearAll()}>Clear all</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
