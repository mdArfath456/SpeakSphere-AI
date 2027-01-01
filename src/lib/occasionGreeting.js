/**
 * Calendar-aware greeting helper for SpeakSphere AI dashboards.
 * Combines time-of-day wishes with important national holidays and major
 * calendar occasions only (no minor novelty/trivia days).
 */

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function getLocalMonthDayKey(date = new Date()) {
  const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return `${pad2(safeDate.getMonth() + 1)}-${pad2(safeDate.getDate())}`;
}

export function getLocalIsoDateKey(date = new Date()) {
  const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return `${safeDate.getFullYear()}-${pad2(safeDate.getMonth() + 1)}-${pad2(safeDate.getDate())}`;
}

export function getTimeGreeting(date = new Date()) {
  const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const hour = safeDate.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Computes Gregorian Easter Sunday using the Meeus/Jones/Butcher algorithm.
 */
export function getEasterSunday(year) {
  const y = Number(year);
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}

/**
 * Fixed-date important national holidays & major calendar occasions.
 */
const FIXED_OCCASIONS = {
  '01-01': {
    id: 'new-years-day',
    name: "New Year's Day",
    greeting: 'Happy New Year',
    wish: 'Wishing you a bright year filled with confidence, growth, and fluent conversations.',
    tone: 'celebration',
  },
  '01-26': {
    id: 'republic-day',
    name: 'Republic Day',
    greeting: 'Happy Republic Day',
    wish: 'Wishing you pride, unity, and progress as we celebrate Republic Day.',
    tone: 'national',
  },
  '05-01': {
    id: 'labour-day',
    name: 'Labour Day',
    greeting: 'Happy Labour Day',
    wish: 'Honoring dedication and hard work everywhere. Wishing you a restful day.',
    tone: 'national',
  },
  '08-15': {
    id: 'independence-day',
    name: 'Independence Day',
    greeting: 'Happy Independence Day',
    wish: 'Wishing you freedom, harmony, and inspiration on Independence Day.',
    tone: 'national',
  },
  '09-05': {
    id: 'teachers-day',
    name: "Teachers' Day",
    greeting: "Happy Teachers' Day",
    wish: 'Celebrating every teacher and mentor who inspires us to keep learning.',
    tone: 'observance',
  },
  '10-02': {
    id: 'gandhi-jayanti',
    name: 'Gandhi Jayanti',
    greeting: 'Warm wishes on Gandhi Jayanti',
    wish: 'Remembering Mahatma Gandhi and the enduring values of peace, truth, and service.',
    tone: 'remembrance',
  },
  '11-14': {
    id: 'childrens-day',
    name: "Children's Day",
    greeting: "Happy Children's Day",
    wish: 'Celebrating curiosity, joy, and the spirit of lifelong learning.',
    tone: 'observance',
  },
  '12-25': {
    id: 'christmas-day',
    name: 'Christmas Day',
    greeting: 'Merry Christmas',
    wish: 'Wishing you peace, warmth, and joyful moments with your loved ones.',
    tone: 'celebration',
  },
  '12-31': {
    id: 'new-years-eve',
    name: "New Year's Eve",
    greeting: "Happy New Year's Eve",
    wish: 'Celebrating your progress this year — wishing you a wonderful year ahead.',
    tone: 'celebration',
  },
};

/**
 * Verified major movable national holidays (India gazetted dates, 2026–2028).
 * Note: Lunar dates such as Eid may shift by ±1 day based on local moon sighting.
 */
const MOVABLE_OCCASIONS = {
  '2026-03-04': {
    id: 'holi',
    name: 'Holi',
    greeting: 'Happy Holi',
    wish: 'Wishing you a joyful, colorful, and vibrant Holi.',
    tone: 'celebration',
  },
  '2026-03-21': {
    id: 'eid-ul-fitr',
    name: 'Eid-ul-Fitr',
    greeting: 'Eid Mubarak',
    wish: 'Wishing you and your family peace, happiness, and blessings this Eid.',
    tone: 'celebration',
  },
  '2026-05-28': {
    id: 'eid-ul-adha',
    name: 'Eid-ul-Adha',
    greeting: 'Eid Mubarak',
    wish: 'Wishing you peace, generosity, and cherished moments on Eid-ul-Adha.',
    tone: 'celebration',
  },
  '2026-10-20': {
    id: 'dussehra',
    name: 'Dussehra',
    greeting: 'Happy Dussehra',
    wish: 'Wishing you courage, positivity, and new beginnings on Vijayadashami.',
    tone: 'celebration',
  },
  '2026-11-08': {
    id: 'diwali',
    name: 'Diwali',
    greeting: 'Happy Diwali',
    wish: 'Wishing you light, prosperity, and joy this Festival of Lights.',
    tone: 'celebration',
  },
  '2027-03-10': {
    id: 'eid-ul-fitr',
    name: 'Eid-ul-Fitr',
    greeting: 'Eid Mubarak',
    wish: 'Wishing you and your family peace, happiness, and blessings this Eid.',
    tone: 'celebration',
  },
  '2027-03-23': {
    id: 'holi',
    name: 'Holi',
    greeting: 'Happy Holi',
    wish: 'Wishing you a joyful, colorful, and vibrant Holi.',
    tone: 'celebration',
  },
  '2027-05-17': {
    id: 'eid-ul-adha',
    name: 'Eid-ul-Adha',
    greeting: 'Eid Mubarak',
    wish: 'Wishing you peace, generosity, and cherished moments on Eid-ul-Adha.',
    tone: 'celebration',
  },
  '2027-10-09': {
    id: 'dussehra',
    name: 'Dussehra',
    greeting: 'Happy Dussehra',
    wish: 'Wishing you courage, positivity, and new beginnings on Vijayadashami.',
    tone: 'celebration',
  },
  '2027-10-29': {
    id: 'diwali',
    name: 'Diwali',
    greeting: 'Happy Diwali',
    wish: 'Wishing you light, prosperity, and joy this Festival of Lights.',
    tone: 'celebration',
  },
  '2028-02-28': {
    id: 'eid-ul-fitr',
    name: 'Eid-ul-Fitr',
    greeting: 'Eid Mubarak',
    wish: 'Wishing you and your family peace, happiness, and blessings this Eid.',
    tone: 'celebration',
  },
  '2028-03-11': {
    id: 'holi',
    name: 'Holi',
    greeting: 'Happy Holi',
    wish: 'Wishing you a joyful, colorful, and vibrant Holi.',
    tone: 'celebration',
  },
  '2028-09-27': {
    id: 'dussehra',
    name: 'Dussehra',
    greeting: 'Happy Dussehra',
    wish: 'Wishing you courage, positivity, and new beginnings on Vijayadashami.',
    tone: 'celebration',
  },
  '2028-10-17': {
    id: 'diwali',
    name: 'Diwali',
    greeting: 'Happy Diwali',
    wish: 'Wishing you light, prosperity, and joy this Festival of Lights.',
    tone: 'celebration',
  },
};

function getComputedChristianHoliday(safeDate) {
  const isoKey = getLocalIsoDateKey(safeDate);
  const easter = getEasterSunday(safeDate.getFullYear());
  const goodFriday = new Date(easter.getFullYear(), easter.getMonth(), easter.getDate() - 2);

  if (isoKey === getLocalIsoDateKey(goodFriday)) {
    return {
      id: 'good-friday',
      name: 'Good Friday',
      greeting: 'Wishing you a peaceful Good Friday',
      wish: 'Sending calm reflection and warm wishes to you and your loved ones today.',
      tone: 'remembrance',
    };
  }
  if (isoKey === getLocalIsoDateKey(easter)) {
    return {
      id: 'easter-sunday',
      name: 'Easter Sunday',
      greeting: 'Happy Easter',
      wish: 'Wishing you hope, renewal, and bright days ahead.',
      tone: 'celebration',
    };
  }
  return null;
}

/**
 * Returns the important national holiday or major calendar occasion for `date`,
 * or `null` on regular days.
 */
export function getTodayOccasion(date = new Date()) {
  const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const monthDayKey = getLocalMonthDayKey(safeDate);
  if (FIXED_OCCASIONS[monthDayKey]) {
    return FIXED_OCCASIONS[monthDayKey];
  }

  const isoKey = getLocalIsoDateKey(safeDate);
  if (MOVABLE_OCCASIONS[isoKey]) {
    return MOVABLE_OCCASIONS[isoKey];
  }

  return getComputedChristianHoliday(safeDate);
}

/**
 * Builds the complete greeting payload for the learner dashboard header.
 * On special occasions, promotes the occasion greeting as the headline while
 * keeping the time-of-day greeting alongside the holiday name.
 */
export function getDashboardGreeting(date = new Date()) {
  const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const timeGreeting = getTimeGreeting(safeDate);
  const occasion = getTodayOccasion(safeDate);

  if (!occasion) {
    return {
      headline: timeGreeting,
      timeGreeting,
      occasion: null,
      wish: '',
    };
  }

  return {
    headline: occasion.greeting,
    timeGreeting,
    occasion,
    wish: occasion.wish,
  };
}
