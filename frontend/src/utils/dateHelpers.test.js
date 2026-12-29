import {
  formatClockTime,
  formatHistoryDate,
  formatTimeAgo,
  formatTimeOrDate,
  groupDataByDate,
  isSameDay
} from "./dateHelpers";

describe("formatClockTime", () => {
  it("formatiert die lokale Uhrzeit zweistellig als HH:mm", () => {
    // TZ=Europe/Berlin (jest.globalSetup.js): 07:05 UTC im Winter = 08:05
    expect(formatClockTime("2026-12-10T07:05:00.000Z")).toBe("08:05");
  });

  it("gibt bei fehlendem oder ungültigem Datum einen leeren Text zurück", () => {
    expect(formatClockTime(null)).toBe("");
    expect(formatClockTime(undefined)).toBe("");
    expect(formatClockTime("kein Datum")).toBe("");
  });
});

// Erwartet Ortszeit Europe/Berlin (UTC+2 im Sommer), siehe jest.globalSetup.js. Das Format hängt von der Sprache des
// Rechners ab: Uhrzeit mit oder ohne „AM“, Tag und Monat in beiden Reihenfolgen.
describe("formatTimeOrDate", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("should return an empty string if no isoString is provided", () => {
    expect(formatTimeOrDate(null)).toBe("");
    expect(formatTimeOrDate(undefined)).toBe("");
    expect(formatTimeOrDate("")).toBe("");
  });

  it("should return a time string if the date is today", () => {
    jest.useFakeTimers({ now: new Date("2026-08-14T12:00:00.000Z") });

    expect(formatTimeOrDate("2026-08-14T07:05:00.000Z")).toMatch(/^0?9:05(\sAM)?$/);
  });

  it("should return a date string if the date is in the past", () => {
    expect(formatTimeOrDate("2020-05-22T10:00:00.000Z")).toMatch(/^(22[./]0?5|0?5[./]22)[./]2020$/);
  });
});

describe("groupDataByDate", () => {
  const mockT = (key) => key;

  beforeAll(() => {
    // Freeze time
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-08-14T12:00:00.000Z"));
  });

  afterAll(() => {
    // use real time again
    jest.useRealTimers();
  });

  it("should return an empty array if data is null or emtpy", () => {
    expect(groupDataByDate(null, "createdAt", mockT)).toEqual([]);
    expect(groupDataByDate([], "createdAt", mockT)).toEqual([]);
  });

  it("should group data into Today, Yesterday, and older dates", () => {
    const testData = [
      { id: 1, title: "Aktion 1", createdAt: "2026-08-14T09:00:00.000Z" }, // Today
      { id: 2, title: "Aktion 2", createdAt: "2026-08-14T15:30:00.000Z" }, // Today
      { id: 3, title: "Aktion 3", createdAt: "2026-08-13T10:00:00.000Z" }, // Yesterday
      { id: 4, title: "Aktion 4", createdAt: "2026-08-01T10:00:00.000Z" } // Older
    ];

    const result = groupDataByDate(testData, "createdAt", mockT);

    expect(result).toHaveLength(3);

    expect(result[0].title).toBe("Today");
    expect(result[0].data).toHaveLength(2);
    expect(result[0].data[0].id).toBe(1);

    expect(result[1].title).toBe("Yesterday");
    expect(result[1].data).toHaveLength(1);
    expect(result[1].data[0].id).toBe(3);

    // Nur das Datum, je nach Sprache des Rechners in beiden Reihenfolgen
    expect(result[2].title).toMatch(/^(0?1[./]0?8|0?8[./]0?1)[./]2026$/);
    expect(result[2].data).toHaveLength(1);
    expect(result[2].data[0].id).toBe(4);
  });
});

describe("isSameDay", () => {
  it("should return false on missing or invalid dates", () => {
    expect(isSameDay()).toBe(false);
    expect(isSameDay("", "")).toBe(false);
    expect(isSameDay([], [])).toBe(false);
  });

  it("should return true if dates are on the same day", () => {
    expect(isSameDay("2026-08-14T09:00:00.000Z", "2026-08-14T15:30:00.000Z")).toBe(true);
  });

  it("should return false if dates are on different days", () => {
    expect(isSameDay("2026-08-14T09:00:00.000Z", "2026-08-12T15:30:00.000Z")).toBe(false);
  });
});

// Erwartet Ortszeit Europe/Berlin (UTC+2 im August), siehe jest.globalSetup.js
describe("formatHistoryDate", () => {
  it('should return "" on no isoString', () => {
    expect(formatHistoryDate(undefined)).toBe("");
    expect(formatHistoryDate(null)).toBe("");
    expect(formatHistoryDate()).toBe("");
  });

  it('should return "" on invalid isoString', () => {
    expect(formatHistoryDate("thisIsNotAnIsoString")).toBe("");
    expect(formatHistoryDate(27)).toBe("");
    expect(formatHistoryDate([])).toBe("");
    expect(formatHistoryDate({})).toBe("");
  });

  it("should return date and time in correct English format", () => {
    expect(formatHistoryDate("2026-08-14T09:00:00.000Z", "en-GB")).toBe("14/08/2026 • 11:00");
  });

  it("should return date and time in correct German format", () => {
    expect(formatHistoryDate("2026-08-14T09:00:00.000Z", "de-DE")).toBe("14.8.2026 • 11:00");
  });
});

describe("formatTimeAgo", () => {
  const mockT = (key, options) => (options ? `${key}|${options.count}` : key);
  const now = new Date("2026-06-15T12:00:00.000Z").getTime();
  const ago = (ms) => new Date(now - ms).toISOString();
  const SEC = 1000;
  const MIN = 60 * SEC;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  it("returns an empty string for missing or invalid input", () => {
    expect(formatTimeAgo(null, mockT, now)).toBe("");
    expect(formatTimeAgo("", mockT, now)).toBe("");
    expect(formatTimeAgo("not-a-date", mockT, now)).toBe("");
  });

  it("returns 'Just now' below one minute and for future dates", () => {
    expect(formatTimeAgo(ago(0), mockT, now)).toBe("Just now");
    expect(formatTimeAgo(ago(59 * SEC), mockT, now)).toBe("Just now");
    expect(formatTimeAgo(ago(-5 * MIN), mockT, now)).toBe("Just now");
  });

  it("returns minutes below one hour", () => {
    expect(formatTimeAgo(ago(MIN), mockT, now)).toBe("{{count}} minutes ago|1");
    expect(formatTimeAgo(ago(59 * MIN + 59 * SEC), mockT, now)).toBe("{{count}} minutes ago|59");
  });

  it("returns hours below one day", () => {
    expect(formatTimeAgo(ago(HOUR), mockT, now)).toBe("{{count}} hours ago|1");
    expect(formatTimeAgo(ago(23 * HOUR + 59 * MIN), mockT, now)).toBe("{{count}} hours ago|23");
  });

  it("returns days below one week", () => {
    expect(formatTimeAgo(ago(DAY), mockT, now)).toBe("{{count}} days ago|1");
    expect(formatTimeAgo(ago(6 * DAY + 23 * HOUR), mockT, now)).toBe("{{count}} days ago|6");
  });

  it("returns a formatted date from one week on", () => {
    const result = formatTimeAgo(ago(7 * DAY), mockT, now, "de-DE");
    expect(result).toMatch(/8\./);
    expect(result).not.toContain("ago");
  });
});
