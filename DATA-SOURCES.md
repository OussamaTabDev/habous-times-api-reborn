# Data sources and limitations

## Prayer times

Prayer schedules are read from monthly JavaScript files currently linked by the homepage of the [Ministry of Habous and Islamic Affairs](https://www.habous.gov.ma/). The service treats the Ministry site as the authority, validates the downloaded data, and exposes the Ministry's time strings unchanged. This is an unofficial technical interface over public pages, not an official Ministry API.

The ministry may change the page, script filenames, JSON shape, city list, or publishing schedule without notice. If parsing/validation fails, the API reports an upstream error (or serves the last valid in-memory snapshot); it does not fabricate data or calculate substitute times. Available historical/future dates are limited to monthly files the official homepage currently links.

The current public data files contain Gregorian dates and prayer times. They do not contain the full Hijri date structure returned by the original scraper, so this API explicitly returns `hijri: null` instead of reusing a hard-coded Hijri year.

## City names and identifiers

The upstream project [`creskopper/habous-prayer-times-api`](https://github.com/creskopper/habous-prayer-times-api) published a 191-entry mapping of Habous city IDs to Arabic and French names. That factual mapping is retained in `data/cities.json`, with its original city IDs and names, and is attributed under the original MIT license. Live IDs and Arabic names are read from current official prayer schedule files; legacy French aliases are used only where the ID and Arabic name still match. Unknown French aliases fall back to the official Arabic name.

The Ministry's current list may not have the same count or ordering as the old dataset. IDs from a current month file take precedence. Do not assume a city ID will remain permanently assigned; resolve IDs from `/api/v1/available-cities`.

## Terms and attribution

The ministry's data is reproduced for prayer-time reference with attribution and no claim of official endorsement. Respect the Ministry website's terms, applicable law, and reasonable request limits. The original community API code and mapping remain under the MIT terms in [LICENSE](LICENSE).
