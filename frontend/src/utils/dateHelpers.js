// Uhrzeit als „HH:mm“ (24 h, lokale Zeit); leer bei fehlendem oder ungültigem Datum
export const formatClockTime = (isoString) => {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};

export const formatTimeOrDate = (isoString) => {
  if (!isoString) return "";
  const date = new Date(isoString);

  const isToday = isSameDay(isoString, new Date());

  if (isToday) {
    // Heute -> z.B. "14:30"
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  // Älter -> z.B. "22.05.2026"
  return date.toLocaleDateString();
};

export const groupDataByDate = (data, dateField, t) => {
  if (!data?.length) return [];

  const groups = {};
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  data.forEach((item) => {
    const itemDate = new Date(item[dateField]);
    const itemDay = new Date(itemDate);
    itemDay.setHours(0, 0, 0, 0);

    let sectionTitle = itemDate.toLocaleDateString();

    if (itemDay.getTime() === today.getTime()) {
      sectionTitle = t("Today");
    } else if (itemDay.getTime() === yesterday.getTime()) {
      sectionTitle = t("Yesterday");
    }

    if (!groups[sectionTitle]) {
      groups[sectionTitle] = [];
    }
    groups[sectionTitle].push(item);
  });

  return Object.keys(groups).map((title) => ({
    title,
    data: groups[title]
  }));
};

export const isSameDay = (dateString1, dateString2) => {
  if (!dateString1 || !dateString2) return false;
  const d1 = new Date(dateString1);
  const d2 = new Date(dateString2);

  if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return false;

  return d1.getFullYear() === d2.getFullYear() && d1.getMonth() === d2.getMonth() && d1.getDate() === d2.getDate();
};

// To Test
export const formatHistoryDate = (isoString, locale) => {
  if (!isoString || typeof isoString !== "string") return "";
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return "";

  const dateString = date.toLocaleDateString(locale);
  const timeString = date.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit"
  });

  return `${dateString} • ${timeString}`;
};

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

// Relative Zeitangabe für Feed-Posts, z. B. "vor 5 Minuten". `now` wird übergeben,
// damit der Feed die Angabe nur beim Aktualisieren neu berechnet.
export const formatTimeAgo = (isoString, t, now = Date.now(), locale = "de-DE") => {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return "";

  const diff = Math.max(0, now - date.getTime());

  if (diff < MINUTE_MS) return t("Just now");
  if (diff < HOUR_MS) return t("{{count}} minutes ago", { count: Math.floor(diff / MINUTE_MS) });
  if (diff < DAY_MS) return t("{{count}} hours ago", { count: Math.floor(diff / HOUR_MS) });
  if (diff < 7 * DAY_MS) return t("{{count}} days ago", { count: Math.floor(diff / DAY_MS) });

  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(date);
};
