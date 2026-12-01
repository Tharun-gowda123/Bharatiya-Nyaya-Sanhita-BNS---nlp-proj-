import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useBlocker, useLocation, useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  BookOpen,
  Check,
  Download,
  FilePenLine,
  FileText,
  Languages,
  LoaderCircle,
  PencilLine,
  Save,
} from "lucide-react";
import {
  api,
  ApiError,
  rememberDraft,
  rememberIncident,
  useRecords,
  validateDescription,
  type Draft,
  type Incident,
} from "./data";
import { MappingPanel, StatuteReader } from "./Library";
import "./casework.css";

let latestAnalysis: { key: string; incident: Incident } | undefined;
let revisedAccount = "";
const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "The request could not be completed. Please try again.";
const languageNames: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  hinglish: "Hinglish",
};

function Loading({ children }: { children: ReactNode }) {
  return (
    <span className="cw-inline" role="status">
      <LoaderCircle size={17} className="cw-spin" />
      {children}
    </span>
  );
}

function readValue(value: unknown): ReactNode {
  if (value == null) return null;
  if (Array.isArray(value))
    return (
      <ul>
        {value.map((item, i) => (
          <li key={i}>{readValue(item)}</li>
        ))}
      </ul>
    );
  if (typeof value === "object")
    return (
      <dl>
        {Object.entries(value).map(([key, item]) => (
          <div key={key}>
            <dt>{key.replaceAll("_", " ")}</dt>
            <dd>{readValue(item)}</dd>
          </div>
        ))}
      </dl>
    );
  return String(value);
}

function hasContent(value: unknown) {
  return Array.isArray(value)
    ? value.length > 0
    : typeof value === "object" && value !== null
      ? Object.keys(value).length > 0
      : Boolean(value);
}

/** Keyed state keeps an obsolete read from appearing during a route change. */
function useRecord<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [result, setResult] = useState<{
    key: string;
    data?: T;
    error?: string;
  }>();
  const [attempt, setAttempt] = useState(0);
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    setResult(undefined);
    loader
      .current(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setResult({ key, error: message(error) });
      });
    return () => controller.abort();
  }, [key, attempt]);
  return {
    data: result?.key === key ? result.data : undefined,
    error: result?.key === key ? result.error : undefined,
    retry: () => setAttempt((n) => n + 1),
  };
}

function AccessMessage() {
  return (
    <section className="cw cw-panel">
      <h1>Session access needed</h1>
      <p>
        Open this record in the browser tab where the incident was submitted.
        Its access token is required to reopen it.
      </p>
      <Link to="/history">View session history</Link>
    </section>
  );
}

function ReadStatus({
  error,
  retry,
  title,
}: {
  error?: string;
  retry: () => void;
  title: string;
}) {
  return (
    <section className="cw cw-panel">
      <h1>{title}</h1>
      {error ? (
        <>
          <p role="alert" className="cw-error">
            {error}
          </p>
          <button className="cw-secondary" onClick={retry}>
            Try again
          </button>
        </>
      ) : (
        <Loading>Opening record…</Loading>
      )}
    </section>
  );
}

