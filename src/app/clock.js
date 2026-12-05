/** Today's date on the phone's own clock, as YYYY-MM-DD in local time. The clock is injectable for tests. */
export function todayLocal(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
