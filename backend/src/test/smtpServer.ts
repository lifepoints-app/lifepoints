import { type AddressInfo, createServer } from "node:net";

export type ReceivedMail = {
  // Empfänger aus dem SMTP-Umschlag: dorthin würde wirklich zugestellt
  readonly recipients: readonly string[];
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
};

const unquote = (s: string): Buffer =>
  Buffer.from(
    s.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))),
    "latin1"
  );

const splitEntity = (raw: string) => {
  const end = raw.indexOf("\r\n\r\n");
  const head = raw.slice(0, end).replace(/\r\n[ \t]+/g, " ");
  const header = (name: string): string => head.match(new RegExp(`^${name}: *(.*)$`, "im"))?.[1]?.trim() ?? "";
  return { header, body: raw.slice(end + 4) };
};

// Kopfzeilen mit Umlauten sind nach RFC 2047 kodiert: =?UTF-8?Q?…?= oder =?UTF-8?B?…?=
const decodeHeader = (value: string): string =>
  value
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/=\?utf-8\?([QB])\?(.*?)\?=/gi, (_, encoding: string, data: string) =>
      (encoding.toUpperCase() === "B" ? Buffer.from(data, "base64") : unquote(data.replace(/_/g, " "))).toString("utf8")
    );

const decodeBody = (encoding: string, body: string): string => {
  if (encoding === "quoted-printable") return unquote(body).toString("utf8");
  if (encoding === "base64") return Buffer.from(body, "base64").toString("utf8");
  throw new Error(`Test-SMTP-Server kennt die Kodierung nicht: ${encoding}`);
};

// Reicht für das, was createMailer verschickt: multipart/alternative mit Text und HTML
const parseMail = (recipients: readonly string[], raw: string): ReceivedMail => {
  const { header, body } = splitEntity(raw);
  const boundary = header("content-type").match(/boundary="?([^";]+)/)?.[1] ?? "";
  const parts = body
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((part) => splitEntity(part.replace(/^\r\n/, "")));
  const content = (type: string): string => {
    const part = parts.find((p) => p.header("content-type").startsWith(type));
    return part ? decodeBody(part.header("content-transfer-encoding"), part.body).trim() : "";
  };
  return {
    recipients,
    from: decodeHeader(header("from")),
    to: decodeHeader(header("to")),
    subject: decodeHeader(header("subject")),
    text: content("text/plain"),
    html: content("text/html")
  };
};

export type SmtpServer = {
  readonly url: string;
  readonly mails: ReceivedMail[];
  // Lehnt ab jetzt alle Empfänger ab (wie ein Anbieter bei einer gesperrten Adresse)
  readonly rejectRecipients: (reject: boolean) => void;
  readonly close: () => Promise<void>;
};

// Kleiner SMTP-Server für Tests. Nimmt Mails nur auf 127.0.0.1 an und stellt nie etwas zu.
export const startSmtpServer = async (): Promise<SmtpServer> => {
  const mails: ReceivedMail[] = [];
  let rejecting = false;
  const server = createServer((socket) => {
    let buffer = "";
    let recipients: string[] = [];
    let inData = false;
    const reply = (line: string) => socket.write(`${line}\r\n`);
    const onCommand = (line: string) => {
      const command = line.slice(0, 4).toUpperCase();
      if (command === "RCPT") {
        if (rejecting) return reply("550 Empfaenger abgelehnt");
        recipients.push(line.match(/<(.*?)>/)?.[1] ?? "");
        return reply("250 OK");
      }
      if (command === "DATA") {
        inData = true;
        return reply("354 weiter");
      }
      if (command === "QUIT") return socket.end("221 bye\r\n");
      return reply("250 OK");
    };
    socket.setEncoding("latin1");
    socket.on("error", () => socket.destroy());
    socket.on("data", (chunk) => {
      buffer += String(chunk);
      for (;;) {
        const separator = inData ? "\r\n.\r\n" : "\r\n";
        const end = buffer.indexOf(separator);
        if (end < 0) return;
        const content = buffer.slice(0, end);
        buffer = buffer.slice(end + separator.length);
        if (!inData) {
          onCommand(content);
          continue;
        }
        inData = false;
        // Punkte am Zeilenanfang verdoppelt der Absender (RFC 5321)
        mails.push(parseMail(recipients, content.replace(/\r\n\.\./g, "\r\n.")));
        recipients = [];
        reply("250 angenommen");
      }
    });
    reply("220 test");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `smtp://127.0.0.1:${(server.address() as AddressInfo).port}`,
    mails,
    rejectRecipients: (reject) => {
      rejecting = reject;
    },
    close: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
  };
};
