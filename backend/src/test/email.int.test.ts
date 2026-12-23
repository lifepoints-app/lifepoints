import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { users } from "../db/schema.js";
import Email from "../modules/email/index.js";
import { createTestApp, runJob, signUp, type TestApp } from "./helpers.js";
import { type ReceivedMail, type SmtpServer, startSmtpServer } from "./smtpServer.js";

let smtp: SmtpServer;
let t: TestApp;

beforeAll(async () => {
  smtp = await startSmtpServer();
  t = await createTestApp({ sendMail: Email.createMailer(smtp.url, "LifePoints <no-reply@example.com>") });
});
beforeEach(() => {
  smtp.mails.length = 0;
  smtp.rejectRecipients(false);
});
afterAll(async () => {
  await t?.close();
  await smtp?.close();
});

const auth = (path: string, payload: unknown) =>
  t.app.inject({
    method: "POST",
    url: `/api/auth/${path}`,
    headers: { "content-type": "application/json", origin: "http://localhost:6767" },
    payload: JSON.stringify(payload)
  });

const register = async (): Promise<string> => {
  const email = `mail-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  expect((await auth("sign-up/email", { name: "Mia", email, password: "sehr-geheim-123" })).statusCode).toBe(200);
  return email;
};

// Der Link steht im Text und als Knopf im HTML; beide müssen auf dieselbe Seite führen
const linkIn = (mail: ReceivedMail): URL => {
  const link = mail.text.match(/https?:\/\/\S+/)?.[0] ?? "";
  const button = mail.html.match(/<a href="([^"]*)"/)?.[1]?.replaceAll("&amp;", "&");
  expect(button).toBe(link);
  return new URL(link);
};

const open = (link: URL) => t.app.inject({ method: "GET", url: `${link.pathname}${link.search}` });

describe("job email.send", () => {
  it("stellt die Bestätigungsmail zu, und ihr Link bestätigt das Konto", async () => {
    const email = await register();
    await runJob(t, "email.send", email);

    expect(smtp.mails).toHaveLength(1);
    const mail = smtp.mails[0]!;
    expect(mail).toMatchObject({
      recipients: [email],
      from: "LifePoints <no-reply@example.com>",
      to: email,
      subject: "Bestätige deine E-Mail-Adresse"
    });

    const link = linkIn(mail);
    expect(`${link.origin}${link.pathname}`).toBe("http://localhost:6767/api/auth/verify-email");
    const isVerified = async () =>
      (await t.deps.database.db.select({ v: users.emailVerified }).from(users).where(eq(users.email, email)))[0]!.v;
    expect(await isVerified()).toBe(false);
    await open(link);
    expect(await isVerified()).toBe(true);
  });

  it("stellt die Mail zum Zurücksetzen des Passworts zu, und ihr Link erlaubt ein neues Passwort", async () => {
    const { email } = await signUp(t);
    const redirectTo = "http://localhost:8081/auth/reset-password";
    expect((await auth("request-password-reset", { email, redirectTo })).statusCode).toBe(200);
    await runJob(t, "email.send", email, "/reset-password/");

    expect(smtp.mails).toHaveLength(1);
    const mail = smtp.mails[0]!;
    expect(mail).toMatchObject({ recipients: [email], to: email, subject: "Passwort zurücksetzen" });

    const link = linkIn(mail);
    expect(`${link.origin}${link.pathname}`).toMatch(/^http:\/\/localhost:6767\/api\/auth\/reset-password\/[^/]+$/);
    // Der Link leitet mit dem Token in die App weiter
    const target = new URL(String((await open(link)).headers.location));
    expect(`${target.origin}${target.pathname}`).toBe(redirectTo);
    const newPassword = "ganz-neues-passwort-456";
    const reset = await auth("reset-password", { newPassword, token: target.searchParams.get("token") });
    expect(reset.statusCode).toBe(200);
    expect((await auth("sign-in/email", { email, password: newPassword })).statusCode).toBe(200);
  });

  // Nur ein Fehler im Handler führt dazu, dass pg-boss den Versand wiederholt
  it("meldet eine abgelehnte Mail als Fehler", async () => {
    const email = await register();
    smtp.rejectRecipients(true);
    await expect(runJob(t, "email.send", email)).rejects.toThrow("550 Empfaenger abgelehnt");
    expect(smtp.mails).toEqual([]);
  });
});
