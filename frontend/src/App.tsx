import { createContext, forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEditor, EditorContent, Node as TiptapNode, mergeAttributes, NodeViewWrapper, ReactNodeViewRenderer, ReactRenderer } from "@tiptap/react";
import type { NodeViewProps } from "@tiptap/react";
import type { SuggestionOptions, SuggestionProps } from "@tiptap/suggestion";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, PieChart, Pie, Cell } from "recharts";
import Placeholder from "@tiptap/extension-placeholder";
import Mention from "@tiptap/extension-mention";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  useDroppable,
  useDraggable,
  closestCenter,
} from "@dnd-kit/core";
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core";

const API = import.meta.env.VITE_API_URL || "";
const APP_VERSION = __APP_VERSION__;

// Cache durations (staleTime) — data is served from cache while stale, refetched in background
const CACHE_STATIC = 30 * 60_000; // 30 min — priorities, labels, projects, members (rarely change)
const CACHE_LIST = 2 * 60_000; // 2 min — issue lists, boards (change moderately)
const CACHE_DETAIL = 60_000; // 1 min — single issue detail (may be edited)

type View = "dashboard" | "board" | "list" | "detail" | "sprint" | "about" | "settings";

const JiraHostContext = createContext("");
function useJiraHost() { return useContext(JiraHostContext); }

/** Small helper: renders a ↗ link to open something in Jira */
function OpenInJira({ path, className = "" }: { path: string; className?: string }) {
  const host = useJiraHost();
  if (!host) return null;
  return (
    <a
      href={`${host}${path}`}
      target="_blank"
      rel="noopener noreferrer"
      className={`text-zinc-500 hover:text-blue-400 transition-colors ${className}`}
      title="Open in Jira"
      aria-label="Open in Jira"
      onClick={(e) => e.stopPropagation()}
    >
      ↗
    </a>
  );
}

/** Compact reference to another issue: parent, child or linked issue. */
interface RelatedIssue {
  key: string;
  summary: string;
  status: { name: string; category: string };
  type: { name: string; iconUrl: string };
}

interface Issue {
  id: string;
  key: string;
  summary: string;
  status: { id?: string; name: string; category: string };
  parent?: RelatedIssue | null;
  priority: { name: string; iconUrl: string };
  assignee: { accountId: string; displayName: string; avatarUrl: string } | null;
  type: { name: string; iconUrl: string };
  updated: string;
}

interface TimeTracking {
  originalEstimate: string;
  remainingEstimate: string;
  timeSpent: string;
  originalEstimateSeconds: number;
  remainingEstimateSeconds: number;
  timeSpentSeconds: number;
}

interface WorklogEntry {
  id: string;
  timeSpent: string;
  timeSpentSeconds: number;
  comment: string;
  created: string;
  updated: string;
  author: { accountId: string; displayName: string; avatarUrl: string };
}

interface TimerState {
  issueKey: string;
  startedAt: number;
  elapsed: number; // accumulated ms before current run
  running: boolean;
}

interface IssueDetail extends Issue {
  description: string;
  descriptionAdf: AdfNode | null;
  reporter: { accountId: string; displayName: string; avatarUrl: string } | null;
  project: { key: string; name: string };
  labels: string[];
  created: string;
  dueDate: string | null;
  transitions: { id: string; name: string; toStatusId?: string }[];
  timeTracking?: TimeTracking;
  attachments?: Attachment[];
  commentCount?: number;
  links?: { id: string; relation: string; issue: RelatedIssue }[];
}

type JiraUser = { accountId: string; displayName: string; avatarUrl: string };

interface Attachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  created: string | null;
  author: JiraUser | null;
  hasThumbnail: boolean;
}

interface IssueComment {
  id: string;
  author: JiraUser | null;
  updateAuthor: JiraUser | null;
  bodyAdf: AdfNode | null;
  created: string | null;
  updated: string | null;
  visibility: { type: string; value: string } | null;
  jsdPublic: boolean;
  parentId?: string | null;
}

interface CommentPage {
  comments: IssueComment[];
  total: number;
  startAt: number;
}

const attachmentUrl = (id: string, download = false) =>
  `${API}/api/attachments/${id}/content${download ? "?download=1" : ""}`;
const thumbnailUrl = (id: string) => `${API}/api/attachments/${id}/thumbnail`;

/** Attachments of the issue being viewed — lets ADF `media` nodes resolve to real files. */
const AttachmentsContext = createContext<Attachment[]>([]);

/** Only allow navigable, non-script URLs from Jira content. */
function safeHref(href: unknown): string | undefined {
  if (typeof href !== "string") return undefined;
  try {
    const { protocol } = new URL(href, window.location.origin);
    return ["http:", "https:", "mailto:"].includes(protocol) ? href : undefined;
  } catch {
    return undefined;
  }
}

/** Minimal stroke icons (emoji/unicode glyphs render inconsistently and look dated). */
const ICON_PATHS = {
  plus: "M12 5v14M5 12h14",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  board: "M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v6h-4z",
  sprint: "M12 8v4l2.5 2.5M9 2h6M12 2v2M12 22a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  inbox: "M4 13h4l1.5 3h5L16 13h4M5 5h14l1 8v6H4v-6z",
  home: "M4 11l8-7 8 7M6 9.5V20h12V9.5",
  list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
} as const;

type IconName = keyof typeof ICON_PATHS;

function Icon({ name, className = "h-4 w-4" }: { name: keyof typeof ICON_PATHS; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

interface JiraPriority {
  id: string;
  name: string;
  iconUrl: string;
}

interface ProjectMember {
  accountId: string;
  displayName: string;
  avatarUrl: string;
  active: boolean;
}

interface AdfNode {
  type: string;
  version?: number;
  content?: AdfNode[];
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

function LoadingSpinner({ message = "Loading…" }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 gap-3" data-testid="loading-spinner">
      <svg className="animate-spin h-8 w-8 text-blue-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
      </svg>
      <span className="text-sm text-zinc-400">{message}</span>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    "To Do": "bg-zinc-700 text-zinc-200",
    "In Progress": "bg-blue-600 text-white",
    "In Review": "bg-purple-600 text-white",
    Done: "bg-green-600 text-white",
  };
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${colors[status] || "bg-zinc-700 text-zinc-300"}`}
    >
      {status}
    </span>
  );
}

const PRIORITY_DOT: Record<string, string> = {
  Highest: "bg-red-500",
  High: "bg-orange-500",
  Medium: "bg-yellow-500",
  Low: "bg-blue-500",
  Lowest: "bg-zinc-500",
};

/** Small colour dot (emoji circles rendered oversized and off-palette). */
function PriorityIcon({ priority }: { priority: string }) {
  return (
    <span
      role="img"
      aria-label={`Priority: ${priority || "None"}`}
      title={priority || "No priority"}
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[priority] ?? "bg-zinc-600"}`}
    />
  );
}

type SortField = "key" | "type" | "summary" | "status" | "priority" | "assignee" | "updated";
type SortOrder = "ASC" | "DESC";

const COLUMNS: { label: string; field: SortField }[] = [
  { label: "Key", field: "key" },
  { label: "Type", field: "type" },
  { label: "Summary", field: "summary" },
  { label: "Status", field: "status" },
  { label: "Priority", field: "priority" },
  { label: "Assignee", field: "assignee" },
  { label: "Updated", field: "updated" },
];

function SortIndicator({ field, sortBy, sortOrder }: { field: SortField; sortBy: SortField; sortOrder: SortOrder }) {
  const active = field === sortBy;
  const label = !active ? "Not sorted" : sortOrder === "ASC" ? "Sorted ascending" : "Sorted descending";
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 12 12"
      className={`ml-1 inline-block h-3 w-3 align-[-1px] transition-colors ${active ? "text-blue-400" : "text-zinc-600 group-hover:text-zinc-400"}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {(!active || sortOrder === "ASC") && <path d="M3.5 5 6 2.5 8.5 5" />}
      {(!active || sortOrder === "DESC") && <path d="M3.5 7 6 9.5 8.5 7" />}
    </svg>
  );
}

interface Filters {
  status: string;
  type: string;
  assignee: string;
}

/**
 * useState that survives a page refresh (this browser only). Values that fail `isValid` — corrupt,
 * or written by an older version — are ignored, and blocked storage just means no persistence.
 */
function usePersistentState<T>(key: string, initial: T, isValid: (v: unknown) => boolean): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        const parsed: unknown = JSON.parse(raw);
        if (isValid(parsed)) return parsed as T;
      }
    } catch {
      /* private mode, quota or bad JSON — fall back to the default */
    }
    return initial;
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  }, [key, value]);
  return [value, setValue];
}

const isString = (v: unknown): v is string => typeof v === "string";

/** Assignee filter values the backend maps to JQL (currentUser() / assignee is EMPTY). */
const ASSIGNEE_ME = "me";
const ASSIGNEE_UNASSIGNED = "__unassigned__";
const isFilters = (v: unknown): v is Filters =>
  !!v && typeof v === "object" && ["status", "type", "assignee"].every((k) => isString((v as Record<string, unknown>)[k]));

interface SavedFilter {
  id: string;
  name: string;
  project: string;
  filters: Filters;
}

const SAVED_FILTERS_KEY = "jira-ui-saved-filters";

function loadSavedFilters(): SavedFilter[] {
  try {
    const stored = localStorage.getItem(SAVED_FILTERS_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

function persistSavedFilters(filters: SavedFilter[]) {
  localStorage.setItem(SAVED_FILTERS_KEY, JSON.stringify(filters));
}

// ─── Offline Mode (12.1–12.5) ───────────────────────────────────────

interface OfflineMutation {
  id: string;
  url: string;
  method: string;
  body: string;
  timestamp: number;
  description: string; // human-readable summary
}

const OFFLINE_DB_NAME = "jira-ui-offline";
const OFFLINE_STORE = "mutations";
const OFFLINE_DB_VERSION = 1;

function hasIndexedDB(): boolean {
  return typeof indexedDB !== "undefined";
}

function openOfflineDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDB()) return reject(new Error("IndexedDB not available"));
    const req = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OFFLINE_STORE)) {
        db.createObjectStore(OFFLINE_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function addOfflineMutation(mutation: OfflineMutation): Promise<void> {
  if (!hasIndexedDB()) return;
  const db = await openOfflineDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, "readwrite");
    tx.objectStore(OFFLINE_STORE).add(mutation);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

async function getAllOfflineMutations(): Promise<OfflineMutation[]> {
  if (!hasIndexedDB()) return [];
  const db = await openOfflineDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, "readonly");
    const req = tx.objectStore(OFFLINE_STORE).getAll();
    req.onsuccess = () => { db.close(); resolve(req.result); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

async function removeOfflineMutation(id: string): Promise<void> {
  if (!hasIndexedDB()) return;
  const db = await openOfflineDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, "readwrite");
    tx.objectStore(OFFLINE_STORE).delete(id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

async function clearOfflineMutations(): Promise<void> {
  if (!hasIndexedDB()) return;
  const db = await openOfflineDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, "readwrite");
    tx.objectStore(OFFLINE_STORE).clear();
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  return isOnline;
}

interface SyncResult {
  total: number;
  succeeded: number;
  failed: number;
  errors: string[];
}

function useOfflineQueue() {
  const [queueCount, setQueueCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncResult, setLastSyncResult] = useState<SyncResult | null>(null);
  const isOnline = useOnlineStatus();
  const queryClient = useQueryClient();

  // Refresh queue count
  const refreshCount = useCallback(async () => {
    try {
      const mutations = await getAllOfflineMutations();
      setQueueCount(mutations.length);
    } catch {
      setQueueCount(0);
    }
  }, []);

  useEffect(() => { refreshCount(); }, [refreshCount]);

  // Queue a mutation for later sync
  const queueMutation = useCallback(async (
    url: string,
    method: string,
    body: unknown,
    description: string
  ) => {
    const mutation: OfflineMutation = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      url,
      method,
      body: JSON.stringify(body),
      timestamp: Date.now(),
      description,
    };
    await addOfflineMutation(mutation);
    await refreshCount();
  }, [refreshCount]);

  // Sync all queued mutations
  const syncQueue = useCallback(async (): Promise<SyncResult> => {
    setSyncing(true);
    const mutations = await getAllOfflineMutations();
    const result: SyncResult = { total: mutations.length, succeeded: 0, failed: 0, errors: [] };

    // Process in order (FIFO)
    for (const m of mutations) {
      try {
        const res = await fetch(m.url, {
          method: m.method,
          headers: { "Content-Type": "application/json" },
          body: m.body,
        });
        if (!res.ok) {
          throw new Error(`${m.description}: HTTP ${res.status}`);
        }
        await removeOfflineMutation(m.id);
        result.succeeded++;
      } catch (err) {
        result.failed++;
        result.errors.push(err instanceof Error ? err.message : `${m.description}: Unknown error`);
      }
    }

    await refreshCount();
    setSyncing(false);
    setLastSyncResult(result);

    // Invalidate queries to refresh data
    if (result.succeeded > 0) {
      queryClient.invalidateQueries({ queryKey: ["issues"] });
      queryClient.invalidateQueries({ queryKey: ["issue"] });
    }

    return result;
  }, [refreshCount, queryClient]);

  // Auto-sync when coming back online
  useEffect(() => {
    if (isOnline && queueCount > 0 && !syncing) {
      syncQueue();
    }
  }, [isOnline, queueCount, syncing, syncQueue]);

  const dismissSyncResult = useCallback(() => setLastSyncResult(null), []);

  return { isOnline, queueCount, syncing, syncQueue, queueMutation, lastSyncResult, dismissSyncResult, clearQueue: clearOfflineMutations };
}

function OfflineIndicator({
  isOnline,
  queueCount,
  syncing,
  lastSyncResult,
  onSync,
  onDismiss,
}: {
  isOnline: boolean;
  queueCount: number;
  syncing: boolean;
  lastSyncResult: SyncResult | null;
  onSync: () => void;
  onDismiss: () => void;
}) {
  const [dismissed, setDismissed] = useState(false);

  // Reset dismissed state when going offline
  useEffect(() => {
    if (!isOnline) setDismissed(false);
  }, [isOnline]);

  // Sync result banner
  if (lastSyncResult && lastSyncResult.total > 0) {
    const allOk = lastSyncResult.failed === 0;
    return (
      <div
        className={`flex items-center justify-between gap-2 px-4 py-2 text-sm ${
          allOk ? "bg-green-900/80 text-green-200" : "bg-yellow-900/80 text-yellow-200"
        }`}
        role="status"
        aria-label="Sync result"
      >
        <span>
          {allOk
            ? `Synced ${lastSyncResult.succeeded} offline change${lastSyncResult.succeeded !== 1 ? "s" : ""} successfully`
            : `Synced ${lastSyncResult.succeeded}/${lastSyncResult.total} — ${lastSyncResult.failed} failed: ${lastSyncResult.errors[0]}`}
        </span>
        <button
          onClick={onDismiss}
          className="rounded px-2 py-0.5 text-xs hover:bg-white/10 cursor-pointer"
          aria-label="Dismiss sync result"
        >
          ✕
        </button>
      </div>
    );
  }

  // Offline banner
  if (!isOnline && !dismissed) {
    return (
      <div
        className="flex items-center justify-between gap-2 bg-amber-900/80 px-4 py-2 text-sm text-amber-200"
        role="alert"
        aria-label="Offline mode"
      >
        <span className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-amber-400 animate-pulse" aria-hidden="true" />
          You are offline — changes will be queued and synced when reconnected
          {queueCount > 0 && (
            <span className="ml-1 rounded-full bg-amber-800 px-2 py-0.5 text-xs font-medium">
              {queueCount} queued
            </span>
          )}
        </span>
        <button
          onClick={() => setDismissed(true)}
          className="rounded px-2 py-0.5 text-xs hover:bg-white/10 cursor-pointer"
          aria-label="Dismiss offline banner"
        >
          ✕
        </button>
      </div>
    );
  }

  // Online with queued items (shouldn't normally happen, but show sync button)
  if (isOnline && queueCount > 0) {
    return (
      <div
        className="flex items-center justify-between gap-2 bg-blue-900/80 px-4 py-2 text-sm text-blue-200"
        role="status"
      >
        <span>
          {syncing ? "Syncing offline changes..." : `${queueCount} offline change${queueCount !== 1 ? "s" : ""} pending`}
        </span>
        {!syncing && (
          <button
            onClick={onSync}
            className="rounded bg-blue-700 px-2 py-0.5 text-xs font-medium hover:bg-blue-600 cursor-pointer"
            aria-label="Sync offline changes"
          >
            Sync now
          </button>
        )}
      </div>
    );
  }

  // Online badge in header (small dot)
  return null;
}

// Offline-aware fetch wrapper: queues mutations when offline
async function offlineFetch(
  url: string,
  init: RequestInit,
  queueFn: (url: string, method: string, body: unknown, desc: string) => Promise<void>,
  isOnline: boolean,
  description: string
): Promise<Response> {
  if (!isOnline) {
    await queueFn(url, init.method || "POST", JSON.parse(init.body as string), description);
    // Return a fake success response so mutations don't error
    return new Response(JSON.stringify({ queued: true, offline: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  return fetch(url, init);
}

/* ── useEscapeKey hook — close modals on Escape ──────────────────── */
function useEscapeKey(onClose: (() => void) | undefined) {
  useEffect(() => {
    if (!onClose) return;
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);
}

/** Width behaviour of a filter dropdown in the header row: share the row below lg, natural width above. */
const FILTER_SLOT_CLASS = "min-w-0 flex-1 lg:flex-none";

const FILTER_SELECT_CLASS =
  "w-full lg:w-auto rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none";

/* ── SearchableSelect ─────────────────────────────────────────────── */
function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Select...",
  className = "",
  ariaLabel,
  disabled = false,
  id,
  autoOpen = false,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
  id?: string;
  autoOpen?: boolean;
}) {
  const [open, setOpen] = useState(autoOpen);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [highlightIdx, setHighlightIdx] = useState(-1);

  const filtered = search
    ? options.filter((o) => o.label.toLowerCase().includes(search.toLowerCase()))
    : options;

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // Scroll highlighted item into view
  useEffect(() => {
    if (highlightIdx >= 0 && listRef.current) {
      const item = listRef.current.children[highlightIdx] as HTMLElement | undefined;
      item?.scrollIntoView({ block: "nearest" });
    }
  }, [highlightIdx]);

  const selectedLabel = value
    ? options.find((o) => o.value === value)?.label || value
    : placeholder;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setOpen(true);
        setTimeout(() => inputRef.current?.focus(), 0);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && highlightIdx >= 0 && filtered[highlightIdx]) {
      e.preventDefault();
      onChange(filtered[highlightIdx].value);
      setOpen(false);
      setSearch("");
      setHighlightIdx(-1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      setSearch("");
      setHighlightIdx(-1);
    }
  };

  const selectOption = (val: string) => {
    onChange(val);
    setOpen(false);
    setSearch("");
    setHighlightIdx(-1);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`} onKeyDown={handleKeyDown}>
      <button
        type="button"
        id={id}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          if (!disabled) {
            setOpen(!open);
            if (!open) setTimeout(() => inputRef.current?.focus(), 0);
          }
        }}
        className={`${FILTER_SELECT_CLASS} ${className.includes("w-full") ? "w-full" : "w-full lg:w-auto"} flex items-center justify-between gap-1 text-left ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
      >
        <span className={`min-w-0 truncate ${value ? "text-zinc-200" : "text-zinc-400"}`} title={selectedLabel}>{selectedLabel}</span>
        <svg className="h-3.5 w-3.5 text-zinc-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={open ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"} />
        </svg>
      </button>
      {open && (
        <div className="absolute z-50 mt-1 w-full min-w-[200px] rounded-md border border-zinc-700 bg-zinc-900 shadow-lg">
          <div className="p-1.5">
            <input
              ref={inputRef}
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setHighlightIdx(0); }}
              placeholder="Search..."
              className="w-full rounded border border-zinc-600 bg-zinc-800 px-2 py-1 text-sm text-zinc-200 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
              aria-label="Search options"
            />
          </div>
          <ul
            ref={listRef}
            role="listbox"
            className="max-h-60 overflow-y-auto py-1"
          >
            <li
              role="option"
              aria-selected={value === ""}
              onClick={() => selectOption("")}
              className={`cursor-pointer px-3 py-1.5 text-sm ${
                value === "" ? "bg-blue-600 text-white" : "text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              {placeholder}
            </li>
            {filtered.map((o, i) => (
              <li
                key={o.value}
                role="option"
                aria-selected={o.value === value}
                onClick={() => selectOption(o.value)}
                className={`cursor-pointer px-3 py-1.5 text-sm ${
                  o.value === value
                    ? "bg-blue-600 text-white"
                    : i === highlightIdx
                      ? "bg-zinc-800 text-zinc-200"
                      : "text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                {o.label}
              </li>
            ))}
            {filtered.length === 0 && (
              <li className="px-3 py-2 text-sm text-zinc-500 italic">No matches</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
/* ── End SearchableSelect ────────────────────────────────────────── */

function FilterBar({
  filters,
  onChange,
  issues,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  issues: Issue[];
}) {
  const statuses = [...new Set(issues.map((i) => i.status?.name).filter(Boolean))].sort();
  const types = [...new Set(issues.map((i) => i.type?.name).filter(Boolean))].sort();
  // Remember everyone seen so far, so picking one person doesn't shrink the list to just them.
  const seenAssignees = useRef(new Set<string>());
  for (const i of issues) if (i.assignee?.displayName) seenAssignees.current.add(i.assignee.displayName);
  const assignees = [...seenAssignees.current].sort();
  const assigneeOptions = [
    { value: ASSIGNEE_ME, label: "Me" },
    { value: ASSIGNEE_UNASSIGNED, label: "Unassigned" },
    ...assignees.map((a) => ({ value: a, label: a })),
  ];

  const hasFilters = filters.status || filters.type || filters.assignee;
  const activeCount = [filters.status, filters.type, filters.assignee].filter(Boolean).length;

  // Phones: type/status/assignee live in a "Filters" popover; the project picker stays separate.
  const [popoverOpen, setPopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!popoverOpen) return;
    const close = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) setPopoverOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [popoverOpen]);

  const selects = (slotClass: string) => (
    <>
      <SearchableSelect
        ariaLabel="Filter by type"
        className={slotClass}
        value={filters.type}
        onChange={(v) => onChange({ ...filters, type: v })}
        options={types.map((t) => ({ value: t!, label: t! }))}
        placeholder="All Types"
      />
      <SearchableSelect
        ariaLabel="Filter by status"
        className={slotClass}
        value={filters.status}
        onChange={(v) => onChange({ ...filters, status: v })}
        options={statuses.map((s) => ({ value: s!, label: s! }))}
        placeholder="All Statuses"
      />
      <SearchableSelect
        ariaLabel="Filter by assignee"
        className={slotClass}
        value={filters.assignee}
        onChange={(v) => onChange({ ...filters, assignee: v })}
        options={assigneeOptions}
        placeholder="All Assignees"
      />
    </>
  );

  return (
    <>
      {/* sm+: inline in the row */}
      <div className="hidden sm:contents">{selects(FILTER_SLOT_CLASS)}</div>
      {/* phones: one "Filters" button + popover (rendered only while open) */}
      <div className="relative shrink-0 sm:hidden" ref={popoverRef}>
        <button
          type="button"
          onClick={() => setPopoverOpen((o) => !o)}
          className={`inline-flex h-[34px] items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-sm transition-colors cursor-pointer ${activeCount ? "border-blue-600 bg-blue-600/10 text-blue-300" : "border-zinc-700 bg-zinc-900 text-zinc-300"}`}
          aria-label="Filters"
          aria-expanded={popoverOpen}
        >
          <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
            <path d="M3 6h18M6 12h12M10 18h4" />
          </svg>
          Filters
          {activeCount > 0 && <span className="rounded-full bg-blue-600 px-1.5 text-[10px] leading-4 text-white">{activeCount}</span>}
        </button>
        {popoverOpen && (
          // fixed + left/right insets: full phone width with a gutter; top stays at its natural spot under the button
          <div className="fixed left-4 right-4 z-50 mt-1 flex flex-col gap-2 rounded-md border border-zinc-700 bg-zinc-900 p-2 shadow-xl" data-testid="filters-popover">
            {selects("w-full")}
          </div>
        )}
      </div>
      {hasFilters && (
        <button
          onClick={() => onChange({ status: "", type: "", assignee: "" })}
          className="shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
          title="Clear filters"
        >
          <span className="lg:hidden" aria-hidden="true">✕</span>
          <span className="hidden lg:inline">Clear filters</span>
        </button>
      )}
    </>
  );
}

/* ── Saved Filters ── */

function SavedFiltersDropdown({
  savedFilters,
  onApply,
  onSave,
  onRename,
  onDelete,
  hasActiveFilters,
}: {
  savedFilters: SavedFilter[];
  onApply: (sf: SavedFilter) => void;
  onSave: () => void;
  onRename: (id: string, newName: string) => void;
  onDelete: (id: string) => void;
  hasActiveFilters: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
        setEditingId(null);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  const startEdit = (sf: SavedFilter) => {
    setEditingId(sf.id);
    setEditName(sf.name);
  };

  const submitEdit = () => {
    if (editingId && editName.trim()) {
      onRename(editingId, editName.trim());
      setEditingId(null);
    }
  };

  return (
    <div className="relative shrink-0" ref={dropdownRef}>
      <div className="flex gap-2">
        {/* Menu trigger: styled like the filter dropdowns next to it */}
        <button
          onClick={() => setOpen(!open)}
          className="inline-flex h-[34px] items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-900 px-2.5 text-sm text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100 cursor-pointer"
          aria-label="Saved filters"
          aria-expanded={open}
          title="Saved filters"
        >
          <svg className="h-3.5 w-3.5 shrink-0 text-zinc-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 3h12v18l-6-4-6 4z" />
          </svg>
          <span className="hidden sm:inline">Saved</span>
          {savedFilters.length > 0 && (
            <span className="rounded-full bg-zinc-700 px-1.5 text-[10px] leading-4 text-zinc-200">{savedFilters.length}</span>
          )}
          <svg className="h-3.5 w-3.5 shrink-0 text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={open ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"} />
          </svg>
        </button>
        {/* Action: only when there is something to save; visually distinct from the menu */}
        {hasActiveFilters && (
          <button
            onClick={onSave}
            className="inline-flex h-[34px] items-center gap-1.5 whitespace-nowrap rounded-md border border-dashed border-blue-500/60 px-2.5 text-sm text-blue-400 transition-colors hover:border-blue-400 hover:bg-blue-500/10 hover:text-blue-300 cursor-pointer"
            aria-label="Save current filter"
            title="Save current filter combination"
          >
            <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span className="hidden sm:inline">Save filter</span>
          </button>
        )}
      </div>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-64 rounded-md border border-zinc-700 bg-zinc-900 shadow-lg" role="listbox" aria-label="Saved filters list">
          {savedFilters.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-zinc-500">
              No saved filters yet.{" "}
              {hasActiveFilters ? "Use \"Save Filter\" to save current filters." : "Apply some filters first."}
            </div>
          ) : (
            <ul className="max-h-60 overflow-y-auto py-1">
              {savedFilters.map((sf) => (
                <li key={sf.id} className="group flex items-center gap-1 px-2 py-1.5 hover:bg-zinc-800">
                  {editingId === sf.id ? (
                    <form
                      className="flex flex-1 gap-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitEdit();
                      }}
                    >
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="flex-1 rounded border border-zinc-600 bg-zinc-800 px-1.5 py-0.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
                        aria-label="Rename filter"
                        autoFocus
                      />
                      <button type="submit" className="text-xs text-green-400 hover:text-green-300" aria-label="Confirm rename">✓</button>
                      <button type="button" onClick={() => setEditingId(null)} className="text-xs text-zinc-500 hover:text-zinc-300" aria-label="Cancel rename">✕</button>
                    </form>
                  ) : (
                    <>
                      <button
                        className="flex-1 truncate text-left text-xs text-zinc-300 hover:text-white"
                        onClick={() => {
                          onApply(sf);
                          setOpen(false);
                        }}
                        role="option"
                        aria-label={`Apply filter ${sf.name}`}
                      >
                        <span className="font-medium">{sf.name}</span>
                        <span className="ml-1.5 text-zinc-600">
                          {[sf.project, sf.filters.type, sf.filters.status, sf.filters.assignee].filter(Boolean).join(", ")}
                        </span>
                      </button>
                      <button
                        onClick={() => startEdit(sf)}
                        className="invisible text-xs text-zinc-500 hover:text-zinc-300 group-hover:visible"
                        aria-label={`Edit filter ${sf.name}`}
                        title="Rename"
                      >
                        ✎
                      </button>
                      <button
                        onClick={() => onDelete(sf.id)}
                        className="invisible text-xs text-zinc-500 hover:text-red-400 group-hover:visible"
                        aria-label={`Delete filter ${sf.name}`}
                        title="Delete"
                      >
                        ✕
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/* ── ADF Renderer ── */

function AdfRenderer({ node }: { node: AdfNode }) {
  if (!node) return null;

  if (node.type === "text") {
    let element: React.ReactNode = node.text || "";
    if (node.marks) {
      for (const mark of node.marks) {
        if (mark.type === "strong") element = <strong>{element}</strong>;
        else if (mark.type === "em") element = <em>{element}</em>;
        else if (mark.type === "code") element = <code className="rounded bg-zinc-800 px-1 py-0.5 text-sm font-mono text-pink-400">{element}</code>;
        else if (mark.type === "link" && safeHref(mark.attrs?.href)) {
          element = <a href={safeHref(mark.attrs?.href)} target="_blank" rel="noopener noreferrer" className="text-blue-400 underline hover:text-blue-300">{element}</a>;
        }
        else if (mark.type === "strike") element = <s>{element}</s>;
        else if (mark.type === "underline") element = <u>{element}</u>;
        else if (mark.type === "subsup") element = mark.attrs?.type === "sub" ? <sub>{element}</sub> : <sup>{element}</sup>;
        else if (mark.type === "textColor" && typeof mark.attrs?.color === "string" && /^#[0-9a-f]{3,8}$/i.test(mark.attrs.color)) {
          element = <span style={{ color: mark.attrs.color }}>{element}</span>;
        }
      }
    }
    return <>{element}</>;
  }

  const children = (node.content || []).map((child, i) => <AdfRenderer key={i} node={child} />);
  const attrs = node.attrs || {};

  switch (node.type) {
    case "mention":
      return <span className="rounded bg-blue-500/15 px-1 text-blue-300" data-testid="adf-mention">{(attrs.text as string) || "@unknown"}</span>;
    case "emoji":
      return <span>{(attrs.text as string) || (attrs.shortName as string) || ""}</span>;
    case "inlineCard":
    case "blockCard":
    case "embedCard": {
      const href = safeHref(attrs.url);
      if (!href) return null;
      const link = <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-400 underline hover:text-blue-300 break-all">{href}</a>;
      return node.type === "inlineCard" ? link : <div>{link}</div>;
    }
    case "status":
      return <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] font-semibold uppercase text-zinc-300">{attrs.text as string}</span>;
    case "date": {
      const ts = Number(attrs.timestamp);
      return <span className="rounded bg-zinc-800 px-1 text-zinc-300">{Number.isFinite(ts) ? new Date(ts).toLocaleDateString() : ""}</span>;
    }
    case "rule":
      return <hr className="border-zinc-800" />;
    case "panel": {
      const tone: Record<string, string> = {
        info: "border-blue-500 bg-blue-500/10",
        note: "border-purple-500 bg-purple-500/10",
        success: "border-green-500 bg-green-500/10",
        warning: "border-yellow-500 bg-yellow-500/10",
        error: "border-red-500 bg-red-500/10",
      };
      return <div className={`rounded-md border-l-4 px-3 py-2 space-y-2 ${tone[attrs.panelType as string] || "border-zinc-600 bg-zinc-800/40"}`}>{children}</div>;
    }
    case "table":
      return (
        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse text-sm"><tbody>{children}</tbody></table>
        </div>
      );
    case "tableRow":
      return <tr>{children}</tr>;
    case "tableHeader":
      return <th className="border border-zinc-700 bg-zinc-900 px-2 py-1 text-left align-top font-semibold text-zinc-200">{children}</th>;
    case "tableCell":
      return <td className="border border-zinc-800 px-2 py-1 align-top">{children}</td>;
    case "taskList":
    case "decisionList":
      return <ul className="space-y-1 text-zinc-300">{children}</ul>;
    case "taskItem":
      return (
        <li className="flex gap-2">
          <input type="checkbox" checked={attrs.state === "DONE"} readOnly disabled className="mt-1" aria-label="Task" />
          <div>{children}</div>
        </li>
      );
    case "decisionItem":
      return <li className="flex gap-2"><span className="text-green-400">✔</span><div>{children}</div></li>;
    case "expand":
    case "nestedExpand":
      return (
        <details className="rounded border border-zinc-800 px-3 py-2">
          <summary className="cursor-pointer text-zinc-300">{(attrs.title as string) || "Details"}</summary>
          <div className="mt-2 space-y-2">{children}</div>
        </details>
      );
    case "mediaSingle":
      return <div className="my-2">{children}</div>;
    case "mediaGroup":
      return <div className="flex flex-wrap gap-2">{children}</div>;
    case "media":
    case "mediaInline":
      return <AdfMedia node={node} />;
    case "doc":
      return <div className="adf-content space-y-3">{children}</div>;
    case "paragraph":
      return <p className="text-zinc-300 leading-relaxed">{children}</p>;
    case "heading": {
      const level = (node.attrs?.level as number) || 1;
      const cls = level === 1 ? "text-xl font-bold text-zinc-100" : level === 2 ? "text-lg font-semibold text-zinc-100" : "text-base font-semibold text-zinc-200";
      return <div className={cls} role="heading" aria-level={level}>{children}</div>;
    }
    case "bulletList":
      return <ul className="list-disc pl-5 space-y-1 text-zinc-300">{children}</ul>;
    case "orderedList":
      return <ol className="list-decimal pl-5 space-y-1 text-zinc-300">{children}</ol>;
    case "listItem":
      return <li>{children}</li>;
    case "codeBlock":
      return (
        <pre className="rounded-lg bg-zinc-900 border border-zinc-800 p-3 text-sm font-mono text-zinc-300 overflow-x-auto">
          <code>{children}</code>
        </pre>
      );
    case "blockquote":
      return <blockquote className="border-l-4 border-zinc-700 pl-4 text-zinc-400 italic">{children}</blockquote>;
    case "hardBreak":
      return <br />;
    default:
      return <>{children}</>;
  }
}

/** ADF media node → the matching issue attachment (Jira puts the filename in `alt`). */
function AdfMedia({ node }: { node: AdfNode }) {
  const attachments = useContext(AttachmentsContext);
  const alt = (node.attrs?.alt as string) || "";
  const att = alt ? attachments.find((a) => a.filename === alt) : undefined;

  if (!att) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-400"
        title="Embedded file is not among this issue's attachments — open the issue in Jira to view it"
        data-testid="adf-media-missing"
      >
        📎 {alt || "Embedded file"}
      </span>
    );
  }

  const isImage = att.mimeType.startsWith("image/") && !att.mimeType.includes("svg");
  return (
    <a href={attachmentUrl(att.id)} target="_blank" rel="noopener noreferrer" className="inline-block max-w-full" title={att.filename}>
      {isImage ? (
        <img src={attachmentUrl(att.id)} alt={att.filename} loading="lazy" className="max-h-96 max-w-full rounded border border-zinc-800" />
      ) : (
        <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-blue-400 hover:text-blue-300">📎 {att.filename}</span>
      )}
    </a>
  );
}

/* ── ADF ↔ TipTap Conversion ── */

// ADF nodes the TipTap editor edits natively. Every other node (images, tables, panels, emoji,
// smart links, …) travels through the editor untouched as an atomic "preserved" node, so editing a
// comment or description never drops content.
const EDITOR_NATIVE_NODES = new Set(["doc", "paragraph", "text", "heading", "bulletList", "orderedList", "listItem", "codeBlock", "blockquote", "hardBreak", "rule", "mention"]);
const ADF_INLINE_NODES = new Set(["mention", "emoji", "inlineCard", "status", "date", "mediaInline", "placeholder", "inlineExtension"]);
// Marks the editor can carry. Text inside native nodes using anything else (text colour,
// sub/superscript, …) would lose that formatting, so such content is still edited in Jira.
const EDITOR_MARK_TYPES = new Set(["strong", "em", "strike", "code", "link", "underline"]);

function adfIsEditable(node: AdfNode | null | undefined): boolean {
  if (!node) return true;
  if (!EDITOR_NATIVE_NODES.has(node.type)) return true; // preserved verbatim
  if (node.marks?.some((m) => !EDITOR_MARK_TYPES.has(m.type))) return false;
  return (node.content || []).every(adfIsEditable);
}

/** Renders a preserved (non-editable) ADF node inside the editor exactly as it shows in read mode. */
function PreservedAdfView({ node }: NodeViewProps) {
  const adf = node.attrs.adf as AdfNode | null;
  const inline = node.type.name === "adfInline";
  return (
    <NodeViewWrapper
      as={inline ? "span" : "div"}
      contentEditable={false}
      className={inline ? "" : "my-2 rounded border border-dashed border-zinc-700 p-2"}
      title="Kept as-is (edit this part in Jira)"
      data-testid="preserved-adf"
    >
      {adf && <AdfRenderer node={adf} />}
    </NodeViewWrapper>
  );
}

const AdfInlineNode = TiptapNode.create({
  name: "adfInline",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { adf: { default: null, rendered: false } };
  },
  parseHTML() {
    return [];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-adf-inline": "" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(PreservedAdfView, { as: "span" });
  },
});

const AdfBlockNode = TiptapNode.create({
  name: "adfBlock",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes() {
    return { adf: { default: null, rendered: false } };
  },
  parseHTML() {
    return [];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-adf-block": "" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(PreservedAdfView);
  },
});

function adfIsBlank(node: AdfNode): boolean {
  if (node.type === "text") return !(node.text || "").trim();
  if (node.type === "doc" || node.type === "paragraph" || node.type === "hardBreak") {
    return (node.content || []).every(adfIsBlank);
  }
  return false;
}

const ADF_TO_TIPTAP_MARKS: Record<string, string> = {
  strong: "bold",
  em: "italic",
  strike: "strike",
  code: "code",
  link: "link",
  underline: "underline",
};

const TIPTAP_TO_ADF_MARKS: Record<string, string> = {
  bold: "strong",
  italic: "em",
  strike: "strike",
  code: "code",
  link: "link",
  underline: "underline",
};

function adfToTiptap(node: AdfNode): Record<string, unknown> {
  if (node.type === "text") {
    const result: Record<string, unknown> = { type: "text", text: node.text || "" };
    if (node.marks?.length) {
      result.marks = node.marks.map((m) => ({
        type: ADF_TO_TIPTAP_MARKS[m.type] || m.type,
        ...(m.attrs ? { attrs: m.attrs } : {}),
      }));
    }
    return result;
  }

  if (node.type === "rule") return { type: "horizontalRule" };
  if (node.type === "mention") {
    const text = (node.attrs?.text as string) || "";
    return { type: "mention", attrs: { id: node.attrs?.id ?? null, label: text.replace(/^@/, "") || null } };
  }
  if (!EDITOR_NATIVE_NODES.has(node.type)) {
    return { type: ADF_INLINE_NODES.has(node.type) ? "adfInline" : "adfBlock", attrs: { adf: node } };
  }
  if (node.type === "orderedList") {
    // ADF numbers lists with `order`; TipTap calls it `start`.
    return { type: "orderedList", attrs: { start: (node.attrs?.order as number) ?? 1 }, content: (node.content || []).map(adfToTiptap) };
  }

  const result: Record<string, unknown> = { type: node.type };

  if (node.attrs) {
    result.attrs = node.attrs;
  }

  if (node.content?.length) {
    result.content = node.content.map(adfToTiptap);
  }

  return result;
}

function tiptapToAdf(node: Record<string, unknown>): AdfNode {
  if (node.type === "text") {
    const result: AdfNode = { type: "text", text: (node.text as string) || "" };
    if (node.marks && Array.isArray(node.marks) && node.marks.length) {
      result.marks = node.marks.map((m: { type: string; attrs?: Record<string, unknown> }) => {
        const adfType = TIPTAP_TO_ADF_MARKS[m.type] || m.type;
        if (adfType === "link" && m.attrs) {
          return { type: adfType, attrs: { href: m.attrs.href as string } };
        }
        return { type: adfType, ...(m.attrs ? { attrs: m.attrs } : {}) };
      });
    }
    return result;
  }

  if (node.type === "adfInline" || node.type === "adfBlock") {
    return (node.attrs as { adf: AdfNode }).adf;
  }
  if (node.type === "horizontalRule") return { type: "rule" };
  if (node.type === "mention") {
    const attrs = (node.attrs || {}) as { id?: string | null; label?: string | null };
    return { type: "mention", attrs: { id: attrs.id ?? "", text: `@${attrs.label ?? ""}` } };
  }
  if (node.type === "orderedList") {
    const start = Number((node.attrs as { start?: number } | undefined)?.start ?? 1);
    return {
      type: "orderedList",
      attrs: { order: Number.isFinite(start) ? start : 1 },
      content: ((node.content as Record<string, unknown>[] | undefined) || []).map(tiptapToAdf),
    };
  }

  const result: AdfNode = { type: node.type as string };

  if (node.type === "doc") {
    result.version = 1;
  }

  if (node.attrs) {
    const attrs = node.attrs as Record<string, unknown>;
    // Only include non-null attrs that ADF expects
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(attrs)) {
      if (v != null) cleaned[k] = v;
    }
    if (Object.keys(cleaned).length) {
      result.attrs = cleaned;
    }
  }

  if (node.content && Array.isArray(node.content) && node.content.length) {
    result.content = node.content.map(tiptapToAdf);
  }

  return result;
}

/* ── @mention suggestions ── */

interface MentionListHandle {
  onKeyDown: (event: KeyboardEvent) => boolean;
}

const MentionList = forwardRef<MentionListHandle, SuggestionProps<JiraUser>>(function MentionList({ items, command }, ref) {
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [items]);

  const select = (i: number) => {
    const user = items[i];
    if (user) command({ id: user.accountId, label: user.displayName });
  };

  useImperativeHandle(ref, () => ({
    onKeyDown: (event) => {
      if (!items.length) return false;
      if (event.key === "ArrowDown") { setIndex((i) => (i + 1) % items.length); return true; }
      if (event.key === "ArrowUp") { setIndex((i) => (i + items.length - 1) % items.length); return true; }
      if (event.key === "Enter" || event.key === "Tab") { select(index); return true; }
      return false;
    },
  }), [items, index]);

  return (
    <div role="listbox" aria-label="Mention suggestions" className="w-64 max-h-64 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-xl">
      {items.length ? items.map((u, i) => (
        <button
          key={u.accountId}
          type="button"
          role="option"
          aria-selected={i === index}
          onMouseDown={(e) => { e.preventDefault(); select(i); }}
          onMouseEnter={() => setIndex(i)}
          className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm cursor-pointer ${i === index ? "bg-zinc-700 text-zinc-100" : "text-zinc-300"}`}
        >
          {u.avatarUrl ? <img src={u.avatarUrl} alt="" className="h-5 w-5 rounded-full" /> : <span className="h-5 w-5 rounded-full bg-zinc-700" />}
          <span className="truncate">{u.displayName}</span>
        </button>
      )) : (
        <div className="px-3 py-2 text-xs text-zinc-500">No matching people</div>
      )}
    </div>
  );
});