export function Intake() {
  const [value, setValue] = useState(revisedAccount);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    revisedAccount = "";
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const navigate = useNavigate();
  async function submit(event: FormEvent) {
    event.preventDefault();
    const invalid = validateDescription(value);
    if (invalid) {
      setError(invalid);
      document.getElementById("account")?.focus();
      return;
    }
    if (lock.current) return;
    lock.current = true;
    setError("");
    setPending(true);
    try {
      const incident = await api.analyze(value);
      rememberIncident(incident.id, incident.access_token);
      if (mounted.current) {
        const key = crypto.randomUUID();
        latestAnalysis = { key, incident: { id: incident.id, original: incident.original, analysis: incident.analysis } };
        navigate("/incidents/" + incident.id, { state: { analysisKey: key } });
      }
    } catch (e) {
      if (mounted.current) setError(message(e));
    } finally {
      lock.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return (
    <div className="cw">
      <header className="cw-head">
        <h1>Analyze an incident</h1>
        <p>Describe what happened in your own words.</p>
      </header>
      <form className="cw-panel cw-intake" onSubmit={submit}>
        <div className="cw-section-title">
          <PencilLine aria-hidden="true" />
          <label htmlFor="account">Your account</label>
        </div>
        <p id="account-help">
          Include when and where it happened, who was involved, and what you
          personally observed.
        </p>
        <textarea
          id="account"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError("");
          }}
          readOnly={pending}
          aria-describedby="account-help account-count account-language"
          aria-invalid={Boolean(error)}
          placeholder="What happened?"
        />
        <div className="cw-meta">
          <span id="account-language" className="cw-inline">
            <Languages size={16} /> English, Hindi or Hinglish
          </span>
          <span id="account-count">
            {Array.from(value).length.toLocaleString()} / 6,000
          </span>
        </div>
        {error && (
          <p className="cw-error" role="alert">
            {error}
          </p>
        )}
        <div className="cw-footer">
          <p>
            Your account will be sent to the backend for AI-assisted analysis.
          </p>
          <button className="cw-primary" disabled={pending}>
            {pending ? (
              <Loading>Analyzing incident…</Loading>
            ) : (
              <>
                <FileText size={17} /> Analyze incident
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

export function Results() {
  const { id = "" } = useParams();
  const record = useRecords().find((item) => item.id === id);
  const location = useLocation();
  const submitted = latestAnalysis && latestAnalysis.key === location.state?.analysisKey &&
    latestAnalysis.incident.id === id ? latestAnalysis.incident : undefined;
  const result = useRecord(record?.token && !submitted ? id : "", (signal) =>
    api.incident(id, record!.token, signal),
  );
  if (!record?.token) return <AccessMessage />;
  const incident = submitted ?? result.data;
  if (!incident)
    return (
      <ReadStatus
        title="Incident analysis"
        error={result.error}
        retry={result.retry}
      />
    );
  return (
    <Analysis
      key={id}
      incident={incident}
      token={record.token}
      draftId={record.draftId}
    />
  );
}

const generating = new Map<string, Promise<Draft>>();
function Analysis({
  incident,
  token,
  draftId,
}: {
  incident: Incident;
  token: string;
  draftId?: string;
}) {
  const { analysis } = incident;
  const summary = analysis.incident;
  const [showOriginal, setOriginal] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const navigate = useNavigate();
  const mounted = useRef(false);
  const reader = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (selected !== null) reader.current?.focus();
  }, [selected]);
  const selectedMatch = analysis.matches.find((m) => m.section.id === selected);
  async function generate() {
    setPending(true);
    setError("");
    try {
      let action = generating.get(incident.id);
      if (!action) {
        action = api
          .generate(incident.id, token)
          .then((draft) => {
            rememberDraft(incident.id, draft.id);
            return draft;
          })
          .finally(() => generating.delete(incident.id));
        generating.set(incident.id, action);
      }
      const draft = await action;
      if (mounted.current) navigate("/drafts/" + draft.id);
    } catch (e) {
      if (mounted.current) setError(message(e));
    } finally {
      if (mounted.current) setPending(false);
    }
  }
  function revise() {
    revisedAccount = incident.original;
    navigate("/analyze");
  }
  return (
    <div className="cw">
      <header className="cw-head">
        <h1>Incident analysis</h1>
        <p>
          Review the suggested provisions against your account and the source
          text.
        </p>
      </header>
      <h2 className="cw-subhead">Suggested provisions</h2>
      <div className={selectedMatch ? "cw-results cw-split" : "cw-results"}>
        <div>
          {analysis.matches.length === 0 && (
            <div className="cw-panel">
              <p>The analysis returned no BNS section matches for this account.</p>
              <p>IPC mappings are shown with each matched BNS section. If your account is incomplete, add what you personally observed and analyze it again.</p>
              <button className="cw-secondary" onClick={revise}>
                Revise account for a new analysis
              </button>
            </div>
          )}
          {analysis.matches.map((m, i) => (
            <motion.article
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18, delay: i * 0.035 }}
              className="cw-panel"
              key={m.section.id}
            >
              <p className="cw-marker">
                {m.section.act} · Section {m.section.number}
              </p>
              <h3>{m.section.title}</h3>
              <p>{m.explanation}</p>
              <MappingPanel mapping={m.ipc_mapping} />
              <button
                className="cw-secondary cw-desktop-read"
                onClick={() => {
                  setSelected(m.section.id);
                  if (selected === m.section.id) reader.current?.focus();
                }}
              >
                <BookOpen size={16} />
                Read statutory text
              </button>
              <Link
                className="cw-secondary cw-mobile-read"
                to={"/library/" + m.section.id}
              >
                <BookOpen size={16} />
                Read statutory text
              </Link>
              <details open>
                <summary>Review evidence ({m.evidence.length})</summary>
                {m.evidence.length === 0 && (
                  <p>No evidence pairs were returned.</p>
                )}
                {m.evidence.map((e, j) => (
                  <div className="cw-evidence" key={j}>
                    <strong className={"cw-status " + e.status}>
                      {e.status}
                    </strong>
                    <h4>Statutory condition</h4>
                    <blockquote>{e.condition_quote}</blockquote>
                    <h4>Incident quotation</h4>
                    {e.incident_quote ? (
                      <blockquote>{e.incident_quote}</blockquote>
                    ) : (
                      <p>No incident quotation supplied.</p>
                    )}
                    <p>{e.explanation}</p>
                  </div>
                ))}
              </details>
            </motion.article>
          ))}
        </div>
        {selectedMatch && (
          <section>
            <h2 ref={reader} tabIndex={-1} className="cw-reader-head">
              Source reader
            </h2>
            <StatuteReader section={selectedMatch.section} />
          </section>
        )}
      </div>
      <section className="cw-panel">
        <div className="cw-row">
          <h2>Your account</h2>
          <span className="cw-chip">
            <Languages size={15} />
            {languageNames[summary.language] || summary.language}
          </span>
        </div>
        <div className="cw-toggle" aria-label="Account view">
          <button
            aria-pressed={!showOriginal}
            onClick={() => setOriginal(false)}
          >
            Structured summary
          </button>
          <button aria-pressed={showOriginal} onClick={() => setOriginal(true)}>
            Original account
          </button>
        </div>
        <p className="cw-text">
          {showOriginal ? incident.original : summary.summary}
        </p>
        {(
          [
            ["Chronology", summary.chronology],
            ["Facts", summary.facts],
            ["Entities", summary.entities],
            ["Tentative categories", summary.categories],
            ["Keywords", summary.keywords],
          ] as const
        )
          .filter(([, v]) => hasContent(v))
          .map(([label, v]) => (
            <details key={label}>
              <summary>{label}</summary>
              {readValue(v)}
            </details>
          ))}
      </section>
      {(analysis.uncertain || hasContent(analysis.limitations)) && (
        <section className="cw-warning">
          <h2>
            {analysis.uncertain
              ? "Some details need review"
              : "Analysis limitations"}
          </h2>
          {readValue(analysis.limitations)}
          {analysis.uncertain && (
            <p>
              Review missing or unclear details before relying on a suggestion.
            </p>
          )}
          {analysis.uncertain && analysis.matches.length > 0 && (
            <button className="cw-secondary" onClick={revise}>
              Revise account for a new analysis
            </button>
          )}
        </section>
      )}
      <section className="cw-panel">
        <h2>Complaint draft</h2>
        <p>Prepare an editable complaint from the account you submitted.</p>
        {error && (
          <p role="alert" className="cw-error">
            {error}
          </p>
        )}
        {draftId ? (
          <Link className="cw-primary" to={"/drafts/" + draftId}>
            <FilePenLine size={17} />
            Open draft
          </Link>
        ) : (
          <button className="cw-primary" onClick={generate} disabled={pending}>
            {pending ? (
              <Loading>Generating draft…</Loading>
            ) : (
              <>
                <FilePenLine size={17} />
                Generate complaint draft
              </>
            )}
          </button>
        )}
      </section>
    </div>
  );
}

