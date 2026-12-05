export function localCalendarDate(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((v) => String(v).padStart(2, "0")).join("-");
}
