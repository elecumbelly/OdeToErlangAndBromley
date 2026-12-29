# AGENTS.md - Quick Context

Contact center calculator (React/TS/Vite) with Erlang B/C/A math. Browser-only (sql.js + IndexedDB). App lives in `odetoerlang/`.

Essentials:
- Keep math correct; run tests (`pnpm test`) after changes.
- DB schema: `src/lib/database/schema.sql`; when changing the schema, bump the version in `initDatabase.ts` and the label at the top of `schema.sql`.
- Main logic: `src/lib/calculations/erlangEngine.ts`; state: `src/store/`.

AI helper notes: read before edit, avoid over-engineering, keep docs lean. Tests are required for functional changes. No emojis.
