import { Link, rootRouteId, useMatch, useRouter } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import * as React from "react";
import { shouldCaptureAppErrorCode } from "@/shared/error-codes";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import { AuthErrorCard } from "@/client/components/AuthErrorCard";
import { captureClientError } from "@/client/lib/posthog";
import { Btn, btnClass } from "@/client/components/optic";
import { StatusCard } from "@/client/components/StatusCard";

export function DefaultCatchBoundary({ error }: ErrorComponentProps) {
  const router = useRouter();
  const isRoot = useMatch({
    strict: false,
    select: (state) => state.id === rootRouteId,
  });
  const pathname = router.state.location.pathname;

  const message = getStandardErrorMessage(
    error,
    "Something went wrong. Please try again.",
  );
  const errorCode = getErrorCode(error);

  React.useEffect(() => {
    if (!shouldCaptureAppErrorCode(errorCode)) {
      return;
    }

    captureClientError(error, {
      errorCode,
      path: pathname,
    });
  }, [error, errorCode, pathname]);

  const genericError = (
    <div className="flex min-w-0 flex-1 items-center justify-center p-4">
      <StatusCard
        centered
        actions={
          <>
            <Btn
              size="sm"
              variant="primary"
              onClick={() => {
                void router.invalidate();
              }}
            >
              Try Again
            </Btn>
            {isRoot ? (
              <Link to="/" className={btnClass("secondary", "sm")}>
                Home
              </Link>
            ) : (
              <Link
                to="/"
                className={btnClass("secondary", "sm")}
                onClick={(e) => {
                  e.preventDefault();
                  window.history.back();
                }}
              >
                Go Back
              </Link>
            )}
          </>
        }
      >
        <p className="o-status-error">{message}</p>
      </StatusCard>
    </div>
  );

  return (
    <AuthErrorCard
      error={error}
      onRetry={() => {
        void router.invalidate();
      }}
      fallback={genericError}
    />
  );
}
