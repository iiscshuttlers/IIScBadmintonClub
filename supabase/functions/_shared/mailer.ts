/**
 * The SMTP transport for edge functions (SMTP_HOST / SMTP_PORT / SMTP_USER /
 * SMTP_PASS). nodemailer's own socket timeout is 10 minutes, longer than an
 * edge function may run, so a stuck mail server used to hang the whole run;
 * these timeouts make a send fail fast instead.
 */
import nodemailer from "npm:nodemailer";

export const SMTP_TIMEOUTS = {
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
} as const;

/** null (with a warning) when SMTP credentials are missing. */
export function createTransporter(tag: string) {
  const host = Deno.env.get("SMTP_HOST");
  const port = parseInt(Deno.env.get("SMTP_PORT") || "465", 10);
  const user = Deno.env.get("SMTP_USER");
  const pass = Deno.env.get("SMTP_PASS");
  if (!host || !user || !pass) {
    console.warn(`[${tag}] SMTP credentials missing: email skipped`);
    return null;
  }
  return nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass }, ...SMTP_TIMEOUTS });
}

export function mailFrom(): string {
  return `"IISc Badminton Club" <${Deno.env.get("SMTP_USER")}>`;
}
