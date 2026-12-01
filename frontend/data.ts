import { useSyncExternalStore } from "react";

export type Act = "BNS" | "IPC";
export interface Citation {
  sha256: string;
  document: string;
  edition: string;
  start_page: number;
  end_page: number;
}
export interface Provision {
  id: number;
  act: Act;
  number: string;
  title: string;
  original_text: string;
  source: Citation;
  source_notes?: { page: number; text: string }[] | null;
}
export interface Mapping {
  status:
    | "mapped"
    | "source_unavailable"
    | "no_direct_equivalent"
    | (string & {});
  entries: {
    ipc_number?: string | null;
    relation?: string | null;
    source?: string | Citation | null;
    quote?: string | null;
  }[];
}
export interface Evidence {
  section_id: number;
  condition_quote: string;
  incident_quote: string;
  status: "supported" | "missing" | "contradicted";
  explanation: string;
}
export interface Match {
  section: Provision;
  ipc_mapping: Mapping;
  explanation: string;
  evidence: Evidence[];
}
export interface StructuredIncident {
  language: "en" | "hi" | "hinglish";
  summary: string;
  facts: string[];
  entities: string[];
  keywords: string[];
  categories: string[];
  chronology: string[];
}
export interface Incident {
  id: string;
  original: string;
  analysis: {
    incident: StructuredIncident;
    matches: Match[];
    uncertain: boolean;
    limitations: string[];
  };
}
export interface NewIncident extends Incident {
  access_token: string;
}
export interface Draft {
  id: string;
  incident_id: string;
  body: string;
  revision: number;
}
export const apiOrigin = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8001"
).replace(/\/+$/, "");
const base = "/api/v1";
const pathId = (id: string | number) => encodeURIComponent(id);

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export function validateDescription(text: string): string | null {
  const count = Array.from(text.trim()).length;
  if (count < 8 || count > 6000)
    return "Use between 8 and 6,000 characters to describe what happened.";
  return /\p{L}/u.test(text)
    ? null
    : "Include words describing what happened. English, Hindi and Hinglish are supported.";
}
export function mappingLabel(status: string) {
  switch (status) {
    case "mapped":
      return "IPC mapping available";
    case "no_direct_equivalent":
      return "No direct IPC equivalent";
    case "source_unavailable":
      return "Mapping source unavailable";
    default:
      return "Mapping status unavailable";
  }
}
export function pageLabel(source: Citation) {
  return source.start_page === source.end_page
    ? `p. ${source.start_page}`
    : `pp. ${source.start_page}–${source.end_page}`;
}

function detailMessage(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value
    .map((item) => (typeof item?.msg === "string" ? item.msg : ""))
    .filter(Boolean)
    .join(" ");
}
async function responseError(response: Response, token?: string) {
  const body = await response.json().catch(() => null);
  const raw = detailMessage(body?.detail);
  const detail = (token ? raw.split(token).join("[redacted]") : raw).slice(
    0,
    400,
  );
  switch (response.status) {
    case 401:
      return new ApiError(
        401,
        "Access requires the token from the session where this incident was created.",
      );
    case 404:
      return new ApiError(
        404,
        "This record is unavailable. Check the link or return to session history.",
      );
    case 409:
      return new ApiError(
        409,
        "A newer revision has been saved. Compare it with your edits before saving again.",
      );
    case 422:
      return new ApiError(
        422,
        detail || "Review the submitted fields and try again.",
      );
    case 502:
      return new ApiError(
        502,
        "The analysis provider could not return a usable response. Review your account and try again.",
      );
    case 503: {
      let message = "The service is temporarily unavailable.";
      if (/pdf|render|weasyprint/i.test(detail))
        message =
          "PDF rendering is unavailable. Your saved draft can still be opened.";
      else if (/database|pgvector|index|embedding|postgres/i.test(detail))
        message = "The legal database or search index is unavailable.";
      else if (/provider|configuration|configured|api.?key|llm/i.test(detail))
        message =
          "The analysis provider is unavailable or needs configuration.";
      return new ApiError(503, message);
    }
    default:
      return new ApiError(
        response.status,
        `The server could not complete this request (HTTP ${response.status}). Try again when ready.`,
      );
  }
}

