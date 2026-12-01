import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createBrowserRouter,
  RouterProvider,
  Link,
  NavLink,
  Outlet,
  useLocation,
} from "react-router-dom";
import {
  Scale,
  PanelsTopLeft,
  PenLine,
  BookOpen,
  History,
  FolderOpen,
  FileText,
  Layers,
  Clock3,
  Menu,
  X,
  Bookmark,
  Library as LibraryIcon,
} from "lucide-react";
import { MotionConfig, motion } from "framer-motion";
import { Intake, Results, Editor } from "./Casework";
import { Library, SectionPage } from "./Library";
import { useRecords, forget, clearRecords } from "./data";
import "./style.css";
const nav = [
  { path: "/", name: "Dashboard", icon: PanelsTopLeft },
  { path: "/analyze", name: "Analyze an incident", icon: PenLine },
  { path: "/library", name: "Legal sections", icon: BookOpen },
  { path: "/history", name: "Session history", icon: History },
];
function Shell() {
  const { pathname } = useLocation(),
    [open, setOpen] = useState(false);
  const menuButton = React.useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        menuButton.current?.focus();
      }
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open]);
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);
  const title =
    nav.find((n) =>
      n.path === "/" ? pathname === "/" : pathname.startsWith(n.path),
    )?.name ??
    (pathname.startsWith("/drafts") ? "Complaint draft" : "Incident analysis");
  return (
    <MotionConfig reducedMotion="user">
      <a href="#content" className="skip">
        Skip to content
      </a>
      <aside className="rail">
        <Link className="brand" to="/">
          <span className="seal">
            <Scale />
          </span>
          <span>
            <strong>BNS</strong>
            <small>Legal Assistant</small>
          </span>
        </Link>
        <button
          className="mobile-toggle"
          ref={menuButton}
          aria-expanded={open}
          aria-controls="workspace-nav"
          aria-label="Toggle navigation"
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav id="workspace-nav" className={open ? "open" : ""}>
          <span className="rail-label">WORKSPACE</span>
          {nav.map((n) => (
            <NavLink end={n.path === "/"} to={n.path} key={n.path}>
              <n.icon size={19} />
              {n.name}
            </NavLink>
          ))}
        </nav>
        <div className="rail-foot">
          <Bookmark size={17} /> Bharatiya Nyaya Sanhita
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <span>Workspace</span>
          <span aria-hidden="true">/</span>
          <b>{title}</b>
        </header>
        <main id="content" tabIndex={-1}>
          <motion.div
            key={pathname}
            initial={{ opacity: 0.75 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.16 }}
          >
            <Outlet />
          </motion.div>
        </main>
      </div>
    </MotionConfig>
  );
}
function Records({ all = false }: { all?: boolean }) {
  const rows = useRecords(),
    list = all ? rows : rows.slice(0, 3);
  return (
    <section className="records">
      <div className="section-head">
        <h2>{all ? "Session records" : "Recent activity"}</h2>
        {!all && <Link to="/history">View history</Link>}
      </div>
      {list.length ? (
        list.map((r) => (
          <article className="record" key={r.id}>
            <FileText />
            <div>
              <Link to={"/incidents/" + r.id}>
                Incident {r.id.slice(0, 8)}
              </Link>
              <small>
                Local session activity · {new Date(r.activity).toLocaleString()}
              </small>
            </div>
            {r.draftId && (
              <Link to={"/drafts/" + r.draftId}>Continue draft</Link>
            )}
            {all && <button onClick={() => forget(r.id)}>Forget</button>}
          </article>
        ))
      ) : (
        <div className="empty">
          <span>
            <FolderOpen />
          </span>
          <div>
            <strong>No session activity yet</strong>
            <p>
              Your analyzed incidents and complaint drafts will appear here.
            </p>
          </div>
        </div>
      )}
      {all && rows.length > 0 && (
        <button
          className="outline"
          onClick={() => {
            if (
              window.confirm(
                "Remove all access records from this tab? The server records are retained.",
              )
            )
              clearRecords();
          }}
        >
          Clear session history
        </button>
      )}
    </section>
  );
}
function Dashboard() {
  return (
    <>
      <div className="heading">
        <h1>Workspace overview</h1>
        <p>Review an incident, consult the statute, and prepare a complaint.</p>
      </div>
      <div className="cards">
        <section className="lead">
          <div className="folio" aria-hidden="true">
            <div />
            <div />
            <div />
            <Scale />
          </div>
          <span className="feature-icon">
            <PenLine />
          </span>
          <h2>Incident analysis</h2>
          <p>
            Describe what happened in your own words to review potentially
            relevant BNS provisions.
          </p>
          <Link className="light-button" to="/analyze">
            <PenLine size={17} />
            Analyze an incident
          </Link>
        </section>
        <section className="library-card">
          <span className="feature-icon">
            <LibraryIcon />
          </span>
          <h2>Statute library</h2>
          <p>
            Read original legal provisions alongside their editions, page
            references, and source notes.
          </p>
          <Link className="outline" to="/library">
            <BookOpen size={17} />
            Browse legal sections
          </Link>
        </section>
      </div>
      <Records />
      <section className="workflow">
        <h2>From account to complaint</h2>
        <div>
          {[
            [
              PenLine,
              "Describe the incident",
              "Write in English, Hindi, or Hinglish.",
            ],
            [
              Layers,
              "Review the evidence",
              "Compare suggestions with the statute.",
            ],
            [
              FileText,
              "Prepare a draft",
              "Edit the complaint before exporting.",
            ],
          ].map(([Icon, title, sub]) => {
            const I = Icon as typeof Clock3;
            return (
              <article key={String(title)}>
                <I />
                <strong>{String(title)}</strong>
                <p>{String(sub)}</p>
              </article>
            );
          })}
        </div>
      </section>
    </>
  );
}
function HistoryPage() {
  return (
    <>
      <div className="heading">
        <h1>Session history</h1>
        <p>
          Reopen work from this tab. Forgetting an item removes its local access
          record. The server keeps the incident and draft.
        </p>
      </div>
      <Records all />
    </>
  );
}
const router = createBrowserRouter([
  {
    element: <Shell />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: "analyze", element: <Intake /> },
      { path: "incidents/:id", element: <Results /> },
      { path: "drafts/:id", element: <Editor /> },
      { path: "library", element: <Library /> },
      { path: "library/:id", element: <SectionPage /> },
      { path: "history", element: <HistoryPage /> },
      {
        path: "*",
        element: (
          <>
            <h1>Page unavailable</h1>
            <Link to="/">Return to dashboard</Link>
          </>
        ),
      },
    ],
  },
]);
createRoot(document.getElementById("root")!).render(
  <RouterProvider router={router} />,
);
