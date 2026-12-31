import { SITE_URL } from "@/lib/seo";
import {
  EmailSendError,
  sendTransactionalEmail,
  type TransactionalEmail,
} from "../../../../src/shared/transactional-email";
import { StandIn, usesStandIn, type SeoReportEnv } from "./config";
import { failureSentence, type ReportFailure } from "./failure";
import { reportPath, signupUrl } from "./links";

export enum EmailSend {
  Sent = "sent",
  Refused = "refused",
  Retry = "retry",
}

export type Ending =
  | { token: string }
  | { failure: ReportFailure; locationCode: number };

function reportEmail(
  site: string,
  ending: Ending,
  source: string,
): TransactionalEmail {
  const note = `This report was requested at ${source}.`;
  // The requester chose both the address and site. For failures only include
  // our own reason and the verified source, never their input or model text.
  if ("failure" in ending)
    return {
      subject: "We couldn’t generate your SEO report",
      heading: "We couldn’t write your SEO report",
      body: failureSentence(ending.failure, ending.locationCode),
      note,
    };

  return {
    subject: "Your SEO report is ready",
    heading: "Your SEO report is ready",
    body: `Open your PDF to see what to work on next for ${site}.`,
    action: {
      label: "View report",
      url: new URL(reportPath(ending.token), SITE_URL).href,
    },
    note,
    secondary: {
      label: "Set up this site in OpenSEO",
      url: signupUrl(site, source),
    },
  };
}

enum TemporaryRejection {
  RateLimit = "E_RATE_LIMIT_EXCEEDED",
  DailyLimit = "E_DAILY_LIMIT_EXCEEDED",
  NotReady = "E_EMAIL_SENDING_NOT_READY",
  InternalError = "E_INTERNAL_SERVER_ERROR",
}

export async function sendReportEmail(
  env: SeoReportEnv,
  message: { email: string; site: string; ending: Ending; source: string },
): Promise<EmailSend> {
  const content = reportEmail(message.site, message.ending, message.source);
  if (usesStandIn(env, StandIn.Email)) {
    console.log(
      JSON.stringify({ event: "seo_report_email_stand_in", ...content }),
    );
    return EmailSend.Sent;
  }
  // A misconfigured deploy can still have reports waiting from the last one.
  if (!env.TRANSACTIONAL_EMAIL) return EmailSend.Retry;
  try {
    await sendTransactionalEmail(
      env.TRANSACTIONAL_EMAIL,
      message.email,
      content,
    );
    return EmailSend.Sent;
  } catch (error) {
    const code = error instanceof EmailSendError ? error.code : "UNKNOWN";
    console.error(JSON.stringify({ event: "seo_report_email_refused", code }));
    // An unknown outcome might already have reached the mailbox.
    return Object.values(TemporaryRejection).some((value) => value === code)
      ? EmailSend.Retry
      : EmailSend.Refused;
  }
}
