import * as cheerio from 'cheerio';
import legacyCities from '../../data/cities.json' with { type: 'json' };

const PRAYER_NAMES = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'ishaa'];
const DEFAULT_TTL_MS = 10 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_RETRY_DELAY_MS = 60_000;

function isValidTime(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function validateMonth(month) {
  return Boolean(
    month
    && Number.isInteger(month.annee)
    && Number.isInteger(month.mois)
    && month.mois >= 1
    && month.mois <= 12
    && Array.isArray(month.villes)
    && month.villes.length > 0
    && month.villes.every(city =>
      Number.isInteger(city.c)
      && typeof city.n === 'string'
      && city.n.trim().length > 0
      && Array.isArray(city.h)
      && city.h.length === new Date(Date.UTC(month.annee, month.mois, 0)).getUTCDate()
      && city.h.every(day =>
        Array.isArray(day)
        && day.length >= PRAYER_NAMES.length
        && PRAYER_NAMES.every((_, index) => isValidTime(day[index])),
      ),
    ),
  );
}

export function parseOfficialMonthScript(scriptText) {
  const match = scriptText.match(/^\s*\(window\.HORAIRES_MOIS=window\.HORAIRES_MOIS\|\|\[\]\)\.push\(([\s\S]*)\);?\s*$/);
  if (!match) throw new Error('Official prayer data script has an unknown format');

  let month;
  try {
    month = JSON.parse(match[1]);
  } catch (error) {
    throw new Error('Could not parse official prayer data JSON', { cause: error });
  }
  if (!validateMonth(month)) throw new Error('Official prayer data failed validation');
  return month;
}

function formatDate(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatReadableDate(year, month, day) {
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function getFrenchName(cityId, officialArabicName) {
  const byId = legacyCities.find(city => String(city.id) === String(cityId));
  // Only use a translated legacy alias if its Arabic name still matches the
  // live source. Otherwise avoid a potentially incorrect translation.
  return byId?.arabicCityName === officialArabicName
    ? byId.frenchCityName
    : officialArabicName;
}

function isValidIsoDate(value) {
  if (!/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() + 1 === month
    && date.getUTCDate() === day;
}

export class HabousService {
  constructor({
    baseUrl = 'https://www.habous.gov.ma/',
    fetchImpl = globalThis.fetch,
    ttlMs = DEFAULT_TTL_MS,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  } = {}) {
    if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required');
    this.baseUrl = new URL(baseUrl);
    this.fetchImpl = fetchImpl;
    this.ttlMs = ttlMs;
    this.timeoutMs = timeoutMs;
    this.retryDelayMs = retryDelayMs;
    this.snapshot = null;
    this.inFlightRefresh = null;
    this.lastRefreshAttemptAt = 0;
    this.lastRefreshError = null;
  }

  async request(url) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(url, {
        signal: controller.signal,
        headers: { accept: 'text/html,application/javascript,application/json;q=0.9,*/*;q=0.8' },
      });
      if (!response.ok) throw new Error(`Official Habous website returned HTTP ${response.status}`);
      return response;
    } finally {
      clearTimeout(timeout);
    }
  }

  async refresh() {
    if (this.inFlightRefresh) return this.inFlightRefresh;

    this.inFlightRefresh = (async () => {
      const homeResponse = await this.request(this.baseUrl);
      const homeHtml = await homeResponse.text();
      const $ = cheerio.load(homeHtml);
      const scriptUrls = $('script[src]')
        .map((_, script) => $(script).attr('src'))
        .get()
        .filter(source => /(?:^|\/)data\/horaires-\d{4}-\d{2}\.js(?:\?|$)/.test(source ?? ''));

      if (scriptUrls.length === 0) throw new Error('No official monthly prayer data links were found');

      const months = await Promise.all(scriptUrls.map(async source => {
        const url = new URL(source, this.baseUrl);
        const response = await this.request(url);
        return parseOfficialMonthScript(await response.text());
      }));
      months.sort((a, b) => (a.annee * 100 + a.mois) - (b.annee * 100 + b.mois));

      const loadedAt = new Date();
      const snapshot = { loadedAt, months };
      this.snapshot = snapshot;
      return snapshot;
    })().finally(() => {
      this.inFlightRefresh = null;
    });

    return this.inFlightRefresh;
  }

  async getSnapshot({ forceRefresh = false } = {}) {
    if (!forceRefresh && this.snapshot && Date.now() - this.snapshot.loadedAt.getTime() < this.ttlMs) {
      return this.snapshot;
    }
    if (!forceRefresh && Date.now() - this.lastRefreshAttemptAt < this.retryDelayMs) {
      if (this.snapshot) return this.snapshot;
      throw this.lastRefreshError ?? new Error('The Habous upstream is temporarily unavailable');
    }
    try {
      const snapshot = await this.refresh();
      this.lastRefreshAttemptAt = Date.now();
      this.lastRefreshError = null;
      return snapshot;
    } catch (error) {
      this.lastRefreshAttemptAt = Date.now();
      this.lastRefreshError = error;
      if (this.snapshot) {
        console.warn('Habous upstream unavailable; serving the last cached schedule.', error.message);
        return this.snapshot;
      }
      throw error;
    }
  }

  async getCities(options) {
    const { months } = await this.getSnapshot(options);
    const latestMonth = months.at(-1);
    return latestMonth.villes
      .map(city => {
        const frenchCityName = getFrenchName(city.c, city.n);
        return {
          id: String(city.c),
          arabicCityName: city.n,
          frenchCityName,
          frenshCityName: frenchCityName,
          updatedMonth: `${latestMonth.annee}-${String(latestMonth.mois).padStart(2, '0')}`,
        };
      })
      .sort((a, b) => Number(a.id) - Number(b.id));
  }

  async getPrayerTimes({ cityId, date, month: requestedMonth, forceRefresh = false }) {
    const normalizedCityId = String(cityId ?? '').trim();
    if (!/^\d+$/.test(normalizedCityId)) {
      const error = new Error('cityId is required and must be a numeric Habous city ID.');
      error.statusCode = 400;
      throw error;
    }
    if (date && !isValidIsoDate(date)) {
      const error = new Error('date must use YYYY-MM-DD format and be a real date');
      error.statusCode = 400;
      throw error;
    }
    if (requestedMonth && !/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth)) {
      const error = new Error('month must use YYYY-MM format');
      error.statusCode = 400;
      throw error;
    }

    const { months } = await this.getSnapshot({ forceRefresh });
    const city = months
      .flatMap(month => month.villes.map(item => ({ month, city: item })))
      .find(item => String(item.city.c) === normalizedCityId);

    if (!city) {
      const error = new Error(`Unknown Habous city ID: ${normalizedCityId}`);
      error.statusCode = 404;
      throw error;
    }

    let month = city.month;
    const monthKey = requestedMonth || date?.slice(0, 7);
    if (monthKey) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) {
        const error = new Error('month must use YYYY-MM format');
        error.statusCode = 400;
        throw error;
      }
      const [year, monthNumber] = monthKey.split('-').map(Number);
      month = months.find(item => item.annee === year && item.mois === monthNumber);
      if (!month) {
        const error = new Error(`No official timetable is published for ${monthKey}`);
        error.statusCode = 404;
        throw error;
      }
    } else {
      const now = new Date();
      month = months.find(item => item.annee === now.getUTCFullYear() && item.mois === now.getUTCMonth() + 1)
        ?? months.at(-1);
    }

    const monthCity = month.villes.find(item => String(item.c) === normalizedCityId);
    if (!monthCity) {
      const error = new Error(`No timetable for city ${normalizedCityId} is published for this month`);
      error.statusCode = 404;
      throw error;
    }

    const frenchName = getFrenchName(monthCity.c, monthCity.n);
    const timings = monthCity.h.flatMap((prayers, index) => {
      const day = index + 1;
      const isoDate = formatDate(month.annee, month.mois, day);
      if (date && isoDate !== date) return [];

      return [{
        date: {
          iso: isoDate,
          readable: formatReadableDate(month.annee, month.mois, day),
          formatedDate: `${String(day).padStart(2, '0')}-${new Intl.DateTimeFormat('en', {
            month: 'short', timeZone: 'UTC',
          }).format(new Date(Date.UTC(month.annee, month.mois - 1, day))).toLowerCase()}-${month.annee}`,
          gregorian: {
            day,
            month: new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' })
              .format(new Date(Date.UTC(month.annee, month.mois - 1, day))),
            year: month.annee,
          },
          hijri: null,
        },
        prayers: Object.fromEntries(PRAYER_NAMES.map((name, prayerIndex) => [name, prayers[prayerIndex]])),
      }];
    });

    return {
      data: {
        city: {
          id: String(monthCity.c),
          ar: monthCity.n,
          fr: frenchName,
        },
        timings,
      },
      meta: {
        source: 'Ministry of Habous and Islamic Affairs (Morocco)',
        timezone: month.fuseau || 'GMT',
        updatedAt: this.snapshot.loadedAt.toISOString(),
        month: {
          year: month.annee,
          number: month.mois,
          days: monthCity.h.length,
        },
      },
    };
  }
}

export const habousService = new HabousService();
