import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  TrendUpIcon,
  TrendDownIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { Btn } from "@/client/components/optic";
import {
  getNotifications,
  type getNotificationStatus,
  markNotificationsRead,
} from "@/serverFunctions/notifications";
import { NotificationKind } from "@/shared/notifications";
import { captureClientEvent } from "@/client/lib/posthog";

type Page = Awaited<ReturnType<typeof getNotifications>>;
type Item = Page["items"][number];

function headline(item: Item) {
  if (item.kind !== NotificationKind.Audit) {
    const direction = item.kind === NotificationKind.Win ? "grew" : "fell";
    return `Google clicks ${direction} ${item.percent.toLocaleString()}%`;
  }
  const count = item.affectedPages;
  const pages = `${count.toLocaleString()} ${count === 1 ? "page" : "pages"}`;
  switch (item.issueType) {
    case "noindex-page":
      return `${pages} now ${count === 1 ? "uses" : "use"} noindex`;
    case "missing-title":
      return `Missing ${count === 1 ? "title" : "titles"} on ${pages}`;
    case "server-error":
      return `Server errors on ${pages}`;
    case "broken-internal-link":
      return `Broken links on ${pages}`;
    default:
      return `New audit issues on ${pages}`;
  }
}

function Row({ item, open }: { item: Item; open: () => void }) {
  const audit = item.kind === NotificationKind.Audit;
  const win = item.kind === NotificationKind.Win;
  const Icon = audit ? WarningCircleIcon : win ? TrendUpIcon : TrendDownIcon;
  const destination = audit
    ? ({
        to: "/p/$projectId/audit",
        search: {
          auditId: item.auditId,
          tab: "issues",
          issue: item.issueType ?? undefined,
        },
      } as const)
    : ({
        to: "/p/$projectId/search-performance",
        search: { range: "last_7_days", through: item.endDate },
      } as const);
  return (
    <li className="border-t border-(--o-line) hover:bg-(--o-hover)">
      <Link
        {...destination}
        params={{ projectId: item.projectId }}
        onClick={() => {
          captureClientEvent("notifications:open_report", { kind: item.kind });
          open();
        }}
        className="flex min-w-0 items-center gap-2.5 px-3.5 py-2 focus-visible:outline-offset-[-2px]"
      >
        <Icon size={13} className="shrink-0 text-(--o-ink-3)" aria-hidden />
        <span className="min-w-0 flex-1">
          <span
            className={`block text-[13px] leading-[18px] ${item.read ? "text-(--o-ink-2)" : "font-medium"}`}
          >
            {headline(item)}
          </span>
          <span
            className="block truncate text-xs leading-4 text-(--o-ink-3)"
            title={item.projectName}
          >
            {item.projectName}
          </span>
        </span>
        {!item.read && (
          <span className="size-1.5 shrink-0 rounded-full bg-(--o-accent-line)">
            <span className="sr-only">Unread</span>
          </span>
        )}
      </Link>
    </li>
  );
}

export default function Inbox({
  title,
  close,
  loading,
  dismiss,
  status,
}: {
  title: ReactNode;
  close: ReactNode;
  loading: ReactNode;
  dismiss: () => void;
  status?: Awaited<ReturnType<typeof getNotificationStatus>>;
}) {
  const client = useQueryClient();
  const feed = useInfiniteQuery({
    queryKey: ["notifications", "list", status?.userId, status?.organizationId],
    initialPageParam: null as Page["next"],
    queryFn: ({ pageParam }) =>
      getNotifications({ data: { before: pageParam ?? undefined } }),
    getNextPageParam: (last) => last.next,
    gcTime: 0,
    retry: 1,
  });
  const mark = useMutation({
    mutationFn: (data: Parameters<typeof markNotificationsRead>[0]["data"]) =>
      markNotificationsRead({ data }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["notifications"] }),
  });
  if (feed.isPending) return loading;

  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];
  const newest = items[0];
  function read(item: Item) {
    if (!item.read) mark.mutate({ id: item.id });
  }
  return (
    <>
      <div className="flex shrink-0 items-center gap-1 py-2 pr-2 pl-4">
        {title}
        {newest && (status?.unread || items.some((item) => !item.read)) && (
          <Btn
            size="sm"
            variant="quiet"
            pending={mark.isPending}
            onClick={() => {
              captureClientEvent("notifications:mark_all_read");
              mark.mutate({
                through: { id: newest.id, createdAt: newest.createdAt },
              });
            }}
          >
            Mark all as read
          </Btn>
        )}
        {close}
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        {mark.isError && (
          <p role="alert" className="px-4 py-1 text-xs text-(--o-bad)">
            Couldn’t save read status. Try again.
          </p>
        )}
        {feed.isError && !feed.isFetchNextPageError ? (
          <div className="p-4">
            Couldn’t load notifications.{" "}
            <Btn size="sm" onClick={() => void feed.refetch()}>
              Try again
            </Btn>
          </div>
        ) : !newest ? (
          <p className="border-t border-(--o-line) p-4">No updates yet</p>
        ) : (
          <>
            <ul>
              {items.map((item) => (
                <Row
                  key={item.id}
                  item={item}
                  open={() => {
                    read(item);
                    dismiss();
                  }}
                />
              ))}
            </ul>
            {feed.hasNextPage && (
              <div className="px-3 py-2">
                <Btn
                  size="sm"
                  pending={feed.isFetchingNextPage}
                  onClick={() => void feed.fetchNextPage()}
                >
                  {feed.isFetchNextPageError ? "Try again" : "Load more"}
                </Btn>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
