/** True from 1 December to 6 January, by the date in Nairobi (UTC+3, no daylight saving). */
export function isChristmasSeason(now: Date = new Date()) {
  const nairobi = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const month = nairobi.getUTCMonth();
  return month === 11 || (month === 0 && nairobi.getUTCDate() <= 6);
}
