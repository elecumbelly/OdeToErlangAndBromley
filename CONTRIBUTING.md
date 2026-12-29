# Contributing to OdeToErlangAndBromley

We welcome contributions! Here is how to get started.

## 🛠️ Development Setup

1.  **Clone:** `git clone ...`
2.  **Install:** `pnpm install` (Node 22.22.1+ or 24+, pnpm 10+)
3.  **Dev Server:** `pnpm dev` (http://localhost:5173)
4.  **Test:** `pnpm test`

## 🔄 Workflow

1.  **Branch:** Create a feature branch (`feature/my-feature` or `fix/my-bug`).
2.  **Code:** Write clean, typed code.
3.  **Verify:** Run `pnpm run check` in `odetoerlang/` **before** pushing.
4.  **Commit:** Use conventional commits (e.g., `feat: add erlang b model`).
5.  **PR:** Open a Pull Request against `main`.

## 📏 Standards

### TypeScript
-   **Strictness:** No `any`. All types defined in `src/types/` or local interfaces.
-   **Strict flags on:** `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` are enabled in `tsconfig.app.json`. Indexed array reads (`arr[i]`) return `T | undefined`; either guard with a length check, use `?? fallback`, or assert with `arr[i]!` when the index is provably in-bounds. Optional properties cannot be assigned `undefined` — leave the key off or widen the type to `T | undefined`.
-   **Naming:** `PascalCase` for components, `camelCase` for functions.
-   **State:** Use Zustand for global state (`src/store/`), React state for local.

### Mathematical Accuracy
-   **Validation:** New formulas MUST be validated against published tables or academic papers.
-   **Tests:** Add unit tests in `src/lib/calculations/*.test.ts`.
-   **Documentation:** Update `docs/FORMULAS.md` if you change the math.

### Database
-   **Schema:** Modify `src/lib/database/schema.sql`, bump `CURRENT_SCHEMA_VERSION` in `initDatabase.ts` and give the version label at the top of `schema.sql` the same number. If the two differ, saved databases can't be opened.
-   **Engine:** After updating `sql.js`, copy `node_modules/sql.js/dist/sql-wasm-browser.wasm` to `public/`. If the two don't match, the front page still looks normal, but the advanced planner has no database. The end-to-end tests catch it; the unit tests don't.
-   **Access:** Use the per-domain modules under `src/lib/database/dataAccess/` (re-exported via `dataAccess.ts`). **Do not** write raw SQL in UI components. Shared helpers (`execToArray`, `getScalar`, `buildUpdateClause`) live in `dataAccess/_shared.ts`.

## 🧪 Checks
`pnpm run check` runs on your own machine:
-   Linting (`eslint`)
-   Type Checking (`tsc`)
-   Build (`vite build`)
-   Unit Tests (`vitest`)
-   End-to-end Tests (`playwright`)

GitHub runs no checks. It only publishes the site when `main` changes (`.github/workflows/deploy.yml`).

**Rule:** Never merge a broken build.