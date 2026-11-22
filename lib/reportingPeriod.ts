const REPORT_TIME_ZONE = "America/Bogota";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: REPORT_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const offsetFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: REPORT_TIME_ZONE,
  timeZoneName: "longOffset",
});

export function reportDateKey(value: string | Date = new Date()) {
  const date = typeof value === "string" ? new Date(value) : value;
  const parts = dateFormat.formatToParts(date);
  const year = parts.find((part) => part.type === "year")!.value.padStart(4, "0");
  const month = parts.find((part) => part.type === "month")!.value;
  const day = parts.find((part) => part.type === "day")!.value;
  return `${year}-${month}-${day}`;
}

export function reportMonthKey(value: string | Date = new Date()) {
  return reportDateKey(value).slice(0, 7);
}

export function shiftReportMonth(monthKey: string, months: number) {
  const date = new Date(`${monthKey}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 7);
}

function reportMidnight(day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  const offset = offsetFormat.formatToParts(date).find((part) => part.type === "timeZoneName")?.value;
  const match = /^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(offset ?? "");
  if (match) {
    const [, sign, hours, minutes, seconds = "0"] = match;
    const offsetSeconds = (Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds);
    date.setUTCSeconds(sign === "+" ? -offsetSeconds : offsetSeconds);
  }
  return date.toISOString();
}

export function reportRange(monthKey: string, months = 1) {
  const startDate = `${monthKey}-01`;
  const endDate = `${shiftReportMonth(monthKey, months)}-01`;
  return {
    startDate,
    endDate,
    start: reportMidnight(startDate),
    end: reportMidnight(endDate),
  };
}

export function isReportDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "0001-01-01") return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function reportDayRange(day: string) {
  const tomorrow = new Date(`${day}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return { start: reportMidnight(day), end: reportMidnight(tomorrow.toISOString().slice(0, 10)) };
}
