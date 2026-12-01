import { Link } from "@tanstack/react-router";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { Spinner } from "@/client/components/optic";

/** "Try again" for a failed load, with a spinner while it retries. */
export function RetryButton({
  pending,
  onClick,
}: {
  pending: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="o-btn o-btn-secondary o-sm"
      disabled={pending}
      onClick={onClick}
    >
      {pending ? <Spinner size="xs" /> : <ArrowClockwiseIcon aria-hidden />}
      Try again
    </button>
  );
}

/** "Reports ›": the way back to the reports list. */
export function ReportsCrumb({ projectId }: { projectId: string }) {
  return (
    <Link
      className="o-crumb-link"
      to="/p/$projectId/reports"
      params={{ projectId }}
    >
      Reports
    </Link>
  );
}
