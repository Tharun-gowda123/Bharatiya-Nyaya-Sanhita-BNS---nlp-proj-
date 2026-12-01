# Recovery verification, 1 December 2026

Python 3.12 on Windows. The existing Phase 01 entry point and health route were retained.

| Check | Observed result |
|---|---|
| python -m unittest discover -v | 15 discovered, 12 passed, 3 opt-in checks skipped |
| Real Uvicorn requests | GET /health and GET /docs both returned HTTP 200 over loopback |
| python -m scripts.dataset check-bundle | 358 consecutive records. Document hash, page-file hashes, headings and source spans passed |
| python -m compileall -q app scripts migrations tests | Passed |
| Real browser PDF test, separately enabled | Failed. Chrome's crash-handler process could not start under the execution host. The endpoint returned 503. Edge also failed to render. No PDF success or Hindi PDF visual verification is claimed. |
| Real PostgreSQL migration, SQL execution and transactions | Pending. No database connection, local PostgreSQL server or pgvector deployment available |
| Real encoder, semantic accuracy and Hindi/Hinglish model quality | Pending. Required packages and model weights unavailable. Package installation found no accessible distributions in this environment. |
| Production LLM response quality | Pending. No configured provider credentials |
| Official IPC mapping and IL-TUR evaluation | Pending receipt of those sources |

The 12 passing tests cover application paths and docs, corpus boundaries, invalid incidents, missing services, CORS, PostgreSQL DDL compilation for all six ORM models, evidence checks/ranking, absent mappings, source notes, query adapter construction, Hindi/Hinglish provider contracts, and an incident-through-complaint workflow. That workflow uses the actual FastAPI routes, source corpus, schema validation, ranking, complaint composition and edit logic, with test doubles for persistence, candidate search and model responses. It does not measure semantic or legal accuracy.

## Files

- app/health.py and app/__init__.py were recovered intact.
- app/api.py, app/letters.py, migrations/env.py, migrations/versions/0001_foundation.py and alembic.ini were recovered.
- app/main.py, config.py, contracts.py, corpus.py, intelligence.py and store.py were integrated or corrected. Section spans and their checksums were updated in data/bns.
- scripts/dataset.py, tests/test_backend.py, tests/test_integrations.py, their package initializers and this report were added. README.md, requirements.txt and .env.example were updated.
- data/bns retains the supplied PDF, all 112 extracted page texts, section-span manifest and checksums. No IPC statutes or mappings were added.
