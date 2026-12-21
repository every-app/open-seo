import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  googleConnectionOptions,
  type GoogleProvider,
} from "@/client/features/integrations/googleProviders";
import { useGoogleLinkPending } from "@/client/features/integrations/startGoogleLink";
import { linkGoogleAccount } from "@/client/features/integrations/useGooglePickerResume";

/**
 * A Connect button outside the connection card. The first connection goes
 * straight to Google; with an account already linked, or with no Google client
 * to link through, `openSetup` shows what comes next.
 */
export function useGoogleConnect(
  provider: GoogleProvider,
  projectId: string,
  openSetup: () => void,
) {
  const connection = useQuery(
    googleConnectionOptions(provider, projectId),
  ).data;
  const linking = useGoogleLinkPending();
  const [started, setStarted] = useState(false);
  const connect = () => {
    if (!connection?.googleOAuthConfigured || connection.currentUserHasGrant) {
      openSetup();
      return;
    }
    setStarted(true);
    void linkGoogleAccount(provider, projectId, window.location.href);
  };
  return { connect, connecting: linking && started };
}
