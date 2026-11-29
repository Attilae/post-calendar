export const formats = ['Reel', 'Photo', 'Carousel', 'Story'] as const;
export const statuses = [
  'Idea',
  'Planned',
  'Ready',
  'Posted',
  'Skipped',
] as const;
export function budapestToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Budapest',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
export function calendarDays(month: string) {
  const [y, m] = month.split('-').map(Number);
  const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) =>
    new Date(Date.UTC(y, m - 1, 1 - offset + i)).toISOString().slice(0, 10),
  );
}
