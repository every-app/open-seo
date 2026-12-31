import wordmark from "../client/assets/openseo-wordmark-black.png?inline";
import { TRANSACTIONAL_SENDER } from "./transactional-sender";

type Link = { label: string; url: string };

export type TransactionalEmail = {
  subject: string;
  heading: string;
  preview?: string;
  body: string;
  action?: Link;
  note: string;
  secondary?: Link;
};

function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function render({
  subject,
  heading,
  body,
  preview = body,
  action,
  note,
  secondary,
}: TransactionalEmail) {
  const text = [
    heading,
    body,
    action && `${action.label}: ${action.url}`,
    note,
    secondary && `${secondary.label}: ${secondary.url}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="light dark">
  <title>${escapeHtml(subject)}</title>
  <style>
    @media screen and (max-width: 520px) {
      .content { padding: 28px 20px 32px !important; }
      .brand { padding-bottom: 32px !important; }
    }
    @media (prefers-color-scheme: dark) {
      .sheet { background-color: #151a1f !important; }
      .brand img { filter: invert(1); }
      .title { color: #f4f6f8 !important; }
      .copy { color: #d4d9df !important; }
      .note { color: #abb3bd !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(preview)}</div>
  <table class="sheet" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;background-color:#ffffff;border-spacing:0;">
    <tr>
      <td align="center">
        <!--[if mso]><table role="presentation" width="584" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:584px;border-spacing:0;">
          <tr>
            <td class="content" align="left" style="padding:40px 32px 44px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;text-align:left;">
              <div class="brand" style="padding-bottom:36px;">
                <img src="cid:wordmark@openseo.so" alt="OpenSEO" width="128" height="24" style="width:128px;height:24px;display:block;border:0;color:#111111;font-size:21px;font-weight:bold;line-height:24px;">
              </div>
              <h1 class="title" style="font-family:inherit;color:#0e1318;font-size:26px;line-height:32px;letter-spacing:-0.8px;font-weight:700;margin:0 0 12px;">${escapeHtml(heading)}</h1>
              <p class="copy" style="color:#3d4652;font-size:16px;line-height:24px;overflow-wrap:anywhere;word-break:break-word;margin:0 0 24px;">${escapeHtml(body)}</p>
              ${
                action
                  ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td bgcolor="#1a5fd8" align="center" style="background-color:#1a5fd8;border-radius:8px;mso-padding-alt:12px 20px;">
                    <a href="${escapeHtml(action.url)}" style="display:inline-block;padding:12px 20px;mso-padding-alt:0;color:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:20px;font-weight:600;text-decoration:none;border-radius:8px;">${escapeHtml(action.label)}</a>
                  </td>
                </tr>
              </table>`
                  : ""
              }
              <p class="note" style="color:#626b76;font-size:14px;line-height:21px;margin:28px 0 0;">${escapeHtml(note)}${secondary ? ` <a style="color:inherit;" href="${escapeHtml(secondary.url)}">${escapeHtml(secondary.label)}</a>` : ""}</p>
            </td>
          </tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
  return { subject, text, html };
}

// The binding can echo a recipient or a signed link in the exception message.
// Only surface its machine-readable code, including to Better Auth's logger.
export class EmailSendError extends Error {
  constructor(readonly code: string) {
    super(`Cloudflare email send failed (${code})`);
  }
}

export async function sendTransactionalEmail(
  binding: SendEmail | undefined,
  to: string,
  message: TransactionalEmail,
) {
  if (!binding) throw new Error("TRANSACTIONAL_EMAIL is not configured");
  try {
    const { messageId } = await binding.send({
      from: { name: "OpenSEO", email: TRANSACTIONAL_SENDER },
      replyTo: "ben@openseo.so",
      to,
      ...render(message),
      attachments: [
        {
          type: "image/png",
          filename: "openseo.png",
          disposition: "inline",
          contentId: "wordmark@openseo.so",
          content: wordmark.slice(wordmark.indexOf(",") + 1),
        },
      ],
    });
    if (messageId) return;
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      typeof error.code === "string" &&
      /^E_[A-Z_]+$/.test(error.code)
    ) {
      throw new EmailSendError(error.code);
    }
  }
  throw new EmailSendError("UNKNOWN");
}
