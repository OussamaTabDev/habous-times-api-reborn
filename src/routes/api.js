import { Router } from 'express';
import { habousService } from '../services/habous.js';

export function createApiRouter(service = habousService) {
  const router = Router();

  router.get('/health', (_request, response) => {
    response.json({
      status: 'ok',
      name: 'Habous Times API Reborn',
      source: 'Ministry of Habous and Islamic Affairs (Morocco)',
      upstream: 'https://www.habous.gov.ma/',
    });
  });

  router.get('/available-cities', async (_request, response, next) => {
    try {
      const cities = await service.getCities();
      response.json({
        cities,
        meta: {
          count: cities.length,
          source: 'Ministry of Habous and Islamic Affairs (Morocco)',
          servedAt: new Date().toISOString(),
        },
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/prayer-times', async (request, response, next) => {
    try {
      const cityId = typeof request.query.cityId === 'string' ? request.query.cityId.trim() : '';
      if (!cityId || !/^\d+$/.test(cityId)) {
        response.status(400).json({ error: 'cityId is required and must be a numeric Habous city ID.' });
        return;
      }

      const date = typeof request.query.date === 'string' ? request.query.date : undefined;
      const month = typeof request.query.month === 'string' ? request.query.month : undefined;
      if (date !== undefined) {
        const validFormat = /^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(date);
        const [year, monthNum, dayNum] = date.split('-').map(Number);
        const realDate = validFormat && new Date(Date.UTC(year, monthNum - 1, dayNum)).toISOString().startsWith(date);
        if (!realDate) {
          response.status(400).json({ error: 'date must use YYYY-MM-DD format and be a real date.' });
          return;
        }
      }

      const timetable = await service.getPrayerTimes({
        cityId,
        date,
        month,
        forceRefresh: request.query.refresh === 'true',
      });

      if (date) {
        const day = timetable.data.timings.find(entry => entry.date.iso === date);
        if (!day) {
          response.status(404).json({ error: `No timetable is published for ${date}.` });
          return;
        }
        response.json({ data: { city: timetable.data.city, timing: day }, meta: timetable.meta });
        return;
      }

      response.json(timetable);
    } catch (error) {
      next(error);
    }
  });

  router.get('/calendar', async (request, response, next) => {
    try {
      const cityId = typeof request.query.cityId === 'string' ? request.query.cityId.trim() : '';
      const month = typeof request.query.month === 'string' ? request.query.month : '';
      if (!cityId || !/^\d+$/.test(cityId)) {
        response.status(400).json({ error: 'cityId is required and must be a numeric Habous city ID.' });
        return;
      }
      if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        response.status(400).json({ error: 'month is required and must use YYYY-MM format.' });
        return;
      }

      const timetable = await service.getPrayerTimes({ cityId, month });
      response.json(timetable);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export default createApiRouter();
