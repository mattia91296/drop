export function tripStart(item) {
  return item?.start || item?.date || "";
}

export function tripEnd(item) {
  return item?.end || tripStart(item);
}

export function formatTrip(start, end) {
  const from = parseDay(start);
  const to = parseDay(end || start);
  if (!from) return "";
  const last = to || from;
  const month = new Intl.DateTimeFormat("it-IT", { month: "long" });
  const dayMonth = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long" });
  const full = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", year: "numeric" });

  if (sameDay(from, last)) return full.format(from);
  if (from.getFullYear() === last.getFullYear() && from.getMonth() === last.getMonth()) {
    return `${from.getDate()}-${last.getDate()} ${month.format(from)} ${from.getFullYear()}`;
  }
  if (from.getFullYear() === last.getFullYear()) {
    return `${dayMonth.format(from)} – ${dayMonth.format(last)} ${from.getFullYear()}`;
  }
  return `${full.format(from)} – ${full.format(last)}`;
}

function parseDay(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

export function tripsOnDay(items, day) {
  const month = day.getMonth();
  const date = day.getDate();
  return (items || []).filter((item) => includesMonthDay(item, month, date));
}

function includesMonthDay(item, month, date) {
  const start = parseDay(tripStart(item));
  const end = parseDay(tripEnd(item)) || start;
  if (!start || !end) return false;
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const last = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  for (let guard = 0; guard < 400 && cursor <= last; guard += 1) {
    if (cursor.getMonth() === month && cursor.getDate() === date) return true;
    cursor.setDate(cursor.getDate() + 1);
  }
  return false;
}