/** Suggestion config for TipTap's Mention: searches people who can see the issue. */
function mentionSuggestion(issueKey?: string): Omit<SuggestionOptions<JiraUser>, "editor"> {
  return {
    char: "@",
    items: async ({ query }) => {
      const params = new URLSearchParams({ query });
      if (issueKey) params.set("issue_key", issueKey);
      try {
        const res = await fetch(`${API}/api/users/search?${params}`);
        return res.ok ? ((await res.json()) as JiraUser[]) : [];
      } catch {
        return [];
      }
    },
    render: () => {
      let component: ReactRenderer<MentionListHandle, SuggestionProps<JiraUser>> | null = null;
      let popup: HTMLDivElement | null = null;
      const place = (props: SuggestionProps<JiraUser>) => {
        const rect = props.clientRect?.();
        if (!popup || !rect) return;
        popup.style.left = `${Math.min(rect.left, window.innerWidth - 272)}px`;
        popup.style.top = `${rect.bottom + 4}px`;
      };
      return {
        onStart: (props) => {
          component = new ReactRenderer(MentionList, { props, editor: props.editor });
          popup = document.createElement("div");
          popup.style.position = "fixed";
          popup.style.zIndex = "80";
          popup.appendChild(component.element);
          document.body.appendChild(popup);
          place(props);
        },
        onUpdate: (props) => {
          component?.updateProps(props);
          if (popup) popup.style.display = "";
          place(props);
        },
        onKeyDown: ({ event }) => {
          if (event.key === "Escape") {
            if (popup) popup.style.display = "none";
            return true; // swallow so the editor isn't cancelled
          }
          return component?.ref?.onKeyDown(event) ?? false;
        },
        onExit: () => {
          popup?.remove();
          component?.destroy();
          popup = null;
          component = null;
        },
      };
    },
  };
}

/* ── Attachment uploads (paste / drop / 📎 in the editor) ── */

interface UploadedAttachment extends Attachment {
  /** Media Services id — lets the file be embedded so it also renders inline in Jira. */
  mediaId: string | null;
}

/**
 * Clipboard screenshots all arrive named "image.png". Give them Jira-style unique names
 * (image-YYYYMMDD-HHMMSS.png), since embedded media is matched to attachments by filename.
 */
function uploadName(file: File, index: number): string {
  if (file.name && !/^image\.(png|jpe?g|gif|webp)$/i.test(file.name)) return file.name;
  const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg");
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `image-${stamp}${index ? `-${index}` : ""}.${ext}`;
}

/** Editor content for a freshly uploaded file: an embedded image/file card, or a link as a fallback. */
function uploadedToEditorNode(a: UploadedAttachment, jiraHost: string): Record<string, unknown> {
  if (a.mediaId) {
    const media = { type: "media", attrs: { type: "file", id: a.mediaId, collection: "", alt: a.filename } };
    const isImage = a.mimeType.startsWith("image/") && !a.mimeType.includes("svg");
    const adf = isImage
      ? { type: "mediaSingle", attrs: { layout: "center" }, content: [media] }
      : { type: "mediaGroup", content: [media] };
    return { type: "adfBlock", attrs: { adf } };
  }
  const href = jiraHost ? `${jiraHost}/rest/api/3/attachment/content/${a.id}` : attachmentUrl(a.id);
  return { type: "paragraph", content: [{ type: "text", text: `📎 ${a.filename}`, marks: [{ type: "link", attrs: { href } }] }] };
}

/* ── Rich Text Editor ── */

const TOOLBAR_BTN =
  "rounded px-1.5 py-1 text-xs transition-colors cursor-pointer";
const TOOLBAR_BTN_ACTIVE = "bg-zinc-700 text-zinc-100";
const TOOLBAR_BTN_INACTIVE = "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200";

function RichTextEditor({
  initialAdf,
  onSave,
  onCancel,
  placeholder = "Write a description...",
  saveLabel = "Save",
  saving = false,
  autoFocus = false,
  issueKey,
}: {
  initialAdf: AdfNode | null;
  onSave: (adf: AdfNode) => void;
  onCancel: () => void;
  placeholder?: string;
  saveLabel?: string;
  saving?: boolean;
  autoFocus?: boolean;
  /** Issue being edited: its viewers are offered for "@" mentions, and pasted/dropped files attach to it. */
  issueKey?: string;
}) {
  const queryClient = useQueryClient();
  const jiraHost = useJiraHost();
  const [uploading, setUploading] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // ProseMirror's paste/drop handlers are bound once; route them to the latest upload function.
  const uploadRef = useRef<(files: File[], pos?: number) => void>(() => {});

  const editor = useEditor({
    autofocus: autoFocus ? "end" : false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: false, // configured below
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: { class: "text-blue-400 underline" },
      }),
      Placeholder.configure({ placeholder }),
      Mention.configure({
        HTMLAttributes: { class: "rounded bg-blue-500/15 px-1 text-blue-300" },
        suggestion: mentionSuggestion(issueKey),
      }),
      AdfInlineNode,
      AdfBlockNode,
    ],
    content: initialAdf ? adfToTiptap(initialAdf) : undefined,
    editorProps: {
      attributes: {
        class:
          "prose dark:prose-invert prose-sm max-w-none min-h-[120px] px-3 py-2 focus:outline-none text-zinc-200",
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (!issueKey || !files.length) return false;
        event.preventDefault();
        uploadRef.current(files);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = Array.from((event as DragEvent).dataTransfer?.files ?? []);
        if (moved || !issueKey || !files.length) return false;
        event.preventDefault();
        setDragOver(false);
        uploadRef.current(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
    },
  });

  uploadRef.current = async (files: File[], pos?: number) => {
    if (!editor || !issueKey || !files.length) return;
    setUploadError(null);
    setUploading((n) => n + files.length);
    try {
      const form = new FormData();
      files.forEach((f, i) => form.append("files", f, uploadName(f, i)));
      const res = await fetch(`${API}/api/issues/${issueKey}/attachments`, { method: "POST", body: form });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(typeof data?.detail === "string" ? data.detail : `Upload failed (${res.status})`);
      }
      const uploaded = (await res.json()) as UploadedAttachment[];
      // Refresh the issue so the attachment list (and embedded-media lookup) includes the new files.
      queryClient.invalidateQueries({ queryKey: ["issue", issueKey] });
      const nodes = uploaded.map((a) => uploadedToEditorNode(a, jiraHost));
      editor.chain().focus().insertContentAt(pos ?? editor.state.selection.to, nodes).run();
    } catch (e) {
      setUploadError((e as Error).message || "Upload failed");
    } finally {
      setUploading((n) => n - files.length);
    }
  };

  const handleSave = () => {
    if (!editor) return;
    const json = editor.getJSON();
    const adf = tiptapToAdf(json);
    onSave(adf);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      if (e.defaultPrevented) return; // consumed inside the editor (e.g. closing the @mention popup)
      onCancel();
    }
  };

  const addLink = () => {
    if (!editor) return;
    const url = window.prompt("Enter URL:");
    if (url) {
      editor.chain().focus().setLink({ href: url }).run();
    }
  };

  if (!editor) return null;

  return (
    <div onKeyDown={handleKeyDown} role="textbox" aria-label="Rich text editor">
      {/* Toolbar */}
      <div
        className="flex flex-wrap gap-0.5 border border-zinc-700 border-b-0 rounded-t bg-zinc-900 px-1.5 py-1"
        role="toolbar"
        aria-label="Formatting toolbar"
      >
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("bold") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE} font-bold`}
          aria-label="Bold"
          title="Bold"
        >
          B
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("italic") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE} italic`}
          aria-label="Italic"
          title="Italic"
        >
          I
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("strike") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE} line-through`}
          aria-label="Strikethrough"
          title="Strikethrough"
        >
          S
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleCode().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("code") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE} font-mono`}
          aria-label="Code"
          title="Code"
        >
          {"<>"}
        </button>
        <span className="w-px bg-zinc-700 mx-1" />
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("heading", { level: 1 }) ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE}`}
          aria-label="Heading 1"
          title="Heading 1"
        >
          H1
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("heading", { level: 2 }) ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE}`}
          aria-label="Heading 2"
          title="Heading 2"
        >
          H2
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("heading", { level: 3 }) ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE}`}
          aria-label="Heading 3"
          title="Heading 3"
        >
          H3
        </button>
        <span className="w-px bg-zinc-700 mx-1" />
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("bulletList") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE}`}
          aria-label="Bullet list"
          title="Bullet list"
        >
          •
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("orderedList") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE}`}
          aria-label="Ordered list"
          title="Ordered list"
        >
          1.
        </button>
        <button
          type="button"
          onClick={addLink}
          className={`${TOOLBAR_BTN} ${editor.isActive("link") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE}`}
          aria-label="Link"
          title="Link"
        >
          🔗
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("codeBlock") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE} font-mono`}
          aria-label="Code block"
          title="Code block"
        >
          {"{ }"}
        </button>
        {issueKey && (
          <>
            <span className="w-px bg-zinc-700 mx-1" />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`${TOOLBAR_BTN} ${TOOLBAR_BTN_INACTIVE}`}
              aria-label="Attach files"
              title="Attach files (or paste / drop them)"
            >
              📎
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              data-testid="attach-input"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                uploadRef.current(files);
              }}
            />
          </>
        )}
      </div>

      {/* Editor */}
      <div
        className={`rounded-b border bg-zinc-900 overflow-y-auto max-h-[400px] transition-colors ${dragOver ? "border-blue-500 ring-2 ring-blue-500/30" : "border-zinc-700"}`}
        onDragOver={(e) => { if (issueKey && e.dataTransfer.types.includes("Files")) setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={() => setDragOver(false)}
      >
        <EditorContent editor={editor} />
      </div>

      {(uploading > 0 || uploadError) && (
        <p className={`mt-1 text-xs ${uploadError ? "text-red-400" : "text-zinc-400"}`} role={uploadError ? "alert" : "status"}>
          {uploadError ?? `Uploading ${uploading} file${uploading === 1 ? "" : "s"}…`}
        </p>
      )}

      {/* Actions */}
      <div className="flex items-center gap-2 mt-2">
        <button
          onClick={handleSave}
          disabled={saving || uploading > 0}
          className="rounded bg-blue-600 px-3 py-1 text-xs text-white hover:bg-blue-500 transition-colors cursor-pointer disabled:opacity-50"
        >
          {saving ? "Saving…" : saveLabel}
        </button>
        <button
          onClick={onCancel}
          className="rounded bg-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:bg-zinc-600 transition-colors cursor-pointer"
        >
          Cancel
        </button>
        {issueKey && <span className="ml-auto hidden text-[11px] text-zinc-600 sm:inline">Paste or drop images/files to attach</span>}
      </div>
    </div>
  );
}

/* ── Inline Edit Components ── */

function InlineEditText({
  value,
  onSave,
  label,
  multiline,
}: {
  value: string;
  onSave: (v: string) => void;
  label: string;
  multiline?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing) {
      setDraft(value);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [editing, value]);

  const save = () => {
    if (draft.trim() && draft !== value) onSave(draft.trim());
    setEditing(false);
  };

  const cancel = () => {
    setDraft(value);
    setEditing(false);
  };

  if (!editing) {
    return (
      <button
        onClick={() => setEditing(true)}
        className="w-full text-left rounded px-1 -mx-1 hover:bg-zinc-800 transition-colors cursor-pointer"
        aria-label={`Edit ${label}`}
        title={`Click to edit ${label}`}
      >
        {value || <span className="text-zinc-600 italic">None</span>}
      </button>
    );
  }

  if (multiline) {
    return (
      <textarea
        ref={inputRef as React.RefObject<HTMLTextAreaElement>}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Escape") cancel();
        }}
        aria-label={label}
        className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none resize-y min-h-[80px]"
        rows={4}
      />
    );
  }

  return (
    <input
      ref={inputRef as React.RefObject<HTMLInputElement>}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") save();
        if (e.key === "Escape") cancel();
      }}
      aria-label={label}
      className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none"
    />
  );
}

type SelectOption = string | { value: string; label: string };

function InlineEditSelect({
  value,
  displayValue,
  options,
  onSave,
  label,
  placeholder,
}: {
  value: string;
  displayValue?: string;
  options: SelectOption[];
  onSave: (v: string) => void;
  label: string;
  placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const shownValue = displayValue || value;
  const normalizedOptions = options.map((o) =>
    typeof o === "string" ? { value: o, label: o } : o
  );

  // Close on outside click
  useEffect(() => {
    if (!editing) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setEditing(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [editing]);

  if (!editing) {
    return (
      <button
        onClick={() => setEditing(true)}
        className="w-full text-left rounded px-1 -mx-1 hover:bg-zinc-800 transition-colors cursor-pointer"
        aria-label={`Edit ${label}`}
        title={`Click to edit ${label}`}
      >
        {shownValue || <span className="text-zinc-600 italic">None</span>}
      </button>
    );
  }

  return (
    <div ref={containerRef}>
      <SearchableSelect
        value={value}
        onChange={(v) => {
          onSave(v);
          setEditing(false);
        }}
        options={normalizedOptions}
        placeholder={placeholder || "Select..."}
        ariaLabel={label}
        autoOpen
      />
    </div>
  );
}

function InlineEditDate({
  value,
  onSave,
  label,
}: {
  value: string | null;
  onSave: (v: string | null) => void;
  label: string;
}) {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) setTimeout(() => inputRef.current?.focus(), 0);
  }, [editing]);

  const formatDisplay = (d: string | null) => {
    if (!d) return "—";
    return d.substring(0, 10);
  };

  if (!editing) {
    return (
      <button
        onClick={() => setEditing(true)}
        className="w-full text-left rounded px-1 -mx-1 hover:bg-zinc-800 transition-colors cursor-pointer text-zinc-300"
        aria-label={`Edit ${label}`}
        title={`Click to edit ${label}`}
      >
        {formatDisplay(value)}
      </button>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <input
        ref={inputRef}
        type="date"
        value={value?.substring(0, 10) || ""}
        onChange={(e) => {
          const newVal = e.target.value || null;
          onSave(newVal);
          setEditing(false);
        }}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setEditing(false);
        }}
        aria-label={label}
        className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none"
      />
      {value && (
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onSave(null);
            setEditing(false);
          }}
          className="rounded px-1.5 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors cursor-pointer"
          aria-label="Clear due date"
          title="Clear date"
        >
          ✕
        </button>
      )}
    </div>
  );
}

