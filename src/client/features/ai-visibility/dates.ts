export function localDate(value: Date) {
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0"),
  ].join("-");
}

const dateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const dateTimeYear = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const day = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

/** "Nov 29, 9:22 AM", with the year when it isn't this year. */
export function aiDate(value: string | null) {
  if (!value) return "–";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return date.getFullYear() === new Date().getFullYear()
    ? dateTime.format(date)
    : dateTimeYear.format(date);
}

/** "Nov 29" */
export function aiDay(value: string | number) {
  return day.format(new Date(value));
}
