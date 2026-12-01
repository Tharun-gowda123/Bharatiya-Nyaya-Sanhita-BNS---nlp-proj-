# BNS Legal Assistant

A React and TypeScript workspace for describing an incident, comparing suggested BNS provisions with their source text, and drafting a police complaint. The browser communicates with FastAPI.

## Run locally

Use Node.js 22 and npm. From this frontend directory, run

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173. Vite requires port 5173 so its origin stays within the known development CORS configuration. The default API origin is http://127.0.0.1:8001. To choose another origin, copy `.env.example` to `.env.local`, set `VITE_API_BASE_URL`, and restart Vite. All Vite settings are public.

Before sending an account, the client checks the configured origin’s `/openapi.json` for the nine Phase 02 operations. A health-only instance produces a diagnostic. A write request that times out may still have reached the server. Retrying is a user action.

## Build and test

```sh
npm run build
npm test
npx playwright install chromium
npx playwright test
```

The build type-checks the project and writes the static app to `dist/`. A production static host must serve `index.html` for application routes. Vitest covers the API layer, intake, results, statutory sources and draft revision recovery. Playwright loads the built files directly into Chromium with test-only API responses. Rebuild before browser testing. Set `BNS_TEST_BROWSER` to an installed Chrome or Edge executable to use it instead of downloading Chromium. With the default API offline, set `BNS_CHECK_OFFLINE=1` to enable the additional real connection-error check.

## Session access

The dashboard and history use this tab’s successful operations. Session storage holds identifiers, incident tokens, and local activity times scoped to the API origin. Narrative text and complaint bodies are retrieved from FastAPI. Forgetting an item removes local access. Reopening it requires its originating token.

The library filters the current page by title or statutory number and opens source records using database IDs. Draft saves use the loaded revision. A conflict opens a comparison with the latest saved letter. PDF export downloads the authenticated backend response after any pending edits are saved.

## Verification in the supplied workspace

The production build passed. Twenty-eight automated API and component tests and six Chromium checks passed. Four browser checks exercised 360, 768, 1024, and 1440 px layouts. The browser journey exercised a download, refresh, and clearing session access using fixtures. The offline library check used the configured API origin without intercepting its response.

Neither local port 8000 nor 8001 supplied an OpenAPI document during verification. Live schema compatibility, provider analysis, database reads, complaint writes and PDF rendering still require a reachable Phase 02 instance.
