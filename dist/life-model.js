import { localDate } from './dates.js';

export const MIN_LIFESPAN = 1;
export const MAX_LIFESPAN = 150;
export const MAX_MEMORY_LENGTH = 4000;

export function isLifeDate(value) {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const instant = Date.parse(value);
  return Number.isFinite(instant) && new Date(instant).toISOString().slice(0, 10) === value;
}

export function validateLife(value) {
  if (value === undefined) return { birthday: null, lifespan: 80 };
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Life progress settings must be an object.');
  }
  const { birthday, lifespan } = value;
  if (birthday !== null && !isLifeDate(birthday)) {
    throw new Error('Birthday must be null or a valid calendar date (YYYY-MM-DD).');
  }
  if (!Number.isInteger(lifespan) || lifespan < MIN_LIFESPAN || lifespan > MAX_LIFESPAN) {
    throw new Error(`Expected lifespan must be a whole number from ${MIN_LIFESPAN} to ${MAX_LIFESPAN} years.`);
  }
  const profile = { birthday, lifespan };
  if (value.ageAnchor != null) {
    const { age, asOf } = value.ageAnchor;
    if (!Number.isInteger(age) || age < 0 || age > MAX_LIFESPAN || !isLifeDate(asOf)) {
      throw new Error(`Age must be a whole number from 0 to ${MAX_LIFESPAN} with a valid entry date.`);
    }
    profile.ageAnchor = { age, asOf };
  }
  if (value.memories !== undefined) {
    if (!value.memories || typeof value.memories !== 'object' || Array.isArray(value.memories)) {
      throw new Error('Life memories must be indexed by year of life.');
    }
    const memories = {};
    for (const [key, text] of Object.entries(value.memories)) {
      const year = Number(key);
      if (!Number.isInteger(year) || year < 1 || year > MAX_LIFESPAN || String(year) !== key) {
        throw new Error(`A memory must belong to a year from 1 to ${MAX_LIFESPAN}.`);
      }
      if (typeof text !== 'string' || text.length > MAX_MEMORY_LENGTH) {
        throw new Error(`Year memories must be text of at most ${MAX_MEMORY_LENGTH} characters.`);
      }
      if (text.trim()) memories[key] = text;
    }
    if (Object.keys(memories).length) profile.memories = memories;
  }
  return profile;
}

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function wholeYearsSince(date, today) {
  const year = Number(today.slice(0, 4));
  let anniversary = date.slice(5);
  if (anniversary === '02-29' && !isLeapYear(year)) anniversary = '02-28';
  const years = year - Number(date.slice(0, 4));
  return today.slice(5) < anniversary ? years - 1 : years;
}

export function lifeProgress({ birthday, lifespan, ageAnchor }, today = localDate()) {
  let age;
  if (ageAnchor) {
    age = ageAnchor.age + Math.max(0, wholeYearsSince(ageAnchor.asOf, today));
  } else if (birthday && today >= birthday) {
    age = wholeYearsSince(birthday, today);
  } else {
    return { total: lifespan, completed: 0, currentIndex: null, age: null };
  }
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
