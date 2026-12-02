# Habous Times API Reborn

> An independent, community-run API for Moroccan prayer schedules. This project is a modern **rebirth of** [`creskopper/habous-prayer-times-api`](https://github.com/creskopper/habous-prayer-times-api): it preserves its MIT license and attribution, while replacing the original scraper for legacy pages that no longer exist with an integration for the Ministry's current public prayer data.

**Unofficial project.** It is not affiliated with, endorsed by, or operated by the Moroccan Ministry of Habous and Islamic Affairs. The ministry's website is the data source; this API is maintained independently by OussamaTabDev and contributors.

## Why a rebirth?

The original project introduced a useful API over the Ministry's prayer tables. Its source is MIT licensed. The former pages (`/prieres/horaire_hijri_2.php` and the former French timetable) now return 404. The Ministry's current public portal publishes monthly schedules in JavaScript data files, so this service reads those files from the official homepage, validates them, and adapts them to a stable JSON API. The project retains the original city IDs and city-name mapping where they still match.

This is not a claim of ownership over the Ministry's data or the original author's work. See [ATTRIBUTION.md](ATTRIBUTION.md), [DATA-SOURCES.md](DATA-SOURCES.md), and [LICENSE](LICENSE).

## What it does

- Reads current monthly prayer-time data linked by the Ministry's homepage.
- Validates dates, city IDs, and all six prayer-time values before serving data.
- Serves Arabic city names and French names alongside the original Habous city IDs.
- Caches valid data in memory briefly and shares concurrent refreshes.
- Serves the most recent valid snapshot if the upstream site has a temporary outage.
- Preserves the original `data.city` / `data.timings` response structure and adds ISO dates and metadata.
- Includes rate limiting, security headers, configurable CORS, and automated tests.
- Does not calculate substitute prayer times or invent Hijri dates.

## Requirements

- Node.js 20 or newer
- npm
- Network access to `https://www.habous.gov.ma/`

## Run locally

```sh
npm install
npm test
npm start
```

The API listens on `http://localhost:3000` by default. Set `PORT` to change the port.

```sh
curl http://localhost:3000/api/v1/health
curl http://localhost:3000/api/v1/available-cities
curl 'http://localhost:3000/api/v1/prayer-times?cityId=1'
curl 'http://localhost:3000/api/v1/prayer-times?cityId=1&date=2026-12-02'
curl 'http://localhost:3000/api/v1/calendar?cityId=1&month=2026-12'
```

## Endpoints

All endpoints are under `/api/v1`.

### `GET /health`

A lightweight status endpoint; it does not request the upstream site.

### `GET /available-cities`

Returns city IDs and names from the latest published prayer schedule. IDs are numeric strings such as `1` (Rabat). For clients of the original API, both the historical `frenshCityName` spelling and the corrected `frenchCityName` are returned. A missing French alias uses the source's Arabic name instead of guessing a translation.

```json
{
  "cities": [
    {
      "id": "1",
      "arabicCityName": "الرباط",
      "frenshCityName": "Rabat",
      "frenchCityName": "Rabat",
      "updatedMonth": "2026-12"
    }
  ],
  "meta": {
    "count": 190,
    "source": "Ministry of Habous and Islamic Affairs (Morocco)",
    "servedAt": "2026-12-02T12:00:00.000Z"
  }
}
```

The count and available cities can vary as the Ministry changes its city list.

### `GET /prayer-times?cityId={id}`

Returns the published schedule for the current month; if the current month is not in the official homepage's published files, the latest published month is returned. The response keeps the original API's top-level `data.city` and `data.timings` shape. `timings` contains one entry per day.

### `GET /prayer-times?cityId={id}&date=YYYY-MM-DD`

Returns one day as `data.timing`. The selected date must be part of a month currently published by the Ministry.

### `GET /calendar?cityId={id}&month=YYYY-MM`

Returns a city's full schedule for one published Gregorian month.

### Refresh

Append `&refresh=true` to `/prayer-times` to request a fresh upstream read. Requests are rate-limited like other API calls.

## Prayer-time response

```json
{
  "data": {
    "city": { "id": "1", "ar": "الرباط", "fr": "Rabat" },
    "timings": [
      {
        "date": {
          "iso": "2026-12-02",
          "readable": "02 Dec 2026",
          "formatedDate": "02-dec-2026",
          "gregorian": { "day": 2, "month": "December", "year": 2026 },
          "hijri": null
        },
        "prayers": {
          "fajr": "05:41",
          "sunrise": "07:12",
          "dhuhr": "12:22",
          "asr": "15:00",
          "maghrib": "17:22",
          "ishaa": "18:42"
        }
      }
    ]
  },
  "meta": {
    "source": "Ministry of Habous and Islamic Affairs (Morocco)",
    "timezone": "GMT",
    "updatedAt": "2026-12-02T12:00:00.000Z",
    "month": { "year": 2026, "number": 12, "days": 31 }
  }
}
```

Prayer times are returned exactly as published by the Ministry, with no additional offsets applied. The source currently labels its times `GMT`; the service exposes that label as returned. It does not apply device-local timezone conversion.

## Errors

Errors are JSON with an `error` field. Invalid input returns `400`, unknown cities/months/dates return `404`, and upstream failures without a cached snapshot return `502`. An error never silently substitutes calculated times.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP listen port |
| `HOST` | `0.0.0.0` | HTTP listen interface |
| `CORS_ORIGIN` | `*` | Allowed origin, or comma-separated origins |
| `RATE_LIMIT_PER_MINUTE` | `120` | Requests per client IP per minute |
| `TRUST_PROXY` | `false` | Set to `true` only behind a trusted single reverse proxy |

For deployment behind a platform proxy, configure `TRUST_PROXY=true` only if your provider's proxy setup is trusted and documented.

## Deploy

Deploy this repository as a Node web service with:

- Build command: `npm ci`
- Start command: `npm start`
- Health check path: `/api/v1/health`

The service fetches the Ministry homepage on demand and refreshes its in-memory schedule cache after 10 minutes. If the upstream is down before a successful load, prayer endpoints return `502` until the source is reachable. Host the API on a reliable service if it will back production adhan notifications.

## Tests

```sh
npm test
npm run check
```

Tests use saved, anonymized-format fixtures and stubbed HTTP responses. They do not depend on the Ministry's availability.

## Credits

- **Original project / concept and legacy API:** [creskopper/habous-prayer-times-api](https://github.com/creskopper/habous-prayer-times-api), MIT License, copyright 2023 creskopper. The original project's public README, route shapes, and city-name dataset informed this independent continuation. Original source files were not copied as-is; this implementation is rebuilt against the current upstream data format.
- **Prayer schedule source:** [Ministry of Habous and Islamic Affairs, Morocco](https://www.habous.gov.ma/). The Ministry is not a project maintainer or sponsor.
- **Maintainer of this reborn project:** [OussamaTabDev](https://github.com/OussamaTabDev).

## License

MIT. The license and copyright attribution for the original MIT-licensed project are retained. See [LICENSE](LICENSE).
