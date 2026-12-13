const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function romeToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addCalendarDays(iso: string, days: number): string {
  const match = DATE.exec(iso);
  if (!match) throw new Error("Data non valida.");
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return dt.toISOString().slice(0, 10);
}

export function mondayOf(iso: string): string {
  const match = DATE.exec(iso);
  if (!match) throw new Error("Data non valida.");
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const weekday = dt.getUTCDay();
  const delta = weekday === 0 ? -6 : 1 - weekday;
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function romeLocalToIso(date: string, time: string): string | null {
  if (!DATE.test(date) || !/^\d{2}:\d{2}:\d{2}$/.test(time)) return null;
  const utcGuess = new Date(`${date}T${time}Z`);
  if (Number.isNaN(utcGuess.getTime())) return null;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Rome",
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = Object.fromEntries(formatter.formatToParts(utcGuess).map((part) => [part.type, part.value]));
  const hour = Number(parts.hour) % 24;
  const asRome = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    hour,
    Number(parts.minute),
    Number(parts.second),
  );
  const offset = asRome - utcGuess.getTime();
  return new Date(utcGuess.getTime() - offset).toISOString();
}

export function romeRangeToUtc(start: string, endInclusive: string): { start: string; end: string } | null {
  if (!DATE.test(start) || !DATE.test(endInclusive) || endInclusive < start) return null;
  const startUtc = romeLocalToIso(start, "00:00:00");
  const endUtc = romeLocalToIso(addCalendarDays(endInclusive, 1), "00:00:00");
  if (!startUtc || !endUtc) return null;
  const days = (Date.parse(endUtc) - Date.parse(startUtc)) / 86_400_000;
  if (days <= 0 || days > 62) return null;
  return { start: startUtc, end: endUtc };
}

export function formatRome(iso: string | null, withTime = true): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(date);
}
