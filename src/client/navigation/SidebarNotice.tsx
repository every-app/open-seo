import { XIcon } from "@phosphor-icons/react";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, linkOptions } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Btn } from "@/client/components/optic";
import { useSidebar } from "@/client/components/ui/sidebar";
import { onboardingAnswersQueryOptions } from "@/client/features/onboarding/onboardingModel";
import { dismissSidebarNotice } from "@/serverFunctions/onboarding";

const rollout = Date.parse("2026-12-17T22:00:00-08:00");
const expires = rollout + 14 * 24 * 60 * 60 * 1000;
const mutationKey = ["dismissSidebarNotice"];

export function SidebarNotice({ projectId }: { projectId: string }) {
  const { setOpenMobile } = useSidebar();
  const client = useQueryClient();
  const [expired, setExpired] = useState(() => Date.now() >= expires);
  const options = onboardingAnswersQueryOptions();
  const { data } = useQuery({
    ...options,
    enabled: !expired,
    staleTime: 0,
  });
  const visible =
    !expired &&
    !data?.sidebarNoticeDismissedAt &&
    !!data?.userCreatedAt &&
    Date.parse(data.userCreatedAt) < rollout;
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setExpired(true), expires - Date.now());
    return () => clearTimeout(timer);
  }, [visible]);
  // Closing the mobile drawer unmounts the card while the save may still be pending.
  const dismissing = useIsMutating({ mutationKey }) > 0;
  const dismiss = useMutation({
    mutationKey,
    mutationFn: () => dismissSidebarNotice(),
    onSuccess: async (sidebarNoticeDismissedAt) => {
      await client.cancelQueries({ queryKey: options.queryKey });
      client.setQueryData(
        options.queryKey,
        (current) => current && { ...current, sidebarNoticeDismissedAt },
      );
    },
    onError: () =>
      toast.error("Couldn’t dismiss the sidebar update. Try again."),
  });
  if (!visible || dismissing) return null;

  const params = { projectId };
  const links = linkOptions([
    {
      name: "Local SEO",
      path: "Rank Tracking → Google Maps",
      to: "/p/$projectId/local-seo",
      params,
    },
    {
      name: "Saved Keywords",
      path: "Keywords → Saved Keywords",
      to: "/p/$projectId/saved",
      params,
    },
    {
      name: "Context",
      path: "Project settings → Context",
      to: "/p/$projectId/settings/context",
      params,
    },
    { name: "Agent setup", path: "Settings → Agent setup", to: "/ai" },
  ]);

  return (
    <section className="o-sidebar-notice" aria-label="Sidebar update">
      <div className="flex items-center justify-between pb-2">
        <h2 className="font-semibold">We moved a few tools</h2>
        <Btn
          variant="quiet"
          size="sm"
          className="o-icon-btn -mr-1"
          aria-label="Dismiss sidebar update"
          onClick={() => dismiss.mutate()}
        >
          <XIcon aria-hidden />
        </Btn>
      </div>
      {links.map(({ name, path, ...link }) => (
        <Link key={name} {...link} onClick={() => setOpenMobile(false)}>
          <span className="font-semibold">{name}</span>
          <span className="text-(--o-ink-2) text-xs">{path}</span>
        </Link>
      ))}
    </section>
  );
}