interface Options {
  method?: string;
  body?: object;
  token?: string;
  signal?: AbortSignal;
  pdf?: boolean;
  timeout?: number;
}
async function request<T>(
  path: string,
  { method = "GET", body, token, signal, pdf, timeout = 30000 }: Options = {},
): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, timeout);
  try {
    const headers = new Headers({
      Accept: pdf ? "application/pdf" : "application/json",
    });
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (body) headers.set("Content-Type", "application/json");
    const response = await fetch(apiOrigin + path, {
      method,
      headers,
      body: body && JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
    if (!response.ok) throw await responseError(response, token);
    if (pdf) {
      if (
        response.headers
          .get("Content-Type")
          ?.split(";")[0]
          .trim()
          .toLowerCase() !== "application/pdf"
      ) {
        const body = await response.json().catch(() => null);
        const raw = detailMessage(body?.detail);
        const detail = (
          token ? raw.split(token).join("[redacted]") : raw
        ).slice(0, 400);
        throw new ApiError(
          response.status,
          ["The server returned an unexpected file type.", detail]
            .filter(Boolean)
            .join(" "),
        );
      }
      return (await response.blob()) as T;
    }
    try {
      return (await response.json()) as T;
    } catch (error) {
      if (controller.signal.aborted) throw error;
      throw new ApiError(
        response.status,
        "The server returned an unreadable response. Check the API connection and try again.",
      );
    }
  } catch (error) {
    if (signal?.aborted)
      throw new DOMException("Request cancelled", "AbortError");
    if (controller.signal.aborted)
      throw new ApiError(
        0,
        "The request timed out. Check the connection before trying again.",
      );
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      0,
      `Could not connect to ${apiOrigin}. Check that FastAPI is running and allows this frontend origin, then retry.`,
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}
const operations = [
  ["/incidents/analyze", "post"],
  ["/incidents/{incident_id}", "get"],
  ["/legal/sections", "get"],
  ["/legal/sections/{section_id}", "get"],
  ["/legal/sections/{section_id}/ipc-mapping", "get"],
  ["/complaints/generate", "post"],
  ["/complaints/{complaint_id}", "get"],
  ["/complaints/{complaint_id}", "put"],
  ["/complaints/{complaint_id}/pdf", "get"],
] as const;
async function contract(signal?: AbortSignal) {
  const schema = await request<{
    paths?: Record<string, Record<string, unknown>>;
  }>("/openapi.json", { signal, timeout: 8000 });
  const missing = operations.filter(
    ([path, method]) => !schema?.paths?.[base + path]?.[method],
  );
  if (missing.length) {
    const names = missing
      .map(([path, method]) => `${method.toUpperCase()} ${base + path}`)
      .join(", ");
    throw new ApiError(
      0,
      `The API at ${apiOrigin} is missing Phase 02 routes: ${names}. Set VITE_API_BASE_URL to the Phase 02 server and restart Vite.`,
    );
  }
}
export const api = {
  contract,
  health: (signal?: AbortSignal) =>
    request<{ status: string }>("/health", { signal, timeout: 8000 }),
  async analyze(description: string, signal?: AbortSignal) {
    await contract(signal);
    const created = await request<NewIncident>(base + "/incidents/analyze", {
      method: "POST",
      body: { description },
      signal,
      timeout: 150000,
    });
    if (!created.id || !created.access_token)
      throw new ApiError(
        0,
        "The server response omitted incident access details. A record may have been created.",
      );
    return created;
  },
  incident: (id: string, token: string, signal?: AbortSignal) =>
    request<Incident>(base + "/incidents/" + pathId(id), { token, signal }),
  sections: (act: Act, limit: number, offset: number, signal?: AbortSignal) =>
    request<Provision[]>(
      base + `/legal/sections?act=${act}&limit=${limit}&offset=${offset}`,
      { signal },
    ).catch(async (error) => {
      if (error instanceof ApiError && error.status === 404) await contract(signal);
      throw error;
    }),
  section: (id: number, signal?: AbortSignal) =>
    request<Provision>(base + "/legal/sections/" + pathId(id), { signal }),
  mapping: (id: number, signal?: AbortSignal) =>
    request<Mapping>(base + "/legal/sections/" + pathId(id) + "/ipc-mapping", {
      signal,
    }),
  generate: (incidentId: string, token: string, signal?: AbortSignal) =>
    request<Draft>(base + "/complaints/generate", {
      method: "POST",
      body: { incident_id: incidentId },
      token,
      signal,
    }),
  draft: (id: string, token: string, signal?: AbortSignal) =>
    request<Draft>(base + "/complaints/" + pathId(id), { token, signal }),
  save: (
    id: string,
    body: string,
    revision: number,
    token: string,
    signal?: AbortSignal,
  ) =>
    request<Draft>(base + "/complaints/" + pathId(id), {
      method: "PUT",
      body: { body, revision },
      token,
      signal,
    }),
  pdf: (id: string, token: string, signal?: AbortSignal) =>
    request<Blob>(base + "/complaints/" + pathId(id) + "/pdf", {
      token,
      signal,
      pdf: true,
    }),
};

export interface SessionRecord {
  id: string;
  token: string;
  draftId?: string;
  activity: number;
}
const key = "bns.session.v1:" + apiOrigin;
function restore(): SessionRecord[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(key) || "[]");
    if (!Array.isArray(saved)) return [];
    return saved
      .filter(
        (r) =>
          r &&
          typeof r.id === "string" &&
          r.id &&
          typeof r.token === "string" &&
          r.token &&
          typeof r.activity === "number" &&
          (!r.draftId || typeof r.draftId === "string"),
      )
      .map(({ id, token, draftId, activity }) => ({
        id,
        token,
        draftId,
        activity,
      }));
  } catch {
    return [];
  }
}
let records = restore();
const subscribers = new Set<() => void>();
function update(next: SessionRecord[]) {
  records = next;
  try {
    if (next.length) sessionStorage.setItem(key, JSON.stringify(next));
    else sessionStorage.removeItem(key);
  } catch {
    /* In-memory access continues when browser storage is disabled. */
  }
  subscribers.forEach((notify) => notify());
}
function subscribe(notify: () => void) {
  subscribers.add(notify);
  return () => {
    subscribers.delete(notify);
  };
}
export const getRecords = () => records;
export const useRecords = () => useSyncExternalStore(subscribe, getRecords);
export function rememberIncident(id: string, token: string) {
  if (!id || !token) throw new Error("Session access details are missing.");
  update([
    { ...records.find((r) => r.id === id), id, token, activity: Date.now() },
    ...records.filter((r) => r.id !== id),
  ]);
}
export function rememberDraft(id: string, draftId: string) {
  const record = records.find((r) => r.id === id);
  if (record)
    update([
      { ...record, draftId, activity: Date.now() },
      ...records.filter((r) => r.id !== id),
    ]);
}
export const forget = (id: string) =>
  update(records.filter((r) => r.id !== id));
export const clearRecords = () => update([]);
