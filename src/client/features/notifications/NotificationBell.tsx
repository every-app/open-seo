import { lazy, Suspense, useState, type ReactNode } from "react";
import { BellIcon, XIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Btn, btnClass, Spinner } from "@/client/components/optic";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/client/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/client/components/ui/sheet";
import { getNotificationStatus } from "@/serverFunctions/notifications";

const Inbox = lazy(() => import("./Inbox"));

export function NotificationBell({ mobile }: { mobile: boolean }) {
  const [open, setOpen] = useState(false);
  const status = useQuery({
    queryKey: ["notifications", "status"],
    gcTime: 0,
    queryFn: () => getNotificationStatus(),
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: "always",
    retry: 1,
  });
  const unread = status.data?.unread;
  const label = unread ? "Notifications, unread updates" : "Notifications";
  const bell = (
    <>
      <BellIcon aria-hidden size={15} />
      {unread && (
        <span className="absolute top-1 right-1 size-1.5 rounded-full bg-(--o-accent-line)" />
      )}
    </>
  );
  const Title = mobile ? SheetTitle : PopoverTitle;
  const title = (
    <Title className="flex-1 text-sm font-semibold">Notifications</Title>
  );
  const close = (
    <Btn
      variant="quiet"
      size="sm"
      className="o-icon-btn"
      aria-label="Close notifications"
      onClick={() => setOpen(false)}
    >
      <XIcon aria-hidden />
    </Btn>
  );
  const header = (action: ReactNode) => (
    <div className="flex shrink-0 items-center gap-1 py-2 pr-2 pl-4">
      {title}
      {action}
      {close}
    </div>
  );
  const loading = header(<Spinner label="Loading notifications" />);
  const content = status.isPending ? (
    loading
  ) : (
    <Suspense fallback={loading}>
      <Inbox
        header={header}
        loading={loading}
        dismiss={() => setOpen(false)}
        status={status.data}
      />
    </Suspense>
  );
  const triggerClass = btnClass("quiet", "sm") + " o-icon-btn relative";
  if (mobile)
    return (
      <>
        <button
          type="button"
          className={triggerClass}
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          {bell}
        </button>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent
            side="bottom"
            showCloseButton={false}
            className="max-h-[85dvh] gap-0 rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
          >
            {content}
          </SheetContent>
        </Sheet>
      </>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={triggerClass} aria-label={label}>
        {bell}
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={14}
        className="w-[340px] max-w-[calc(100vw-24px)] max-h-[min(500px,85dvh)] gap-0 overflow-hidden p-0"
      >
        {content}
      </PopoverContent>
    </Popover>
  );
}
