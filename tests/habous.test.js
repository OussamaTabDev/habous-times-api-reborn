import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HabousService,
  parseOfficialMonthScript,
} from '../src/services/habous.js';

const rabatTimes = ['05:41', '07:11', '12:21', '15:00', '17:22', '18:42'];
const casablancaTimes = ['05:50', '07:18', '12:25', '15:04', '17:25', '18:46'];

function makeMonth({ year = 2026, month = 12, cities = [
  { c: 1, n: 'الرباط', times: rabatTimes },
  { c: 58, n: 'الدار البيضاء', times: casablancaTimes },
  { c: 70, n: 'خنيفرة', times: rabatTimes },
] } = {}) {
  return {
    annee: year,
    mois: month,
    fuseau: 'GMT',
    cols: ['Fajr', 'Chorouq', 'Dhuhr', 'Asr', 'Maghrib', 'Ishae'],
    villes: cities.map(city => ({
      c: city.c,
      n: city.n,
      h: Array.from({ length: new Date(Date.UTC(year, month, 0)).getUTCDate() }, (_, index) => {
        const offset = index % 2;
        return city.times.map((time, prayerIndex) => {
          const [hours, minutes] = time.split(':').map(Number);
          const adjusted = (hours * 60 + minutes + (prayerIndex === 1 ? offset : 0)) % (24 * 60);
          return `${String(Math.floor(adjusted / 60)).padStart(2, '0')}:${String(adjusted % 60).padStart(2, '0')}`;
        });
      }),
    })),
  };
}

function scriptFor(month) {
  return `(window.HORAIRES_MOIS=window.HORAIRES_MOIS||[]).push(${JSON.stringify(month)});`;
}

function response(body, status = 200, contentType = 'text/plain') {
  return new Response(body, { status, headers: { 'content-type': contentType } });
}

function createFetch(months) {
  const calls = [];
  const homepage = `<!doctype html><html><head>${months.map(month =>
    `<script src="/data/horaires-${month.annee}-${String(month.mois).padStart(2, '0')}.js?v=fixture"></script>`,
  ).join('')}</head></html>`;
  const fetchImpl = async url => {
    const parsed = new URL(url);
    calls.push(parsed.href);
    if (parsed.pathname === '/') return response(homepage, 200, 'text/html');
    const match = parsed.pathname.match(/horaires-(\d{4})-(\d{2})\.js$/);
    if (match) {
      const month = months.find(item => item.annee === Number(match[1]) && item.mois === Number(match[2]));
      return month ? response(scriptFor(month), 200, 'application/javascript') : response('', 404);
    }
    return response('', 404);
  };
  return { fetchImpl, calls };
}

test('parses and validates the Ministry month script format', () => {
  const month = makeMonth();
  assert.deepEqual(parseOfficialMonthScript(scriptFor(month)), month);
  assert.throws(() => parseOfficialMonthScript('window.HORAIRES_MOIS = [];'), /unknown format/);
  assert.throws(() => parseOfficialMonthScript(scriptFor({ ...month, villes: [] })), /failed validation/);
});

test('rejects malformed prayer times, dates, and day counts in the official data', () => {
  const malformedTime = makeMonth();
  malformedTime.villes[0].h[0][0] = '5am';
  assert.throws(() => parseOfficialMonthScript(scriptFor(malformedTime)), /failed validation/);

  const wrongDayCount = makeMonth();
  wrongDayCount.villes[0].h.pop();
  assert.throws(() => parseOfficialMonthScript(scriptFor(wrongDayCount)), /failed validation/);
});

test('loads official city IDs, keeps source aliases, and caches requests', async () => {
  const months = [makeMonth({ month: 11 }), makeMonth({ month: 12 })];
  const { fetchImpl, calls } = createFetch(months);
  const service = new HabousService({ fetchImpl, ttlMs: 60_000 });

  const [first, second] = await Promise.all([service.getCities(), service.getCities()]);
  assert.deepEqual(first, second);
  assert.equal(first.length, 3);
  assert.deepEqual(first[0], {
    id: '1',
    arabicCityName: 'الرباط',
    frenchCityName: 'Rabat',
    frenshCityName: 'Rabat',
    updatedMonth: '2026-12',
  });
  assert.equal(first.find(city => city.id === '58').frenchCityName, 'Casablanca');
  assert.equal(first.find(city => city.id === '70').frenchCityName, 'Khénifra');
  assert.equal(calls.length, 3, 'one homepage request and one request per linked month');
});

test('returns the current month in the original response shape and exact source times', async () => {
  const month = makeMonth();
  const service = new HabousService({ fetchImpl: createFetch([month]).fetchImpl });
  const responseBody = await service.getPrayerTimes({ cityId: 58, month: '2026-12' });

  assert.deepEqual(responseBody.data.city, { id: '58', ar: 'الدار البيضاء', fr: 'Casablanca' });
  assert.equal(responseBody.data.timings.length, 31);
  assert.deepEqual(responseBody.data.timings[0], {
    date: {
      iso: '2026-12-01',
      readable: '01 Dec 2026',
      formatedDate: '01-dec-2026',
      gregorian: { day: 1, month: 'December', year: 2026 },
      hijri: null,
    },
    prayers: {
      fajr: '05:50',
      sunrise: '07:18',
      dhuhr: '12:25',
      asr: '15:04',
      maghrib: '17:25',
      ishaa: '18:46',
    },
  });
  assert.equal(responseBody.meta.timezone, 'GMT');
  assert.equal(responseBody.meta.month.days, 31);
});

test('returns one date and validates real dates and published months', async () => {
  const service = new HabousService({ fetchImpl: createFetch([makeMonth()]).fetchImpl });
  const day = await service.getPrayerTimes({ cityId: '1', date: '2026-12-02' });
  assert.equal(day.data.timings.length, 1);
  assert.equal(day.data.timings[0].date.iso, '2026-12-02');
  assert.notEqual(day.data.timings[0].prayers.sunrise, day.data.timings[0].prayers.fajr);

  await assert.rejects(
    service.getPrayerTimes({ cityId: '1', date: '2026-02-30' }),
    error => error.statusCode === 400,
  );
  await assert.rejects(
    service.getPrayerTimes({ cityId: '1', month: '2027-01' }),
    error => error.statusCode === 404,
  );
  await assert.rejects(
    service.getPrayerTimes({ cityId: '999' }),
    error => error.statusCode === 404,
  );
});

test('serves the last valid snapshot when the official homepage temporarily fails', async () => {
  const { fetchImpl } = createFetch([makeMonth()]);
  const service = new HabousService({ fetchImpl });
  await service.getCities();
  service.fetchImpl = async () => { throw new Error('upstream offline'); };

  const data = await service.getPrayerTimes({ cityId: '1', month: '2026-12', forceRefresh: true });
  assert.equal(data.data.timings[0].prayers.fajr, '05:41');
});

test('backs off repeated upstream failures when no valid snapshot is cached', async () => {
  let calls = 0;
  const service = new HabousService({
    fetchImpl: async () => {
      calls += 1;
      throw new Error('upstream offline');
    },
    retryDelayMs: 60_000,
  });

  await assert.rejects(service.getCities(), /upstream offline/);
  await assert.rejects(service.getCities(), /upstream offline/);
  assert.equal(calls, 1, 'a failed upstream request is not retried during the backoff window');
});
