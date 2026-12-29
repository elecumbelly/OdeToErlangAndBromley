# TODO - OdeToErlangAndBromley

**Status:** Build/tests passing (673 unit + 109 Playwright), version 0.2.3. All items tracked before 2026-12-29 shipped.

**Open items:**

Found on 2026-12-29:

- The older Advanced screens (Multi-Channel, Compare Models, Reverse Calc, parts of Simulation and Educational) still have fixed white panels, which look out of place in dark mode. Some of their classes name colours that no longer exist: `primary-*`, `purple`, and `success-*`, `warning-*` and `error-*` in `ui/StatusBadge.tsx`.
- The grey of small labels (`--color-text-muted`) has a contrast of 3.9 to 4.3 on light backgrounds; 4.5 is the usual minimum. The amber warnings in light mode are at 2.1 to 2.6.
- Historical Analysis names the dates of all records, also when the range is "Last 30 Days".
- Imported rows can't be removed in the app, and there is no way to start afresh (`resetDatabase()` isn't called anywhere). A corrected file is added to the rows of the first one.
- Two open pages of the app overwrite each other's data, because each saves its whole copy of the database.
- A save that fails, for example because the storage is full, only shows in the browser's console. The import still says "Data Saved to Database!".
- A stored database that can't be read gives "DB ERROR" on every visit until a good backup is restored on the Export screen. A backup with an unknown version number is accepted.
- If no day in a file is above 12, dates like 03/04/2025 are read as month first.
- Numbers with a space or a point as thousands separator (2 400 or 2.400) are read as 2. With a decimal comma, 245,333 is read as 245333, also in files separated by semicolons.
- While "Sync with assumptions" is on, which is the default, a typed handling time goes back to the campaign's default as soon as the calculator is opened again.
- `autoSelectMethod`, `forecastWithMovingAverage`, `forecastWithExponentialSmoothing` and `forecastWithRegression` in `advancedForecasting.ts` are no longer used by any screen.
- A row that is repeated within one file counts twice, without a message. Rows of a second queue with the same values as rows already in the campaign are skipped; the message only gives their number.
- After importing a file again, the summary still shows its full volume next to "Rows Saved 0", and "Avg SL 0%" when the file has no service level.
- The front page keeps saying "Calculating your staffing requirement…" for volumes above 100,000, next to the message about the limit, and a click on its field labels opens the explanation, not the field.
- No automated test opens a database saved by an earlier version. It was tried by hand on 2026-12-29 with 12 past formats.

The 2026-05-17 burn-down cleared the earlier backlog:

- Mobile chrome overflow at phone widths — fixed in `src/App.tsx` (header `flex-wrap` + tab-nav `overflow-x-auto` parent + sub-tab-nav same pattern); regression-locked by the viewport tests in `e2e/mobile-viewports.spec.ts`.
- Playwright E2E coverage — covering calculator happy path, CSV import (sample-data route), CSV export download, DB sqlite backup download, plus 3×3 viewport sweep (landing / advanced calculator / dashboard).
- Dashboard recharts 3 mobile QA — covered by 3 dashboard viewport tests; no overflows under recharts 3 defaults.
- `eslint-plugin-react-hooks` upgraded to 7.1.1 — the five new strictness rules (`purity`, `refs`, `set-state-in-effect`, `preserve-manual-memoization`, `immutability`) are explicitly disabled in `eslint.config.js` with per-rule rationale referencing the codebase patterns they flag. Canonical `rules-of-hooks` and `exhaustive-deps` remain enforced.

**Deliberately deferred (low value):**

- Tailwind 4 native `@theme` migration — attempted, reverted. The CSS in `index.css` uses runtime-themed `--color-bg-base` etc., which requires `@theme inline` + matching value declarations to register the utilities under v4. The dual-theme (`html` / `html.light`) variable swap is fragile to migrate; the current `@config "../tailwind.config.js"` directive is a fully supported v4 path and the JS config is the canonical source of truth. Worth revisiting only if/when tailwind 4 publishes clearer dual-theme migration guidance.

**Security audit (2026-12-29):** `pnpm audit` finds no known vulnerabilities, dev tooling included. `workbox-build` still asks for an old `glob`, so `pnpm.overrides` in `odetoerlang/package.json` lifts it to 14. ESLint 9 no longer gets updates.

Update this file only when new work is identified.
