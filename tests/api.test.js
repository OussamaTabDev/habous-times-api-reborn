import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../src/app.js';

const day = {
  date: {
    iso: '2026-12-02',
    readable: '02 Dec 2026',
    formatedDate: '02-dec-2026',
    gregorian: { day: 2, month: 'December', year: 2026 },
    hijri: null,
  },
  prayers: {
    fajr: '05:41', sunrise: '07:12', dhuhr: '12:22',
    asr: '15:00', maghrib: '17:22', ishaa: '18:42',
  },
};

const timetable = {
  data: { city: { id: '1', ar: 'الرباط', fr: 'Rabat' }, timings: [day] },
  meta: { source: 'Ministry of Habous and Islamic Affairs (Morocco)', timezone: 'GMT' },
};

async function withServer(service, run) {
  const app = createApp({ service, origins: '*' });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(baseUrl);
  } finally {
    server.close();
    await once(server, 'close');
  }
}

function createService() {
  return {
    getCities: async () => [{
      id: '1', arabicCityName: 'الرباط', frenchCityName: 'Rabat', frenshCityName: 'Rabat',
    }],
    getPrayerTimes: async ({ cityId, date, month, forceRefresh }) => {
      assert.equal(cityId, '1');
      assert.equal(Boolean(forceRefresh), date === '2026-12-02');
      if (date) return { ...timetable, data: { ...timetable.data, timings: [day] } };
      if (month) return timetable;
      return timetable;
    },
  };
}

test('health endpoint and landing page identify the reborn API and attribution', async () => {
  await withServer(createService(), async baseUrl => {
    const health = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).name, 'Habous Times API Reborn');

    const landing = await fetch(baseUrl);
    assert.equal(landing.status, 200);
    const html = await landing.text();
    assert.match(html, /creskopper\/habous-prayer-times-api/);
    assert.match(html, /not affiliated/);
  });
});

test('validates input, returns compatible API routes, and maps errors', async () => {
  await withServer(createService(), async baseUrl => {
    const missingId = await fetch(`${baseUrl}/api/v1/prayer-times`);
    assert.equal(missingId.status, 400);

    const invalidDate = await fetch(`${baseUrl}/api/v1/prayer-times?cityId=1&date=2026-02-30`);
    assert.equal(invalidDate.status, 400);

    const monthly = await fetch(`${baseUrl}/api/v1/prayer-times?cityId=1`);
    assert.equal(monthly.status, 200);
    assert.deepEqual((await monthly.json()).data.timings[0], day);

    const singleDay = await fetch(`${baseUrl}/api/v1/prayer-times?cityId=1&date=2026-12-02&refresh=true`);
    assert.equal(singleDay.status, 200);
    assert.deepEqual((await singleDay.json()).data.timing, day);

    const calendar = await fetch(`${baseUrl}/api/v1/calendar?cityId=1&month=2026-12`);
    assert.equal(calendar.status, 200);

    const notFound = await fetch(`${baseUrl}/not-a-route`);
    assert.equal(notFound.status, 404);
    assert.deepEqual(await notFound.json(), { error: 'Route not found.' });
  });
});

test('returns a safe upstream error response', async () => {
  const failingService = {
    getCities: async () => { throw new Error('private upstream error details'); },
    getPrayerTimes: async () => { throw new Error('private upstream error details'); },
  };
  await withServer(failingService, async baseUrl => {
    const result = await fetch(`${baseUrl}/api/v1/available-cities`);
    assert.equal(result.status, 502);
    assert.deepEqual(await result.json(), {
      error: 'The Habous prayer schedule is temporarily unavailable.',
    });
  });
});
