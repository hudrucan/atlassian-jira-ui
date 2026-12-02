export type View = "dashboard" | "board" | "list" | "detail" | "confluence" | "about" | "settings";

/** Compact reference to another issue: parent, child or linked issue. */
export interface RelatedIssue {
  key: string;
  summary: string;
  status: { name: string; category: string };
  type: { id?: string; name: string; iconUrl: string };
  /** Jira's "Issue color" name (e.g. "purple", "dark_teal"), when the board looked it up. */
  color?: string | null;
}

export interface Issue {
  id: string;
  key: string;
  summary: string;
  status: { id?: string; name: string; category: string };
  parent?: RelatedIssue | null;
  priority: { name: string; iconUrl: string };
  assignee: { accountId: string; displayName: string; avatarUrl: string } | null;
  type: { id?: string; name: string; iconUrl: string };
  updated: string;
  /** yyyy-mm-dd, when set in Jira. */
  dueDate?: string | null;
  /** When it entered its status category (for done work: when it was finished). */
  statusChangedAt?: string | null;
}

export interface TimeTracking {
  originalEstimate: string;
  remainingEstimate: string;
  timeSpent: string;
  originalEstimateSeconds: number;
  remainingEstimateSeconds: number;
  timeSpentSeconds: number;
}

export interface WorklogEntry {
  id: string;
  timeSpent: string;
  timeSpentSeconds: number;
  comment: string;
  created: string;
  updated: string;
  author: { accountId: string; displayName: string; avatarUrl: string };
}

export interface IssueDetail extends Issue {
  description: string;
  descriptionAdf: AdfNode | null;
  reporter: { accountId: string; displayName: string; avatarUrl: string } | null;
  project: { key: string; name: string };
  labels: string[];
  created: string;
  dueDate: string | null;
  transitions: { id: string; name: string; toStatusId?: string; toStatus?: string; toCategory?: string }[];
  timeTracking?: TimeTracking;
  attachments?: Attachment[];
  commentCount?: number;
  links?: { id: string; relation: string; issue: RelatedIssue }[];
}

export type JiraUser = { accountId: string; displayName: string; avatarUrl: string };

export interface Attachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  created: string | null;
  author: JiraUser | null;
  hasThumbnail: boolean;
  /** Media Services file id (ADF media nodes reference it) — Confluence page attachments. */
  mediaId?: string | null;
  /** Proxy URL when not a Jira issue attachment (Confluence); download = `${url}?download=1`. */
  url?: string;
}

export interface IssueComment {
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

export interface CommentPage {
  comments: IssueComment[];
  total: number;
  startAt: number;
}

export interface JiraPriority {
  id: string;
  name: string;
  iconUrl: string;
}

export interface ProjectMember {
  accountId: string;
  displayName: string;
  avatarUrl: string;
  active: boolean;
}

export interface AdfNode {
  type: string;
  version?: number;
  content?: AdfNode[];
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

export type SortField = "key" | "type" | "summary" | "status" | "priority" | "assignee" | "updated";

export type SortOrder = "ASC" | "DESC";

export interface Filters {
  status: string;
  type: string;
  assignee: string;
}

/* ── Board View (Kanban) ── */

export type StatusCategory = "new" | "indeterminate" | "done";

/* ── Notifications (derived from Jira activity, see backend routers/notifications.py) ── */

export type NotificationType = "mention" | "reply" | "comment" | "assigned" | "status" | "attachment" | "update" | "created" | "page";

export interface NotificationEvent {
  id: string;
  type: NotificationType;
  timestamp: string;
  epochMs: number;
  actor: JiraUser | null;
  /** Jira activity: the issue. Confluence activity: `page` instead (source "confluence"). */
  issue?: { key: string; summary: string; type: string; status: string; statusCategory: string };
  page?: { id: string; title: string };
  source?: "jira" | "confluence";
  direct: boolean;
  commentId?: string;
  excerpt?: string;
  changes?: { field: string; from: string | null; to: string | null }[];
}

export interface NotificationPage {
  events: NotificationEvent[];
  nextCursor: string | null;
}

/* ── Confluence (read-only) ── */

export interface ConfluencePageSummary {
  id: string;
  title: string;
  space: { key: string; name: string };
  excerpt: string;
  lastModified: string | null;
  url: string | null;
}

export interface ConfluenceSearchPage {
  results: ConfluencePageSummary[];
  nextStart: number | null;
}

export interface ConfluencePage {
  id: string;
  title: string;
  space: { key: string; name: string };
  /** Content tree: the space's home page is the root; ancestors run top-down (home first). */
  spaceId?: string | null;
  homepageId?: string | null;
  ancestors?: { id: string; type: "page" | "folder" | string }[];
  createdAt: string | null;
  version: { number: number | null; createdAt: string | null; author: JiraUser | null };
  url: string | null;
  adf: AdfNode | null;
  attachments: Attachment[];
}

export interface IssueConfluenceLink {
  id: string;
  pageId: string;
  title: string;
  url: string;
}

export interface ConfluenceComment {
  id: string;
  author: JiraUser | null;
  created: string | null;
  adf: AdfNode | null;
  replies?: ConfluenceComment[];
  /** Inline comments: the page text they were made on, and whether they are resolved. */
  selection?: string;
  /** Id of the `annotation` mark on the page text this inline comment is anchored to. */
  markerRef?: string | null;
  resolved?: boolean;
}

export interface ConfluenceComments {
  footer: ConfluenceComment[];
  inline: ConfluenceComment[];
}

export interface ConfluenceTreeNode {
  id: string;
  type: "page" | "folder";
  title: string;
}

export interface ConfluenceTreePage {
  items: ConfluenceTreeNode[];
  nextCursor: string | null;
}
