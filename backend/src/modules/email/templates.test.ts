import { describe, expect, it } from "vitest";

import { resetPasswordMail, verificationMail } from "./templates.js";

// Den Namen wählt jeder selbst; die Mail geht an die angegebene Adresse, also womöglich an jemand anderen
const NAME = `<img src="x"> & <b>'Co'</b>`;
const ESCAPED = "&lt;img src=&quot;x&quot;&gt; &amp; &lt;b&gt;&#39;Co&#39;&lt;/b&gt;";
const URL = "http://localhost:6767/api/auth/verify?token=a&next=b";

describe.each([
  ["Bestätigungsmail", verificationMail],
  ["Mail zum Zurücksetzen", resetPasswordMail]
])("%s", (_label, mail) => {
  it.each(["de", "en"])("zeigt den Namen als Text, nicht als HTML (%s)", (language) => {
    const { html, text } = mail(NAME, URL, language);
    expect(html).toContain(`Hi ${ESCAPED}, `);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>");
    expect(html).toContain('href="http://localhost:6767/api/auth/verify?token=a&amp;next=b"');
    // Im Textteil gibt es kein HTML: Dort bleibt der Name, wie er ist
    expect(text).toContain(`Hi ${NAME}, `);
    expect(text).toContain(URL);
  });
});