function InlineEditLabels({
  labels,
  onSave,
}: {
  labels: string[];
  onSave: (labels: string[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLUListElement>(null);
  const allLabelsRef = useRef<string[]>([]);
  const fetchedRef = useRef(false);

  const fetchLabels = useCallback(async () => {
    if (fetchedRef.current) return;
    try {
      const res = await fetch(`${API}/api/labels`);
      if (res.ok) {
        allLabelsRef.current = await res.json();
        fetchedRef.current = true;
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (adding) {
      fetchLabels();
      setTimeout(() => inputRef.current?.focus(), 0);
    } else {
      setInput("");
      setSuggestions([]);
      setHighlightIdx(-1);
    }
  }, [adding, fetchLabels]);

  useEffect(() => {
    if (!input.trim()) {
      setSuggestions([]);
      setHighlightIdx(-1);
      return;
    }
    const q = input.toLowerCase();
    const filtered = allLabelsRef.current
      .filter((l) => l.toLowerCase().includes(q) && !labels.includes(l))
      .slice(0, 8);
    setSuggestions(filtered);
    setHighlightIdx(-1);
  }, [input, labels]);

  const addLabel = (label: string) => {
    const trimmed = label.trim();
    if (!trimmed || labels.includes(trimmed)) return;
    onSave([...labels, trimmed]);
    setInput("");
    setSuggestions([]);
    setHighlightIdx(-1);
    inputRef.current?.focus();
  };

  const removeLabel = (label: string) => {
    onSave(labels.filter((l) => l !== label));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setAdding(false);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (highlightIdx >= 0 && highlightIdx < suggestions.length) {
        addLabel(suggestions[highlightIdx]);
      } else if (input.trim()) {
        addLabel(input);
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(i + 1, suggestions.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(i - 1, 0));
    }
  };

  return (
    <div>
      <div className="flex flex-wrap gap-1 items-center">
        {labels.length > 0 ? labels.map((l) => (
          <span key={l} className="inline-flex items-center gap-0.5 rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300">
            {l}
            <button
              onClick={() => removeLabel(l)}
              className="ml-0.5 text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
              aria-label={`Remove label ${l}`}
              title={`Remove ${l}`}
            >
              ✕
            </button>
          </span>
        )) : !adding && <span className="text-zinc-600">None</span>}
        {!adding && (
          <button
            onClick={() => setAdding(true)}
            className="rounded-full bg-zinc-800 hover:bg-zinc-700 px-1.5 py-0.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
            aria-label="Add label"
            title="Add label"
          >
            +
          </button>
        )}
      </div>
      {adding && (
        <div className="relative mt-1">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={(e) => {
              if (dropdownRef.current?.contains(e.relatedTarget as Node)) return;
              setTimeout(() => setAdding(false), 150);
            }}
            placeholder="Type a label…"
            aria-label="Label input"
            className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none"
          />
          {suggestions.length > 0 && (
            <ul
              ref={dropdownRef}
              role="listbox"
              aria-label="Label suggestions"
              className="absolute z-50 mt-0.5 w-full max-h-40 overflow-auto rounded border border-zinc-700 bg-zinc-900 shadow-lg"
            >
              {suggestions.map((s, i) => (
                <li
                  key={s}
                  role="option"
                  aria-selected={i === highlightIdx}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => addLabel(s)}
                  className={`cursor-pointer px-2 py-1 text-sm ${i === highlightIdx ? "bg-blue-600 text-white" : "text-zinc-300 hover:bg-zinc-800"}`}
                >
                  {s}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Time Tracking ── */

const TIMER_STORAGE_KEY = "jira-ui-timers";

function loadTimers(): Record<string, TimerState> {
  try {
    const stored = localStorage.getItem(TIMER_STORAGE_KEY);
    return stored ? JSON.parse(stored) : {};
  } catch {
    return {};
  }
}

function persistTimers(timers: Record<string, TimerState>) {
  localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(timers));
}

function formatElapsed(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function formatSecondsToJira(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  if (minutes > 0) return `${minutes}m`;
  return "1m";
}

function useIssueTimer(issueKey: string) {
  const [timers, setTimers] = useState<Record<string, TimerState>>(loadTimers);
  const timer = timers[issueKey];
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!timer?.running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [timer?.running]);

  const elapsed = timer
    ? timer.running
      ? timer.elapsed + (now - timer.startedAt)
      : timer.elapsed
    : 0;

  const updateTimers = (fn: (prev: Record<string, TimerState>) => Record<string, TimerState>) => {
    setTimers((prev) => {
      const next = fn(prev);
      persistTimers(next);
      return next;
    });
  };

  const start = () => {
    setNow(Date.now());
    updateTimers((prev) => ({
      ...prev,
      [issueKey]: {
        issueKey,
        startedAt: Date.now(),
        elapsed: prev[issueKey]?.elapsed || 0,
        running: true,
      },
    }));
  };

  const pause = () => {
    updateTimers((prev) => {
      const t = prev[issueKey];
      if (!t || !t.running) return prev;
      return {
        ...prev,
        [issueKey]: {
          ...t,
          elapsed: t.elapsed + (Date.now() - t.startedAt),
          running: false,
        },
      };
    });
  };

  const stop = () => {
    updateTimers((prev) => {
      const copy = { ...prev };
      delete copy[issueKey];
      return copy;
    });
  };

  return { elapsed, running: timer?.running || false, hasTimer: !!timer, start, pause, stop };
}

function IssueTimer({ issueKey, onLogWork }: { issueKey: string; onLogWork: (prefill: string) => void }) {
  const { elapsed, running, hasTimer, start, pause, stop } = useIssueTimer(issueKey);

  const handleStop = () => {
    const totalSeconds = Math.floor(elapsed / 1000);
    onLogWork(totalSeconds > 0 ? formatSecondsToJira(totalSeconds) : "");
    stop();
  };

  return (
    <div className="flex items-center gap-2" data-testid="issue-timer">
      <span className="font-mono text-sm text-zinc-300" data-testid="timer-display">
        {hasTimer ? formatElapsed(elapsed) : "0s"}
      </span>
      {!running ? (
        <button
          onClick={start}
          className="rounded bg-green-700 px-2 py-0.5 text-xs text-white hover:bg-green-600 transition-colors cursor-pointer"
          aria-label={hasTimer ? "Resume timer" : "Start timer"}
          data-testid="timer-start"
        >
          {hasTimer ? "▶ Resume" : "▶ Start"}
        </button>
      ) : (
        <button
          onClick={pause}
          className="rounded bg-yellow-700 px-2 py-0.5 text-xs text-white hover:bg-yellow-600 transition-colors cursor-pointer"
          aria-label="Pause timer"
          data-testid="timer-pause"
        >
          ⏸ Pause
        </button>
      )}
      {hasTimer && (
        <button
          onClick={handleStop}
          className="rounded bg-red-700 px-2 py-0.5 text-xs text-white hover:bg-red-600 transition-colors cursor-pointer"
          aria-label="Stop timer and log"
          data-testid="timer-stop"
        >
          ⏹ Stop & Log
        </button>
      )}
    </div>
  );
}

function LogWorkModal({
  issueKey,
  prefill,
  onClose,
  onSuccess,
}: {
  issueKey: string;
  prefill?: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  useEscapeKey(onClose);
  const [timeSpent, setTimeSpent] = useState(prefill || "");
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!timeSpent.trim()) {
      setError("Time spent is required (e.g. 1h 30m)");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`${API}/api/issues/${issueKey}/worklog`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timeSpent: timeSpent.trim(), comment: comment.trim() }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || `Error ${res.status}`);
      }
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to log work");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" role="dialog" aria-label="Log work">
      <div className="w-full max-w-md mx-4 rounded-lg border border-zinc-700 bg-zinc-900 p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-zinc-100">Log Work — {issueKey}</h3>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-200" aria-label="Close log work modal">✕</button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Time Spent *</label>
            <input
              type="text"
              value={timeSpent}
              onChange={(e) => setTimeSpent(e.target.value)}
              placeholder="e.g. 1h 30m, 2h, 45m"
              className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none"
              aria-label="Time spent"
              autoFocus
              data-testid="log-work-time"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Description</label>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="What did you work on?"
              rows={3}
              className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none resize-none"
              aria-label="Work description"
              data-testid="log-work-comment"
            />
          </div>
          {error && <p className="text-xs text-red-400" data-testid="log-work-error">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-3 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-500 disabled:opacity-50 transition-colors cursor-pointer"
              data-testid="log-work-submit"
            >
              {submitting ? "Logging..." : "Log Work"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function TimeTrackingBar({ timeTracking }: { timeTracking?: TimeTracking }) {
  if (!timeTracking) return null;
  const { originalEstimateSeconds, timeSpentSeconds, timeSpent, originalEstimate, remainingEstimate } = timeTracking;
  if (!originalEstimateSeconds && !timeSpentSeconds) return null;

  const percent = originalEstimateSeconds > 0
    ? Math.min(100, Math.round((timeSpentSeconds / originalEstimateSeconds) * 100))
    : 0;
  const overEstimate = originalEstimateSeconds > 0 && timeSpentSeconds > originalEstimateSeconds;

  return (
    <div data-testid="time-tracking-bar">
      <label className="block text-xs text-zinc-500 mb-1">Time Tracking</label>
      <div className="space-y-1">
        {originalEstimateSeconds > 0 && (
          <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div
              className={`h-full rounded-full transition-all ${overEstimate ? "bg-red-500" : "bg-blue-500"}`}
              style={{ width: `${Math.min(percent, 100)}%` }}
            />
          </div>
        )}
        <div className="flex justify-between text-xs text-zinc-400">
          <span data-testid="time-logged">Logged: {timeSpent || "0m"}</span>
          {originalEstimate && <span data-testid="time-estimated">Estimated: {originalEstimate}</span>}
          {remainingEstimate && <span>Remaining: {remainingEstimate}</span>}
        </div>
        {originalEstimateSeconds > 0 && (
          <span className="text-xs text-zinc-500" data-testid="time-percent">{percent}%</span>
        )}
      </div>
    </div>
  );
}

function WorklogHistory({ issueKey }: { issueKey: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["worklogs", issueKey],
    queryFn: async () => {
      const res = await fetch(`${API}/api/issues/${issueKey}/worklog`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ worklogs: WorklogEntry[]; total: number }>;
    },
    enabled: !!issueKey,
    staleTime: CACHE_STATIC,
  });

  if (isLoading) return <p className="text-xs text-zinc-500">Loading work logs...</p>;
  if (!data?.worklogs?.length) return <p className="text-xs text-zinc-500" data-testid="no-worklogs">No work logged yet.</p>;

  return (
    <div data-testid="worklog-history">
      <label className="block text-xs text-zinc-500 mb-2">Work Log ({data.total} {data.total === 1 ? "entry" : "entries"})</label>
      <div className="space-y-2 max-h-48 overflow-y-auto">
        {data.worklogs.map((w) => (
          <div key={w.id} className="rounded border border-zinc-800 bg-zinc-900/50 p-2 text-xs" data-testid="worklog-entry">
            <div className="flex items-center justify-between">
              <span className="font-medium text-zinc-200">{w.timeSpent}</span>
              <span className="text-zinc-500">{w.created ? new Date(w.created).toLocaleDateString() : ""}</span>
            </div>
            {w.author?.displayName && (
              <span className="text-zinc-400">{w.author.displayName}</span>
            )}
            {w.comment && <p className="mt-1 text-zinc-400">{w.comment}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Attachments ── */

function attachmentIcon(mime: string): string {
  if (mime.startsWith("image/")) return "🖼️";
  if (mime === "application/pdf") return "📄";
  if (mime.startsWith("video/")) return "🎞️";
  if (mime.startsWith("audio/")) return "🎵";
  if (/zip|compressed|tar|gzip/.test(mime)) return "🗜️";
  if (/sheet|excel|csv/.test(mime)) return "📊";
  if (/text|json|xml/.test(mime)) return "📝";
  return "📎";
}

function AttachmentList({ attachments }: { attachments: Attachment[] }) {
  if (!attachments.length) return null;
  return (
    <div data-testid="attachments">
      <label className="block text-xs text-zinc-500 mb-2">Attachments ({attachments.length})</label>
      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {attachments.map((a) => (
          <li key={a.id} className="overflow-hidden rounded-md border border-zinc-800 bg-zinc-900/50 hover:border-zinc-700 transition-colors" data-testid="attachment">
            <a href={attachmentUrl(a.id)} target="_blank" rel="noopener noreferrer" title={`Open ${a.filename}`} className="block">
              {a.hasThumbnail ? (
                <img src={thumbnailUrl(a.id)} alt="" loading="lazy" className="h-24 w-full object-cover bg-zinc-900" />
              ) : (
                <div className="flex h-24 items-center justify-center bg-zinc-900 text-3xl" aria-hidden="true">{attachmentIcon(a.mimeType)}</div>
              )}
            </a>
            <div className="flex items-center gap-1 px-2 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs text-zinc-200" title={a.filename}>{a.filename}</p>
                <p className="text-[11px] text-zinc-500">
                  {formatBytes(a.size)}
                  {a.created ? ` · ${new Date(a.created).toLocaleDateString()}` : ""}
                </p>
              </div>
              <a
                href={attachmentUrl(a.id, true)}
                download
                aria-label={`Download ${a.filename}`}
                title="Download"
                className="shrink-0 rounded px-1.5 py-0.5 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                ↓
              </a>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ── Comments ── */

const COMMENT_PAGE_SIZE = 50;

async function sendJson(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data?.detail === "string" ? data.detail : `Request failed (${res.status})`);
  }
  return res.json();
}

function CommentCard({
  comment: c,
  issueKey,
  host,
  mine,
  orphanReply,
  editing,
  saving,
  onEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  onReply,
}: {
  comment: IssueComment;
  issueKey: string;
  host: string;
  mine: boolean;
  orphanReply: boolean;
  editing: boolean;
  saving: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: (adf: AdfNode) => void;
  onDelete: () => void;
  onReply: () => void;
}) {
  const editable = adfIsEditable(c.bodyAdf);
  const edited = !!c.updated && !!c.created && c.updated !== c.created;
  const action = "text-zinc-500 hover:text-zinc-200 cursor-pointer";

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3" data-testid="comment">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        {c.author?.avatarUrl && <img src={c.author.avatarUrl} alt="" className="h-5 w-5 rounded-full" />}
        <span className="font-medium text-zinc-200">{c.author?.displayName || "Unknown"}</span>
        <span className="text-zinc-500" title={c.created || ""}>{c.created ? new Date(c.created).toLocaleString() : ""}</span>
        {edited && <span className="text-zinc-600" title={`Edited ${new Date(c.updated!).toLocaleString()}`}>(edited)</span>}
        {orphanReply && <span className="text-zinc-600" title="The comment it replies to is further down — load older comments">↳ reply</span>}
        {c.visibility?.value && <span className="rounded bg-amber-500/15 px-1.5 text-amber-300" title="Restricted visibility">🔒 {c.visibility.value}</span>}
        {c.jsdPublic === false && <span className="rounded bg-amber-500/15 px-1.5 text-amber-300">Internal</span>}
        {!editing && (
          <span className="ml-auto flex items-center gap-3">
            <button onClick={onReply} className={action} aria-label="Reply to comment">Reply</button>
            {mine && (editable ? (
              <button onClick={onEdit} className={action} aria-label="Edit comment">Edit</button>
            ) : host ? (
              <a
                href={`${host}/browse/${issueKey}?focusedCommentId=${c.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-500 hover:text-blue-400"
                title="Uses text colour or sub/superscript formatting this editor can't preserve"
              >
                Edit in Jira ↗
              </a>
            ) : null)}
            {mine && <button onClick={onDelete} className="text-zinc-500 hover:text-red-400 cursor-pointer" aria-label="Delete comment">Delete</button>}
          </span>
        )}
      </div>
      {editing ? (
        <RichTextEditor
          initialAdf={c.bodyAdf}
          placeholder="Edit comment…"
          saving={saving}
          autoFocus
          issueKey={issueKey}
          onSave={(adf) => { if (!adfIsBlank(adf)) onSaveEdit(adf); }}
          onCancel={onCancelEdit}
        />
      ) : c.bodyAdf ? (
        <div className="text-sm"><AdfRenderer node={c.bodyAdf} /></div>
      ) : null}
    </div>
  );
}

function CommentsSection({ issueKey, commentCount }: { issueKey: string; commentCount?: number }) {
  const queryClient = useQueryClient();
  const host = useJiraHost();
  const [composing, setComposing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // threadId = root shown on screen; parentId = what Jira gets (always the thread root).
  const [replyTo, setReplyTo] = useState<{ threadId: string; parentId: string; initial: AdfNode | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const { data: me } = useQuery({
    queryKey: ["myself"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/myself`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<JiraUser>;
    },
    staleTime: CACHE_STATIC,
  });

  const commentsQuery = useInfiniteQuery({
    queryKey: ["comments", issueKey],
    queryFn: async ({ pageParam }) => {
      const res = await fetch(`${API}/api/issues/${issueKey}/comments?start_at=${pageParam}&max_results=${COMMENT_PAGE_SIZE}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<CommentPage>;
    },
    initialPageParam: 0,
    getNextPageParam: (last) => {
      const loaded = last.comments?.length ?? 0;
      const next = (last.startAt ?? 0) + loaded;
      return loaded > 0 && next < last.total ? next : undefined;
    },
    enabled: !!issueKey,
    staleTime: CACHE_DETAIL,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["comments", issueKey] });
    queryClient.invalidateQueries({ queryKey: ["issue", issueKey] });
  };

  const addMutation = useMutation({
    mutationFn: ({ adf, parentId }: { adf: AdfNode; parentId?: string }) =>
      sendJson(`${API}/api/issues/${issueKey}/comments`, "POST", parentId ? { body_adf: adf, parent_id: parentId } : { body_adf: adf }),
    onSuccess: (data: { threaded?: boolean }, vars) => {
      setComposing(false);
      setReplyTo(null);
      setNotice(
        vars.parentId && data?.threaded === false
          ? "Jira saved your reply as a regular comment (it didn't accept the thread link)."
          : null,
      );
      refresh();
    },
  });
  const editMutation = useMutation({
    mutationFn: ({ id, adf }: { id: string; adf: AdfNode }) =>
      sendJson(`${API}/api/issues/${issueKey}/comments/${id}`, "PUT", { body_adf: adf }),
    onSuccess: () => { setEditingId(null); refresh(); },
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => sendJson(`${API}/api/issues/${issueKey}/comments/${id}`, "DELETE"),
    onSuccess: () => { setConfirmDeleteId(null); refresh(); },
  });

  // Escape while the delete dialog is open must only close the dialog, not the whole issue panel.
  useEffect(() => {
    if (!confirmDeleteId) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        setConfirmDeleteId(null);
      }
    };
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, [confirmDeleteId]);

  const pages = commentsQuery.data?.pages ?? [];
  const comments = pages.flatMap((p) => p.comments ?? []);
  const total = pages[0]?.total ?? commentCount ?? 0;
  const mutationError = (addMutation.error || editMutation.error || deleteMutation.error) as Error | null;

  // Jira threads one level deep: replies point at their root. Roots keep the list order (newest
  // first); replies read top-down like Jira (oldest first). A reply whose root isn't loaded yet
  // (older page) is shown on its own until "Load older comments" brings the root in.
  const loadedIds = new Set(comments.map((c) => c.id));
  const repliesByRoot = new Map<string, IssueComment[]>();
  const roots: IssueComment[] = [];
  for (const c of comments) {
    if (c.parentId && loadedIds.has(c.parentId)) {
      repliesByRoot.set(c.parentId, [...(repliesByRoot.get(c.parentId) ?? []), c]);
    } else {
      roots.push(c);
    }
  }
  for (const list of repliesByRoot.values()) {
    list.sort((a, b) => (a.created ?? "").localeCompare(b.created ?? ""));
  }

  const startReply = (threadId: string, target: IssueComment) => {
    addMutation.reset();
    setNotice(null);
    const mention: AdfNode[] =
      target.author && target.author.accountId !== me?.accountId
        ? [{ type: "mention", attrs: { id: target.author.accountId, text: `@${target.author.displayName}` } }, { type: "text", text: " " }]
        : [];
    setReplyTo({
      threadId,
      parentId: target.parentId ?? target.id,
      initial: mention.length ? { type: "doc", version: 1, content: [{ type: "paragraph", content: mention }] } : null,
    });
  };

  const renderCard = (c: IssueComment, threadId: string, orphanReply = false) => (
    <CommentCard
      key={c.id}
      comment={c}
      issueKey={issueKey}
      host={host}
      mine={!!me?.accountId && c.author?.accountId === me.accountId}
      orphanReply={orphanReply}
      editing={editingId === c.id}
      saving={editMutation.isPending}
      onEdit={() => { editMutation.reset(); setEditingId(c.id); }}
      onCancelEdit={() => setEditingId(null)}
      onSaveEdit={(adf) => editMutation.mutate({ id: c.id, adf })}
      onDelete={() => setConfirmDeleteId(c.id)}
      onReply={() => startReply(threadId, c)}
    />
  );

  return (
    <div data-testid="comments-section">
      <label className="block text-xs text-zinc-500 mb-2">Comments ({total})</label>

      {/* Composer */}
      {composing ? (
        <div className="mb-4">
          <RichTextEditor
            initialAdf={null}
            placeholder="Add a comment…"
            saveLabel="Comment"
            saving={addMutation.isPending && !replyTo}
            autoFocus
            issueKey={issueKey}
            onSave={(adf) => { if (!adfIsBlank(adf)) addMutation.mutate({ adf }); }}
            onCancel={() => { setComposing(false); addMutation.reset(); }}
          />
        </div>
      ) : (
        <button
          onClick={() => setComposing(true)}
          className="mb-4 w-full rounded-lg border border-dashed border-zinc-700 bg-zinc-900/30 p-3 text-left text-sm text-zinc-500 hover:border-zinc-600 hover:text-zinc-400 transition-colors cursor-pointer"
          data-testid="add-comment"
        >
          Add a comment…
        </button>
      )}

      {mutationError && <p className="mb-2 text-xs text-red-400" role="alert">{mutationError.message}</p>}
      {notice && <p className="mb-2 text-xs text-amber-300" role="status">{notice}</p>}

      {commentsQuery.isLoading && <p className="text-xs text-zinc-500">Loading comments…</p>}
      {commentsQuery.isError && (
        <p className="text-xs text-red-400">
          Couldn't load comments.{" "}
          <button onClick={() => commentsQuery.refetch()} className="underline cursor-pointer">Retry</button>
        </p>
      )}
      {commentsQuery.isSuccess && comments.length === 0 && (
        <p className="text-xs text-zinc-500" data-testid="no-comments">No comments yet.</p>
      )}

      <ul className="space-y-3">
        {roots.map((root) => {
          const replies = repliesByRoot.get(root.id) ?? [];
          const replying = replyTo?.threadId === root.id;
          return (
            <li key={root.id} data-testid="comment-thread">
              {renderCard(root, root.id, !!root.parentId)}
              {(replies.length > 0 || replying) && (
                <ul className="mt-2 ml-4 sm:ml-8 space-y-2 border-l-2 border-zinc-800 pl-3" data-testid="comment-replies">
                  {replies.map((r) => renderCard(r, root.id))}
                  {replying && (
                    <li data-testid="reply-composer">
                      <RichTextEditor
                        key={`${replyTo.parentId}-${replyTo.initial ? "m" : "e"}`}
                        initialAdf={replyTo.initial}
                        placeholder="Write a reply…"
                        saveLabel="Reply"
                        saving={addMutation.isPending}
                        autoFocus
                        issueKey={issueKey}
                        onSave={(adf) => { if (!adfIsBlank(adf)) addMutation.mutate({ adf, parentId: replyTo.parentId }); }}
                        onCancel={() => { setReplyTo(null); addMutation.reset(); }}
                      />
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      {commentsQuery.hasNextPage && (
        <button
          onClick={() => commentsQuery.fetchNextPage()}
          disabled={commentsQuery.isFetchingNextPage}
          className="mt-3 rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-200 disabled:opacity-50 cursor-pointer"
        >
          {commentsQuery.isFetchingNextPage ? "Loading…" : `Load older comments (${total - comments.length} more)`}
        </button>
      )}

      {confirmDeleteId && (
        <ConfirmDialog
          title="Delete comment"
          message="Delete this comment? This can't be undone."
          confirmLabel="Delete"
          confirmColor="bg-red-600 hover:bg-red-500"
          isPending={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate(confirmDeleteId)}
          onCancel={() => setConfirmDeleteId(null)}
        />
      )}
    </div>
  );
}

/* ── Epic / hierarchy / links ── */

function RelatedIssueRow({ issue, onOpen, assignee }: { issue: RelatedIssue; onOpen?: (key: string) => void; assignee?: JiraUser | null }) {
  return (
    <button
      onClick={() => onOpen?.(issue.key)}
      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-zinc-800 cursor-pointer"
      data-testid="related-issue"
    >
      {issue.type?.iconUrl ? <img src={issue.type.iconUrl} alt="" title={issue.type.name} className="h-4 w-4 shrink-0" /> : null}
      <span className="shrink-0 font-mono text-xs text-blue-400">{issue.key}</span>
      <span className={`min-w-0 flex-1 truncate ${issue.status?.category === "done" ? "text-zinc-500 line-through" : "text-zinc-200"}`}>{issue.summary}</span>
      {assignee?.avatarUrl && <img src={assignee.avatarUrl} alt={assignee.displayName} title={assignee.displayName} className="h-5 w-5 shrink-0 rounded-full" />}
      <span className="shrink-0"><StatusBadge status={issue.status?.name} /></span>
    </button>
  );
}

function ChildIssues({ issueKey, onOpen }: { issueKey: string; onOpen?: (key: string) => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["children", issueKey],
    queryFn: async () => {
      const res = await fetch(`${API}/api/issues/${issueKey}/children`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ issues: Issue[]; truncated: boolean; progress: Record<StatusCategory, number> }>;
    },
    staleTime: CACHE_DETAIL,
  });

  if (isLoading) return <p className="text-xs text-zinc-500">Loading child issues…</p>;
  const issues = data?.issues ?? [];
  if (!issues.length) return null;

  const p = data!.progress;
  const total = issues.length;
  const pct = (n: number) => `${(n / total) * 100}%`;

  return (
    <div data-testid="child-issues">
      <div className="mb-1.5 flex items-center justify-between text-xs text-zinc-500">
        <label>Child issues ({total}{data!.truncated ? "+" : ""})</label>
        <span>{Math.round((p.done / total) * 100)}% done</span>
      </div>
      <div
        className="mb-2 flex h-1.5 overflow-hidden rounded-full bg-zinc-800"
        role="progressbar"
        aria-label="Child issues done"
        aria-valuenow={p.done}
        aria-valuemax={total}
        title={`${p.done} done · ${p.indeterminate} in progress · ${p.new} to do`}
      >
        <div className="bg-green-600" style={{ width: pct(p.done) }} />
        <div className="bg-blue-600" style={{ width: pct(p.indeterminate) }} />
      </div>
      <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900/50 p-1">
        {issues.map((i) => (
          <RelatedIssueRow key={i.key} issue={{ key: i.key, summary: i.summary, status: i.status, type: i.type }} assignee={i.assignee} onOpen={onOpen} />
        ))}
      </div>
    </div>
  );
}

function LinkedIssues({ links, onOpen }: { links: NonNullable<IssueDetail["links"]>; onOpen?: (key: string) => void }) {
  if (!links.length) return null;
  const groups = new Map<string, RelatedIssue[]>();
  for (const l of links) groups.set(l.relation, [...(groups.get(l.relation) ?? []), l.issue]);
  return (
    <div data-testid="linked-issues">
      <label className="mb-1.5 block text-xs text-zinc-500">Linked issues ({links.length})</label>
      <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/50 p-1">
        {[...groups.entries()].map(([relation, issues]) => (
          <div key={relation}>
            <p className="px-2 pt-1 text-[11px] font-medium uppercase tracking-wide text-zinc-500">{relation}</p>
            {issues.map((i) => <RelatedIssueRow key={i.key} issue={i} onOpen={onOpen} />)}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Project picker: recents + server-side search (instead of listing every project) ── */

interface ProjectSummary { key: string; name: string; id: string; avatarUrl?: string }

const RECENT_PROJECTS_KEY = "jira-ui-recent-projects";

function readRecentProjectKeys(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_PROJECTS_KEY) || "[]");
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

function rememberRecentProject(key: string) {
  try {
    const next = [key, ...readRecentProjectKeys().filter((k) => k !== key)].slice(0, 10);
    localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

/**
 * Recent projects (picked here first, then Jira's recently viewed) or, while typing, Jira's
 * server-side project search — debounced so each keystroke doesn't hit the API.
 */
function useProjectPicker(allProjects: ProjectSummary[] | undefined, limit: number) {
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTerm(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  const search = useQuery({
    queryKey: ["project-search", term],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects/search?query=${encodeURIComponent(term)}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ProjectSummary[]>;
    },
    enabled: !!term,
    staleTime: CACHE_STATIC,
  });

  const jiraRecent = useQuery({
    queryKey: ["project-recent"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects/recent`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ProjectSummary[]>;
    },
    staleTime: CACHE_STATIC,
  });

  const known = new Map<string, ProjectSummary>();
  for (const p of [...(jiraRecent.data ?? []), ...(allProjects ?? [])]) known.set(p.key, p);
  const recents: ProjectSummary[] = [];
  for (const key of [...readRecentProjectKeys(), ...(jiraRecent.data ?? []).map((p) => p.key)]) {
    const p = known.get(key);
    if (p && !recents.some((r) => r.key === key)) recents.push(p);
    if (recents.length >= limit) break;
  }

  const searching = !!term;
  return {
    query,
    setQuery,
    searching,
    pending: query.trim() !== term || (searching ? search.isLoading : jiraRecent.isLoading && !recents.length),
    items: searching ? (search.data ?? []) : recents,
  };
}

function ProjectAvatar({ p, size }: { p: ProjectSummary; size: "sm" | "lg" }) {
  // Custom avatars need a Jira session cookie; show initials when the image can't load.
  const [broken, setBroken] = useState(false);
  const cls = size === "sm" ? "h-5 w-5 rounded text-[10px]" : "h-10 w-10 rounded-lg text-sm";
  return p.avatarUrl && !broken ? (
    <img src={p.avatarUrl} alt="" className={`${cls} shrink-0`} onError={() => setBroken(true)} />
  ) : (
    <span className={`${cls} flex shrink-0 items-center justify-center bg-zinc-700 font-bold text-zinc-200`}>{p.key.slice(0, 2)}</span>
  );
}

function ProjectSearchInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Escape" && value) { e.stopPropagation(); onChange(""); } }}
      placeholder="Search projects…"
      aria-label="Search projects"
      className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
    />
  );
}

/* ── Issue Detail Panel ── */

const FALLBACK_PRIORITIES = ["Highest", "High", "Medium", "Low", "Lowest"];

function IssueDetailPanel({
  issueKey,
  onClose,
  projectKey,
  isOnline = true,
  queueMutation,
  onOpenIssue,
}: {
  issueKey: string;
  onClose: () => void;
  projectKey?: string;
  isOnline?: boolean;
  queueMutation?: (url: string, method: string, body: unknown, desc: string) => Promise<void>;
  /** Navigate the panel to another issue (parent, child, linked). */
  onOpenIssue?: (key: string) => void;
}) {
  const queryClient = useQueryClient();

  const { data: issue, isLoading, error } = useQuery({
    queryKey: ["issue", issueKey],
    queryFn: async () => {
      const res = await fetch(`${API}/api/issues/${issueKey}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<IssueDetail>;
    },
    enabled: !!issueKey,
    staleTime: CACHE_DETAIL,
  });

  const resolvedProjectKey = projectKey || issue?.project?.key;

  const { data: priorities } = useQuery({
    queryKey: ["priorities"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/priorities`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<JiraPriority[]>;
    },
    staleTime: CACHE_STATIC,
  });

  const { data: members } = useQuery({
    queryKey: ["members", resolvedProjectKey],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects/${resolvedProjectKey}/members`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ProjectMember[]>;
    },
    enabled: !!resolvedProjectKey,
    staleTime: CACHE_STATIC,
  });

  const updateMutation = useMutation({
    mutationFn: async (fields: { summary?: string; description?: string; description_adf?: AdfNode; priority?: string; assignee?: string; duedate?: string | null; labels?: string[] }) => {
      const url = `${API}/api/issues/${issueKey}`;
      const init: RequestInit = { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields) };
      const res = queueMutation
        ? await offlineFetch(url, init, queueMutation, isOnline, `Update ${issueKey}`)
        : await fetch(url, init);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["issue", issueKey] });
      queryClient.invalidateQueries({ queryKey: ["issues"] });
    },
  });

  const transitionMutation = useMutation({
    mutationFn: async (transitionId: string) => {
      const url = `${API}/api/issues/${issueKey}/transition`;
      const init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transition_id: transitionId }) };
      const res = queueMutation
        ? await offlineFetch(url, init, queueMutation, isOnline, `Transition ${issueKey}`)
        : await fetch(url, init);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["issue", issueKey] });
      queryClient.invalidateQueries({ queryKey: ["issues"] });
    },
  });

  const [editingDescription, setEditingDescription] = useState(false);
  const [logWorkOpen, setLogWorkOpen] = useState(false);
  const [logWorkPrefill, setLogWorkPrefill] = useState("");

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (logWorkOpen) {
          setLogWorkOpen(false);
        } else if (editingDescription) {
          setEditingDescription(false);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, editingDescription, logWorkOpen]);

  if (isLoading) {
    return (
      <div className="fixed inset-0 z-50 flex" role="dialog" aria-label="Issue detail">
        <div className="hidden md:block md:w-[10%] bg-black/50" onClick={onClose} />
        <div className="w-full md:w-[90%] bg-zinc-950 border-l border-zinc-800 p-6 overflow-y-auto">
          <LoadingSpinner message="Loading issue…" />
        </div>
      </div>
    );
  }

  if (error || !issue) {
    return (
      <div className="fixed inset-0 z-50 flex" role="dialog" aria-label="Issue detail">
        <div className="hidden md:block md:w-[10%] bg-black/50" onClick={onClose} />
        <div className="w-full md:w-[90%] bg-zinc-950 border-l border-zinc-800 p-6 overflow-y-auto">
          <ErrorDisplay error={error as Error || new Error("Issue not found")} />
          <button onClick={onClose} className="mt-4 text-zinc-400 hover:text-zinc-200 text-sm cursor-pointer">Close</button>
        </div>
      </div>
    );
  }

  const formatDateTime = (d: string | null) => {
    if (!d) return "—";
    try {
      return new Date(d).toLocaleString();
    } catch {
      return d;
    }
  };

  // Only rare text formatting (colour, sub/superscript) can't round-trip through the editor.
  const descriptionEditable = adfIsEditable(issue.descriptionAdf);

  return (
    <AttachmentsContext.Provider value={issue.attachments ?? []}>
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-label="Issue detail">
      <div className="hidden md:block md:w-[10%] bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="w-full md:w-[90%] bg-zinc-950 border-l border-zinc-800 overflow-y-auto flex flex-col">
        {/* Panel header */}
        <div className="border-b border-zinc-800 px-4 sm:px-6 py-3 shrink-0 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="text-xs text-zinc-500">{issue.type?.name}</span>
              <span className="font-mono text-blue-400 font-semibold">{issue.key}</span>
              <OpenInJira path={`/browse/${issue.key}`} className="text-xs" />
              <IssueTimer issueKey={issueKey} onLogWork={(prefill) => { setLogWorkPrefill(prefill); setLogWorkOpen(true); }} />
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => { setLogWorkPrefill(""); setLogWorkOpen(true); }}
                className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-400 hover:border-blue-600 hover:text-blue-400 transition-colors cursor-pointer"
                aria-label="Log work"
                data-testid="log-work-button"
              >
                Log Work
              </button>
              <button
                onClick={onClose}
                className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
                aria-label="Close detail panel"
              >
                ✕
              </button>
            </div>
          </div>
        </div>

        {/* Panel body */}
        <div className="flex-1 px-4 sm:px-6 py-4 space-y-6">
          {/* Summary (editable), with the parent epic/initiative above it */}
          <div>
            {issue.parent && (
              <button
                onClick={() => onOpenIssue?.(issue.parent!.key)}
                className="mb-1 flex max-w-full items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
                title={`Open parent ${issue.parent.type?.name ?? ""}`}
                data-testid="issue-parent"
              >
                {issue.parent.type?.iconUrl && <img src={issue.parent.type.iconUrl} alt="" className="h-3.5 w-3.5 shrink-0" />}
                <span className="shrink-0 font-mono text-blue-400">{issue.parent.key}</span>
                <span className="truncate">{issue.parent.summary}</span>
                <span className="shrink-0 text-zinc-600">/</span>
              </button>
            )}
            <h2 className="text-lg sm:text-xl font-bold text-zinc-100">
              <InlineEditText
                value={issue.summary}
                onSave={(v) => updateMutation.mutate({ summary: v })}
                label="summary"
              />
            </h2>
          </div>

          {/* Status + Priority row */}
          <div className="flex flex-wrap gap-4 items-start">
            {/* Status transition */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Status</label>
              {issue.transitions?.length > 0 ? (
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) transitionMutation.mutate(e.target.value);
                  }}
                  aria-label="Transition status"
                  className={FILTER_SELECT_CLASS}
                >
                  <option value="" disabled>{issue.status?.name}</option>
                  {issue.transitions.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              ) : (
                <StatusBadge status={issue.status?.name} />
              )}
              {transitionMutation.isPending && <span className="text-xs text-zinc-500 ml-2">Saving...</span>}
            </div>

            {/* Priority (editable) */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Priority</label>
              <div className="flex items-center gap-1.5">
                <PriorityIcon priority={issue.priority?.name} />
                <InlineEditSelect
                  value={issue.priority?.name}
                  options={priorities?.map((p) => p.name) || FALLBACK_PRIORITIES}
                  onSave={(v) => updateMutation.mutate({ priority: v })}
                  label="priority"
                />
              </div>
            </div>
          </div>

          {/* Description (ADF with rich text edit, or editable plain text) */}
          <div>
            <div className="flex items-center gap-2 mb-1">
              <label className="block text-xs text-zinc-500">Description</label>
              {!editingDescription && descriptionEditable && (
                <button
                  onClick={() => setEditingDescription(true)}
                  className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
                  aria-label="Edit description"
                  title="Edit description"
                >
                  ✏️ Edit
                </button>
              )}
              {!descriptionEditable && (
                <span className="text-xs text-zinc-500" title="Uses text colour or sub/superscript formatting this editor can't preserve">
                  Edit in Jira <OpenInJira path={`/browse/${issue.key}`} />
                </span>
              )}
            </div>
            {editingDescription ? (
              <RichTextEditor
                initialAdf={issue.descriptionAdf}
                issueKey={issue.key}
                onSave={(adf) => {
                  updateMutation.mutate({ description_adf: adf });
                  setEditingDescription(false);
                }}
                onCancel={() => setEditingDescription(false)}
              />
            ) : issue.descriptionAdf ? (
              <div
                className={`rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 transition-colors ${descriptionEditable ? "cursor-pointer hover:border-zinc-700" : ""}`}
                onClick={descriptionEditable ? () => setEditingDescription(true) : undefined}
              >
                <AdfRenderer node={issue.descriptionAdf} />
              </div>
            ) : (
              <div
                onClick={() => setEditingDescription(true)}
                className="rounded-lg border border-dashed border-zinc-700 bg-zinc-900/30 p-4 text-sm text-zinc-500 cursor-pointer hover:border-zinc-600 hover:text-zinc-400 transition-colors"
              >
                Click to add a description…
              </div>
            )}
          </div>

          {/* Attachments */}
          <AttachmentList attachments={issue.attachments ?? []} />

          {/* Hierarchy: an epic's issues or a story's subtasks, then issue links */}
          <ChildIssues issueKey={issueKey} onOpen={onOpenIssue} />
          <LinkedIssues links={issue.links ?? []} onOpen={onOpenIssue} />

          {/* Metadata grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            {/* Assignee (editable) */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Assignee</label>
              <div className="flex items-center gap-2 text-zinc-200">
                {issue.assignee?.avatarUrl && (
                  <img src={issue.assignee.avatarUrl} alt="" className="w-5 h-5 rounded-full" />
                )}
                {members ? (
                  <InlineEditSelect
                    value={issue.assignee?.accountId || ""}
                    displayValue={issue.assignee?.displayName || ""}
                    options={members.map((m) => ({ value: m.accountId, label: m.displayName }))}
                    onSave={(v) => updateMutation.mutate({ assignee: v })}
                    label="assignee"
                    placeholder="Unassigned"
                  />
                ) : (
                  <InlineEditText
                    value={issue.assignee?.displayName || ""}
                    onSave={(v) => updateMutation.mutate({ assignee: v })}
                    label="assignee"
                  />
                )}
              </div>
            </div>

            {/* Reporter */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Reporter</label>
              <div className="flex items-center gap-2 text-zinc-300">
                {issue.reporter?.avatarUrl && (
                  <img src={issue.reporter.avatarUrl} alt="" className="w-5 h-5 rounded-full" />
                )}
                <span>{issue.reporter?.displayName || "—"}</span>
              </div>
            </div>

            {/* Labels (editable) */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Labels</label>
              <InlineEditLabels
                labels={issue.labels || []}
                onSave={(newLabels) => updateMutation.mutate({ labels: newLabels })}
              />
            </div>

            {/* Due Date (editable) */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Due Date</label>
              <InlineEditDate
                value={issue.dueDate}
                onSave={(v) => updateMutation.mutate({ duedate: v })}
                label="due date"
              />
            </div>

            {/* Created */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Created</label>
              <span className="text-zinc-400 text-xs">{formatDateTime(issue.created)}</span>
            </div>

            {/* Updated */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Updated</label>
              <span className="text-zinc-400 text-xs">{formatDateTime(issue.updated)}</span>
            </div>
          </div>

          {/* Time Tracking */}
          <TimeTrackingBar timeTracking={issue.timeTracking} />

          {/* Work Log History */}
          <WorklogHistory issueKey={issueKey} />

          {/* Mutation feedback */}
          {updateMutation.isPending && <p className="text-xs text-zinc-500">Saving changes...</p>}
          {updateMutation.isError && <p className="text-xs text-red-400">Failed to save changes.</p>}

          {/* Comments */}
          <CommentsSection issueKey={issueKey} commentCount={issue.commentCount} />
        </div>
      </div>

      {/* Log Work Modal */}
      {logWorkOpen && (
        <LogWorkModal
          issueKey={issueKey}
          prefill={logWorkPrefill}
          onClose={() => setLogWorkOpen(false)}
          onSuccess={() => {
            queryClient.invalidateQueries({ queryKey: ["issue", issueKey] });
            queryClient.invalidateQueries({ queryKey: ["worklogs", issueKey] });
          }}
        />
      )}
    </div>
    </AttachmentsContext.Provider>
  );
}

/* ── Board View (Kanban) ── */

type StatusCategory = "new" | "indeterminate" | "done";
type SwimlaneSetting = "none" | "assignee" | "priority";

const CATEGORY_LABELS: Record<StatusCategory, string> = {
  new: "To Do",
  indeterminate: "In Progress",
  done: "Done",
};

/** Status-category dot shown in board column headers. */
const CATEGORY_COLORS: Record<StatusCategory, string> = {
  new: "bg-zinc-500",
  indeterminate: "bg-blue-500",
  done: "bg-green-500",
};

const CATEGORY_ORDER: StatusCategory[] = ["new", "indeterminate", "done"];

function DraggableCard({
  issue,
  onSelect,
  isDragOverlay,
  onMoveToCategory,
  onMoveLeft,
  onMoveRight,
  showParent = true,
}: {
  issue: Issue;
  onSelect?: (key: string) => void;
  isDragOverlay?: boolean;
  onMoveToCategory?: (issueKey: string, targetCategory: StatusCategory) => void;
  /** Real-board column moves (mobile arrows); used instead of onMoveToCategory. */
  onMoveLeft?: () => void;
  onMoveRight?: () => void;
  showParent?: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: issue.key,
    data: { issue },
  });

  const initials = issue.assignee?.displayName
    ?.split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2) || "";

  return (
    <div
      ref={isDragOverlay ? undefined : setNodeRef}
      {...(isDragOverlay ? {} : { ...listeners, ...attributes })}
      onClick={(e) => {
        if (!isDragging) {
          e.stopPropagation();
          onSelect?.(issue.key);
        }
      }}
      className={`rounded-lg border border-zinc-800 bg-zinc-900 p-3 cursor-grab active:cursor-grabbing transition-all hover:border-zinc-700 ${
        isDragging && !isDragOverlay ? "opacity-30" : ""
      } ${isDragOverlay ? "shadow-xl shadow-black/50 ring-2 ring-blue-500/50" : ""}`}
      role="article"
      aria-label={`Issue ${issue.key}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <span className="font-mono text-xs text-blue-400">{issue.key}</span>
          <OpenInJira path={`/browse/${issue.key}`} className="text-xs ml-1" />
          <p className="mt-0.5 text-sm text-zinc-200 line-clamp-2">{issue.summary}</p>
          {showParent && issue.parent && (
            <span
              className="mt-1.5 inline-block max-w-full truncate rounded bg-purple-500/15 px-1.5 py-0.5 text-[11px] text-purple-300"
              title={`${issue.parent.key} · ${issue.parent.summary}`}
              data-testid="card-parent"
            >
              {issue.parent.summary || issue.parent.key}
            </span>
          )}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <PriorityIcon priority={issue.priority?.name} />
          <span className="text-xs text-zinc-500">{issue.type?.name}</span>
        </div>
        {issue.assignee ? (
          issue.assignee.avatarUrl ? (
            <img
              src={issue.assignee.avatarUrl}
              alt={issue.assignee.displayName}
              title={issue.assignee.displayName}
              className="h-6 w-6 rounded-full"
            />
          ) : (
            <span
              title={issue.assignee.displayName}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-700 text-[10px] font-medium text-zinc-300"
            >
              {initials}
            </span>
          )
        ) : null}
      </div>
      {/* Quick-action arrows for mobile (real board columns) */}
      {!onMoveToCategory && (onMoveLeft || onMoveRight) && !isDragOverlay && (
        <div className="mt-2 flex items-center justify-between sm:hidden" role="group" aria-label={`Move ${issue.key}`}>
          {onMoveLeft ? (
            <button onClick={(e) => { e.stopPropagation(); onMoveLeft(); }} className="rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors" aria-label={`Move ${issue.key} left`}>←</button>
          ) : <span />}
          {onMoveRight ? (
            <button onClick={(e) => { e.stopPropagation(); onMoveRight(); }} className="rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors" aria-label={`Move ${issue.key} right`}>→</button>
          ) : <span />}
        </div>
      )}
      {/* Quick-action arrows for mobile */}
      {onMoveToCategory && !isDragOverlay && (
        <div className="mt-2 flex items-center justify-between sm:hidden" role="group" aria-label={`Move ${issue.key}`}>
          {(issue.status?.category as StatusCategory) !== "new" ? (
            <button
              onClick={(e) => { e.stopPropagation(); const idx = CATEGORY_ORDER.indexOf(issue.status.category as StatusCategory); if (idx > 0) onMoveToCategory(issue.key, CATEGORY_ORDER[idx - 1]); }}
              className="rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors"
              aria-label={`Move ${issue.key} left`}
            >
              ←
            </button>
          ) : <span />}
          {(issue.status?.category as StatusCategory) !== "done" ? (
            <button
              onClick={(e) => { e.stopPropagation(); const idx = CATEGORY_ORDER.indexOf(issue.status.category as StatusCategory); if (idx < CATEGORY_ORDER.length - 1) onMoveToCategory(issue.key, CATEGORY_ORDER[idx + 1]); }}
              className="rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors"
              aria-label={`Move ${issue.key} right`}
            >
              →
            </button>
          ) : <span />}
        </div>
      )}
    </div>
  );
}

function DroppableColumn({
  category,
  issues,
  swimlane,
  onSelectIssue,
  onMoveToCategory,
}: {
  category: StatusCategory;
  issues: Issue[];
  swimlane: SwimlaneSetting;
  onSelectIssue?: (key: string) => void;
  onMoveToCategory?: (issueKey: string, targetCategory: StatusCategory) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `column-${category}`,
    data: { category },
  });

  const renderCards = (cardIssues: Issue[]) =>
    cardIssues.map((issue) => (
      <DraggableCard key={issue.key} issue={issue} onSelect={onSelectIssue} onMoveToCategory={onMoveToCategory} />
    ));

  const renderSwimlanes = () => {
    if (swimlane === "none") return renderCards(issues);

    const groups = new Map<string, Issue[]>();
    for (const issue of issues) {
      const key =
        swimlane === "assignee"
          ? issue.assignee?.displayName || "Unassigned"
          : issue.priority?.name || "None";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(issue);
    }

    // Sort groups
    const sortedKeys = [...groups.keys()].sort((a, b) => {
      if (swimlane === "assignee") {
        if (a === "Unassigned") return 1;
        if (b === "Unassigned") return -1;
        return a.localeCompare(b);
      }
      // Priority order
      const order = ["Highest", "High", "Medium", "Low", "Lowest", "None"];
      return order.indexOf(a) - order.indexOf(b);
    });

    return sortedKeys.map((key) => (
      <SwimlaneGroup key={key} label={key} issues={groups.get(key)!} onSelectIssue={onSelectIssue} onMoveToCategory={onMoveToCategory} />
    ));
  };

  return (
    <div
      ref={setNodeRef}
      className={`flex min-w-[280px] flex-1 flex-col rounded-lg bg-zinc-950/50 ${
        isOver ? "ring-2 ring-blue-500/30 bg-blue-950/20" : ""
      }`}
      data-testid={`board-column-${category}`}
    >
      <div className="flex items-center gap-2 px-3 py-2.5">
        <span className={`h-2 w-2 shrink-0 rounded-full ${CATEGORY_COLORS[category]}`} aria-hidden="true" />
        <h3 className="truncate text-xs font-semibold uppercase tracking-wide text-zinc-400">
          {CATEGORY_LABELS[category]}
        </h3>
        <span className="ml-auto text-xs tabular-nums text-zinc-500">
          {issues.length}
        </span>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto px-2 pb-2">
        {renderSwimlanes()}
      </div>
    </div>
  );
}

function SwimlaneGroup({
  label,
  issues,
  onSelectIssue,
  onMoveToCategory,
}: {
  label: string;
  issues: Issue[];
  onSelectIssue?: (key: string) => void;
  onMoveToCategory?: (issueKey: string, targetCategory: StatusCategory) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="mb-1">
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors cursor-pointer"
        aria-expanded={!collapsed}
        aria-label={`Swimlane ${label}`}
      >
        <span className={`transition-transform ${collapsed ? "" : "rotate-90"}`}>▶</span>
        <span className="font-medium">{label}</span>
        <span className="text-zinc-600">({issues.length})</span>
      </button>
      {!collapsed && (
        <div className="mt-1 space-y-2">
          {issues.map((issue) => (
            <DraggableCard key={issue.key} issue={issue} onSelect={onSelectIssue} onMoveToCategory={onMoveToCategory} />
          ))}
        </div>
      )}
    </div>
  );
}

type BoardViewProps = {
  project: string;
  filters: Filters;
  onIssuesLoaded?: (issues: Issue[]) => void;
  onSelectIssue?: (key: string) => void;
  isOnline?: boolean;
  queueMutation?: (url: string, method: string, body: unknown, desc: string) => Promise<void>;
};

interface JiraBoardSummary { id: number; name: string; type: string; projectKey: string }

/** A project's own Jira board when it has one; otherwise the generic To Do / In Progress / Done board. */
function BoardView(props: BoardViewProps) {
  const { project } = props;
  const { data: boards, isLoading } = useQuery({
    queryKey: ["boards", project],
    queryFn: async () => {
      const res = await fetch(`${API}/api/boards?project=${encodeURIComponent(project)}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return ((await res.json()) as { boards: JiraBoardSummary[] }).boards ?? [];
    },
    enabled: !!project,
    staleTime: CACHE_STATIC,
  });

  if (!project) return <CategoryBoardView {...props} />;
  if (isLoading) return <LoadingSpinner message="Loading board…" />;
  if (!boards?.length) return <CategoryBoardView {...props} />;
  return <JiraBoardView {...props} boards={boards} />;
}

function CategoryBoardView({
  project,
  filters,
  onIssuesLoaded,
  onSelectIssue,
  isOnline = true,
  queueMutation,
}: BoardViewProps) {
  const queryClient = useQueryClient();
  const [swimlane, setSwimlane] = usePersistentState<SwimlaneSetting>("jira-ui-board-swimlane", "none", (v) =>
    ["none", "assignee", "priority"].includes(v as string));
  const [activeIssue, setActiveIssue] = useState<Issue | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  );

  const { data, isLoading, error } = useQuery({
    queryKey: ["issues", project, "updated", "DESC", filters.status, filters.type, filters.assignee, "board"],
    queryFn: async () => {
      const params = new URLSearchParams({ max_results: "200", start_at: "0", sort_by: "updated", sort_order: "DESC" });
      if (project) params.set("project", project);
      if (filters.status) params.set("status", filters.status);
      if (filters.type) params.set("type", filters.type);
      if (filters.assignee) params.set("assignee", filters.assignee);
      const res = await fetch(`${API}/api/issues?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ issues: Issue[]; total: number }>;
    },
    staleTime: CACHE_LIST,
  });

  useEffect(() => {
    if (data?.issues) onIssuesLoaded?.(data.issues);
  }, [data?.issues, onIssuesLoaded]);

  const transitionMutation = useMutation({
    mutationFn: async ({ issueKey, transitionId }: { issueKey: string; transitionId: string }) => {
      const url = `${API}/api/issues/${issueKey}/transition`;
      const init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transition_id: transitionId }) };
      const res = queueMutation
        ? await offlineFetch(url, init, queueMutation, isOnline, `Transition ${issueKey}`)
        : await fetch(url, init);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["issues"] });
    },
  });

  const handleDragStart = (event: DragStartEvent) => {
    const issue = event.active.data.current?.issue as Issue | undefined;
    if (issue) setActiveIssue(issue);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveIssue(null);
    const { active, over } = event;
    if (!over) return;

    const issue = active.data.current?.issue as Issue | undefined;
    if (!issue) return;

    const targetColumnId = over.id as string;
    const targetCategory = targetColumnId.replace("column-", "") as StatusCategory;
    const currentCategory = issue.status.category as StatusCategory;

    if (targetCategory === currentCategory) return;

    // Fetch issue detail to get available transitions
    try {
      const res = await fetch(`${API}/api/issues/${issue.key}`);
      if (!res.ok) return;
      const detail = (await res.json()) as IssueDetail;

      // Map target category to likely transition names
      const categoryTransitionNames: Record<StatusCategory, string[]> = {
        new: ["to do", "backlog", "open", "reopen", "reopened"],
        indeterminate: ["in progress", "in review", "start progress", "start", "review"],
        done: ["done", "close", "closed", "resolve", "resolved", "complete"],
      };

      const targetNames = categoryTransitionNames[targetCategory];
      const transition = detail.transitions.find((t) =>
        targetNames.some((name) => t.name.toLowerCase().includes(name)),
      ) || detail.transitions[0]; // Fallback to first available transition

      if (transition) {
        // Optimistic update
        queryClient.setQueryData(
          ["issues", project, "updated", "DESC", filters.status, filters.type, filters.assignee, "board"],
          (old: { issues: Issue[]; total: number } | undefined) => {
            if (!old) return old;
            return {
              ...old,
              issues: old.issues.map((i) =>
                i.key === issue.key
                  ? { ...i, status: { ...i.status, category: targetCategory, name: CATEGORY_LABELS[targetCategory] } }
                  : i,
              ),
            };
          },
        );
        transitionMutation.mutate({ issueKey: issue.key, transitionId: transition.id });
      }
    } catch {
      // Ignore transition errors silently
    }
  };

  const handleMoveToCategory = async (issueKey: string, targetCategory: StatusCategory) => {
    const issueInData = data?.issues.find((i) => i.key === issueKey);
    if (!issueInData) return;
    const currentCategory = issueInData.status.category as StatusCategory;
    if (targetCategory === currentCategory) return;

    try {
      const res = await fetch(`${API}/api/issues/${issueKey}`);
      if (!res.ok) return;
      const detail = (await res.json()) as IssueDetail;

      const categoryTransitionNames: Record<StatusCategory, string[]> = {
        new: ["to do", "backlog", "open", "reopen", "reopened"],
        indeterminate: ["in progress", "in review", "start progress", "start", "review"],
        done: ["done", "close", "closed", "resolve", "resolved", "complete"],
      };

      const targetNames = categoryTransitionNames[targetCategory];
      const transition = detail.transitions.find((t) =>
        targetNames.some((name) => t.name.toLowerCase().includes(name)),
      ) || detail.transitions[0];

      if (transition) {
        queryClient.setQueryData(
          ["issues", project, "updated", "DESC", filters.status, filters.type, filters.assignee, "board"],
          (old: { issues: Issue[]; total: number } | undefined) => {
            if (!old) return old;
            return {
              ...old,
              issues: old.issues.map((i) =>
                i.key === issueKey
                  ? { ...i, status: { ...i.status, category: targetCategory, name: CATEGORY_LABELS[targetCategory] } }
                  : i,
              ),
            };
          },
        );
        transitionMutation.mutate({ issueKey, transitionId: transition.id });
      }
    } catch {
      // Ignore transition errors silently
    }
  };

  if (isLoading) return <LoadingSpinner message="Loading board…" />;
  if (error) return <ErrorDisplay error={error as Error} />;

  const issues = data?.issues || [];
  const totalIssues = data?.total || 0;

  // Warning: Jira API returns max ~200 issues; board may not show everything
  const showLargeProjectWarning = totalIssues > 100;

  if (issues.length === 0) {
    return (
      <EmptyState
        icon="▦"
        title="Board is empty"
        description="No issues to display on the board. Create an issue to get started."
      />
    );
  }

  const columns: Record<StatusCategory, Issue[]> = { new: [], indeterminate: [], done: [] };
  for (const issue of issues) {
    const cat = (issue.status?.category || "new") as StatusCategory;
    if (columns[cat]) columns[cat].push(issue);
    else columns.new.push(issue);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="p-3">
        {/* Warning banner for large projects */}
        {showLargeProjectWarning && (
          <div className="mb-3 rounded-lg border border-amber-800 bg-amber-950/40 px-4 py-2.5 text-sm text-amber-300 flex items-center gap-2" data-testid="board-large-warning">
            <span>⚠️</span>
            <span>This project has <strong>{totalIssues} issues</strong> but the board shows up to 200. Use filters to narrow down, or view all issues in the <button onClick={() => window.dispatchEvent(new CustomEvent("navigate-view", { detail: "list" }))} className="text-amber-200 underline hover:text-amber-100 cursor-pointer bg-transparent border-none p-0 text-sm font-medium">List view</button>.</span>
          </div>
        )}
        {/* Board header with swimlane toggle + issue count */}
        <div className="mb-3 flex items-center gap-2 flex-wrap">
          <label className="text-xs text-zinc-500">Swimlanes:</label>
          <select
            value={swimlane}
            onChange={(e) => setSwimlane(e.target.value as SwimlaneSetting)}
            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-300 focus:border-blue-500 focus:outline-none"
            aria-label="Swimlane grouping"
          >
            <option value="none">None</option>
            <option value="assignee">Assignee</option>
            <option value="priority">Priority</option>
          </select>
          <span className="ml-auto text-xs text-zinc-500">
            {issues.length}{data?.total && data.total > issues.length ? ` of ${data.total}` : ""} issues
          </span>
          {data?.total && data.total > issues.length && (
            <span className="rounded bg-amber-900/50 border border-amber-700 px-2 py-0.5 text-xs text-amber-300">
              ⚠ Showing {issues.length} of {data.total} — some issues are not displayed
            </span>
          )}
        </div>

        {/* Columns */}
        <div className="flex gap-3 overflow-x-auto pb-2" role="region" aria-label="Kanban board">
          {CATEGORY_ORDER.map((cat) => (
            <DroppableColumn
              key={cat}
              category={cat}
              issues={columns[cat]}
              swimlane={swimlane}
              onSelectIssue={onSelectIssue}
              onMoveToCategory={handleMoveToCategory}
            />
          ))}
        </div>
      </div>

      {/* Drag overlay */}
      <DragOverlay>
        {activeIssue ? (
          <div className="w-[280px]">
            <DraggableCard issue={activeIssue} isDragOverlay />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

/* ── List View ── */

/* ── Real Jira board (team's own columns) ── */

interface BoardColumnConfig { name: string; statusIds: string[]; isBacklog: boolean }

interface BoardIssuesResponse {
  board: { id: number; name: string; type: string };
  columns: BoardColumnConfig[];
  hasBacklog: boolean;
  doneDays: number;
  issues: Issue[];
  total: number;
  truncated: boolean;
}

type JiraSwimlane = "none" | "epic" | "assignee" | "priority";
const JIRA_SWIMLANES: JiraSwimlane[] = ["none", "epic", "assignee", "priority"];
const PRIORITY_ORDER = ["Highest", "High", "Medium", "Low", "Lowest"];

interface Lane { key: string; label: string; parent?: RelatedIssue; issues: Issue[] }

function groupIntoLanes(issues: Issue[], swimlane: JiraSwimlane): Lane[] {
  if (swimlane === "none") return [{ key: "all", label: "", issues }];
  const lanes = new Map<string, Lane>();
  for (const issue of issues) {
    let key: string, label: string, parent: RelatedIssue | undefined;
    if (swimlane === "epic") {
      parent = issue.parent ?? undefined;
      key = parent?.key ?? "~none";
      label = parent ? parent.summary || parent.key : "No epic / parent";
    } else if (swimlane === "assignee") {
      key = issue.assignee?.accountId ?? "~none";
      label = issue.assignee?.displayName ?? "Unassigned";
    } else {
      label = issue.priority?.name || "No priority";
      key = label;
    }
    if (!lanes.has(key)) lanes.set(key, { key, label, parent, issues: [] });
    lanes.get(key)!.issues.push(issue);
  }
  const rank = (l: Lane) => (swimlane === "priority" ? (PRIORITY_ORDER.indexOf(l.label) + 1 || 99) : 0);
  return [...lanes.values()].sort((a, b) => {
    if (a.key.startsWith("~")) return 1; // "No epic" / "Unassigned" last
    if (b.key.startsWith("~")) return -1;
    return rank(a) - rank(b) || a.label.localeCompare(b.label);
  });
}

/** Column header dot: first = to do, last = done, others = in progress. */
function columnTone(index: number, count: number): string {
  if (index === count - 1) return CATEGORY_COLORS.done;
  return index === 0 ? CATEGORY_COLORS.new : CATEGORY_COLORS.indeterminate;
}

function BoardCell({ id, colIndex, children }: { id: string; colIndex: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id, data: { colIndex } });
  return (
    <div
      ref={setNodeRef}
      className={`min-h-16 space-y-2 rounded-lg bg-zinc-950/50 p-2 transition-colors ${isOver ? "ring-2 ring-blue-500/30 bg-blue-950/20" : ""}`}
      data-testid="board-cell"
    >
      {children}
    </div>
  );
}

function JiraBoardView({ project, filters, onIssuesLoaded, onSelectIssue, boards }: BoardViewProps & { boards: JiraBoardSummary[] }) {
  const queryClient = useQueryClient();
  const [boardByProject, setBoardByProject] = usePersistentState<Record<string, number>>(
    "jira-ui-board-by-project", {}, (v) => !!v && typeof v === "object" && !Array.isArray(v));
  const [swimlane, setSwimlane] = usePersistentState<JiraSwimlane>("jira-ui-jira-board-swimlane", "none", (v) =>
    JIRA_SWIMLANES.includes(v as JiraSwimlane));
  const [showBacklog, setShowBacklog] = usePersistentState("jira-ui-board-show-backlog", false, (v) => typeof v === "boolean");
  const [collapsedLanes, setCollapsedLanes] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [activeIssue, setActiveIssue] = useState<Issue | null>(null);

  const boardId = boards.some((b) => b.id === boardByProject[project]) ? boardByProject[project] : boards[0].id;
  const queryKey = ["board-issues", boardId, filters.status, filters.type, filters.assignee, showBacklog];

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  );

  const { data, isLoading, error } = useQuery({
    queryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters.status) params.set("status", filters.status);
      if (filters.type) params.set("type", filters.type);
      if (filters.assignee) params.set("assignee", filters.assignee);
      if (showBacklog) params.set("include_backlog", "true");
      const res = await fetch(`${API}/api/boards/${boardId}/issues?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<BoardIssuesResponse>;
    },
    staleTime: CACHE_LIST,
  });

  useEffect(() => {
    if (data?.issues) onIssuesLoaded?.(data.issues);
  }, [data?.issues, onIssuesLoaded]);

  const transitionMutation = useMutation({
    mutationFn: ({ issueKey, transitionId }: { issueKey: string; transitionId: string }) =>
      sendJson(`${API}/api/issues/${issueKey}/transition`, "POST", { transition_id: transitionId }),
    onError: (_e, vars) => setNotice(`Jira rejected moving ${vars.issueKey} — this transition may need extra fields. Open it in Jira to move it.`),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["board-issues"] });
      queryClient.invalidateQueries({ queryKey: ["issues"] });
    },
  });

  const columns = data?.columns ?? [];
  const columnOf = (issue: Issue) => columns.findIndex((c) => c.statusIds.includes(issue.status?.id ?? ""));

  const moveTo = async (issue: Issue, colIndex: number) => {
    const column = columns[colIndex];
    if (!column || colIndex === columnOf(issue)) return;
    setNotice(null);
    try {
      const res = await fetch(`${API}/api/issues/${issue.key}`);
      if (!res.ok) throw new Error(`${res.status}`);
      const detail = (await res.json()) as IssueDetail;
      const transition = detail.transitions.find((t) => t.toStatusId && column.statusIds.includes(t.toStatusId));
      if (!transition) {
        setNotice(`${issue.key} can't move from "${issue.status.name}" to "${column.name}" — the workflow has no direct transition.`);
        return;
      }
      queryClient.setQueryData(queryKey, (old: BoardIssuesResponse | undefined) => old && {
        ...old,
        issues: old.issues.map((i) => i.key === issue.key ? { ...i, status: { ...i.status, id: transition.toStatusId, name: column.name } } : i),
      });
      transitionMutation.mutate({ issueKey: issue.key, transitionId: transition.id });
    } catch {
      setNotice(`Couldn't load transitions for ${issue.key}.`);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveIssue(null);
    const issue = event.active.data.current?.issue as Issue | undefined;
    const colIndex = event.over?.data.current?.colIndex as number | undefined;
    if (issue && colIndex !== undefined) moveTo(issue, colIndex);
  };

  if (isLoading) return <LoadingSpinner message="Loading board…" />;
  if (error) return <ErrorDisplay error={error as Error} />;
  if (!data) return null;

  const placed = data.issues.filter((i) => columnOf(i) >= 0);
  const lanes = groupIntoLanes(placed, swimlane);
  const gridStyle = { gridTemplateColumns: `repeat(${columns.length}, minmax(240px, 1fr))` };
  const toggleLane = (key: string) =>
    setCollapsedLanes((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={(e: DragStartEvent) => setActiveIssue((e.active.data.current?.issue as Issue) ?? null)}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveIssue(null)}
    >
      <div className="p-3" data-testid="jira-board">
        {/* Controls */}
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          {boards.length > 1 ? (
            <select
              value={boardId}
              onChange={(e) => setBoardByProject({ ...boardByProject, [project]: Number(e.target.value) })}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-300 focus:border-blue-500 focus:outline-none"
              aria-label="Board"
            >
              {boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          ) : (
            <span className="font-medium text-zinc-300">{data.board.name}</span>
          )}
          <OpenInJira path={`/secure/RapidBoard.jspa?rapidView=${boardId}`} />
          <label className="ml-2 text-zinc-500" htmlFor="jira-board-swimlane">Swimlanes:</label>
          <select
            id="jira-board-swimlane"
            value={swimlane}
            onChange={(e) => setSwimlane(e.target.value as JiraSwimlane)}
            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-300 focus:border-blue-500 focus:outline-none"
            aria-label="Swimlane grouping"
          >
            <option value="none">None</option>
            <option value="epic">Epic / parent</option>
            <option value="assignee">Assignee</option>
            <option value="priority">Priority</option>
          </select>
          {data.hasBacklog && (
            <label className="flex items-center gap-1 text-zinc-400 cursor-pointer">
              <input type="checkbox" checked={showBacklog} onChange={(e) => setShowBacklog(e.target.checked)} aria-label="Show backlog column" />
              Backlog
            </label>
          )}
          <span className="ml-auto text-zinc-500" title={data.doneDays ? `Done issues older than ${data.doneDays} days are hidden, like on Jira` : undefined}>
            {placed.length} issues{data.doneDays ? ` · Done: last ${data.doneDays} days` : ""}
          </span>
        </div>

        {data.truncated && (
          <p className="mb-2 rounded border border-amber-700 bg-amber-900/30 px-3 py-1.5 text-xs text-amber-300">
            Showing the first {data.issues.length} of {data.total} issues — use filters to narrow the board.
          </p>
        )}
        {notice && (
          <p className="mb-2 flex items-center justify-between gap-2 rounded border border-red-800 bg-red-950/40 px-3 py-1.5 text-xs text-red-300" role="alert">
            {notice}
            <button onClick={() => setNotice(null)} className="text-red-300 hover:text-white cursor-pointer" aria-label="Dismiss">✕</button>
          </p>
        )}

        <div className="overflow-x-auto pb-2" role="region" aria-label="Kanban board">
          <div className="grid gap-3" style={{ ...gridStyle, minWidth: columns.length * 252 }}>
            {/* Column headers */}
            {columns.map((c, i) => (
              <div key={c.name} className="flex items-center gap-2 rounded-lg bg-zinc-900/70 px-3 py-2.5" data-testid="board-column-header">
                <span className={`h-2 w-2 shrink-0 rounded-full ${columnTone(i, columns.length)}`} aria-hidden="true" />
                <h3 className="truncate text-xs font-semibold uppercase tracking-wide text-zinc-400" title={c.name}>{c.name}</h3>
                <span className="ml-auto text-xs tabular-nums text-zinc-500">{placed.filter((x) => columnOf(x) === i).length}</span>
              </div>
            ))}

            {/* Lanes */}
            {lanes.map((lane) => {
              const collapsed = collapsedLanes.has(lane.key);
              return (
                <div key={lane.key} className="contents" data-testid="board-lane">
                  {swimlane !== "none" && (
                    <div className="col-span-full flex items-center gap-2 border-b border-zinc-800 pb-1 pt-2 text-xs">
                      <button onClick={() => toggleLane(lane.key)} className="flex min-w-0 items-center gap-1.5 text-zinc-300 hover:text-zinc-100 cursor-pointer" aria-expanded={!collapsed}>
                        <span className={`transition-transform ${collapsed ? "" : "rotate-90"}`}>▶</span>
                        <span className="truncate font-medium">{lane.label}</span>
                        <span className="text-zinc-600">({lane.issues.length})</span>
                      </button>
                      {lane.parent && (
                        <button onClick={() => onSelectIssue?.(lane.parent!.key)} className="font-mono text-blue-400 hover:text-blue-300 cursor-pointer" title={`Open ${lane.parent.type?.name || "parent"}`}>
                          {lane.parent.key}
                        </button>
                      )}
                    </div>
                  )}
                  {!collapsed && columns.map((c, i) => (
                    <BoardCell key={`${lane.key}::${c.name}`} id={`${lane.key}::${i}`} colIndex={i}>
                      {lane.issues.filter((x) => columnOf(x) === i).map((issue) => (
                        <DraggableCard
                          key={issue.key}
                          issue={issue}
                          onSelect={onSelectIssue}
                          showParent={swimlane !== "epic"}
                          onMoveLeft={i > 0 ? () => moveTo(issue, i - 1) : undefined}
                          onMoveRight={i < columns.length - 1 ? () => moveTo(issue, i + 1) : undefined}
                        />
                      ))}
                    </BoardCell>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <DragOverlay>{activeIssue ? <DraggableCard issue={activeIssue} isDragOverlay /> : null}</DragOverlay>
    </DndContext>
  );
}

const PAGE_SIZE = 50;

function ListView({ project, filters, onIssuesLoaded, onSelectIssue, highlightedIndex, onHighlightChange, selectedIssueIds, onSelectionChange }: { project: string; filters: Filters; onIssuesLoaded?: (issues: Issue[]) => void; onSelectIssue?: (key: string) => void; highlightedIndex: number; onHighlightChange: (i: number) => void; selectedIssueIds: Set<string>; onSelectionChange: (ids: Set<string>) => void }) {
  const [sortBy, setSortBy] = usePersistentState<SortField>("jira-ui-list-sort-by", "updated", (v) =>
    COLUMNS.some((c) => c.field === v));
  const [sortOrder, setSortOrder] = usePersistentState<SortOrder>("jira-ui-list-sort-order", "DESC", (v) => v === "ASC" || v === "DESC");
  const [page, setPage] = useState(0);
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([]);

  const handleSort = (field: SortField) => {
    if (field === sortBy) {
      setSortOrder((prev) => (prev === "ASC" ? "DESC" : "ASC"));
    } else {
      setSortBy(field);
      setSortOrder("ASC");
    }
    setPage(0);
  };

  const startAt = page * PAGE_SIZE;

  const { data, isLoading, error } = useQuery({
    queryKey: ["issues", project, sortBy, sortOrder, filters.status, filters.type, filters.assignee, page],
    queryFn: async () => {
      const params = new URLSearchParams({ max_results: String(PAGE_SIZE), start_at: String(startAt), sort_by: sortBy, sort_order: sortOrder });
      if (project) params.set("project", project);
      if (filters.status) params.set("status", filters.status);
      if (filters.type) params.set("type", filters.type);
      if (filters.assignee) params.set("assignee", filters.assignee);
      const res = await fetch(`${API}/api/issues?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ issues: Issue[]; total: number }>;
    },
    staleTime: CACHE_LIST,
  });

  useEffect(() => {
    setPage(0);
  }, [project, filters.status, filters.type, filters.assignee]);

  useEffect(() => {
    if (data?.issues) onIssuesLoaded?.(data.issues);
  }, [data?.issues, onIssuesLoaded]);

  // Scroll highlighted row into view
  useEffect(() => {
    if (highlightedIndex >= 0 && rowRefs.current[highlightedIndex]) {
      rowRefs.current[highlightedIndex]?.scrollIntoView?.({ block: "nearest" });
    }
  }, [highlightedIndex]);

  // Reset highlight when data changes
  useEffect(() => {
    onHighlightChange(-1);
  }, [page, sortBy, sortOrder, filters.status, filters.type, filters.assignee]);

  if (isLoading)
    return <LoadingSpinner message="Loading issues…" />;
  if (error) return <ErrorDisplay error={error as Error} />;

  if (data && data.issues.length === 0) {
    return (
      <EmptyState
        icon="📋"
        title="No issues found"
        description={project ? `No issues match your current filters in project ${project}.` : "No issues match your current filters. Try adjusting your filters or create a new issue."}
        actionLabel="Clear filters"
        onAction={() => {}}
      />
    );
  }

  if (isLoading) return <LoadingSpinner message="Loading issues…" />;

  return (
    <div className="overflow-x-auto">
      {/* sm+: single-line rows; narrower screens scroll sideways (like the board) instead of wrapping */}
      <table className="block sm:table w-full sm:min-w-[860px] text-left text-sm sm:[&_td]:whitespace-nowrap">
        <thead className="hidden sm:table-header-group border-b border-zinc-800 text-zinc-400">
          <tr>
            <th className="px-2 py-3 w-8">
              <input
                type="checkbox"
                aria-label="Select all issues"
                checked={data?.issues != null && data.issues.length > 0 && data.issues.every((i) => selectedIssueIds.has(i.key))}
                onChange={(e) => {
                  if (e.target.checked && data?.issues) {
                    onSelectionChange(new Set([...selectedIssueIds, ...data.issues.map((i) => i.key)]));
                  } else if (data?.issues) {
                    const next = new Set(selectedIssueIds);
                    data.issues.forEach((i) => next.delete(i.key));
                    onSelectionChange(next);
                  }
                }}
                className="accent-blue-600 cursor-pointer"
              />
            </th>
            {COLUMNS.map((col) => (
              <th
                key={col.field}
                className="group cursor-pointer select-none whitespace-nowrap px-4 py-3 font-medium transition-colors hover:text-zinc-200"
                onClick={() => handleSort(col.field)}
                aria-sort={sortBy === col.field ? (sortOrder === "ASC" ? "ascending" : "descending") : "none"}
              >
                {col.label}
                <SortIndicator field={col.field} sortBy={sortBy} sortOrder={sortOrder} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="block sm:table-row-group">
          {data?.issues.map((issue, idx) => (
            <tr
              key={issue.id}
              ref={(el) => { rowRefs.current[idx] = el; }}
              className={`flex flex-wrap sm:table-row items-center gap-x-3 gap-y-0.5 sm:gap-0 border-b border-zinc-800 sm:border-zinc-900 px-4 sm:px-0 py-3 sm:py-0 transition-colors cursor-pointer ${selectedIssueIds.has(issue.key) ? "bg-blue-900/20" : ""} ${idx === highlightedIndex ? "bg-blue-900/30 ring-1 ring-blue-500/40" : "hover:bg-zinc-900/50"}`}
              onClick={() => onSelectIssue?.(issue.key)}
            >
              <td className="sm:table-cell sm:px-2 sm:py-3 order-first sm:order-none">
                <input
                  type="checkbox"
                  aria-label={`Select ${issue.key}`}
                  checked={selectedIssueIds.has(issue.key)}
                  onChange={(e) => {
                    e.stopPropagation();
                    const next = new Set(selectedIssueIds);
                    if (e.target.checked) next.add(issue.key);
                    else next.delete(issue.key);
                    onSelectionChange(next);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="accent-blue-600 cursor-pointer"
                />
              </td>
              <td className="w-full sm:w-auto sm:table-cell sm:px-4 sm:py-3 font-mono text-blue-400 text-base sm:text-sm order-1 sm:order-none">
                {issue.key} <OpenInJira path={`/browse/${issue.key}`} className="text-xs" />
              </td>
              <td className="sm:table-cell sm:px-4 sm:py-3 text-zinc-400 text-xs sm:text-sm order-3 sm:order-none">{issue.type?.name}</td>
              <td className="w-full sm:w-auto sm:table-cell sm:px-4 sm:py-3 sm:max-w-[32rem] sm:truncate order-2 sm:order-none mb-1 sm:mb-0" title={issue.summary}>{issue.summary}</td>
              <td className="sm:table-cell sm:px-4 sm:py-3 order-3 sm:order-none">
                <StatusBadge status={issue.status?.name} />
              </td>
              <td className="sm:table-cell sm:px-4 sm:py-3 order-3 sm:order-none">
                <PriorityIcon priority={issue.priority?.name} />
              </td>
              <td className="sm:table-cell sm:px-4 sm:py-3 sm:max-w-[12rem] sm:truncate text-zinc-400 text-xs sm:text-sm order-3 sm:order-none" title={issue.assignee?.displayName || undefined}>
                {issue.assignee?.displayName || "—"}
              </td>
              <td className="sm:table-cell sm:px-4 sm:py-3 text-zinc-500 text-xs sm:text-sm order-3 sm:order-none ml-auto sm:ml-0">
                {issue.updated?.substring(0, 10) || "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-4 py-3 text-sm text-zinc-500">
        <span>
          {startAt + 1}–{Math.min(startAt + (data?.issues.length || 0), data?.total || 0)} of {data?.total} issues
        </span>
        <div className="flex gap-2">
          <button
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            className="rounded-md border border-zinc-700 px-3 py-1 text-sm transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Previous
          </button>
          <button
            onClick={() => setPage((p) => p + 1)}
            disabled={startAt + PAGE_SIZE >= (data?.total || 0)}
            className="rounded-md border border-zinc-700 px-3 py-1 text-sm transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Command Palette ── */

const RECENT_SEARCHES_KEY = "jira-ui-recent-searches";
const MAX_RECENT_SEARCHES = 10;

interface QuickSearchResult {
  id: string;
  key: string;
  summary: string;
  status: string;
  project: string;
}

function CommandPalette({
  open,
  onClose,
  onSelectIssue,
  project,
}: {
  open: boolean;
  onClose: () => void;
  onSelectIssue: (key: string) => void;
  project: string;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<QuickSearchResult[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isSearching, setIsSearching] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load recent searches from localStorage
  useEffect(() => {
    if (open) {
      try {
        const stored = localStorage.getItem(RECENT_SEARCHES_KEY);
        if (stored) setRecentSearches(JSON.parse(stored));
      } catch { /* ignore */ }
      setQuery("");
      setResults([]);
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  // Debounced search
  useEffect(() => {
    if (!open) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!query.trim()) {
      setResults([]);
      setSelectedIndex(0);
      return;
    }

    setIsSearching(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query.trim() });
        if (project) params.set("project", project);
        const res = await fetch(`${API}/api/search/quick?${params}`);
        if (res.ok) {
          const data = await res.json();
          setResults(data.issues || []);
          setSelectedIndex(0);
        }
      } catch { /* ignore */ }
      setIsSearching(false);
    }, 300);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, open, project]);

  const saveRecentSearch = (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    const updated = [trimmed, ...recentSearches.filter((s) => s !== trimmed)].slice(0, MAX_RECENT_SEARCHES);
    setRecentSearches(updated);
    try {
      localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    } catch { /* ignore */ }
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch { /* ignore */ }
  };

  const selectResult = (key: string) => {
    if (query.trim()) saveRecentSearch(query.trim());
    onSelectIssue(key);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (results.length > 0 && selectedIndex >= 0 && selectedIndex < results.length) {
        selectResult(results[selectedIndex].key);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const handleRecentClick = (term: string) => {
    setQuery(term);
  };

  if (!open) return null;

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 pt-[15vh] sm:pt-[20vh]"
      onClick={(e) => { if (e.target === backdropRef.current) onClose(); }}
      role="dialog"
      aria-label="Command palette"
    >
      <div className="w-full max-w-lg md:max-w-2xl lg:max-w-3xl mx-4 rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl overflow-hidden">
        {/* Search input */}
        <div className="flex items-center gap-2 border-b border-zinc-700 px-4 py-3">
          <Icon name="search" className="h-4 w-4 text-zinc-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search issues..."
            aria-label="Search issues"
            className="flex-1 bg-transparent text-sm text-zinc-200 placeholder-zinc-500 focus:outline-none"
          />
          <kbd className="hidden sm:inline-block rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-500">
            ESC
          </kbd>
        </div>

        {/* Results / Recent searches */}
        <div className="max-h-[300px] overflow-y-auto" role="listbox" aria-label="Search results">
          {query.trim() ? (
            <>
              {isSearching && results.length === 0 && (
                <div className="px-4 py-6 text-center text-sm text-zinc-500">Searching...</div>
              )}
              {!isSearching && results.length === 0 && query.trim() && (
                <div className="px-4 py-6 text-center text-sm text-zinc-500">No results found</div>
              )}
              {results.map((result, i) => (
                <button
                  key={result.id}
                  role="option"
                  aria-selected={i === selectedIndex}
                  onClick={() => selectResult(result.key)}
                  className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                    i === selectedIndex ? "bg-blue-600/20 text-zinc-100" : "text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  <span className="font-mono text-xs text-blue-400 shrink-0">{result.key}</span>
                  <span className="flex-1 truncate">{result.summary}</span>
                  <StatusBadge status={result.status} />
                  {result.project && (
                    <span className="text-xs text-zinc-500 shrink-0">{result.project}</span>
                  )}
                </button>
              ))}
            </>
          ) : (
            <>
              {recentSearches.length > 0 && (
                <>
                  <div className="flex items-center justify-between px-4 pt-3 pb-1">
                    <span className="text-xs text-zinc-500">Recent searches</span>
                    <button
                      onClick={clearRecentSearches}
                      className="text-xs text-zinc-600 hover:text-zinc-400 transition-colors cursor-pointer"
                      aria-label="Clear recent searches"
                    >
                      Clear
                    </button>
                  </div>
                  {recentSearches.map((term) => (
                    <button
                      key={term}
                      onClick={() => handleRecentClick(term)}
                      className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors cursor-pointer"
                      role="option"
                      aria-selected={false}
                    >
                      <span className="text-zinc-600">🕐</span>
                      <span>{term}</span>
                    </button>
                  ))}
                </>
              )}
              {recentSearches.length === 0 && (
                <div className="px-4 py-6 text-center text-sm text-zinc-500">
                  Type to search issues...
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer hint */}
        <div className="border-t border-zinc-800 px-4 py-2 text-[11px] text-zinc-600 flex gap-4">
          <span>↑↓ Navigate</span>
          <span>↵ Open</span>
          <span>ESC Close</span>
        </div>
      </div>
    </div>
  );
}

/* ── Shortcut Help Overlay ── */

const SHORTCUTS: { key: string; description: string }[] = [
  { key: "j", description: "Move down in list view" },
  { key: "k", description: "Move up in list view" },
  { key: "Enter", description: "Open highlighted issue" },
  { key: "Escape", description: "Close detail panel / modal" },
  { key: "b", description: "Switch to board view" },
  { key: "i", description: "Switch to list view" },
  { key: "s", description: "Switch to sprint view" },
  { key: "c", description: "Create new issue" },
  { key: "?", description: "Show this help" },
  { key: "Ctrl+K / ⌘K", description: "Open command palette" },
];

function ShortcutHelpOverlay({ onClose }: { onClose: () => void }) {
  const backdropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "?") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60"
      onClick={(e) => { if (e.target === backdropRef.current) onClose(); }}
      role="dialog"
      aria-label="Keyboard shortcuts"
    >
      <div className="w-full max-w-md mx-4 rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-700 px-4 py-3">
          <h2 className="text-sm font-semibold text-zinc-200">Keyboard Shortcuts</h2>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
            aria-label="Close shortcuts help"
          >
            ✕
          </button>
        </div>
        <div className="px-4 py-3 space-y-1">
          {SHORTCUTS.map((s) => (
            <div key={s.key} className="flex items-center justify-between py-1.5">
              <span className="text-sm text-zinc-300">{s.description}</span>
              <kbd className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-xs font-mono text-zinc-400">
                {s.key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ── Create Issue Modal ── */

const ISSUE_TYPES = ["Task", "Bug", "Story", "Epic"];

const CREATE_FIELD_CLASS =
  "w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none";

function CreateIssueModal({
  onClose,
  defaultProject,
  isOnline = true,
  queueMutation,
}: {
  onClose: () => void;
  defaultProject: string;
  isOnline?: boolean;
  queueMutation?: (url: string, method: string, body: unknown, desc: string) => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const backdropRef = useRef<HTMLDivElement>(null);

  useEscapeKey(onClose);
  const [formProject, setFormProject] = useState(defaultProject);
  const [summary, setSummary] = useState("");
  const [issueType, setIssueType] = useState("Task");
  const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState("");
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState<{ project?: string; summary?: string }>({});
  const [submitError, setSubmitError] = useState("");

  const { data: projects } = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ key: string; name: string; id: string; avatarUrl?: string }[]>;
    },
    staleTime: CACHE_STATIC,
  });

  const { data: priorities } = useQuery({
    queryKey: ["priorities"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/priorities`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<JiraPriority[]>;
    },
    staleTime: CACHE_STATIC,
  });

  const { data: members } = useQuery({
    queryKey: ["members", formProject],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects/${formProject}/members`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ProjectMember[]>;
    },
    enabled: !!formProject,
    staleTime: CACHE_STATIC,
  });

  const createMutation = useMutation({
    mutationFn: async (data: { project: string; summary: string; issue_type: string; priority?: string; assignee?: string; description?: string }) => {
      const url = `${API}/api/issues`;
      const init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
      const res = queueMutation
        ? await offlineFetch(url, init, queueMutation, isOnline, `Create issue in ${data.project}`)
        : await fetch(url, init);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ id: string; key: string; self: string }>;
    },
    onSuccess: (data) => {
      // Optimistic: add a placeholder issue to the cache immediately
      queryClient.setQueriesData<{ issues: Issue[]; total: number }>(
        { queryKey: ["issues"] },
        (old) => {
          if (!old) return old;
          const newIssue: Issue = {
            id: data.id,
            key: data.key,
            summary,
            status: { name: "To Do", category: "new" },
            priority: { name: priority || "Medium", iconUrl: "" },
            assignee: assignee && members
              ? (() => {
                  const m = members.find((mem) => mem.accountId === assignee);
                  return m ? { accountId: m.accountId, displayName: m.displayName, avatarUrl: m.avatarUrl } : null;
                })()
              : null,
            type: { name: issueType, iconUrl: "" },
            updated: new Date().toISOString(),
          };
          return { issues: [newIssue, ...old.issues], total: old.total + 1 };
        },
      );
      // Then invalidate to get fresh data from server
      queryClient.invalidateQueries({ queryKey: ["issues"] });
      onClose();
    },
    onError: () => {
      setSubmitError("Failed to create issue. Please try again.");
    },
  });

  const validate = (): boolean => {
    const newErrors: { project?: string; summary?: string } = {};
    if (!formProject) newErrors.project = "Project is required";
    if (!summary.trim()) newErrors.summary = "Summary is required";
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError("");
    if (!validate()) return;
    createMutation.mutate({
      project: formProject,
      summary: summary.trim(),
      issue_type: issueType,
      ...(priority && { priority }),
      ...(assignee && { assignee }),
      ...(description.trim() && { description: description.trim() }),
    });
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[10vh] overflow-y-auto"
      onClick={(e) => e.target === backdropRef.current && onClose()}
      role="dialog"
      aria-label="Create issue"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <h2 className="text-lg font-semibold text-zinc-100">Create Issue</h2>
          <button
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
            aria-label="Close create modal"
          >
            ✕
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4 p-4">
          {submitError && (
            <div className="rounded-md bg-red-900/50 border border-red-700 px-3 py-2 text-sm text-red-300" role="alert">
              {submitError}
            </div>
          )}

          {/* Project */}
          <div>
            <label htmlFor="create-project" className="block text-sm font-medium text-zinc-300 mb-1">
              Project <span className="text-red-400">*</span>
            </label>
            <SearchableSelect
              id="create-project"
              value={formProject}
              onChange={(v) => { setFormProject(v); setAssignee(""); setErrors((prev) => ({ ...prev, project: undefined })); }}
              options={(projects || []).map((p) => ({ value: p.key, label: `${p.key} — ${p.name}` }))}
              placeholder="Select project..."
              className="w-full"
            />
            {errors.project && <p className="mt-1 text-xs text-red-400">{errors.project}</p>}
          </div>

          {/* Summary */}
          <div>
            <label htmlFor="create-summary" className="block text-sm font-medium text-zinc-300 mb-1">
              Summary <span className="text-red-400">*</span>
            </label>
            <input
              id="create-summary"
              type="text"
              value={summary}
              onChange={(e) => { setSummary(e.target.value); setErrors((prev) => ({ ...prev, summary: undefined })); }}
              className={CREATE_FIELD_CLASS}
              placeholder="What needs to be done?"
              autoFocus
            />
            {errors.summary && <p className="mt-1 text-xs text-red-400">{errors.summary}</p>}
          </div>

          {/* Type + Priority row */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="create-type" className="block text-sm font-medium text-zinc-300 mb-1">Type</label>
              <select
                id="create-type"
                value={issueType}
                onChange={(e) => setIssueType(e.target.value)}
                className={CREATE_FIELD_CLASS}
              >
                {ISSUE_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="create-priority" className="block text-sm font-medium text-zinc-300 mb-1">Priority</label>
              <select
                id="create-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className={CREATE_FIELD_CLASS}
              >
                <option value="">Default</option>
                {priorities?.map((p) => (
                  <option key={p.id} value={p.name}>{p.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Assignee */}
          <div>
            <label htmlFor="create-assignee" className="block text-sm font-medium text-zinc-300 mb-1">Assignee</label>
            <SearchableSelect
              id="create-assignee"
              value={assignee}
              onChange={setAssignee}
              options={(members || []).filter((m) => m.active).map((m) => ({ value: m.accountId, label: m.displayName }))}
              placeholder="Unassigned"
              className="w-full"
              disabled={!formProject}
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor="create-description" className="block text-sm font-medium text-zinc-300 mb-1">Description</label>
            <textarea
              id="create-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={`${CREATE_FIELD_CLASS} min-h-[100px] resize-y`}
              placeholder="Add a description..."
            />
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
            >
              {createMutation.isPending ? "Creating..." : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}


/* ── Settings Page ───────────────────────────────────────────────── */
function SettingsPage() {
  const [jiraHost, setJiraHost] = useState("");
  const [jiraEmail, setJiraEmail] = useState("");
  const [jiraToken, setJiraToken] = useState("");
  const [tokenMasked, setTokenMasked] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [clientSecretMasked, setClientSecretMasked] = useState("");
  const [oauthConfigured, setOauthConfigured] = useState(false);
  const [apiTokenEnabled, setApiTokenEnabled] = useState(true);
  const [oauthEnabled, setOauthEnabled] = useState(true);
  const [appEnv, setAppEnv] = useState("development");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string; server_title?: string; user_display_name?: string } | null>(null);
  const [saveResult, setSaveResult] = useState<{ status: string; changed: string[] } | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [showClientSecret, setShowClientSecret] = useState(false);

  // Load current settings
  useEffect(() => {
    fetch(`${API}/api/settings`)
      .then((r) => r.json())
      .then((data) => {
        setJiraHost(data.jira_host || "");
        setJiraEmail(data.jira_email || "");
        setTokenMasked(data.jira_api_token_masked || "");
        setClientId(data.atlassian_client_id || "");
        setClientSecretMasked(data.atlassian_client_secret_masked || "");
        setOauthConfigured(data.oauth_configured || false);
        setApiTokenEnabled(data.auth_api_token_enabled ?? true);
        setOauthEnabled(data.auth_oauth_enabled ?? true);
        setAppEnv(data.app_env || "development");
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const body: Record<string, string> = {};
      if (jiraHost) body.jira_host = jiraHost;
      if (jiraEmail) body.jira_email = jiraEmail;
      if (jiraToken) body.jira_api_token = jiraToken;
      const res = await fetch(`${API}/api/settings/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.keys(body).length > 0 ? body : null),
      });
      setTestResult(await res.json());
    } catch {
      setTestResult({ success: false, message: "Failed to reach backend" });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveResult(null);
    setTestResult(null);
    try {
      const body: Record<string, string> = {};
      if (jiraHost) body.jira_host = jiraHost;
      if (jiraEmail) body.jira_email = jiraEmail;
      if (jiraToken) body.jira_api_token = jiraToken;
      if (clientId) body.atlassian_client_id = clientId;
      if (clientSecret) body.atlassian_client_secret = clientSecret;
      const res = await fetch(`${API}/api/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      setSaveResult(data);
      if (data.status === "updated") {
        const refreshRes = await fetch(`${API}/api/settings`);
        const refreshData = await refreshRes.json();
        setTokenMasked(refreshData.jira_api_token_masked || "");
        setClientSecretMasked(refreshData.atlassian_client_secret_masked || "");
        setOauthConfigured(refreshData.oauth_configured || false);
        setJiraToken("");
        setClientSecret("");
        setShowToken(false);
        setShowClientSecret(false);
      }
    } catch {
      setSaveResult({ status: "error", changed: [] });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingSpinner message="Loading settings..." />;

  const FIELD_CLASS = "w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none";

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <h1 className="text-2xl font-bold text-zinc-100 mb-6">Settings</h1>

      {/* Auth mode explanation + toggles */}
      <section className="rounded-lg border border-blue-900/50 bg-blue-950/20 p-4 mb-6 text-sm text-zinc-300">
        <h3 className="font-semibold text-zinc-200 mb-3">Authentication Methods</h3>
        <p className="mb-3 text-zinc-400">
          {appEnv === "production"
            ? "Production mode — only OAuth authentication is available."
            : "Both methods can coexist. OAuth takes priority when a user is logged in; API Token is the fallback."}
        </p>

        <div className="space-y-3">
          {/* API Token toggle — hidden in production */}
          {appEnv !== "production" && (
          <div className="flex items-center justify-between rounded-md border border-zinc-700 bg-zinc-900/50 px-4 py-3">
            <div>
              <div className="font-medium text-zinc-200">API Token (Basic Auth)</div>
              <div className="text-xs text-zinc-500">Shared credentials from server .env — single-user, simple</div>
            </div>
            <button
              onClick={async () => {
                const next = !apiTokenEnabled;
                setApiTokenEnabled(next);
                await fetch(`${API}/api/settings`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ auth_api_token_enabled: next }),
                });
              }}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${apiTokenEnabled ? "bg-blue-600" : "bg-zinc-700"}`}
              role="switch"
              aria-checked={apiTokenEnabled}
              aria-label="Toggle API Token authentication"
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${apiTokenEnabled ? "translate-x-6" : "translate-x-1"}`} />
            </button>
          </div>
          )}

          {/* OAuth toggle */}
          <div className="flex items-center justify-between rounded-md border border-zinc-700 bg-zinc-900/50 px-4 py-3">
            <div>
              <div className="font-medium text-zinc-200">OAuth 2.0 (Login with Atlassian)</div>
              <div className="text-xs text-zinc-500">Per-user login — each user brings their own Atlassian account</div>
            </div>
            <button
              onClick={async () => {
                const next = !oauthEnabled;
                setOauthEnabled(next);
                await fetch(`${API}/api/settings`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ auth_oauth_enabled: next }),
                });
              }}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${oauthEnabled ? "bg-blue-600" : "bg-zinc-700"}`}
              role="switch"
              aria-checked={oauthEnabled}
              aria-label="Toggle OAuth authentication"
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${oauthEnabled ? "translate-x-6" : "translate-x-1"}`} />
            </button>
          </div>
        </div>

        <p className="mt-3 text-xs text-zinc-500">
          Priority: OAuth session → API Token fallback. Disabling both blocks all API access.
        </p>
      </section>

      {/* Jira Connection — hidden in production */}
      {appEnv !== "production" && (
      <section className="rounded-lg border border-zinc-700 bg-zinc-900/50 p-5 mb-6">
        <h2 className="text-lg font-semibold text-zinc-200 mb-4">Jira Connection (API Token)</h2>

        <div className="space-y-4">
          <div>
            <label htmlFor="settings-host" className="block text-sm font-medium text-zinc-300 mb-1">
              Jira Host
            </label>
            <input
              id="settings-host"
              type="url"
              value={jiraHost}
              onChange={(e) => setJiraHost(e.target.value)}
              className={FIELD_CLASS}
              placeholder="https://yourcompany.atlassian.net"
            />
          </div>

          <div>
            <label htmlFor="settings-email" className="block text-sm font-medium text-zinc-300 mb-1">
              Email
            </label>
            <input
              id="settings-email"
              type="email"
              value={jiraEmail}
              onChange={(e) => setJiraEmail(e.target.value)}
              className={FIELD_CLASS}
              placeholder="you@company.com"
            />
          </div>

          <div>
            <label htmlFor="settings-token" className="block text-sm font-medium text-zinc-300 mb-1">
              API Token
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  id="settings-token"
                  type={showToken ? "text" : "password"}
                  value={jiraToken}
                  onChange={(e) => setJiraToken(e.target.value)}
                  className={FIELD_CLASS}
                  placeholder={tokenMasked || "Enter new API token..."}
                />
              </div>
              <button
                onClick={() => setShowToken(!showToken)}
                className="rounded-md border border-zinc-700 px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-800 cursor-pointer"
                title={showToken ? "Hide token" : "Show token"}
              >
                {showToken ? "🙈" : "👁"}
              </button>
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Current: {tokenMasked.length > 20 ? `${tokenMasked.slice(0, 8)}…${tokenMasked.slice(-4)}` : tokenMasked} · <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">Get API token</a>
            </p>
          </div>
        </div>

        {/* Test result */}
        {testResult && (
          <div className={`mt-4 rounded-md px-4 py-3 text-sm ${testResult.success ? "bg-green-900/40 border border-green-700 text-green-300" : "bg-red-900/40 border border-red-700 text-red-300"}`} role="alert">
            <div className="font-medium">{testResult.success ? "✅ " : "❌ "}{testResult.message}</div>
            {testResult.server_title && <div className="mt-1 text-xs opacity-80">Server: {testResult.server_title}</div>}
            {testResult.user_display_name && <div className="text-xs opacity-80">User: {testResult.user_display_name}</div>}
          </div>
        )}

        {/* Save result */}
        {saveResult && (
          <div className={`mt-4 rounded-md px-4 py-3 text-sm ${saveResult.status === "updated" ? "bg-green-900/40 border border-green-700 text-green-300" : saveResult.status === "no_changes" ? "bg-zinc-800 border border-zinc-700 text-zinc-400" : "bg-red-900/40 border border-red-700 text-red-300"}`} role="alert">
            {saveResult.status === "updated" && `✅ Updated: ${saveResult.changed.join(", ")}`}
            {saveResult.status === "no_changes" && "No changes to save"}
            {saveResult.status === "error" && "❌ Failed to save settings"}
          </div>
        )}

        {/* Actions */}
        <div className="mt-5 flex gap-3">
          <button
            onClick={handleTest}
            disabled={testing}
            className="rounded-md border border-zinc-600 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
          >
            {testing ? "Testing..." : "🔌 Test Connection"}
          </button>
          <button
            onClick={handleSave}
            disabled={saving || (!jiraHost && !jiraEmail && !jiraToken && !clientId && !clientSecret)}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            {saving ? "Saving..." : "💾 Save Changes"}
          </button>
        </div>
      </section>
      )}

      {/* OAuth 2.0 */}
      <section className="rounded-lg border border-zinc-700 bg-zinc-900/50 p-5 mb-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-zinc-200">OAuth 2.0 (3LO)</h2>
          {oauthConfigured
            ? <span className="rounded-full bg-green-900/40 border border-green-700 px-2.5 py-0.5 text-xs text-green-300">Configured</span>
            : <span className="rounded-full bg-zinc-800 border border-zinc-700 px-2.5 py-0.5 text-xs text-zinc-400">Not configured</span>
          }
        </div>
        <p className="text-sm text-zinc-400 mb-4">
          <strong>Not yet active</strong> — these credentials are stored for when OAuth login is implemented.
          Register an app at{" "}
          <a href="https://developer.atlassian.com/console/myapps/" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">
            developer.atlassian.com
          </a>{" "}
          → Permissions → enable <strong className="text-zinc-300">all</strong> required scopes below:
        </p>
        <details className="mb-3">
          <summary className="text-sm text-blue-400 cursor-pointer hover:underline">Show required scopes (Jira Platform + Jira Software)</summary>
          <div className="mt-2 rounded border border-zinc-700 bg-zinc-900 p-3 text-xs">
            <p className="font-semibold text-zinc-300 mb-1">Jira Platform API</p>
            <ul className="list-disc list-inside text-zinc-400 space-y-0.5 mb-2">
              <li><code className="bg-zinc-800 px-1 rounded">read:jira-work</code> — read issues, projects, boards</li>
              <li><code className="bg-zinc-800 px-1 rounded">write:jira-work</code> — create/edit issues, transitions</li>
              <li><code className="bg-zinc-800 px-1 rounded">manage:jira-project</code> — create/edit projects</li>
              <li><code className="bg-zinc-800 px-1 rounded">read:jira-user</code> — read user profiles</li>
            </ul>
            <p className="font-semibold text-zinc-300 mb-1">Jira Software API (for boards, sprints, epics)</p>
            <ul className="list-disc list-inside text-zinc-400 space-y-0.5">
              <li><code className="bg-zinc-800 px-1 rounded">read:board-scope:jira-software</code> — view boards &amp; backlogs</li>
              <li><code className="bg-zinc-800 px-1 rounded">read:sprint:jira-software</code> — view sprints</li>
              <li><code className="bg-zinc-800 px-1 rounded">write:sprint:jira-software</code> — manage sprints</li>
              <li><code className="bg-zinc-800 px-1 rounded">read:issue:jira-software</code> — view issues on boards</li>
              <li><code className="bg-zinc-800 px-1 rounded">read:epic:jira-software</code> — view epics</li>
            </ul>
          </div>
        </details>
        <p className="text-sm text-zinc-400 mb-4">
          After adding scopes, <strong className="text-zinc-300">logout and login again</strong> to refresh your token.
        </p>

        <div className="space-y-4">
          <div>
            <label htmlFor="settings-client-id" className="block text-sm font-medium text-zinc-300 mb-1">
              Client ID
            </label>
            <input
              id="settings-client-id"
              type="text"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className={FIELD_CLASS}
              placeholder="Enter Client ID from Atlassian Developer Console"
            />
          </div>

          <div>
            <label htmlFor="settings-client-secret" className="block text-sm font-medium text-zinc-300 mb-1">
              Client Secret
            </label>
            <div className="flex gap-2">
              <input
                id="settings-client-secret"
                type={showClientSecret ? "text" : "password"}
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                className={`${FIELD_CLASS} flex-1`}
                placeholder={clientSecretMasked || "Enter Client Secret"}
              />
              <button
                onClick={() => setShowClientSecret(!showClientSecret)}
                className="rounded-md border border-zinc-700 px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-800 cursor-pointer"
                title={showClientSecret ? "Hide" : "Show"}
              >
                {showClientSecret ? "🙈" : "👁"}
              </button>
            </div>
            {clientSecretMasked && <p className="mt-1 text-xs text-zinc-500">Current: {clientSecretMasked}</p>}
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1">Callback URL</label>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={`${window.location.origin}/auth/callback`}
                className={`${FIELD_CLASS} bg-zinc-800 text-zinc-400 cursor-text`}
              />
              <button
                onClick={() => navigator.clipboard.writeText(`${window.location.origin}/auth/callback`)}
                className="rounded-md border border-zinc-700 px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-800 cursor-pointer"
                title="Copy to clipboard"
              >
                📋
              </button>
            </div>
            <p className="mt-1 text-xs text-zinc-500">Add this URL to your Atlassian app's allowed callback URLs</p>
          </div>
        </div>

        {/* OAuth Save */}
        <div className="mt-5 flex gap-3">
          <button
            onClick={handleSave}
            disabled={saving || (!clientId && !clientSecret)}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            {saving ? "Saving..." : "💾 Save OAuth"}
          </button>
        </div>
        {saveResult && (
          <div className={`mt-3 rounded-md px-4 py-3 text-sm ${saveResult.status === "updated" ? "bg-green-900/40 border border-green-700 text-green-300" : saveResult.status === "no_changes" ? "bg-zinc-800 border border-zinc-700 text-zinc-400" : "bg-red-900/40 border border-red-700 text-red-300"}`} role="alert">
            {saveResult.status === "updated" && `✅ Updated: ${saveResult.changed.join(", ")}`}
            {saveResult.status === "no_changes" && "No changes to save"}
            {saveResult.status === "error" && "❌ Failed to save"}
          </div>
        )}
      </section>

      {/* App Preferences */}
      <section className="rounded-lg border border-zinc-700 bg-zinc-900/50 p-5">
        <h2 className="text-lg font-semibold text-zinc-200 mb-4">App Preferences</h2>
        <div className="space-y-3 text-sm text-zinc-400">
          <div className="flex items-center justify-between">
            <span>Theme</span>
            <span className="text-zinc-300">Managed via the header theme toggle</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Page size</span>
            <span className="text-zinc-300">50 issues per page</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Cache: static data</span>
            <span className="text-zinc-300">30 min</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Cache: issue lists</span>
            <span className="text-zinc-300">2 min</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Cache: issue detail</span>
            <span className="text-zinc-300">1 min</span>
          </div>
        </div>
      </section>
    </div>
  );
}
/* ── End Settings Page ───────────────────────────────────────────── */


/* ── Create Project Modal ────────────────────────────────────────── */
function CreateProjectModal({
  onClose,
  members,
}: {
  onClose: () => void;
  members?: ProjectMember[];
}) {
  useEscapeKey(onClose);
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [description, setDescription] = useState("");
  const [projectType, setProjectType] = useState("software");
  const [leadAccountId, setLeadAccountId] = useState("");
  const [keyManuallyEdited, setKeyManuallyEdited] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; key?: string }>({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const queryClient = useQueryClient();

  // Auto-generate key from name (first letters of each word, uppercase, max 10 chars)
  useEffect(() => {
    if (keyManuallyEdited) return;
    const generated = name
      .split(/\s+/)
      .map((w) => w.charAt(0))
      .join("")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 10);
    setKey(generated);
  }, [name, keyManuallyEdited]);

  const handleSubmit = async () => {
    const newErrors: { name?: string; key?: string } = {};
    if (!name.trim()) newErrors.name = "Project name is required";
    if (!key.trim()) newErrors.key = "Project key is required";
    else if (!/^[A-Z][A-Z0-9]{1,9}$/.test(key.toUpperCase()))
      newErrors.key = "Key must be 2-10 uppercase letters/numbers, starting with a letter";
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setSubmitting(true);
    setSubmitError("");
    try {
      const res = await fetch(`${API}/api/projects`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          key: key.toUpperCase(),
          project_type_key: projectType,
          lead_account_id: leadAccountId || null,
          description: description.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to create project");
      }
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to create project. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const PROJECT_TYPES = [
    { value: "software", label: "Software" },
    { value: "service_desk", label: "Service Desk" },
    { value: "business", label: "Business" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="relative w-full max-w-lg rounded-lg border border-zinc-700 bg-zinc-900 p-6 shadow-xl mx-4"
        role="dialog"
        aria-modal="true"
        aria-label="Create project"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-zinc-100">Create Project</h2>
          <button onClick={onClose} className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300 cursor-pointer" aria-label="Close">✕</button>
        </div>

        {submitError && (
          <div role="alert" className="mb-3 rounded bg-red-900/40 border border-red-700 px-3 py-2 text-sm text-red-300">{submitError}</div>
        )}

        <div className="space-y-3">
          {/* Project name */}
          <div>
            <label htmlFor="create-project-name" className="block text-sm font-medium text-zinc-300 mb-1">
              Name <span className="text-red-400">*</span>
            </label>
            <input
              id="create-project-name"
              type="text"
              value={name}
              onChange={(e) => { setName(e.target.value); setErrors((prev) => ({ ...prev, name: undefined })); }}
              className={CREATE_FIELD_CLASS}
              placeholder="My Awesome Project"
              autoFocus
            />
            {errors.name && <p className="mt-1 text-xs text-red-400">{errors.name}</p>}
          </div>

          {/* Project key */}
          <div>
            <label htmlFor="create-project-key" className="block text-sm font-medium text-zinc-300 mb-1">
              Key <span className="text-red-400">*</span>
            </label>
            <input
              id="create-project-key"
              type="text"
              value={key}
              onChange={(e) => { setKey(e.target.value.toUpperCase()); setKeyManuallyEdited(true); setErrors((prev) => ({ ...prev, key: undefined })); }}
              className={CREATE_FIELD_CLASS}
              placeholder="MAP"
              maxLength={10}
            />
            <p className="mt-0.5 text-xs text-zinc-500">2-10 uppercase letters/numbers. Auto-generated from name.</p>
            {errors.key && <p className="mt-1 text-xs text-red-400">{errors.key}</p>}
          </div>

          {/* Type + Lead row */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="create-project-type" className="block text-sm font-medium text-zinc-300 mb-1">Type</label>
              <select
                id="create-project-type"
                value={projectType}
                onChange={(e) => setProjectType(e.target.value)}
                className={CREATE_FIELD_CLASS}
              >
                {PROJECT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="create-project-lead" className="block text-sm font-medium text-zinc-300 mb-1">Lead</label>
              <SearchableSelect
                id="create-project-lead"
                value={leadAccountId}
                onChange={setLeadAccountId}
                options={(members || []).filter((m) => m.active).map((m) => ({ value: m.accountId, label: m.displayName }))}
                placeholder="Select lead..."
                className="w-full"
              />
            </div>
          </div>

          {/* Description */}
          <div>
            <label htmlFor="create-project-desc" className="block text-sm font-medium text-zinc-300 mb-1">Description</label>
            <textarea
              id="create-project-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={`${CREATE_FIELD_CLASS} min-h-[80px] resize-y`}
              placeholder="What is this project about?"
            />
          </div>
        </div>

        {/* Actions */}
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 transition-colors hover:bg-zinc-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? "Creating..." : "Create"}
          </button>
        </div>
      </div>
    </div>
  );
}
/* ── End Create Project Modal ────────────────────────────────────── */

/* ── Bulk Action Bar ── */

interface BulkActionResult {
  total: number;
  succeeded: number;
  failed: number;
}

function BulkActionBar({
  selectedIds,
  onDeselect,
  project,
}: {
  selectedIds: Set<string>;
  onDeselect: () => void;
  project: string;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkActionResult | null>(null);

  const { data: priorities } = useQuery({
    queryKey: ["priorities"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/priorities`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<JiraPriority[]>;
    },
    staleTime: CACHE_STATIC,
  });

  const { data: members } = useQuery({
    queryKey: ["members", project],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects/${project}/members`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ProjectMember[]>;
    },
    enabled: !!project,
    staleTime: CACHE_STATIC,
  });

  const showResult = (r: BulkActionResult) => {
    setResult(r);
    setTimeout(() => setResult(null), 3000);
  };

  const handleBulkTransition = async (transitionName: string) => {
    setBusy(true);
    const keys = [...selectedIds];
    const results = await Promise.allSettled(
      keys.map(async (key) => {
        const detailRes = await fetch(`${API}/api/issues/${key}`);
        if (!detailRes.ok) throw new Error(`Failed to fetch ${key}`);
        const detail = (await detailRes.json()) as IssueDetail;
        const transition = detail.transitions.find(
          (t) => t.name.toLowerCase() === transitionName.toLowerCase(),
        );
        if (!transition) throw new Error(`No transition "${transitionName}" for ${key}`);
        const res = await fetch(`${API}/api/issues/${key}/transition`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transition_id: transition.id }),
        });
        if (!res.ok) throw new Error(`Transition failed for ${key}`);
      }),
    );
    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    showResult({ total: keys.length, succeeded, failed: keys.length - succeeded });
    queryClient.invalidateQueries({ queryKey: ["issues"] });
    setBusy(false);
  };

  const handleBulkAssign = async (accountId: string) => {
    setBusy(true);
    const keys = [...selectedIds];
    const results = await Promise.allSettled(
      keys.map(async (key) => {
        const res = await fetch(`${API}/api/issues/${key}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assignee: accountId || null }),
        });
        if (!res.ok) throw new Error(`Assign failed for ${key}`);
      }),
    );
    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    showResult({ total: keys.length, succeeded, failed: keys.length - succeeded });
    queryClient.invalidateQueries({ queryKey: ["issues"] });
    setBusy(false);
  };

  const handleBulkPriority = async (priorityName: string) => {
    setBusy(true);
    const keys = [...selectedIds];
    const results = await Promise.allSettled(
      keys.map(async (key) => {
        const res = await fetch(`${API}/api/issues/${key}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ priority: priorityName }),
        });
        if (!res.ok) throw new Error(`Priority failed for ${key}`);
      }),
    );
    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    showResult({ total: keys.length, succeeded, failed: keys.length - succeeded });
    queryClient.invalidateQueries({ queryKey: ["issues"] });
    setBusy(false);
  };

  if (selectedIds.size === 0) return null;

  const COMMON_TRANSITIONS = ["To Do", "In Progress", "Done"];

  return (
    <div
      className="fixed bottom-0 inset-x-0 z-40 border-t border-zinc-700 bg-zinc-900/95 backdrop-blur-sm px-4 py-3 shadow-lg"
      role="toolbar"
      aria-label="Bulk actions"
    >
      <div className="mx-auto max-w-7xl flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
        <span className="text-sm font-medium text-zinc-200 shrink-0">
          {selectedIds.size} selected
        </span>

        {busy ? (
          <span className="text-sm text-zinc-400">Processing...</span>
        ) : (
          <>
            {/* Transition */}
            <select
              aria-label="Bulk transition"
              value=""
              onChange={(e) => { if (e.target.value) handleBulkTransition(e.target.value); }}
              className={FILTER_SELECT_CLASS}
              disabled={busy}
            >
              <option value="" disabled>Transition...</option>
              {COMMON_TRANSITIONS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>

            {/* Assign */}
            <SearchableSelect
              ariaLabel="Bulk assign"
              value=""
              onChange={(v) => { if (v !== "") handleBulkAssign(v); }}
              options={[
                { value: "__unassign__", label: "Unassigned" },
                ...(members || []).filter((m) => m.active).map((m) => ({ value: m.accountId, label: m.displayName })),
              ]}
              placeholder="Assign..."
              disabled={busy || !project}
            />

            {/* Priority */}
            <select
              aria-label="Bulk priority"
              value=""
              onChange={(e) => { if (e.target.value) handleBulkPriority(e.target.value); }}
              className={FILTER_SELECT_CLASS}
              disabled={busy}
            >
              <option value="" disabled>Priority...</option>
              {(priorities || FALLBACK_PRIORITIES.map((p) => ({ id: p, name: p, iconUrl: "" }))).map((p) => (
                <option key={p.id} value={p.name}>{p.name}</option>
              ))}
            </select>
          </>
        )}

        {result && (
          <span className={`text-sm ${result.failed > 0 ? "text-yellow-400" : "text-green-400"}`}>
            {result.succeeded}/{result.total} succeeded{result.failed > 0 ? `, ${result.failed} failed` : ""}
          </span>
        )}

        <button
          onClick={onDeselect}
          className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors cursor-pointer sm:ml-auto"
          aria-label="Deselect all"
        >
          Deselect all
        </button>
      </div>
    </div>
  );
}

interface SprintInfo {
  id: number;
  name: string;
  state: string;
  startDate: string;
  endDate: string;
  goal: string;
  boardId: number;
  boardName: string;
}

interface SprintIssue {
  id: string;
  key: string;
  summary: string;
  status: string;
  statusCategory: string;
  priority: string;
  assignee: string;
  type: string;
  storyPoints: number | null;
  created: string;
}

interface BurndownPoint {
  date: string;
  remaining: number;
  ideal: number;
}

interface VelocityEntry {
  sprintId: number;
  sprintName: string;
  state: string;
  committedPoints: number;
  completedPoints: number;
  committedCount: number;
  completedCount: number;
}

const SPRINT_CHART_COLORS = ["#3b82f6", "#22c55e", "#eab308", "#ef4444", "#a855f7", "#06b6d4", "#f97316", "#ec4899"];

function CreateSprintModal({ boardId, onClose }: { boardId: number; onClose: () => void }) {
  useEscapeKey(onClose);
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState("");

  const createMutation = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = { name, board_id: boardId };
      if (goal) body.goal = goal;
      if (startDate) body.start_date = new Date(startDate).toISOString();
      if (endDate) body.end_date = new Date(endDate).toISOString();
      const res = await fetch(`${API}/api/sprints`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sprints"] });
      onClose();
    },
    onError: () => setError("Failed to create sprint"),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" data-testid="create-sprint-modal">
      <div className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 p-6 shadow-xl mx-4" role="dialog" aria-label="Create sprint">
        <h2 className="text-lg font-bold text-zinc-100 mb-4">Create Sprint</h2>
        {error && <div className="mb-3 rounded-md bg-red-900/50 border border-red-700 px-3 py-2 text-sm text-red-300">{error}</div>}
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Name *</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" placeholder="Sprint name" data-testid="sprint-name-input" />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Goal</label>
            <textarea value={goal} onChange={(e) => setGoal(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none resize-none" rows={2} placeholder="Sprint goal" data-testid="sprint-goal-input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Start Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" data-testid="sprint-start-date" />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">End Date</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" data-testid="sprint-end-date" />
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onClose} className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 cursor-pointer">Cancel</button>
          <button onClick={() => createMutation.mutate()} disabled={!name.trim() || createMutation.isPending} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer" data-testid="create-sprint-submit">
            {createMutation.isPending ? "Creating…" : "Create Sprint"}
          </button>
        </div>
      </div>
    </div>
  );
}

function EditSprintModal({ sprint, onClose }: { sprint: SprintInfo; onClose: () => void }) {
  useEscapeKey(onClose);
  const queryClient = useQueryClient();
  const [name, setName] = useState(sprint.name);
  const [goal, setGoal] = useState(sprint.goal);
  const [startDate, setStartDate] = useState(sprint.startDate ? sprint.startDate.slice(0, 10) : "");
  const [endDate, setEndDate] = useState(sprint.endDate ? sprint.endDate.slice(0, 10) : "");
  const [error, setError] = useState("");

  const updateMutation = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {};
      if (name !== sprint.name) body.name = name;
      if (goal !== sprint.goal) body.goal = goal;
      if (startDate && startDate !== sprint.startDate?.slice(0, 10)) body.start_date = new Date(startDate).toISOString();
      if (endDate && endDate !== sprint.endDate?.slice(0, 10)) body.end_date = new Date(endDate).toISOString();
      const res = await fetch(`${API}/api/sprints/${sprint.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sprints"] });
      onClose();
    },
    onError: () => setError("Failed to update sprint"),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" data-testid="edit-sprint-modal">
      <div className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 p-6 shadow-xl mx-4" role="dialog" aria-label="Edit sprint">
        <h2 className="text-lg font-bold text-zinc-100 mb-4">Edit Sprint</h2>
        {error && <div className="mb-3 rounded-md bg-red-900/50 border border-red-700 px-3 py-2 text-sm text-red-300">{error}</div>}
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" data-testid="edit-sprint-name" />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Goal</label>
            <textarea value={goal} onChange={(e) => setGoal(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none resize-none" rows={2} data-testid="edit-sprint-goal" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Start Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" data-testid="edit-sprint-start" />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">End Date</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" data-testid="edit-sprint-end" />
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onClose} className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 cursor-pointer">Cancel</button>
          <button onClick={() => updateMutation.mutate()} disabled={!name.trim() || updateMutation.isPending} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer" data-testid="edit-sprint-submit">
            {updateMutation.isPending ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

function ConfirmDialog({ title, message, confirmLabel, confirmColor, onConfirm, onCancel, isPending }: { title: string; message: string; confirmLabel: string; confirmColor?: string; onConfirm: () => void; onCancel: () => void; isPending?: boolean }) {
  useEscapeKey(onCancel);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" data-testid="confirm-dialog">
      <div className="w-full max-w-sm rounded-lg border border-zinc-700 bg-zinc-900 p-6 shadow-xl mx-4" role="dialog" aria-label={title}>
        <h2 className="text-lg font-bold text-zinc-100 mb-2">{title}</h2>
        <p className="text-sm text-zinc-400 mb-5">{message}</p>
        <div className="flex justify-end gap-2">
          <button onClick={onCancel} className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 cursor-pointer">Cancel</button>
          <button onClick={onConfirm} disabled={isPending} className={`rounded-md px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50 cursor-pointer ${confirmColor || "bg-blue-600 hover:bg-blue-500"}`} data-testid="confirm-action">
            {isPending ? "Processing…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function ManageSprintScopeModal({ sprintId, currentIssues, onClose, onSelectIssue }: { sprintId: number; currentIssues: SprintIssue[]; onClose: () => void; onSelectIssue?: (key: string) => void }) {
  useEscapeKey(onClose);
  const queryClient = useQueryClient();
  const [issueKey, setIssueKey] = useState("");
  const [error, setError] = useState("");

  const addMutation = useMutation({
    mutationFn: async (key: string) => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/issues`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ issues: [key] }) });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sprint-issues", sprintId] });
      setIssueKey("");
      setError("");
    },
    onError: () => setError("Failed to add issue"),
  });

  const removeMutation = useMutation({
    mutationFn: async (key: string) => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/issues/${key}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sprint-issues", sprintId] });
    },
    onError: () => setError("Failed to remove issue"),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" data-testid="manage-scope-modal">
      <div className="w-full max-w-lg rounded-lg border border-zinc-700 bg-zinc-900 p-6 shadow-xl mx-4" role="dialog" aria-label="Manage sprint scope">
        <h2 className="text-lg font-bold text-zinc-100 mb-4">Manage Sprint Scope</h2>
        {error && <div className="mb-3 rounded-md bg-red-900/50 border border-red-700 px-3 py-2 text-sm text-red-300">{error}</div>}
        <div className="flex gap-2 mb-4">
          <input value={issueKey} onChange={(e) => setIssueKey(e.target.value.toUpperCase())} className="flex-1 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" placeholder="Issue key (e.g. PROJ-5)" data-testid="scope-issue-input" onKeyDown={(e) => { if (e.key === "Enter" && issueKey.trim()) addMutation.mutate(issueKey.trim()); }} />
          <button onClick={() => { if (issueKey.trim()) addMutation.mutate(issueKey.trim()); }} disabled={!issueKey.trim() || addMutation.isPending} className="rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer" data-testid="add-issue-btn">
            {addMutation.isPending ? "Adding…" : "Add"}
          </button>
        </div>
        <div className="space-y-1 max-h-[300px] overflow-y-auto">
          {currentIssues.length === 0 ? (
            <p className="text-sm text-zinc-500 text-center py-4">No issues in sprint</p>
          ) : currentIssues.map((issue) => (
            <div key={issue.key} className="flex items-center gap-2 text-sm rounded-md bg-zinc-800 px-3 py-2">
              <button onClick={() => { if (onSelectIssue) { onSelectIssue(issue.key); onClose(); } }} className="font-mono text-xs text-blue-400 hover:text-blue-300 hover:underline cursor-pointer" data-testid={`scope-issue-link-${issue.key}`}>{issue.key}</button>
              <span className="text-zinc-300 truncate flex-1">{issue.summary}</span>
              <StatusBadge status={issue.status} />
              <button onClick={() => removeMutation.mutate(issue.key)} disabled={removeMutation.isPending} className="text-red-400 hover:text-red-300 text-xs cursor-pointer" aria-label={`Remove ${issue.key}`} data-testid={`remove-issue-${issue.key}`}>
                Remove
              </button>
            </div>
          ))}
        </div>
        <div className="flex justify-end mt-4">
          <button onClick={onClose} className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 cursor-pointer">Close</button>
        </div>
      </div>
    </div>
  );
}

function SprintDashboard({ project, onSelectIssue }: { project: string; onSelectIssue?: (key: string) => void }) {
  const queryClient = useQueryClient();
  const [selectedSprintId, setSelectedSprintId] = useState<number | null>(null);
  const [sprintStateFilter, setSprintStateFilter] = usePersistentState("jira-ui-sprint-state", "active,future", isString);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showScopeModal, setShowScopeModal] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"start" | "complete" | "delete" | null>(null);

  // Fetch available sprints filtered by state
  const { data: sprintsData, isLoading: sprintsLoading } = useQuery({
    queryKey: ["sprints", project, sprintStateFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (project) params.set("project", project);
      params.set("state", sprintStateFilter);
      const res = await fetch(`${API}/api/sprints?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ sprints: SprintInfo[] }>;
    },
    staleTime: CACHE_STATIC,
  });

  const sprints = sprintsData?.sprints || [];
  const activeSprint = selectedSprintId
    ? sprints.find((s) => s.id === selectedSprintId) || sprints[0]
    : sprints[0];

  // Auto-select first sprint
  useEffect(() => {
    if (sprints.length > 0 && !selectedSprintId) {
      setSelectedSprintId(sprints[0].id);
    }
  }, [sprints, selectedSprintId]);

  const sprintId = activeSprint?.id;
  const boardId = activeSprint?.boardId;

  // Fetch sprint issues with status counts
  const { data: issuesData, isLoading: issuesLoading } = useQuery({
    queryKey: ["sprint-issues", sprintId],
    queryFn: async () => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/issues`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{
        issues: SprintIssue[];
        total: number;
        statusCounts: { status: string; count: number }[];
        categoryCounts: { todo: number; inProgress: number; done: number };
      }>;
    },
    enabled: !!sprintId,
    staleTime: CACHE_LIST,
  });

  // Fetch burndown data
  const { data: burndownData } = useQuery({
    queryKey: ["sprint-burndown", sprintId, boardId],
    queryFn: async () => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/burndown?board_id=${boardId}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ burndown: BurndownPoint[]; sprint: unknown }>;
    },
    enabled: !!sprintId && !!boardId,
    staleTime: CACHE_STATIC,
  });

  // Fetch velocity data
  const { data: velocityData } = useQuery({
    queryKey: ["sprint-velocity", sprintId, boardId],
    queryFn: async () => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/velocity?board_id=${boardId}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ velocity: VelocityEntry[] }>;
    },
    enabled: !!sprintId && !!boardId,
    staleTime: CACHE_STATIC,
  });

  // Start sprint mutation
  const startMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/start`, { method: "POST" });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["sprints"] }); setConfirmAction(null); },
  });

  // Complete sprint mutation
  const completeMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/complete`, { method: "POST" });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["sprints"] }); setConfirmAction(null); },
  });

  // Delete sprint mutation
  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API}/api/sprints/${sprintId}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => { setSelectedSprintId(null); queryClient.invalidateQueries({ queryKey: ["sprints"] }); setConfirmAction(null); },
  });

  if (sprintsLoading) {
    return <LoadingSpinner message="Loading sprints…" />;
  }

  // Determine board ID for create (from first sprint or from boards query)
  const createBoardId = sprints.length > 0 ? sprints[0].boardId : 0;

  if (sprints.length === 0) {
    return (
      <div data-testid="no-active-sprint">
        <EmptyState
          icon="🏃"
          title="No active sprint"
          description="Create a new sprint, or if using OAuth, ensure your Atlassian app has Jira Software scopes enabled."
          actionLabel={createBoardId > 0 ? "Create your first sprint" : undefined}
          onAction={createBoardId > 0 ? () => setShowCreateModal(true) : undefined}
        />
        {showCreateModal && createBoardId > 0 && <CreateSprintModal boardId={createBoardId} onClose={() => setShowCreateModal(false)} />}

        {/* OAuth scope help */}
        <div className="mt-6 mx-auto max-w-lg rounded-lg border border-zinc-700 bg-zinc-900/50 p-4 text-sm">
          <h4 className="font-semibold text-zinc-200 mb-2">Using OAuth? Sprints require Jira Software scopes</h4>
          <p className="text-zinc-400 mb-3">
            If you logged in with Atlassian OAuth and don't see sprints, your app needs additional permissions.
          </p>
          <p className="text-zinc-400 mb-2">
            Go to{" "}
            <a href="https://developer.atlassian.com/console/myapps/" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">
              developer.atlassian.com/console/myapps
            </a>
            {" "}→ your app → <strong className="text-zinc-300">Permissions</strong> → <strong className="text-zinc-300">Jira Software</strong> section and enable:
          </p>
          <ul className="list-disc list-inside text-zinc-400 space-y-0.5 mb-3 ml-2">
            <li><code className="text-xs bg-zinc-800 px-1 rounded">read:board-scope:jira-software</code> — view boards</li>
            <li><code className="text-xs bg-zinc-800 px-1 rounded">read:sprint:jira-software</code> — view sprints</li>
            <li><code className="text-xs bg-zinc-800 px-1 rounded">write:sprint:jira-software</code> — manage sprints</li>
            <li><code className="text-xs bg-zinc-800 px-1 rounded">read:issue:jira-software</code> — view issues on boards</li>
            <li><code className="text-xs bg-zinc-800 px-1 rounded">read:epic:jira-software</code> — view epics</li>
          </ul>
          <p className="text-zinc-500 text-xs">After adding scopes, <strong>logout and login again</strong> to refresh your token.</p>
        </div>
      </div>
    );
  }

  const categoryCounts = issuesData?.categoryCounts || { todo: 0, inProgress: 0, done: 0 };
  const totalIssues = issuesData?.total || 0;
  const statusCounts = issuesData?.statusCounts || [];
  const burndown = burndownData?.burndown || [];
  const velocity = velocityData?.velocity || [];

  // Scope change: issues created after sprint start
  const sprintStart = activeSprint?.startDate;
  const scopeChanges = sprintStart
    ? (issuesData?.issues || []).filter((i) => i.created > sprintStart)
    : [];

  // Format dates for display
  const formatDate = (d: string) => {
    if (!d) return "—";
    try {
      return new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    } catch {
      return d;
    }
  };

  const daysRemaining = activeSprint?.endDate
    ? Math.max(0, Math.ceil((new Date(activeSprint.endDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
    : null;

  const completionPct = totalIssues > 0 ? Math.round((categoryCounts.done / totalIssues) * 100) : 0;

  const sprintState = activeSprint?.state || "";

  return (
    <div className="p-4 sm:p-6 space-y-6" data-testid="sprint-dashboard">
      {/* Sprint selector + header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-end gap-2 mb-2">
            <SearchableSelect
              value={sprintStateFilter}
              onChange={(v) => { setSprintStateFilter(v); setSelectedSprintId(null); }}
              options={[
                { value: "active,future", label: "Active & Future" },
                { value: "active", label: "Active" },
                { value: "future", label: "Future" },
                { value: "closed", label: "Closed" },
                { value: "active,future,closed", label: "All" },
              ]}
              placeholder="Sprint state..."
              ariaLabel="Filter sprint state"
            />
            {sprints.length > 1 && (
              <SearchableSelect
                value={String(selectedSprintId || "")}
                onChange={(v) => setSelectedSprintId(Number(v))}
                options={sprints.map((s) => ({ value: String(s.id), label: `${s.name} (${s.boardName}) [${s.state}]` }))}
                placeholder="Select sprint..."
                ariaLabel="Select sprint"
              />
            )}
          </div>
          <h2 className="text-xl font-bold text-zinc-100" data-testid="sprint-name">
            {activeSprint.name}
            {(() => {
              const s = activeSprint as unknown as Record<string, string>;
              const sprintProjectKey = s.projectKey || project || issuesData?.issues?.[0]?.key?.split("-")[0] || "";
              if (!sprintProjectKey || !activeSprint.boardId) return null;
              const typeKey = s.projectTypeKey || "";
              // URL depends on project type:
              // - classic software: /jira/software/c/projects/{key}/boards/{id}
              // - next-gen software: /jira/software/projects/{key}/boards/{id}
              // - business: /jira/core/projects/{key}/board
              let boardPath: string;
              if (typeKey === "business") {
                boardPath = `/jira/core/projects/${sprintProjectKey}/board`;
              } else if (typeKey === "software-classic") {
                boardPath = `/jira/software/c/projects/${sprintProjectKey}/boards/${activeSprint.boardId}`;
              } else {
                boardPath = `/jira/software/projects/${sprintProjectKey}/boards/${activeSprint.boardId}`;
              }
              return <OpenInJira path={boardPath} className="text-sm ml-2" />;
            })()}
          </h2>
          <p className="text-sm text-zinc-400 mt-1">
            {formatDate(activeSprint.startDate)} — {formatDate(activeSprint.endDate)}
            {daysRemaining !== null && (
              <span className="ml-2 text-zinc-500">({daysRemaining} days remaining)</span>
            )}
          </p>
          {activeSprint.goal && (
            <p className="text-sm text-zinc-500 mt-1 italic" data-testid="sprint-goal">Goal: {activeSprint.goal}</p>
          )}
          {/* Sprint action buttons */}
          <div className="flex flex-wrap gap-2 mt-3" data-testid="sprint-actions">
            <button onClick={() => setShowEditModal(true)} className="rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-400 hover:text-zinc-200 hover:border-zinc-500 cursor-pointer" data-testid="edit-sprint-btn" aria-label="Edit sprint">
              Edit
            </button>
            {sprintState === "future" && (
              <button onClick={() => setConfirmAction("start")} className="rounded-md bg-green-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-green-600 cursor-pointer" data-testid="start-sprint-btn" aria-label="Start sprint">
                Start Sprint
              </button>
            )}
            {sprintState === "active" && (
              <button onClick={() => setConfirmAction("complete")} className="rounded-md bg-blue-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-600 cursor-pointer" data-testid="complete-sprint-btn" aria-label="Complete sprint">
                Complete Sprint
              </button>
            )}
            <button onClick={() => setShowScopeModal(true)} className="rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-400 hover:text-zinc-200 hover:border-zinc-500 cursor-pointer" data-testid="manage-scope-btn" aria-label="Manage scope">
              Manage Scope
            </button>
            <button onClick={() => setConfirmAction("delete")} className="rounded-md border border-red-800 px-2.5 py-1 text-xs text-red-400 hover:text-red-300 hover:border-red-600 cursor-pointer" data-testid="delete-sprint-btn" aria-label="Delete sprint">
              Delete
            </button>
            <button onClick={() => setShowCreateModal(true)} className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer" data-testid="create-sprint-btn" aria-label="Create sprint">
              + New Sprint
            </button>
          </div>
        </div>
        <div className="flex gap-3 text-center">
          <div className="rounded-lg bg-zinc-900 border border-zinc-800 px-4 py-3 min-w-[80px]">
            <div className="text-2xl font-bold text-zinc-100">{totalIssues}</div>
            <div className="text-xs text-zinc-500">Total</div>
          </div>
          <div className="rounded-lg bg-zinc-900 border border-zinc-800 px-4 py-3 min-w-[80px]">
            <div className="text-2xl font-bold text-green-400">{categoryCounts.done}</div>
            <div className="text-xs text-zinc-500">Done</div>
          </div>
          <div className="rounded-lg bg-zinc-900 border border-zinc-800 px-4 py-3 min-w-[80px]">
            <div className="text-2xl font-bold text-blue-400">{categoryCounts.inProgress}</div>
            <div className="text-xs text-zinc-500">In Progress</div>
          </div>
          <div className="rounded-lg bg-zinc-900 border border-zinc-800 px-4 py-3 min-w-[80px]">
            <div className="text-2xl font-bold text-zinc-400">{categoryCounts.todo}</div>
            <div className="text-xs text-zinc-500">To Do</div>
          </div>
        </div>
      </div>

      {/* Progress bar */}
      <div>
        <div className="flex justify-between text-xs text-zinc-500 mb-1">
          <span>Progress</span>
          <span data-testid="sprint-completion">{completionPct}% complete</span>
        </div>
        <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-green-500 transition-all"
            style={{ width: `${completionPct}%` }}
          />
        </div>
      </div>

      {/* Charts grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Status breakdown pie chart */}
        <div className="rounded-lg bg-zinc-900 border border-zinc-800 p-4">
          <h3 className="text-sm font-medium text-zinc-300">Issues by Status</h3>
          <p className="text-xs text-zinc-500 mb-3">Distribution of issues across statuses. <span className="text-green-400">✓ Best:</span> mostly Done (green). <span className="text-red-400">✗ Worst:</span> mostly To Do near sprint end.</p>
          {issuesLoading ? (
            <LoadingSpinner message="Loading chart…" />
          ) : statusCounts.length > 0 ? (
            <ResponsiveContainer width="100%" height={250}>
              <PieChart>
                <Pie
                  data={statusCounts}
                  dataKey="count"
                  nameKey="status"
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  label
                >
                  {statusCounts.map((_entry, idx) => (
                    <Cell key={idx} fill={SPRINT_CHART_COLORS[idx % SPRINT_CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: "#18181b", border: "1px solid #3f3f46", borderRadius: "6px", color: "#e4e4e7" }} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-48 text-zinc-500">No data</div>
          )}
        </div>

        {/* Burndown chart */}
        <div className="rounded-lg bg-zinc-900 border border-zinc-800 p-4">
          <h3 className="text-sm font-medium text-zinc-300">Burndown Chart</h3>
          <p className="text-xs text-zinc-500 mb-3">Remaining work over time. <span className="text-green-400">✓ Best:</span> blue line follows or beats the dashed ideal line. <span className="text-red-400">✗ Worst:</span> blue line stays flat or goes up (scope creep).</p>
          {burndown.length > 0 ? (
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={burndown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#3f3f46" />
                <XAxis dataKey="date" tick={{ fill: "#a1a1aa", fontSize: 11 }} tickFormatter={(d) => d.slice(5)} />
                <YAxis tick={{ fill: "#a1a1aa", fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: "#18181b", border: "1px solid #3f3f46", borderRadius: "6px", color: "#e4e4e7" }} />
                <Legend wrapperStyle={{ color: "#a1a1aa" }} />
                <Line type="monotone" dataKey="remaining" stroke="#3b82f6" strokeWidth={2} name="Remaining" dot={false} />
                <Line type="monotone" dataKey="ideal" stroke="#6b7280" strokeWidth={1} strokeDasharray="5 5" name="Ideal" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-48 text-zinc-500">No burndown data</div>
          )}
        </div>

        {/* Velocity chart */}
        <div className="rounded-lg bg-zinc-900 border border-zinc-800 p-4">
          <h3 className="text-sm font-medium text-zinc-300">Velocity Chart</h3>
          <p className="text-xs text-zinc-500 mb-3">Issues completed per sprint. <span className="text-green-400">✓ Best:</span> steady or increasing bars. <span className="text-red-400">✗ Worst:</span> declining bars or zero completions.</p>
          {velocity.length > 0 ? (
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={velocity}>
                <CartesianGrid strokeDasharray="3 3" stroke="#3f3f46" />
                <XAxis dataKey="sprintName" tick={{ fill: "#a1a1aa", fontSize: 11 }} />
                <YAxis tick={{ fill: "#a1a1aa", fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: "#18181b", border: "1px solid #3f3f46", borderRadius: "6px", color: "#e4e4e7" }} />
                <Legend wrapperStyle={{ color: "#a1a1aa" }} />
                <Bar dataKey="committedPoints" fill="#6b7280" name="Committed" />
                <Bar dataKey="completedPoints" fill="#22c55e" name="Completed" />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-48 text-zinc-500">No velocity data</div>
          )}
        </div>

        {/* Scope change tracking */}
        <div className="rounded-lg bg-zinc-900 border border-zinc-800 p-4">
          <h3 className="text-sm font-medium text-zinc-300">
            Scope Changes
            {scopeChanges.length > 0 && (
              <span className="ml-2 rounded-full bg-yellow-600 px-2 py-0.5 text-xs font-medium text-white" data-testid="scope-change-count">
                +{scopeChanges.length}
              </span>
            )}
          </h3>
          <p className="text-xs text-zinc-500 mb-3">Issues added after sprint start. <span className="text-green-400">✓ Best:</span> no changes (on track). <span className="text-red-400">✗ Worst:</span> many additions mid-sprint (scope creep).</p>
          {scopeChanges.length > 0 ? (
            <div className="space-y-2 max-h-[230px] overflow-y-auto">
              {scopeChanges.map((issue) => (
                <div key={issue.key} className="flex items-center gap-2 text-sm rounded-md bg-zinc-800 px-3 py-2">
                  <button onClick={() => onSelectIssue?.(issue.key)} className="font-mono text-xs text-blue-400 hover:text-blue-300 hover:underline cursor-pointer">{issue.key}</button>
                  <span className="text-zinc-300 truncate flex-1">{issue.summary}</span>
                  <StatusBadge status={issue.status} />
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-center h-48 text-zinc-500" data-testid="no-scope-changes">
              No scope changes — sprint is on track
            </div>
          )}
        </div>
      </div>

      {/* Modals */}
      {showCreateModal && boardId && <CreateSprintModal boardId={boardId} onClose={() => setShowCreateModal(false)} />}
      {showEditModal && activeSprint && <EditSprintModal sprint={activeSprint} onClose={() => setShowEditModal(false)} />}
      {showScopeModal && sprintId && <ManageSprintScopeModal sprintId={sprintId} currentIssues={issuesData?.issues || []} onClose={() => setShowScopeModal(false)} onSelectIssue={onSelectIssue} />}
      {confirmAction === "start" && (
        <ConfirmDialog title="Start Sprint" message={`Start "${activeSprint.name}"? This will make the sprint active.`} confirmLabel="Start Sprint" confirmColor="bg-green-700 hover:bg-green-600" onConfirm={() => startMutation.mutate()} onCancel={() => setConfirmAction(null)} isPending={startMutation.isPending} />
      )}
      {confirmAction === "complete" && (
        <ConfirmDialog title="Complete Sprint" message={`Complete "${activeSprint.name}"? Incomplete issues will be moved to the backlog.`} confirmLabel="Complete Sprint" onConfirm={() => completeMutation.mutate()} onCancel={() => setConfirmAction(null)} isPending={completeMutation.isPending} />
      )}
      {confirmAction === "delete" && (
        <ConfirmDialog title="Delete Sprint" message={`Delete "${activeSprint.name}"? Issues will be moved back to the backlog. This cannot be undone.`} confirmLabel="Delete Sprint" confirmColor="bg-red-700 hover:bg-red-600" onConfirm={() => deleteMutation.mutate()} onCancel={() => setConfirmAction(null)} isPending={deleteMutation.isPending} />
      )}
    </div>
  );
}

/* ── Sidebar Navigation (13.2) ── */

function Sidebar({
  open,
  onClose,
  projects,
  currentProject,
  onSelectProject,
  savedFilters,
  onApplySavedFilter,
  view,
  onSetView,
}: {
  open: boolean;
  onClose: () => void;
  projects: { key: string; name: string; id: string; avatarUrl?: string }[] | undefined;
  currentProject: string;
  onSelectProject: (key: string) => void;
  savedFilters: SavedFilter[];
  onApplySavedFilter: (sf: SavedFilter) => void;
  view: View;
  onSetView: (v: View) => void;
}) {
  const sidebarRef = useRef<HTMLDivElement>(null);
  const picker = useProjectPicker(projects, 6);
  const current = currentProject ? projects?.find((p) => p.key === currentProject) : undefined;
  // Keep the selected project visible even when it isn't among the recents/results.
  const projectItems = current && !picker.searching && !picker.items.some((p) => p.key === current.key)
    ? [current, ...picker.items]
    : picker.items;

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (sidebarRef.current && !sidebarRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  const navItems: { id: View; label: string; icon: IconName }[] = [
    { id: "dashboard", label: "Dashboard", icon: "home" },
    { id: "list", label: "List View", icon: "list" },
    { id: "board", label: "Board View", icon: "board" },
    { id: "sprint", label: "Sprint Dashboard", icon: "sprint" },
    { id: "settings", label: "Settings", icon: "settings" },
    { id: "about", label: "About", icon: "info" },
  ];

  if (!open) {
    return (
      <aside
        ref={sidebarRef}
        className="fixed inset-y-0 left-0 z-50 w-64 -translate-x-full border-r border-zinc-700 bg-zinc-900 lg:hidden"
        role="navigation"
        aria-label="Sidebar navigation"
      />
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" aria-hidden="true" />
      <aside
        ref={sidebarRef}
        className="fixed inset-y-0 left-0 z-50 w-64 translate-x-0 border-r border-zinc-700 bg-zinc-900 lg:relative"
        role="navigation"
        aria-label="Sidebar navigation"
      >
        <div className="flex h-full flex-col overflow-y-auto">
          <div className="flex items-center justify-between border-b border-zinc-700 px-4 py-3">
            <span className="text-sm font-semibold text-zinc-200">Navigation</span>
            <button
              onClick={onClose}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer lg:hidden"
              aria-label="Close sidebar"
            >
              ✕
            </button>
          </div>

          {/* View shortcuts */}
          <div className="px-3 py-3">
            <p className="mb-2 px-1 text-xs font-medium uppercase tracking-wider text-zinc-500">Views</p>
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => { onSetView(item.id); onClose(); }}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors cursor-pointer ${
                  view === item.id
                    ? "bg-blue-600/20 text-blue-400 font-medium"
                    : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                }`}
              >
                <Icon name={item.icon} className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            ))}
          </div>

          {/* Projects */}
          <div className="border-t border-zinc-800 px-3 py-3">
            <p className="mb-2 px-1 text-xs font-medium uppercase tracking-wider text-zinc-500">Projects</p>
            <button
              onClick={() => { onSelectProject(""); onClose(); }}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors cursor-pointer ${
                !currentProject ? "bg-blue-600/20 text-blue-400 font-medium" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              }`}
            >
              All Projects
            </button>
            <div className="my-2">
              <ProjectSearchInput value={picker.query} onChange={picker.setQuery} />
            </div>
            <p className="mb-1 px-1 text-[11px] text-zinc-600">{picker.searching ? "Results" : "Recent"}</p>
            {projectItems.map((p) => (
              <button
                key={p.key}
                onClick={() => { onSelectProject(p.key); onSetView("list"); onClose(); }}
                title={`${p.key} · ${p.name}`}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors cursor-pointer ${
                  currentProject === p.key ? "bg-blue-600/20 text-blue-400 font-medium" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                }`}
              >
                <ProjectAvatar p={p} size="sm" />
                <span className="min-w-0 truncate">{p.name}</span>
              </button>
            ))}
            {!picker.pending && projectItems.length === 0 && (
              <p className="px-2 py-1.5 text-xs text-zinc-500">{picker.searching ? "No projects match." : "Pick a project from search to see it here."}</p>
            )}
            {picker.pending && <p className="px-2 py-1.5 text-xs text-zinc-600">{picker.query.trim() ? "Searching…" : "Loading…"}</p>}
          </div>

          {/* Saved Filters */}
          {savedFilters.length > 0 && (
            <div className="border-t border-zinc-800 px-3 py-3">
              <p className="mb-2 px-1 text-xs font-medium uppercase tracking-wider text-zinc-500">Saved Filters</p>
              {savedFilters.map((sf) => (
                <button
                  key={sf.id}
                  onClick={() => { onApplySavedFilter(sf); onSetView("list"); onClose(); }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
                >
                  <span aria-hidden="true">\u2605</span>
                  {sf.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

/* ── Breadcrumbs (13.3) ── */

function Breadcrumbs({
  view,
  project,
  projects,
  selectedIssueKey,
  onNavigate,
}: {
  view: View;
  project: string;
  projects: { key: string; name: string; id: string; avatarUrl?: string }[] | undefined;
  selectedIssueKey: string | null;
  onNavigate: (view: View) => void;
}) {
  const projectName = projects?.find((p) => p.key === project)?.name;
  const viewLabels: Record<string, string> = {
    dashboard: "Dashboard",
    list: "List View",
    board: "Board View",
    sprint: "Sprint Dashboard",
    detail: "Detail",
    about: "About",
    settings: "Settings",
  };

  const crumbs: { label: string; onClick?: () => void }[] = [];

  // Home always first
  crumbs.push({ label: "Home", onClick: () => onNavigate("dashboard") });

  // Project context
  if (project && projectName) {
    crumbs.push({ label: `${project} — ${projectName}` });
  }

  // Current view (if not dashboard)
  if (view !== "dashboard") {
    crumbs.push({ label: viewLabels[view] || view, onClick: () => onNavigate(view) });
  }

  // Selected issue
  if (selectedIssueKey) {
    crumbs.push({ label: selectedIssueKey });
  }

  return (
    <nav className="flex items-center gap-1 px-4 sm:px-6 py-1.5 text-xs text-zinc-400 border-b border-zinc-800 overflow-x-auto" aria-label="Breadcrumb">
      {crumbs.map((c, i) => (
        <span key={i} className="flex items-center gap-1 whitespace-nowrap">
          {i > 0 && <span className="text-zinc-600" aria-hidden="true">/</span>}
          {c.onClick && i < crumbs.length - 1 ? (
            <button onClick={c.onClick} className="hover:text-zinc-300 transition-colors cursor-pointer">{c.label}</button>
          ) : (
            <span className={i === crumbs.length - 1 ? "text-zinc-300" : ""}>{c.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

/* ── Dashboard Landing Page (13.4) ── */

/** Sprints left "active" in Jira long after their end date are noise, not work in progress. */
const STALE_SPRINT_DAYS = 14;

function DashboardPage({
  projects,
  project,
  onSelectProject,
  onSetView,
  onCreateIssue,
  onOpenSearch,
  onSelectIssue,
}: {
  projects: { key: string; name: string; id: string; avatarUrl?: string }[] | undefined;
  /** Selected project: active sprints are limited to its boards. */
  project: string;
  onSelectProject: (key: string) => void;
  onSetView: (v: View) => void;
  onCreateIssue: () => void;
  onOpenSearch: () => void;
  onSelectIssue?: (key: string) => void;
}) {
  const picker = useProjectPicker(projects, 6);
  const projectName = projects?.find((p) => p.key === project)?.name;
  const { data: sprintsData, isLoading: sprintsQueryLoading } = useQuery({
    queryKey: ["dashboard-sprints", project],
    queryFn: async () => {
      const res = await fetch(`${API}/api/sprints?state=active&project=${encodeURIComponent(project)}`);
      if (!res.ok) return { sprints: [] };
      return res.json() as Promise<{ sprints: { id: number; name: string; state: string; startDate: string; endDate: string; goal: string; boardId: number; boardName: string }[] }>;
    },
    enabled: !!project,
    staleTime: CACHE_LIST,
  });
  const sprintsLoading = !!project && sprintsQueryLoading;

  const { data: recentIssues, isLoading: issuesLoading } = useQuery({
    queryKey: ["dashboard-recent-issues", "involving-me"],
    queryFn: async () => {
      // Only issues I'm assigned to, reported or watch — not whatever changed last across the site.
      const res = await fetch(`${API}/api/issues?sort_by=updated&sort_order=DESC&max_results=5&involving=me`);
      if (!res.ok) return { issues: [], total: 0 };
      return res.json() as Promise<{ issues: Issue[]; total: number }>;
    },
  });

  const staleBefore = Date.now() - STALE_SPRINT_DAYS * 86_400_000;
  const activeSprints = (sprintsData?.sprints ?? []).filter(
    (s) => s.state === "active" && !(s.endDate && new Date(s.endDate).getTime() < staleBefore),
  );

  if (sprintsLoading && issuesLoading) {
    return <LoadingSpinner message="Loading dashboard…" />;
  }

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-6" data-testid="dashboard-page">
      <div>
        <h2 className="text-xl font-bold text-zinc-100">Welcome to Taskara</h2>
        <p className="mt-1 text-sm text-zinc-400">Quick overview of your work</p>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {([
          { id: "create", label: "Create issue", icon: "plus", onClick: onCreateIssue },
          { id: "search", label: "Search", icon: "search", onClick: onOpenSearch },
          { id: "board", label: "Board", icon: "board", onClick: () => onSetView("board") },
          { id: "sprint", label: "Sprints", icon: "sprint", onClick: () => onSetView("sprint") },
        ] as const).map((a) => (
          <button
            key={a.id}
            onClick={a.onClick}
            className="group flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-3 text-sm text-zinc-300 transition-colors hover:border-blue-600/60 hover:bg-blue-600/10 hover:text-zinc-100 cursor-pointer"
            data-testid={`quick-action-${a.id}`}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-zinc-800 text-zinc-400 transition-colors group-hover:bg-blue-600/20 group-hover:text-blue-300">
              <Icon name={a.icon} />
            </span>
            <span className="truncate">{a.label}</span>
          </button>
        ))}
      </div>

      {/* Active Sprints — only the selected project's boards */}
      <div>
        <h3 className="mb-3 text-sm font-semibold text-zinc-300 uppercase tracking-wider">
          Active sprints{projectName ? <span className="ml-1.5 normal-case tracking-normal text-zinc-500">· {projectName}</span> : null}
        </h3>
        {!project ? (
          <p className="rounded-lg border border-dashed border-zinc-800 px-4 py-3 text-sm text-zinc-500" data-testid="empty-sprints-dashboard">
            Pick a project to see its active sprints.
          </p>
        ) : sprintsLoading ? (
          <LoadingSpinner message="Loading sprints…" />
        ) : activeSprints.length === 0 ? (
          <p className="flex items-center gap-2 rounded-lg border border-dashed border-zinc-800 px-4 py-3 text-sm text-zinc-500" data-testid="empty-sprints-dashboard">
            <Icon name="sprint" className="h-4 w-4 shrink-0" />
            No active sprints in {projectName ?? project}.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {activeSprints.map((sprint) => {
              const start = sprint.startDate ? new Date(sprint.startDate) : null;
              const end = sprint.endDate ? new Date(sprint.endDate) : null;
              const now = new Date();
              const totalDays = start && end ? Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000)) : 1;
              const elapsed = start ? Math.max(0, Math.ceil((now.getTime() - start.getTime()) / 86400000)) : 0;
              const pct = Math.min(100, Math.round((elapsed / totalDays) * 100));
              return (
                <button
                  key={sprint.id}
                  onClick={() => onSetView("sprint")}
                  className="rounded-lg border border-zinc-700 bg-zinc-800/50 p-4 text-left hover:border-zinc-600 hover:bg-zinc-800 transition-colors cursor-pointer w-full"
                >
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="font-medium text-zinc-200">
                      {sprint.name}
                      {sprint.boardId && (() => {
                        const pk = (sprint as unknown as Record<string, string>).projectKey || "";
                        const typeKey = (sprint as unknown as Record<string, string>).projectTypeKey || "";
                        if (!pk) return null;
                        let boardPath: string;
                        if (typeKey === "business") boardPath = `/jira/core/projects/${pk}/board`;
                        else if (typeKey === "software-classic") boardPath = `/jira/software/c/projects/${pk}/boards/${sprint.boardId}`;
                        else boardPath = `/jira/software/projects/${pk}/boards/${sprint.boardId}`;
                        return <OpenInJira path={boardPath} className="text-xs ml-2" />;
                      })()}
                    </h4>
                    {end && end.getTime() < now.getTime() ? (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-300" title="Past its end date but not closed in Jira">Overdue</span>
                    ) : (
                      <span className="rounded-full bg-green-500/15 px-2 py-0.5 text-xs text-green-300">Active</span>
                    )}
                  </div>
                  {sprint.goal && <p className="text-xs text-zinc-400 mb-2">{sprint.goal}</p>}
                  <div className="mt-2">
                    <div className="flex justify-between text-xs text-zinc-500 mb-1">
                      <span>{start?.toLocaleDateString()}</span>
                      <span>{pct}% elapsed</span>
                      <span>{end?.toLocaleDateString()}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-zinc-700">
                      <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Recent Issues */}
      <div>
        <h3 className="mb-3 text-sm font-semibold text-zinc-300 uppercase tracking-wider" title="Assigned to you, reported by you, or watched">My recent issues</h3>
        {issuesLoading ? (
          <LoadingSpinner message="Loading issues…" />
        ) : (!recentIssues || recentIssues.issues.length === 0) ? (
          <div className="rounded-lg border border-dashed border-zinc-700 p-6 text-center" data-testid="empty-issues-dashboard">
            <Icon name="inbox" className="mx-auto mb-2 h-7 w-7 text-zinc-600" />
            <p className="text-sm text-zinc-400">No issues found</p>
            <button
              onClick={onCreateIssue}
              className="mt-3 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              Create your first issue
            </button>
          </div>
        ) : (
          <div className="divide-y divide-zinc-800 rounded-lg border border-zinc-700">
            {recentIssues.issues.map((issue) => (
              <button
                key={issue.id}
                onClick={() => { onSelectIssue?.(issue.key); }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-zinc-800 transition-colors cursor-pointer text-left"
              >
                <span className="font-mono text-xs text-blue-400 shrink-0">{issue.key}</span>
                <OpenInJira path={`/browse/${issue.key}`} className="text-xs" />
                <span className="text-xs text-zinc-500 shrink-0">{projects?.find((p) => issue.key.startsWith(p.key + "-"))?.name || ""}</span>
                <span className="flex-1 truncate text-zinc-200">{issue.summary}</span>
                <StatusBadge status={issue.status?.name} />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Projects: recents + search, not every project in the site */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
            {picker.searching ? "Projects" : "Recent projects"}
          </h3>
          <div className="w-full sm:w-64">
            <ProjectSearchInput value={picker.query} onChange={picker.setQuery} />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="dashboard-projects">
          {picker.items.map((p) => (
            <button
              key={p.key}
              onClick={() => { onSelectProject(p.key); onSetView("list"); }}
              className="flex min-w-0 items-center gap-3 rounded-lg border border-zinc-700 bg-zinc-800/50 p-4 text-left transition-colors hover:border-blue-600 hover:bg-blue-600/10 cursor-pointer"
            >
              <ProjectAvatar p={p} size="lg" />
              <div className="min-w-0">
                <p className="truncate font-medium text-zinc-200" title={p.name}>{p.name}</p>
                <p className="text-xs text-zinc-500">{p.key}</p>
              </div>
            </button>
          ))}
        </div>
        {!picker.pending && picker.items.length === 0 && (
          <p className="text-sm text-zinc-500">{picker.searching ? "No projects match." : "No recent projects yet — search to find one."}</p>
        )}
        {picker.pending && <p className="text-sm text-zinc-600">{picker.query.trim() ? "Searching…" : "Loading…"}</p>}
      </div>
    </div>
  );
}

/* ── Empty States (13.5) ── */

/* ── User Menu (avatar dropdown) ─────────────────────────────────── */
function UserMenu({
  user,
  jiraHost,
  theme,
  onToggleTheme,
  onSettings,
  onSignOut,
  resources,
  currentCloudId,
  onSwitchSite,
}: {
  user: { displayName: string; avatarUrl: string; emailAddress: string; accountId?: string };
  jiraHost: string;
  theme: string;
  onToggleTheme: () => void;
  onSettings: () => void;
  onSignOut: () => void;
  resources?: { id: string; name: string; url: string; avatarUrl?: string }[];
  currentCloudId?: string;
  onSwitchSite?: (cloudId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-zinc-800 transition-colors cursor-pointer"
        aria-label="User menu"
        aria-haspopup="true"
        aria-expanded={open}
      >
        {user.avatarUrl ? (
          <img src={user.avatarUrl} alt="" className="h-7 w-7 rounded-full" />
        ) : (
          <div className="h-7 w-7 rounded-full bg-blue-600 flex items-center justify-center text-xs font-bold text-white">
            {user.displayName.split(" ").map((n) => n[0]).join("").slice(0, 2)}
          </div>
        )}
        <span className="hidden sm:inline text-xs text-zinc-300">{user.displayName}</span>
        <svg className="h-3 w-3 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={open ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"} />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 mt-1 w-64 rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl z-50">
          {/* User info header */}
          <div className="px-4 py-3 border-b border-zinc-800 flex items-center gap-3">
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt="" className="h-10 w-10 rounded-full" />
            ) : (
              <div className="h-10 w-10 rounded-full bg-blue-600 flex items-center justify-center text-sm font-bold text-white">
                {user.displayName.split(" ").map((n) => n[0]).join("").slice(0, 2)}
              </div>
            )}
            <div className="min-w-0">
              <div className="font-semibold text-sm text-zinc-100 truncate">{user.displayName}</div>
              {user.emailAddress && <div className="text-xs text-zinc-500 truncate">{user.emailAddress}</div>}
            </div>
          </div>

          {/* Menu items */}
          <div className="py-1">
            {jiraHost && (
              <a
                href={jiraHost && user.accountId ? `${jiraHost}/jira/people/${user.accountId}` : "https://id.atlassian.com/manage-profile/profile-and-visibility"}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer no-underline"
              >
                <span className="w-5 text-center">👤</span> Profile
              </a>
            )}
            <a
              href="https://id.atlassian.com/manage-profile/profile-and-visibility"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer no-underline"
            >
              <span className="w-5 text-center">🔑</span> Account settings
            </a>
            {resources && resources.length > 1 && (
              <div className="border-t border-zinc-800 py-1">
                <div className="px-4 py-1 text-xs text-zinc-500 uppercase tracking-wider">Jira Sites</div>
                {resources.map((site) => (
                  <button
                    key={site.id}
                    onClick={() => { if (onSwitchSite && site.id !== currentCloudId) { onSwitchSite(site.id); setOpen(false); } }}
                    className={`w-full flex items-center gap-3 px-4 py-2 text-sm cursor-pointer text-left ${site.id === currentCloudId ? "text-blue-400 bg-zinc-800/50" : "text-zinc-300 hover:bg-zinc-800"}`}
                  >
                    <span className="w-5 text-center">{site.id === currentCloudId ? "✓" : "○"}</span>
                    {site.name}
                  </button>
                ))}
              </div>
            )}
            <button
              onClick={() => { setOpen(false); onSettings(); }}
              className="w-full flex items-center gap-3 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer text-left"
            >
              <span className="w-5 text-center">⚙</span> Taskara Settings
            </button>
            <button
              onClick={() => { onToggleTheme(); }}
              className="w-full flex items-center gap-3 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer text-left"
            >
              <span className="flex w-5 justify-center"><Icon name={theme === "dark" ? "sun" : "moon"} className="h-4 w-4" /></span> {theme === "dark" ? "Light mode" : "Dark mode"}
            </button>
          </div>

          {/* Sign out */}
          <div className="border-t border-zinc-800 py-1">
            <button
              onClick={() => { setOpen(false); onSignOut(); }}
              className="w-full flex items-center gap-3 px-4 py-2 text-sm text-red-400 hover:bg-zinc-800 cursor-pointer text-left"
            >
              <span className="w-5 text-center">🚪</span> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
/* ── End User Menu ──────────────────────────────────────────────── */

function ErrorDisplay({ error }: { error: Error }) {
  const is401 = error.message.includes("401") || error.message.includes("Unauthorized") || error.message.includes("Authentication");

  if (is401) {
    return (
      <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
        <span className="text-5xl mb-4">🔒</span>
        <h3 className="text-lg font-semibold text-zinc-200 mb-2">Authentication Required</h3>
        <p className="text-sm text-zinc-400 max-w-md mb-4">
          You need to log in to access Jira data. Use the <strong className="text-zinc-300">Login</strong> button in the header, or enable <strong className="text-zinc-300">API Token</strong> authentication in Settings.
        </p>
        <div className="flex gap-3">
          <a
            href={`${API}/auth/login`}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 no-underline"
          >
            Login with Atlassian
          </a>
          <button
            onClick={() => { const evt = new CustomEvent("navigate-settings"); window.dispatchEvent(evt); }}
            className="rounded-md border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            ⚙ Settings
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
      <span className="text-5xl mb-4">⚠️</span>
      <h3 className="text-lg font-semibold text-zinc-200 mb-2">Something went wrong</h3>
      <p className="text-sm text-zinc-400 max-w-md mb-2">{error.message}</p>
      <button
        onClick={() => window.location.reload()}
        className="mt-2 rounded-md border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer"
      >
        Reload page
      </button>
    </div>
  );
}

function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: string;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center" data-testid="empty-state">
      <span className="text-5xl mb-4">{icon}</span>
      <h3 className="text-lg font-semibold text-zinc-200 mb-1">{title}</h3>
      <p className="text-sm text-zinc-400 max-w-md mb-4">{description}</p>
      {actionLabel && onAction && (
        <button
          onClick={onAction}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

/* ── About / Features Page (14.1–14.4) ── */

const FEATURES_LIST: { name: string; version: string; description: string }[] = [
  { name: "List View", version: "v1.15.0", description: "Table with sorting, filters, and pagination for browsing issues" },
  { name: "Responsive Design", version: "v1.17.0", description: "Mobile-first layout that works on phone, tablet, and desktop" },
  { name: "Issue Detail Panel", version: "v1.18.0", description: "Slide-in side panel with ADF rendering and inline editing" },
  { name: "Rich Text Editor", version: "v1.20.0", description: "TipTap-based ADF editor with toolbar for rich text formatting" },
  { name: "PWA", version: "v1.21.0", description: "Installable web app with offline support and home screen icon" },
  { name: "Assignee & Priority Dropdowns", version: "v1.22.0", description: "Smart dropdowns populated from Jira project members and priorities" },
  { name: "Due Date Picker", version: "v1.23.0", description: "Native date widget for setting and clearing issue due dates" },
  { name: "Editable Labels with Autocomplete", version: "v1.24.0", description: "Add and remove labels with autocomplete from existing Jira labels" },
  { name: "Kanban Board", version: "v1.25.0", description: "Drag-and-drop board with columns by status and swimlanes" },
  { name: "Mobile Kanban Arrows", version: "v1.26.0", description: "Arrow buttons on mobile for status transitions without drag-and-drop" },
  { name: "Command Palette", version: "v1.27.0", description: "Ctrl+K fuzzy search overlay for quick issue navigation" },
  { name: "Keyboard Shortcuts", version: "v1.28.0", description: "j/k navigation, Enter to open, Escape to close, view switching" },
  { name: "Quick Create Modal", version: "v1.29.0", description: "Press c to quickly create issues with project, type, and priority" },
  { name: "Bulk Actions", version: "v1.30.0", description: "Select multiple issues for bulk transition, assign, or priority change" },
  { name: "Saved Filters", version: "v1.31.0", description: "Save and reuse filter combinations with localStorage persistence" },
  { name: "Sprint Dashboard", version: "v1.32.0", description: "Burndown chart, velocity chart, and sprint progress overview" },
  { name: "Time Tracking", version: "v1.33.0", description: "Built-in timer, work logging, and time tracking progress bar" },
  { name: "Dark/Light Mode Toggle", version: "v1.34.0", description: "Theme switching with system preference detection and persistence" },
  { name: "Offline Mode", version: "v1.35.0", description: "Mutation queue with auto-sync on reconnect and offline indicator" },
  { name: "Sprint CRUD", version: "v1.36.0", description: "Create, edit, start, complete, and delete sprints with scope management" },
  { name: "UI Navigation", version: "v1.37.0", description: "Sidebar navigation, breadcrumbs, dashboard, and empty states" },
  { name: "Clickable Sprint Scope Issues", version: "v1.41.0", description: "Issue keys in sprint scope modal open the issue detail panel" },
  { name: "Loading Spinner", version: "v1.42.0", description: "Animated spinner shown while waiting for backend API responses" },
];

function AboutPage() {
  const buildDate = "2026-03-11";

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-6 space-y-6" data-testid="about-page">
      {/* App Info Card */}
      <div className="rounded-lg border border-zinc-700 bg-zinc-800/50 p-6">
        <div className="flex items-center gap-3 mb-4">
          <span className="text-3xl">⚡</span>
          <div>
            <h2 className="text-xl font-bold text-zinc-100">Taskara</h2>
            <p className="text-sm text-zinc-400">A faster, modern UI for Jira Cloud</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <span className="text-zinc-500">Version</span>
            <p className="font-medium text-zinc-200" data-testid="about-version">v{APP_VERSION}</p>
          </div>
          <div>
            <span className="text-zinc-500">Build Date</span>
            <p className="font-medium text-zinc-200" data-testid="about-build-date">{buildDate}</p>
          </div>
          <div>
            <span className="text-zinc-500">Links</span>
            <div className="flex gap-3">
              <a
                href="https://github.com/ALT-F1-OpenClaw/atlassian-jira-ui"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-blue-400 hover:text-blue-300 transition-colors"
                data-testid="about-github-link"
              >
                GitHub
              </a>
              <a
                href="https://github.com/ALT-F1-OpenClaw/atlassian-jira-ui/blob/main/CHANGELOG.md"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-blue-400 hover:text-blue-300 transition-colors"
                data-testid="about-changelog-link"
              >
                Changelog
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Features List */}
      <div>
        <h3 className="mb-4 text-sm font-semibold text-zinc-300 uppercase tracking-wider">Features ({FEATURES_LIST.length})</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {FEATURES_LIST.map((feature) => (
            <div
              key={feature.version}
              className="rounded-lg border border-zinc-700 bg-zinc-800/50 p-4 transition-colors hover:border-zinc-600"
              data-testid="feature-card"
            >
              <div className="flex items-start justify-between gap-2 mb-1">
                <h4 className="font-medium text-zinc-200 text-sm">{feature.name}</h4>
                <span className="shrink-0 rounded-full bg-blue-600/20 px-2 py-0.5 text-xs font-medium text-blue-400">
                  {feature.version}
                </span>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">{feature.description}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Tech Stack */}
      <div className="rounded-lg border border-zinc-700 bg-zinc-800/50 p-6">
        <h3 className="mb-3 text-sm font-semibold text-zinc-300 uppercase tracking-wider">Tech Stack</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          {["React 19", "TypeScript", "Tailwind CSS", "FastAPI", "TanStack Query", "Recharts", "TipTap", "Vite"].map((tech) => (
            <span key={tech} className="rounded-md bg-zinc-900 px-3 py-1.5 text-center text-zinc-300 border border-zinc-700 text-xs">
              {tech}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function isInputFocused(): boolean {
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (document.activeElement?.getAttribute("contenteditable") === "true") return true;
  return false;
}

/* ── Theme ── */

const THEME_KEY = "jira-ui-theme";
type Theme = "light" | "dark";

function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.classList.contains("dark") ? "dark" : "light"
  );

  const toggleTheme = useCallback(() => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.classList.toggle("dark", next === "dark");
    localStorage.setItem(THEME_KEY, next);
    // Update meta theme-color
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", next === "dark" ? "#09090b" : "#ffffff");
  }, [theme]);

  return [theme, toggleTheme];
}


export default function App() {
  const appQueryClient = useQueryClient();
  const [theme, toggleTheme] = useTheme();

  // OAuth auth state
  const { data: authData, refetch: refetchAuth } = useQuery({
    queryKey: ["auth-me"],
    queryFn: async () => {
      const res = await fetch(`${API}/auth/me`);
      if (!res.ok) return { authenticated: false };
      return res.json() as Promise<{ authenticated: boolean; user?: { accountId: string; displayName: string; avatarUrl: string; emailAddress: string }; cloud_id?: string; resources?: { id: string; name: string; url: string; avatarUrl?: string }[] }>;
    },
    staleTime: CACHE_STATIC,
  });
  const isAuthenticated = authData?.authenticated || false;
  const authUser = authData?.user;
  const { isOnline, queueCount, syncing, syncQueue, queueMutation, lastSyncResult, dismissSyncResult } = useOfflineQueue();
  const [view, setView] = usePersistentState<View>("jira-ui-view", "list", (v) =>
    ["dashboard", "list", "board", "sprint", "about", "settings"].includes(v as string));
  const [authError, setAuthError] = useState("");
  const [siteConfirmed, setSiteConfirmed] = useState(false);

  // Listen for navigate-settings events from ErrorDisplay
  useEffect(() => {
    const handler = () => setView("settings");
    window.addEventListener("navigate-settings", handler);
    return () => window.removeEventListener("navigate-settings", handler);
  }, []);

  // Listen for navigate-view events (e.g. the board's ">100 issues" banner → list view)
  useEffect(() => {
    const handler = (e: Event) => setView((e as CustomEvent).detail as View);
    window.addEventListener("navigate-view", handler);
    return () => window.removeEventListener("navigate-view", handler);
  }, []);

  // Check for OAuth error or failed callback in URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get("auth_error");
    const detail = params.get("detail");
    const code = params.get("code");
    const state = params.get("state");

    if (err) {
      // Explicit error from backend
      setAuthError(`${err.replace(/_/g, " ")}${detail ? `: ${detail}` : ""}`);
      window.history.replaceState({}, "", window.location.pathname);
    } else if (code && state && window.location.pathname === "/") {
      // OAuth callback landed on frontend instead of backend — routing issue!
      // This means /auth/callback isn't proxied to the backend
      setAuthError("OAuth callback failed — the server did not process the login. This usually means /auth/ routes are not configured in the reverse proxy (nginx/Traefik). Contact your administrator.");
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [project, setProject] = usePersistentState("jira-ui-project", "", isString);
  // Feed the sidebar/home "Recent projects" lists.
  useEffect(() => {
    if (project) rememberRecentProject(project);
  }, [project]);
  const [filters, setFilters] = usePersistentState<Filters>("jira-ui-filters", { status: "", type: "", assignee: "" }, isFilters);
  const [issuesForFilters, setIssuesForFilters] = useState<Issue[]>([]);
  const [selectedIssueKey, setSelectedIssueKey] = useState<string | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCreateProjectModal, setShowCreateProjectModal] = useState(false);
  const [showCreateMenu, setShowCreateMenu] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [selectedIssueIds, setSelectedIssueIds] = useState<Set<string>>(new Set());
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>(loadSavedFilters);
  const createMenuRef = useRef<HTMLDivElement>(null);

  const handleCloseDetail = useCallback(() => setSelectedIssueKey(null), []);
  const handleCloseShortcutHelp = useCallback(() => setShowShortcutHelp(false), []);
  const handleCloseCreateModal = useCallback(() => setShowCreateModal(false), []);
  const handleCloseCreateProjectModal = useCallback(() => setShowCreateProjectModal(false), []);

  // Close create menu on outside click
  useEffect(() => {
    if (!showCreateMenu) return;
    const handler = (e: MouseEvent) => {
      if (createMenuRef.current && !createMenuRef.current.contains(e.target as Node)) {
        setShowCreateMenu(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showCreateMenu]);

  const hasActiveFilters = !!(project || filters.status || filters.type || filters.assignee);

  const handleSaveFilter = useCallback(() => {
    const name = prompt("Name for this filter:");
    if (!name?.trim()) return;
    const newFilter: SavedFilter = {
      id: Date.now().toString(),
      name: name.trim(),
      project,
      filters: { ...filters },
    };
    setSavedFilters((prev) => {
      const updated = [...prev, newFilter];
      persistSavedFilters(updated);
      return updated;
    });
  }, [project, filters]);

  const handleApplySavedFilter = useCallback((sf: SavedFilter) => {
    setProject(sf.project);
    setFilters(sf.filters);
  }, []);

  const handleRenameSavedFilter = useCallback((id: string, newName: string) => {
    setSavedFilters((prev) => {
      const updated = prev.map((sf) => (sf.id === id ? { ...sf, name: newName } : sf));
      persistSavedFilters(updated);
      return updated;
    });
  }, []);

  const handleDeleteSavedFilter = useCallback((id: string) => {
    setSavedFilters((prev) => {
      const updated = prev.filter((sf) => sf.id !== id);
      persistSavedFilters(updated);
      return updated;
    });
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+K / Cmd+K always works
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      // Skip single-key shortcuts when typing in inputs or when modals are open
      if (isInputFocused()) return;
      if (commandPaletteOpen) return;
      if (showShortcutHelp) return; // handled by ShortcutHelpOverlay itself
      if (showCreateModal) return;

      // Escape: close detail panel
      if (e.key === "Escape") {
        if (selectedIssueKey) {
          setSelectedIssueKey(null);
          e.preventDefault();
        }
        return;
      }

      // ? — show shortcut help
      if (e.key === "?") {
        e.preventDefault();
        setShowShortcutHelp(true);
        return;
      }

      // c — create new issue
      if (e.key === "c") {
        e.preventDefault();
        setShowCreateModal(true);
        return;
      }

      // b / l / d — switch views (only when detail panel is not open)
      if (!selectedIssueKey) {
        if (e.key === "b") {
          e.preventDefault();
          setView("board");
          return;
        }
        if (e.key === "i") {
          e.preventDefault();
          setView("list");
          return;
        }
        if (e.key === "s") {
          e.preventDefault();
          setView("sprint");
          return;
        }
        if (e.key === "d") {
          e.preventDefault();
          setView("dashboard");
          return;
        }
      }

      // j / k — navigate list view
      if (view === "list" && !selectedIssueKey) {
        const issueCount = issuesForFilters.length;
        if (e.key === "j") {
          e.preventDefault();
          setHighlightedIndex((prev) => Math.min(prev + 1, issueCount - 1));
          return;
        }
        if (e.key === "k") {
          e.preventDefault();
          setHighlightedIndex((prev) => Math.max(prev - 1, 0));
          return;
        }
        // Enter — open highlighted issue
        if (e.key === "Enter" && highlightedIndex >= 0 && highlightedIndex < issueCount) {
          e.preventDefault();
          setSelectedIssueKey(issuesForFilters[highlightedIndex].key);
          return;
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [commandPaletteOpen, showShortcutHelp, showCreateModal, selectedIssueKey, view, highlightedIndex, issuesForFilters]);

  // Fetch settings (includes auth config + jira host)
  const { data: jiraSettings, isLoading: settingsLoading } = useQuery({
    queryKey: ["settings-host"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/settings`);
      if (!res.ok) return { jira_host: "", auth_api_token_enabled: false, auth_oauth_enabled: false, oauth_configured: false, app_env: "development" };
      return res.json() as Promise<{ jira_host: string; auth_api_token_enabled: boolean; auth_oauth_enabled: boolean; oauth_configured?: boolean; app_env: string }>;
    },
    staleTime: CACHE_STATIC,
  });
  const jiraHost = jiraSettings?.jira_host?.replace(/\/$/, "") || "";

  // Determine if we have a working auth method
  // API Token mode doesn't need auth/me to resolve — it works immediately
  const settingsReady = !settingsLoading && jiraSettings !== undefined;
  const apiTokenWorks = settingsReady && jiraSettings?.auth_api_token_enabled;
  const oauthWorks = settingsReady && jiraSettings?.auth_oauth_enabled && isAuthenticated;
  const authReady = apiTokenWorks || oauthWorks;
  const needsLogin = settingsReady && !authReady;

  const { data: projects } = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<
        { key: string; name: string; id: string; avatarUrl?: string }[]
      >;
    },
    staleTime: CACHE_STATIC,
    enabled: authReady,
  });

  // If auth check is done and no working method, show login screen
  if (needsLogin && view !== "settings") {
    return (
      <JiraHostContext.Provider value={jiraHost}>
      <div className="flex h-screen flex-col items-center justify-center bg-zinc-950 text-center px-4">
        <span className="text-5xl mb-3">⚡</span>
        <h1 className="text-3xl font-bold text-zinc-100 mb-1">Taskara</h1>
        <p className="text-sm text-zinc-500 mb-4">A faster, modern UI for Jira Cloud</p>
        <p className="text-zinc-400 max-w-lg mb-4 text-sm leading-relaxed">
          {jiraSettings?.auth_oauth_enabled
            ? "Log in with your Atlassian account. Your Jira, your browser — we just make it faster."
            : "Configure authentication in Settings to connect to Jira."}
        </p>

        {/* Auth error banner on login page */}
        {authError && (
          <div className="max-w-xl w-full rounded-lg border border-red-800 bg-red-950/50 px-4 py-3 mb-6 text-left">
            <div className="flex items-start gap-2">
              <span className="text-red-400 shrink-0">⚠️</span>
              <div>
                <div className="text-sm font-medium text-red-300">Login failed</div>
                <div className="text-xs text-red-400/80 mt-1">{authError}</div>
              </div>
              <button onClick={() => setAuthError("")} className="ml-auto text-red-400 hover:text-red-200 cursor-pointer bg-transparent border-none p-0 text-sm shrink-0">✕</button>
            </div>
          </div>
        )}

        {/* Trust signals */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-xl mb-8 text-left">
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2.5">
            <div className="text-sm font-medium text-zinc-200">🔒 No data stored</div>
            <div className="text-xs text-zinc-500 mt-0.5">Your Jira content stays in your browser. We never store issues, comments, or attachments on our servers.</div>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2.5">
            <div className="text-sm font-medium text-zinc-200">🛡️ Encrypted &amp; private</div>
            <div className="text-xs text-zinc-500 mt-0.5">OAuth tokens encrypted at rest. Session fingerprinting prevents unauthorized access. GDPR compliant.</div>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2.5">
            <div className="text-sm font-medium text-zinc-200">⚡ Your Jira, faster</div>
            <div className="text-xs text-zinc-500 mt-0.5">Keyboard-driven. Ctrl+K search. Kanban drag &amp; drop. Sprint charts. Dark mode. Works offline.</div>
          </div>
        </div>

        <div className="flex gap-3 mb-6">
          {jiraSettings?.auth_oauth_enabled && (
            <a
              href={`${API}/auth/login`}
              className="rounded-md bg-blue-600 px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-500 no-underline"
            >
              Login with Atlassian
            </a>
          )}
          <button
            onClick={() => setView("settings")}
            className="rounded-md border border-zinc-700 px-5 py-2.5 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            ⚙ Settings
          </button>
        </div>

        <p className="text-xs text-zinc-600 max-w-md">
          Not affiliated with Atlassian. Open source (<a href="https://github.com/ALT-F1-OpenClaw/atlassian-jira-ui" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">GitHub</a>). Built by <a href="https://www.alt-f1.be" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">ALT-F1 SRL</a>, Brussels 🇧🇪
        </p>
        <footer className="absolute bottom-4 text-xs text-zinc-600">v{APP_VERSION}</footer>
      </div>
      </JiraHostContext.Provider>
    );
  }

  // Site picker: show after OAuth login when user has multiple Jira sites and hasn't confirmed selection
  const oauthResources = authData?.resources || [];
  const needsSiteSelection = oauthWorks && oauthResources.length > 1 && !siteConfirmed
    && !localStorage.getItem(`jira-ui-site-confirmed-${authData?.user?.accountId}`);

  if (needsSiteSelection && view !== "settings") {
    return (
      <JiraHostContext.Provider value={jiraHost}>
      <div className="flex h-screen flex-col items-center justify-center bg-zinc-950 text-center px-4">
        <span className="text-6xl mb-4">🌐</span>
        <h1 className="text-2xl font-bold text-zinc-100 mb-2">Choose your Jira site</h1>
        <p className="text-zinc-400 max-w-md mb-6">
          You have access to {oauthResources.length} Jira sites. Select the one you'd like to work with.
          You can switch sites later from the user menu.
        </p>
        <div className="w-full max-w-md space-y-2">
          {oauthResources.map((site) => (
            <button
              key={site.id}
              onClick={async () => {
                if (site.id !== authData?.cloud_id) {
                  await fetch(`${API}/auth/select-site`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ cloud_id: site.id }),
                  });
                  refetchAuth();
                  appQueryClient.invalidateQueries();
                }
                localStorage.setItem(`jira-ui-site-confirmed-${authData?.user?.accountId}`, "1");
                setSiteConfirmed(true);
              }}
              className={`w-full flex items-center gap-4 rounded-lg border px-4 py-3 text-left transition-colors cursor-pointer ${
                site.id === authData?.cloud_id
                  ? "border-blue-500 bg-blue-950/30 text-zinc-100"
                  : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500 hover:bg-zinc-800"
              }`}
              data-testid={`site-option-${site.id}`}
            >
              {site.avatarUrl ? (
                <img src={site.avatarUrl} alt="" className="h-8 w-8 rounded" />
              ) : (
                <div className="h-8 w-8 rounded bg-blue-600 flex items-center justify-center text-sm font-bold text-white">
                  {site.name.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-sm">{site.name}</div>
                <div className="text-xs text-zinc-500 truncate">{site.url}</div>
              </div>
              {site.id === authData?.cloud_id && (
                <span className="text-blue-400 text-sm">✓ Current</span>
              )}
            </button>
          ))}
        </div>
        <footer className="absolute bottom-4 text-xs text-zinc-600">v{APP_VERSION}</footer>
      </div>
      </JiraHostContext.Provider>
    );
  }

  // Settings page is always accessible (even without auth)
  if (needsLogin && view === "settings") {
    const pageTitle = "Settings";
    return (
      <JiraHostContext.Provider value={jiraHost}>
      <div className="flex h-screen flex-col bg-zinc-950">
        <header className="border-b border-zinc-800 px-4 py-3 flex items-center justify-between">
          <h1 className="text-lg font-bold text-zinc-100">Taskara — {pageTitle}</h1>
          <button onClick={() => setView("list")} className="text-sm text-zinc-400 hover:text-zinc-200 cursor-pointer">← Back</button>
        </header>
        <main className="flex-1 overflow-auto">
          <SettingsPage />
        </main>
      </div>
      </JiraHostContext.Provider>
    );
  }

  // The Login button only makes sense when OAuth is set up; with an API token it is a dead end.
  const oauthLoginAvailable = !!jiraSettings?.oauth_configured && jiraSettings?.auth_oauth_enabled !== false;

  return (
    <JiraHostContext.Provider value={jiraHost}>
    <div className="flex h-screen flex-col">
      {/* Auth error banner */}
      {authError && (
        <div className="bg-red-900/60 border-b border-red-700 px-4 py-2 text-sm text-red-200 flex items-center justify-between">
          <span>⚠️ Login failed: {authError}</span>
          <button onClick={() => setAuthError("")} className="text-red-300 hover:text-white cursor-pointer">✕</button>
        </div>
      )}
      {/* Offline indicator banner */}
      <OfflineIndicator
        isOnline={isOnline}
        queueCount={queueCount}
        syncing={syncing}
        lastSyncResult={lastSyncResult}
        onSync={syncQueue}
        onDismiss={dismissSyncResult}
      />

      {/* Header */}
      <header className="border-b border-zinc-800 px-4 sm:px-6 py-3">
        {/* Wraps instead of overflowing: below lg the view switcher drops to its own full-width row. */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto flex min-w-0 items-center gap-2">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-200 cursor-pointer"
              aria-label="Toggle sidebar"
            >
              ☰
            </button>
            <h1 className="whitespace-nowrap text-lg font-bold">
              <button onClick={() => setView("dashboard")} className="hover:opacity-80 transition-opacity cursor-pointer" title="Go to Dashboard">
                ⚡ <span className="text-zinc-300">Taskara</span>
              </button>
              <span className="ml-2 hidden text-xs font-normal text-zinc-600 xl:inline">v{APP_VERSION}</span>
              {!isOnline && (
                <span className="ml-2 inline-block h-2 w-2 rounded-full bg-amber-500" title="Offline" aria-label="Offline status indicator" />
              )}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="relative" ref={createMenuRef}>
              <button
                onClick={() => setShowCreateMenu(!showCreateMenu)}
                className="whitespace-nowrap rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 cursor-pointer flex items-center gap-1"
                aria-label="Create"
                aria-haspopup="true"
                aria-expanded={showCreateMenu}
                title="Create (c)"
              >
                <span className="hidden sm:inline">+ Create</span>
                <span className="sm:hidden">+</span>
                <svg className="h-3 w-3 hidden sm:block" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 9l6 6 6-6" />
                </svg>
              </button>
              {showCreateMenu && (
                <div className="absolute right-0 mt-1 w-44 rounded-md border border-zinc-700 bg-zinc-900 shadow-lg z-50">
                  <button
                    onClick={() => { setShowCreateMenu(false); setShowCreateModal(true); }}
                    className="w-full px-3 py-2 text-left text-sm text-zinc-200 hover:bg-zinc-800 rounded-t-md flex items-center gap-2 cursor-pointer"
                    aria-label="Create issue"
                  >
                    <span>📋</span> Issue
                  </button>
                  <button
                    onClick={() => { setShowCreateMenu(false); setShowCreateProjectModal(true); }}
                    className="w-full px-3 py-2 text-left text-sm text-zinc-200 hover:bg-zinc-800 rounded-b-md flex items-center gap-2 cursor-pointer"
                    aria-label="Create project"
                  >
                    <span>📁</span> Project
                  </button>
                </div>
              )}
            </div>
            <button
              onClick={() => setCommandPaletteOpen(true)}
              className="flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-500 transition-colors hover:border-zinc-600 hover:text-zinc-400 cursor-pointer"
              aria-label="Open command palette"
              title="Search (Ctrl+K)"
            >
              <Icon name="search" className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden sm:inline rounded border border-zinc-700 bg-zinc-800 px-1 py-0.5 text-[10px]">⌘K</kbd>
            </button>
            <button
              onClick={() => setShowShortcutHelp(true)}
              className="hidden md:block rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-500 transition-colors hover:border-zinc-600 hover:text-zinc-400 cursor-pointer"
              aria-label="Show shortcuts"
              title="Shortcuts (?)"
            >
              ?
            </button>
            <button
              onClick={toggleTheme}
              className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-500 transition-colors hover:border-zinc-600 hover:text-zinc-400 cursor-pointer"
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} className="h-4 w-4" />
            </button>
            {/* Auth: Login/User button */}
            {isAuthenticated && authUser ? (
              <UserMenu
                user={authUser}
                jiraHost={jiraHost}
                theme={theme}
                onToggleTheme={toggleTheme}
                onSettings={() => setView("settings")}
                onSignOut={async () => {
                  if (!window.confirm(`Sign out as ${authUser.displayName}?`)) return;
                  await fetch(`${API}/auth/logout`, { method: "POST" });
                  refetchAuth();
                }}
                resources={authData?.resources}
                currentCloudId={authData?.cloud_id}
                onSwitchSite={async (cloudId: string) => {
                  await fetch(`${API}/auth/select-site`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ cloud_id: cloudId }),
                  });
                  refetchAuth();
                  // Invalidate all cached data for new site
                  appQueryClient.invalidateQueries();
                }}
              />
            ) : oauthLoginAvailable ? (
              <a
                href={`${API}/auth/login`}
                className="whitespace-nowrap rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 no-underline"
                aria-label="Login with Atlassian"
                title="Login with Atlassian"
              >
                Login
              </a>
            ) : null}
          </div>
            {/* Below lg the sidebar (☰) switches views; the tabs would eat vertical space */}
            <nav className="hidden items-center rounded-lg border border-zinc-700 bg-zinc-900 p-0.5 lg:flex" role="tablist" aria-label="View switcher">
              {([
                { id: "dashboard" as View, label: "Home", icon: "home" as IconName },
                { id: "list" as View, label: "List", icon: "list" as IconName },
                { id: "board" as View, label: "Board", icon: "board" as IconName },
                { id: "sprint" as View, label: "Sprint", icon: "sprint" as IconName },
              ]).map((v) => (
                <button
                  key={v.id}
                  role="tab"
                  aria-selected={view === v.id}
                  onClick={() => setView(v.id)}
                  className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors lg:flex-none ${
                    view === v.id
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
                  }`}
                >
                  <Icon name={v.icon} className="h-4 w-4 shrink-0" />
                  {v.label}
                </button>
              ))}
            </nav>
        </div>
        {view !== "dashboard" && view !== "about" && view !== "settings" && (
          // One compact row on every width: selects share the space (labels truncate) below lg.
          <div className="mt-2 flex items-center gap-2">
            <SearchableSelect
              value={project}
              onChange={setProject}
              options={(projects || []).map((p) => ({ value: p.key, label: `${p.key} — ${p.name}` }))}
              placeholder="All Projects"
              className={FILTER_SLOT_CLASS}
            />
            <FilterBar filters={filters} onChange={setFilters} issues={issuesForFilters} />
            <SavedFiltersDropdown
              savedFilters={savedFilters}
              onApply={handleApplySavedFilter}
              onSave={handleSaveFilter}
              onRename={handleRenameSavedFilter}
              onDelete={handleDeleteSavedFilter}
              hasActiveFilters={hasActiveFilters}
            />
          </div>
        )}
      </header>

      {/* Breadcrumbs */}
      <Breadcrumbs view={view} project={project} projects={projects} selectedIssueKey={selectedIssueKey} onNavigate={setView} />

      {/* Sidebar + Main */}
      <div className="flex flex-1 overflow-hidden">
        <Sidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          projects={projects}
          currentProject={project}
          onSelectProject={setProject}
          savedFilters={savedFilters}
          onApplySavedFilter={handleApplySavedFilter}
          view={view}
          onSetView={setView}
        />
        <main className="flex-1 overflow-auto">
          {view === "dashboard" && (
            <DashboardPage
              projects={projects}
              project={project}
              onSelectProject={setProject}
              onSetView={setView}
              onCreateIssue={() => setShowCreateModal(true)}
              onOpenSearch={() => setCommandPaletteOpen(true)}
              onSelectIssue={setSelectedIssueKey}
            />
          )}
          {view === "list" && <ListView project={project} filters={filters} onIssuesLoaded={setIssuesForFilters} onSelectIssue={setSelectedIssueKey} highlightedIndex={highlightedIndex} onHighlightChange={setHighlightedIndex} selectedIssueIds={selectedIssueIds} onSelectionChange={setSelectedIssueIds} />}
          {view === "board" && (
            <BoardView project={project} filters={filters} onIssuesLoaded={setIssuesForFilters} onSelectIssue={setSelectedIssueKey} isOnline={isOnline} queueMutation={queueMutation} />
          )}
          {view === "sprint" && <SprintDashboard project={project} onSelectIssue={setSelectedIssueKey} />}
          {view === "about" && <AboutPage />}
          {view === "settings" && <SettingsPage />}
        </main>
      </div>

      {/* Issue Detail Panel */}
      {selectedIssueKey && (
        <IssueDetailPanel
          key={selectedIssueKey}
          issueKey={selectedIssueKey}
          onClose={handleCloseDetail}
          // Parent/linked issues can live in other projects; only reuse the filter's project when it matches.
          projectKey={project && selectedIssueKey.startsWith(`${project}-`) ? project : undefined}
          isOnline={isOnline}
          queueMutation={queueMutation}
          onOpenIssue={setSelectedIssueKey}
        />
      )}

      {/* Command Palette */}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onSelectIssue={(key) => setSelectedIssueKey(key)}
        project={project}
      />

      {/* Shortcut Help Overlay */}
      {showShortcutHelp && <ShortcutHelpOverlay onClose={handleCloseShortcutHelp} />}

      {/* Create Issue Modal */}
      {showCreateModal && <CreateIssueModal onClose={handleCloseCreateModal} defaultProject={project} isOnline={isOnline} queueMutation={queueMutation} />}
      {showCreateProjectModal && <CreateProjectModal onClose={handleCloseCreateProjectModal} />}

      {/* Bulk Action Bar */}
      {view === "list" && selectedIssueIds.size > 0 && (
        <BulkActionBar
          selectedIds={selectedIssueIds}
          onDeselect={() => setSelectedIssueIds(new Set())}
          project={project}
        />
      )}
    </div>
    </JiraHostContext.Provider>
  );
}
