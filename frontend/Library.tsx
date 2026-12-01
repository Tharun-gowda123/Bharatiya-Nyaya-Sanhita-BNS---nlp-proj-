import { useCallback, useEffect, useState } from "react";
import {
  Link,
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  LibraryBig,
  Search,
} from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import {
  api,
  mappingLabel,
  pageLabel,
  type Mapping,
  type Provision,
} from "./data";
import "./library.css";

const PAGE_SIZE = 20;

type ReadState<T> =
  | { key: string; status: "loading" }
  | { key: string; status: "ready"; value: T }
  | { key: string; status: "failed"; message: string };

function useRead<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<ReadState<T>>({ key, status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    setState({ key, status: "loading" });
    load(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted)
          setState({ key, status: "ready", value });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setState({
            key,
            status: "failed",
            message:
              error instanceof Error
                ? error.message
                : "The request failed. Please try again.",
          });
      });
    return () => controller.abort();
  }, [key, load, attempt]);
  return {
    state: state.key === key ? state : ({ key, status: "loading" } as const),
    retry: () => setAttempt((value) => value + 1),
  };
}

function ReadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="law-notice" role="alert">
      <p>{message}</p>
      <button type="button" className="law-tool" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

export function MappingPanel({ mapping }: { mapping: Mapping }) {
  return (
    <section className="law-mapping" aria-label="IPC mapping">
      <h3>IPC mapping</h3>
      <p className="law-status">{mappingLabel(mapping.status)}</p>
      {mapping.entries?.map((entry, i) => (
        <div className="law-mapping-entry" key={i}>
          {entry.ipc_number && <strong>IPC section {entry.ipc_number}</strong>}
          {entry.relation && <p>{entry.relation}</p>}
          {entry.quote && <blockquote>{entry.quote}</blockquote>}
          {entry.source && (
            <p className="law-meta">
              {typeof entry.source === "string"
                ? entry.source
                : [
                    entry.source.document,
                    entry.source.edition,
                    pageLabel(entry.source),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
            </p>
          )}
        </div>
      ))}
    </section>
  );
}

export function StatuteReader({ section }: { section: Provision }) {
  const { source } = section;
  return (
    <article
      className="law-document"
      aria-label={`Original text of ${section.act} section ${section.number}`}
    >
      <div className="law-doc-type">
        <BookOpen size={17} aria-hidden="true" /> Original statutory text
      </div>
      <header className="law-doc-head">
        <span className="law-section-label">
          {section.act} · Section {section.number}
        </span>
        <h2>{section.title}</h2>
      </header>
      <div className="law-original">{section.original_text}</div>
      <footer className="law-citation">
        <h3>
          <FileText size={17} aria-hidden="true" /> Source citation
        </h3>
        <dl>
          <dt>Document</dt>
          <dd>{source.document}</dd>
          <dt>Edition</dt>
          <dd>{source.edition}</dd>
          <dt>Physical pages</dt>
          <dd>{pageLabel(source)}</dd>
        </dl>
        {source.sha256 && (
          <details>
            <summary>Document fingerprint</summary>
            <code>{source.sha256}</code>
          </details>
        )}
        {!!section.source_notes?.length && (
          <div className="law-notes">
            <h3>Source notes</h3>
            {section.source_notes.map((note, i) => (
              <p key={i}>
                <strong>Page {note.page}</strong> · {note.text}
              </p>
            ))}
          </div>
        )}
      </footer>
    </article>
  );
}

function SectionMapping({ id }: { id: number }) {
  const load = useCallback(
    (signal: AbortSignal) => api.mapping(id, signal),
    [id],
  );
  const { state, retry } = useRead(String(id), load);
  if (state.status === "ready") return <MappingPanel mapping={state.value} />;
  return (
    <div className="law-mapping">
      <h3>IPC mapping</h3>
      {state.status === "failed" ? (
        <ReadError message={state.message} retry={retry} />
      ) : (
        <p role="status">Loading mapping evidence…</p>
      )}
    </div>
  );
}

function SectionContent({ id }: { id: number }) {
  const load = useCallback(
    (signal: AbortSignal) => api.section(id, signal),
    [id],
  );
  const { state, retry } = useRead(String(id), load);
  if (state.status === "failed")
    return <ReadError message={state.message} retry={retry} />;
  if (state.status === "loading")
    return (
      <p className="law-loading" role="status">
        Loading statutory text…
      </p>
    );
  return (
    <>
      <StatuteReader section={state.value} />
      {state.value.act === "BNS" && <SectionMapping id={state.value.id} />}
    </>
  );
}

export function SectionPage() {
  const { id = "" } = useParams();
  const location = useLocation();
  const backSearch: unknown = location.state?.librarySearch;
  const valid = /^\d+$/.test(id) && Number.isSafeInteger(Number(id));
  return (
    <div className="law-page law-detail">
      <Link
        className="law-back"
        to={{
          pathname: "/library",
          search: typeof backSearch === "string" ? backSearch : "",
        }}
      >
        <ChevronLeft size={17} aria-hidden="true" /> Legal sections
      </Link>
      <h1>Statute reader</h1>
      {valid ? (
        <SectionContent id={Number(id)} />
      ) : (
        <p role="alert" className="law-notice">
          This section link has an invalid record ID. Return to Legal sections
          to find the provision.
        </p>
      )}
    </div>
  );
}

export function Library() {
  const [params, setParams] = useSearchParams();
  const reducedMotion = useReducedMotion();
  const act = params.get("act") === "IPC" ? "IPC" : "BNS";
  const requestedOffset = Number(params.get("offset"));
  const offset =
    Number.isSafeInteger(requestedOffset) && requestedOffset >= 0
      ? requestedOffset
      : 0;
  const query = params.get("q") || "";
  const load = useCallback(
    (signal: AbortSignal) => api.sections(act, PAGE_SIZE, offset, signal),
    [act, offset],
  );
  const { state, retry } = useRead(`${act}/${offset}`, load);
  const page = state.status === "ready" ? state.value : [];
  const normalized = query.trim().toLocaleLowerCase();
  const matches = page.filter((section) =>
    `${section.number} ${section.title}`
      .toLocaleLowerCase()
      .includes(normalized),
  );
  const changePage = (next: number) => setParams({ act, offset: String(next) });
  function filter(value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set("q", value);
    else next.delete("q");
    setParams(next, { replace: true });
  }
  return (
    <div className="law-page">
      <header className="law-heading">
        <h1>Legal sections</h1>
        <p>Browse provisions and read their original statutory text.</p>
      </header>
      <section className="law-shelf" aria-label="Statute library">
        <div className="law-toolbar">
          <div className="law-acts" role="group" aria-label="Select act">
            {(["BNS", "IPC"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={act === value}
                onClick={() => setParams({ act: value })}
              >
                {value}
              </button>
            ))}
          </div>
          <label className="law-filter">
            <Search aria-hidden="true" size={16} />
            <input
              aria-label="Filter this page by section number or title"
              placeholder="Filter this page"
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
          </label>
        </div>
        <div className="law-list-title">
          <LibraryBig size={21} aria-hidden="true" />
          <h2>
            {act === "BNS" ? "Bharatiya Nyaya Sanhita" : "Indian Penal Code"}
          </h2>
        </div>
        {state.status === "loading" ? (
          <p role="status" className="law-loading">
            Loading provisions…
          </p>
        ) : state.status === "failed" ? (
          <ReadError message={state.message} retry={retry} />
        ) : !page.length ? (
          <div className="law-empty">
            <BookOpen aria-hidden="true" />
            <h3>
              {offset ? "End of the list" : `No ${act} sections available`}
            </h3>
            <p>
              {offset
                ? "Return to the previous page to continue browsing."
                : `The connected backend returned no ${act} provisions.`}
            </p>
          </div>
        ) : !matches.length ? (
          <div className="law-empty">
            <Search aria-hidden="true" />
            <h3>No matches on this page</h3>
            <button className="law-tool" onClick={() => filter("")}>
              Clear filter
            </button>
          </div>
        ) : (
          <motion.ul
            className="law-list"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.16 }}
          >
            {matches.map((section) => (
              <li key={section.id}>
                <Link
                  to={`/library/${section.id}`}
                  state={{ librarySearch: params.toString() }}
                >
                  <span className="law-list-number">
                    Section {section.number}
                  </span>
                  <span>{section.title}</span>
                  <ChevronRight size={17} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </motion.ul>
        )}
        <div className="law-pagination">
          <span className="law-meta">
            {page.length
              ? `Records ${offset + 1}–${offset + page.length}`
              : `Page ${Math.floor(offset / PAGE_SIZE) + 1}`}
          </span>
          <div>
            <button
              className="law-tool"
              disabled={offset === 0}
              onClick={() => changePage(Math.max(0, offset - PAGE_SIZE))}
            >
              Previous
            </button>
            <button
              className="law-tool"
              disabled={page.length < PAGE_SIZE}
              onClick={() => changePage(offset + PAGE_SIZE)}
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
