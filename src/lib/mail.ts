import "server-only";
import { Resend } from "resend";
import { getDeploymentEnv } from "@/lib/env";

type PasswordResetMail = {
  to: string;
  name: string;
  url: string;
};

/**
 * Preview で送信してよい宛先か。PREVIEW_MAIL_ALLOWED_RECIPIENTS（カンマ区切りのメールアドレス）に
 * 完全一致（大文字小文字は無視）するものだけを許可する。未設定なら一切送信しない。
 */
export function isPreviewRecipientAllowed(to: string, allowList: string | undefined): boolean {
  if (!allowList) return false;
  const allowed = allowList
    .split(",")
    .map((address) => address.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(to.trim().toLowerCase());
}

/** MailPort の API の応答を待つ上限。応答しないときに、レスポンス後の処理を長く残さない */
const MAILPORT_TIMEOUT_MS = 10_000;

type OutgoingMail = {
  from: string;
  to: string;
  subject: string;
  text: string;
};

/**
 * MailPort の API（POST {endpoint}/v1/emails）で送信する。受け付けられれば true。
 * 失敗の記録には HTTP ステータスと error.type だけを使う（error.errors には宛先が入りうる）。
 */
async function sendWithMailPort(mail: OutgoingMail, apiKey: string, endpoint: string): Promise<boolean> {
  try {
    const response = await fetch(`${endpoint.replace(/\/+$/, "")}/v1/emails`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ from: mail.from, to: [mail.to], subject: mail.subject, text: mail.text }),
      signal: AbortSignal.timeout(MAILPORT_TIMEOUT_MS),
    });
    const payload: unknown = await response.json().catch(() => null);
    const id = (payload as { id?: unknown } | null)?.id;
    if (response.ok && typeof id === "string" && id !== "") return true;

    const type = (payload as { error?: { type?: unknown } } | null)?.error?.type;
    console.error(`[mail] MailPort returned ${response.status}${typeof type === "string" ? ` (${type})` : ""}.`);
    return false;
  } catch (e) {
    // 例外のメッセージには接続先が入りうるため、種類だけを記録する
    console.error("[mail] Request to MailPort failed:", e instanceof Error ? e.name : "unknown error");
    return false;
  }
}

/** Resend で送信する。受け付けられれば true */
async function sendWithResend(mail: OutgoingMail, apiKey: string): Promise<boolean> {
  try {
    const resend = new Resend(apiKey);
    const { error } = await resend.emails.send(mail);
    if (error) {
      // error にはリクエスト内容（URL）は含まれないが、念のため名前とメッセージのみ記録する
      console.error("[mail] Resend returned an error:", error.name, error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.error("[mail] Request to Resend failed:", e instanceof Error ? e.message : "unknown error");
    return false;
  }
}

/**
 * パスワード再設定メールを送信する。
 *
 * - 本番: MailPort（MAILPORT_API_KEY と MAILPORT_ENDPOINT）で送信する。MailPort が未設定のとき、
 *   または MailPort での送信に失敗したときは、Resend（RESEND_API_KEY）で送信する。
 *   リセット URL・トークンはログに出さない。
 * - Preview: 許可リストの宛先にだけ送信する（Preview から本番ユーザーにメールを送らない）。
 * - 開発・テスト: 送信先が未設定ならコンソールに URL を出力する。
 * - 送信失敗は例外にせずログのみ（呼び出し元はレスポンス返却後に実行しており、
 *   失敗を利用者に伝えるとメールアドレスの登録有無が推測できてしまうため）。
 *
 * @returns 送信（または開発用出力）に成功したか
 */
export async function sendPasswordResetEmail({ to, name, url }: PasswordResetMail): Promise<boolean> {
  const deployment = getDeploymentEnv(process.env);
  const mailPortKey = process.env.MAILPORT_API_KEY;
  const mailPortEndpoint = process.env.MAILPORT_ENDPOINT;
  const useMailPort = Boolean(mailPortKey && mailPortEndpoint);
  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;

  if (deployment === "preview" && !isPreviewRecipientAllowed(to, process.env.PREVIEW_MAIL_ALLOWED_RECIPIENTS)) {
    // 宛先も URL もログに出さない
    console.warn("[mail:preview] Recipient is not in PREVIEW_MAIL_ALLOWED_RECIPIENTS. Password reset email was not sent.");
    return false;
  }

  if ((!useMailPort && !resendKey) || !from) {
    if (deployment !== "local" || process.env.NODE_ENV === "production") {
      console.error(
        "[mail] A mail provider (MAILPORT_API_KEY with MAILPORT_ENDPOINT, or RESEND_API_KEY) / MAIL_FROM is not configured. Password reset email was not sent.",
      );
      return false;
    }
    console.info(`[mail:dev] Password reset link for ${to}: ${url}`);
    return true;
  }

  const mail: OutgoingMail = {
    from,
    to,
    subject: "【ProjectFlow】パスワード再設定のご案内",
    text: [
      `${name} 様`,
      "",
      "パスワード再設定のリクエストを受け付けました。",
      "以下のリンクから30分以内に新しいパスワードを設定してください。",
      "",
      url,
      "",
      "このメールに心当たりがない場合は、破棄してください。パスワードは変更されません。",
    ].join("\n"),
  };

  if (useMailPort && (await sendWithMailPort(mail, mailPortKey!, mailPortEndpoint!))) return true;
  if (resendKey && (await sendWithResend(mail, resendKey))) return true;

  console.error("[mail] Failed to send password reset email.");
  return false;
}
