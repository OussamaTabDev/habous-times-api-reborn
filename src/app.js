import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { createApiRouter } from './routes/api.js';

export function createApp({ service, origins = process.env.CORS_ORIGIN || '*' } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: origins === '*' ? '*' : origins.split(',').map(value => value.trim()) }));
  app.use(express.json({ limit: '16kb' }));
  app.use('/api/v1', rateLimit({
    windowMs: 60_000,
    limit: Number(process.env.RATE_LIMIT_PER_MINUTE) || 120,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  }));

  app.get('/', (_request, response) => {
    response.type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Unofficial, community-run API for Morocco's official Habous prayer-time schedules.">
  <title>Habous Times API Reborn</title>
  <style>
    :root { color-scheme: light dark; font: 16px/1.65 system-ui, sans-serif; }
    body { max-width: 760px; margin: 0 auto; padding: 2.5rem 1.25rem; }
    h1 { line-height: 1.2; } code { padding: .15rem .35rem; border-radius: .3rem; background: #8882; }
    li { margin: .45rem 0; } a { color: #42a990; } .notice { padding: 1rem; border: 1px solid #8885; border-radius: .7rem; }
  </style>
</head>
<body>
  <h1>Habous Times API Reborn</h1>
  <p>A community-run, open-source API serving Morocco's official prayer schedules. This project is a modern, independent continuation <em>reborn from</em> <a href="https://github.com/creskopper/habous-prayer-times-api">creskopper/habous-prayer-times-api</a>, with credit and the original MIT license preserved.</p>
  <p><strong>Unofficial:</strong> this project is not affiliated with or endorsed by the Ministry of Habous and Islamic Affairs.</p>
  <h2>API v1</h2>
  <ul>
    <li><code>GET /api/v1/health</code></li>
    <li><code>GET /api/v1/available-cities</code></li>
    <li><code>GET /api/v1/prayer-times?cityId=1</code> — current published month</li>
    <li><code>GET /api/v1/prayer-times?cityId=1&amp;date=2026-12-02</code> — one day</li>
    <li><code>GET /api/v1/calendar?cityId=1&amp;month=2026-12</code> — a specific published month</li>
  </ul>
  <p>See the <a href="https://github.com/OussamaTabDev/habous-times-api-reborn#readme">README and examples</a> for response formats, deployment, and data-source notes.</p>
  <p class="notice">Schedules are fetched from the ministry's public website, validated, and briefly cached in memory. Available months depend on the official site. No astronomical estimates are substituted for official times.</p>
</body>
</html>`);
  });

  app.use('/api/v1', createApiRouter(service));

  app.use((_request, response) => response.status(404).json({ error: 'Route not found.' }));
  app.use((error, _request, response, _next) => {
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 502;
    if (statusCode >= 500) console.error('API request failed:', error);
    response.status(statusCode).json({ error: statusCode >= 500 ? 'The Habous prayer schedule is temporarily unavailable.' : error.message });
  });

  return app;
}

export default createApp();
