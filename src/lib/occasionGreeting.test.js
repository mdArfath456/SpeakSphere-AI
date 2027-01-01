import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDashboardGreeting,
  getEasterSunday,
  getLocalIsoDateKey,
  getTimeGreeting,
  getTodayOccasion,
} from './occasionGreeting.js';

test('getTimeGreeting returns time-appropriate greeting across morning, afternoon, and evening', () => {
  assert.equal(getTimeGreeting(new Date(2026, 5, 10, 8, 30)), 'Good morning');
  assert.equal(getTimeGreeting(new Date(2026, 5, 10, 12, 0)), 'Good afternoon');
  assert.equal(getTimeGreeting(new Date(2026, 5, 10, 16, 59)), 'Good afternoon');
  assert.equal(getTimeGreeting(new Date(2026, 5, 10, 17, 0)), 'Good evening');
  assert.equal(getTimeGreeting(new Date(2026, 5, 10, 22, 15)), 'Good evening');
});

test('getEasterSunday computes accurate Gregorian Easter dates across years', () => {
  assert.equal(getLocalIsoDateKey(getEasterSunday(2026)), '2026-04-05');
  assert.equal(getLocalIsoDateKey(getEasterSunday(2027)), '2027-03-28');
  assert.equal(getLocalIsoDateKey(getEasterSunday(2028)), '2028-04-16');
});

test('getTodayOccasion returns wishes for fixed national holidays and major calendar days', () => {
  assert.equal(getTodayOccasion(new Date(2027, 0, 1)).greeting, 'Happy New Year');
  assert.equal(getTodayOccasion(new Date(2026, 11, 31)).greeting, "Happy New Year's Eve");
  assert.equal(getTodayOccasion(new Date(2026, 0, 26)).greeting, 'Happy Republic Day');
  assert.equal(getTodayOccasion(new Date(2026, 4, 1)).greeting, 'Happy Labour Day');
  assert.equal(getTodayOccasion(new Date(2026, 7, 15)).greeting, 'Happy Independence Day');
  assert.equal(getTodayOccasion(new Date(2026, 8, 5)).greeting, "Happy Teachers' Day");
  assert.equal(getTodayOccasion(new Date(2026, 9, 2)).tone, 'remembrance');
  assert.match(getTodayOccasion(new Date(2026, 9, 2)).greeting, /Gandhi Jayanti/);
  assert.equal(getTodayOccasion(new Date(2026, 10, 14)).greeting, "Happy Children's Day");
  assert.equal(getTodayOccasion(new Date(2026, 11, 25)).greeting, 'Merry Christmas');
});

test('getTodayOccasion returns verified movable national holidays and computed Good Friday/Easter', () => {
  assert.equal(getTodayOccasion(new Date(2026, 2, 4)).greeting, 'Happy Holi');
  assert.equal(getTodayOccasion(new Date(2026, 2, 21)).greeting, 'Eid Mubarak');
  assert.equal(getTodayOccasion(new Date(2026, 3, 3)).id, 'good-friday');
  assert.equal(getTodayOccasion(new Date(2026, 3, 5)).greeting, 'Happy Easter');
  assert.equal(getTodayOccasion(new Date(2026, 9, 20)).greeting, 'Happy Dussehra');
  assert.equal(getTodayOccasion(new Date(2026, 10, 8)).greeting, 'Happy Diwali');
  assert.equal(getTodayOccasion(new Date(2027, 9, 29)).greeting, 'Happy Diwali');
  assert.equal(getTodayOccasion(new Date(2028, 9, 17)).greeting, 'Happy Diwali');
});

test('getTodayOccasion returns null on regular days and getDashboardGreeting falls back to time greeting', () => {
  const normalDay = new Date(2026, 6, 14, 9, 15);
  assert.equal(getTodayOccasion(normalDay), null);
  const normalGreeting = getDashboardGreeting(normalDay);
  assert.equal(normalGreeting.headline, 'Good morning');
  assert.equal(normalGreeting.occasion, null);
  assert.equal(normalGreeting.wish, '');

  const newYearMorning = new Date(2027, 0, 1, 9, 15);
  const holidayGreeting = getDashboardGreeting(newYearMorning);
  assert.equal(holidayGreeting.headline, 'Happy New Year');
  assert.equal(holidayGreeting.timeGreeting, 'Good morning');
  assert.equal(holidayGreeting.occasion?.name, "New Year's Day");
  assert.ok(holidayGreeting.wish.length > 0);
});
