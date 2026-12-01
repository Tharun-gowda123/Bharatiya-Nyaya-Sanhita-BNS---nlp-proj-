# BNS Legal Assistant backend

## Run locally on Windows

From the project root, use PowerShell with Python 3.12 installed.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

Copy the example once. The server also starts with defaults if .env is absent. Process environment variables override backend/.env. Set CORS_ORIGINS to comma-separated frontend origins, including scheme and port. An empty value disables cross-origin access. Restart after settings changes.

## Verify

```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
Start-Process http://127.0.0.1:8000/docs
```

Health returns HTTP 200 with `{"status":"ok"}` and measures process liveness. Swagger UI uses /openapi.json. ReDoc is available at /redoc. Uvicorn provides access and exception logs. Unexpected exceptions return a generic JSON error.

## Configure the full workflow

1. Open **Connect** in your Supabase project. Copy the direct PostgreSQL URI. Direct access needs IPv6 or an IPv4-enabled project. This backend uses a session search path. Use a direct connection for migrations. Change the URI prefix to `postgresql+psycopg://`, percent-encode password special characters, and append `?sslmode=require` (or use `verify-full` with the appropriate root certificate). Put the URI in backend/.env as DATABASE_URL. Keep bns_private outside Supabase's exposed API schemas.
2. Use a role allowed to create the private schema for the initial migration. Enable the vector extension in the extensions schema or allow the migration to create it. A runtime role needs USAGE on bns_private and extensions, SELECT on the legal tables, INSERT/SELECT on incident and complaint, and UPDATE on complaint. Keep schema changes and dataset imports under operator control.
3. Set LLM_BASE_URL, LLM_MODEL and LLM_API_KEY for an OpenAI-compatible chat provider with JSON-object responses. The provider receives the incident narrative and selected statutory passages. Use an approved provider for personal information. A missing model/key returns HTTP 503. Invalid model output or unverifiable quotes return 502.
4. Set EMBEDDING_REVISION to a full commit SHA for the model below. Both the indexer and API need the same revision. The following command prints a revision for you to copy into .env. The first model load requires access to Hugging Face or an already populated cache.

```powershell
(Invoke-RestMethod 'https://huggingface.co/api/models/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2').sha
```

5. Set PDF_BROWSER to the installed Chrome/Chromium executable. The server process must be able to launch it headlessly and write to a temporary directory. Install a Devanagari font such as Nirmala UI or Noto Sans Devanagari for Hindi. A failed renderer returns 503.
6. Run these commands from backend after installing requirements. The first three database commands can be rerun. Rebuilding the vector index replaces it in a single transaction.

```powershell
.\.venv\Scripts\python.exe -m scripts.dataset check-bundle
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m scripts.dataset load-bns
.\.venv\Scripts\python.exe -m scripts.dataset index
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

## API

All application paths below have the prefix /api/v1. The public section ID is a database identifier. Read the statutory number from the separate number field.

| Method and path | Request or behavior |
|---|---|
| POST /incidents/analyze | JSON object with description (8–6000 characters). Returns 201 with original, analysis, id, and access_token. |
| GET /incidents/{incident_id} | Read the saved analysis with its bearer token. |
| GET /legal/sections | Browse by act (BNS or IPC), limit (1–100) and offset. |
| GET /legal/sections/{section_id} | Read the section, source document, hash, physical pages and available source notes. |
| GET /legal/sections/{section_id}/ipc-mapping | Returns mapped, no_direct_equivalent or source_unavailable. |
| POST /complaints/generate | Send incident_id and its bearer token. Returns an editable draft and revision. |
| GET /complaints/{complaint_id} | Read a draft with the originating incident's token. |
| PUT /complaints/{complaint_id} | Send body and current revision. HTTP 409 indicates a concurrent edit; retrieve the latest draft before retrying. |
| GET /complaints/{complaint_id}/pdf | Download the current draft as application/pdf with the same token. |

Use the token in the Authorization header as Bearer followed by a space and the returned token. It grants access to that incident and its drafts. Store it privately. Configure authentication, request-rate controls and retention policy for the intended audience before public rollout.

## Processing and storage

The LLM identifies English, Hindi or Hinglish and extracts facts, keywords, entities and chronology. The server checks fact, entity and chronology quotes against the unchanged input. The multilingual Sentence Transformer encodes the query and overlapping BNS passages. PostgreSQL performs exact cosine search across the indexed passages, choosing the closest passage per section and the first 12 distinct sections. The assessment stage checks cited conditions against incident evidence. Ranking excludes contradictions, prefers a higher fraction of supported assessed conditions, and breaks ties by supported count and semantic order. Responses contain up to three candidates, uncertainty, and separate source text. Model omissions and interpretation errors remain possible. The score has no probability interpretation.

Database tables are source, section, passage, mapping, incident and complaint. The source digest identifies a document edition. Section uniqueness is enforced on act and section number. Passage rows carry a model revision and 384-dimensional vector. Mapping records carry page-specific evidence separately from retrieval. Draft updates lock the record and check its revision. Only a digest of the incident token is stored.

## Source audit and later imports

The included a202345.pdf has 112 physical pages. Pages 1–15 cover front matter and the arrangement of sections. Sections 1–358 occupy pages 16–111. Page 112 contains the Statement of Objects and Reasons. The bundle preserves the PDF, page text, SHA-256 hashes and source spans. Recovery removed 22 topical headings from preceding sections. The commencement footnote on page 16 is exposed separately for sections 1 and 106. The source is the supplied 6 October 2025 edition. Structural checks and spot review do not establish current applicability or legal certification.

The IPC reference, official mapping and IL-TUR evaluation data were absent. Empty mapping evidence yields source_unavailable. Unmapped entries require explicit source evidence validated by an operator. The importer never derives equivalence from textual similarity.

For a new source, run `python -m scripts.dataset extract SOURCE.pdf pages.json`. Inspect every reported unreadable page and check page boundaries against the PDF. Prepare a UTF-8 JSON manifest with sha256, edition, reviewer, kind (IPC, BNS or mapping) and records. Section records have number, title and spans. Each span is [physical_page, start_character, exclusive_end_character] within the extracted page string. Page numbering starts at one. For an unreadable page, reviewed_ocr may supply a manually verified transcription keyed by page number. Keep the original PDF, reviewed manifest and extraction together for audit.

For a verified official mapping use one record per relation with bns_number, ipc_number, relation, page and an exact quote of the relevant table entry. For an explicit no_direct_equivalent entry use null for ipc_number and supply the table's unmapped_marker. Verify the official source, table column order and meaning of any legend before setting official_mapping_verified to true in the manifest. Only then run `python -m scripts.dataset import-reviewed SOURCE.pdf manifest.json`. Conflict checks reject incompatible duplicates and roll back the transaction. Reindex after a BNS corpus change. Ingestion is available through the operator CLI.

## Tests

Run `python -m unittest discover -v` from backend. Local tests exercise ASGI routes, the real bundled corpus, schemas and ranking logic. Test doubles isolate the database and model provider in the workflow test.

Set TEST_DATABASE_URL to an empty disposable PostgreSQL database with pgvector to run the migration and ingestion integration test. It refuses a database with an existing bns_private schema and leaves its test data for inspection. For the full provider workflow set TEST_LIVE_WORKFLOW=1 in addition, configure the LLM and model revision, and set PDF_BROWSER. TEST_EMBEDDINGS=1 runs an independent cross-language model test. TEST_PDF_BROWSER selects the executable for the standalone PDF smoke test. See TEST_RESULTS.md for this run's outcomes.

