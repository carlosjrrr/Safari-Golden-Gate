/* Read local fields on every tick, so clock/timezone edits take effect live.
 * Cache only the formatted calendar label, not a timezone or ticking counter.
 * One bounded cache entry avoids constructing Intl formatters every second.
 */
let lastDateKey = "", lastDateLabel = "";
export function clockSnapshot(now = new Date(), locale = "pt-BR") {
  const pad = value => String(value).padStart(2, "0");
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const key = JSON.stringify([locale, day]);
  if (key !== lastDateKey) {
    lastDateLabel = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(now);
    lastDateKey = key;
  }
  return {
    time,
    date: lastDateLabel,
    day,
    epoch: now.getTime(),
  };
}
