import { WarningIcon } from "@phosphor-icons/react";
import { Panel, SectionMessage, SkeletonRows } from "@/client/components/optic";
export function ReportState({
  error = false,
  empty,
  rows = 5,
}: {
  error?: boolean;
  empty?: string;
  rows?: number;
}) {
  return (
    <Panel>
      {error ? (
        <SectionMessage
          tone="bad"
          icon={WarningIcon}
          title="Couldn’t load this report"
        >
          Refresh to try again.
        </SectionMessage>
      ) : empty ? (
        <SectionMessage title={empty} />
      ) : (
        <SkeletonRows label="Loading report" rows={rows} />
      )}
    </Panel>
  );
}