export function Editor() {
  const { id = "" } = useParams();
  const record = useRecords().find((item) => item.draftId === id);
  const result = useRecord(record?.token ? id : "", (signal) =>
    api.draft(id, record!.token, signal),
  );
  if (!record?.token) return <AccessMessage />;
  if (!result.data)
    return (
      <ReadStatus
        title="Complaint draft"
        error={result.error}
        retry={result.retry}
      />
    );
  return <Letter key={id} initial={result.data} token={record.token} />;
}

function Letter({ initial, token }: { initial: Draft; token: string }) {
  const [saved, setSaved] = useState(initial);
  const [body, setBody] = useState(initial.body);
  const [latest, setLatest] = useState<Draft | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const dirty = body !== saved.body;
  const blocker = useBlocker(dirty || Boolean(busy));
  const active = useRef(false);
  const reference = useRecord(initial.incident_id, (signal) =>
    api.incident(initial.incident_id, token, signal),
  );
  useEffect(() => {
    if (!dirty && !busy) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);
  async function compare() {
    setError("");
    try {
      setLatest(await api.draft(initial.id, token));
    } catch (e) {
      setError(message(e));
    }
  }
  async function commit(exportPdf: boolean) {
    if (active.current || conflict) return;
    active.current = true;
    setBusy(dirty ? "Saving changes…" : "Preparing PDF…");
    setError("");
    setNotice("");
    try {
      let current = saved;
      if (dirty) {
        current = await api.save(saved.id, body, saved.revision, token);
        setSaved(current);
        setBody(current.body);
        setNotice("Saved revision " + current.revision + ".");
      }
      if (exportPdf) {
        setBusy("Preparing PDF…");
        const blob = await api.pdf(current.id, token);
        const url = URL.createObjectURL(blob);
        try {
          const a = document.createElement("a");
          a.href = url;
          a.download = "complaint-revision-" + current.revision + ".pdf";
          document.body.append(a);
          a.click();
          a.remove();
        } finally {
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
        setNotice("Downloaded PDF of saved revision " + current.revision + ".");
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setConflict(true);
        await compare();
      } else setError(message(e));
    } finally {
      active.current = false;
      setBusy("");
    }
  }
  function resolve(keepMine: boolean) {
    if (!latest) return;
    setSaved(latest);
    if (!keepMine) setBody(latest.body);
    setConflict(false);
    setLatest(null);
    setError("");
    setNotice(
      keepMine
        ? "Your text is ready for review. Save changes to write a new revision."
        : "Loaded the latest saved text.",
    );
  }
  return (
    <div className="cw">
      <header className="cw-head">
        <h1>Complaint draft</h1>
        <p>Review the letter and complete bracketed fields before exporting.</p>
      </header>
      <div className="cw-panel cw-toolbar">
        <span className="cw-chip">Revision {saved.revision}</span>
        <span>{dirty ? "Unsaved edits" : "Saved draft"}</span>
        <div className="cw-actions">
          <button
            className="cw-secondary"
            onClick={() => commit(false)}
            disabled={!dirty || !!busy || conflict}
          >
            <Save size={16} />
            Save changes
          </button>
          <button
            className="cw-primary"
            disabled={!!busy || conflict}
            onClick={() => commit(true)}
          >
            <Download size={16} />
            {dirty ? "Save and export" : "Export PDF"}
          </button>
        </div>
      </div>
      {error && (
        <p className="cw-error" role="alert">
          {error}
        </p>
      )}
      <div role="status" className="cw-notice">
        {busy ? (
          <Loading>{busy}</Loading>
        ) : (
          notice && (
            <span className="cw-inline">
              <Check size={15} />
              {notice}
            </span>
          )
        )}
      </div>
      {conflict && (
        <section className="cw-warning">
          <h2 role="alert">A newer revision was saved</h2>
          <p>
            Your edits are still in the editor. Compare them with the latest
            saved letter before choosing which to keep.
          </p>
          {latest ? (
            <>
              <h3>Saved revision {latest.revision}</h3>
              <div className="cw-compare cw-text">{latest.body}</div>
              <div className="cw-actions">
                <button className="cw-secondary" onClick={() => resolve(true)}>
                  Keep my edits
                </button>
                <button className="cw-secondary" onClick={() => resolve(false)}>
                  Use saved text
                </button>
              </div>
            </>
          ) : (
            <button
              className="cw-secondary"
              disabled={!!busy}
              onClick={compare}
            >
              Load latest revision
            </button>
          )}
        </section>
      )}
      <div className="cw-editor-grid">
        <section className="cw-panel cw-paper">
          <label htmlFor="letter">
            <FilePenLine size={20} />
            Complaint letter
          </label>
          <textarea
            id="letter"
            value={body}
            readOnly={!!busy}
            onChange={(e) => {
              setBody(e.target.value);
              setNotice("");
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "s") {
                e.preventDefault();
                if (dirty) void commit(false);
              }
            }}
          />
        </section>
        <aside className="cw-panel">
          <h2>Incident reference</h2>
          {reference.data ? (
            <>
              <p className="cw-marker">Original account</p>
              <p className="cw-text">{reference.data.original}</p>
              <Link to={"/incidents/" + initial.incident_id}>
                Review analysis
              </Link>
            </>
          ) : reference.error ? (
            <>
              <p role="alert">{reference.error}</p>
              <button className="cw-secondary" onClick={reference.retry}>
                Retry reference
              </button>
            </>
          ) : (
            <Loading>Loading account…</Loading>
          )}
        </aside>
      </div>
      {blocker.state === "blocked" && (
        <LeaveDialog
          busy={Boolean(busy)}
          stay={() => blocker.reset()}
          leave={() => blocker.proceed()}
        />
      )}
    </div>
  );
}

function LeaveDialog({
  busy,
  stay,
  leave,
}: {
  busy: boolean;
  stay: () => void;
  leave: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      className="cw-dialog"
      ref={dialog}
      aria-labelledby="leave-heading"
      onCancel={(e) => {
        e.preventDefault();
        stay();
      }}
    >
      <h2 id="leave-heading">
        {busy ? "An operation is in progress" : "Leave with unsaved edits?"}
      </h2>
      <p>
        {busy
          ? "Wait for the current operation to finish before leaving the editor."
          : "Leaving discards the changes you have made since the last save."}
      </p>
      <div className="cw-actions">
        <button className="cw-primary" onClick={stay} autoFocus>
          Stay in editor
        </button>
        {!busy && (
          <button className="cw-secondary" onClick={leave}>
            Leave editor
          </button>
        )}
      </div>
    </dialog>
  );
}
