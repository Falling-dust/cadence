import { localDate } from './dates.js';

export const MIN_LIFESPAN = 1;
export const MAX_LIFESPAN = 150;

export function validateLife(value) {
  if (value === undefined) return { birthday: null, lifespan: 80 };
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Life progress settings must be an object.');
  }
  const { birthday, lifespan } = value;
  if (birthday !== null) {
    const isoDay = typeof birthday === 'string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(birthday);
    const instant = isoDay ? Date.parse(birthday) : NaN;
    if (!Number.isFinite(instant) || new Date(instant).toISOString().slice(0, 10) !== birthday) {
      throw new Error('Birthday must be null or a valid calendar date (YYYY-MM-DD).');
    }
  }
  if (!Number.isInteger(lifespan) || lifespan < MIN_LIFESPAN || lifespan > MAX_LIFESPAN) {
    throw new Error(`Expected lifespan must be a whole number from ${MIN_LIFESPAN} to ${MAX_LIFESPAN} years.`);
  }
  return { birthday, lifespan };
}

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function lifeProgress({ birthday, lifespan }, today = localDate()) {
  if (!birthday || today < birthday) {
    return { total: lifespan, completed: 0, currentIndex: null, age: null };
  }
  const year = Number(today.slice(0, 4));
  let anniversary = birthday.slice(5);
  if (anniversary === '02-29' && !isLeapYear(year)) anniversary = '02-28';
  const yearsSinceBirth = year - Number(birthday.slice(0, 4));
  const age = today.slice(5) < anniversary ? yearsSinceBirth - 1 : yearsSinceBirth;
  return { total: lifespan, completed: Math.min(age, lifespan), currentIndex: age < lifespan ? age : null, age };
}

export function yearProgress(today = localDate()) {
  const yearText = today.slice(0, 4);
  const year = Number(yearText);
  // ISO date-only strings use UTC midnight. Their difference counts calendar
  // days even when today's local time zone has a 23- or 25-hour day.
  const completed = (Date.parse(today) - Date.parse(yearText + '-01-01')) / 86_400_000;
  return { total: isLeapYear(year) ? 366 : 365, completed, currentIndex: completed, year };
}
