

export const mockIssues = {
  issues: [
    {
      id: "10001",
      key: "PROJ-1",
      summary: "Implement login page",
      status: { name: "In Progress", category: "indeterminate" },
      priority: { name: "High", iconUrl: "" },
      assignee: {
        accountId: "abc123",
        displayName: "Alice Martin",
        avatarUrl: "",
      },
      type: { id: "10001", name: "Story", iconUrl: "" },
      updated: "2026-03-09T14:30:00.000Z",
    },
    {
      id: "10002",
      key: "PROJ-2",
      summary: "Fix navigation bug",
      status: { name: "To Do", category: "new" },
      priority: { name: "Medium", iconUrl: "" },
      assignee: null,
      type: { id: "10002", name: "Bug", iconUrl: "" },
      updated: "2026-03-08T10:00:00.000Z",
    },
    {
      id: "10003",
      key: "PROJ-3",
      summary: "Update API documentation",
      status: { name: "Done", category: "done" },
      priority: { name: "Low", iconUrl: "" },
      assignee: {
        accountId: "def456",
        displayName: "Bob Chen",
        avatarUrl: "",
      },
      type: { id: "10003", name: "Task", iconUrl: "" },
      updated: "2026-03-07T08:15:00.000Z",
    },
  ],
  total: 3,
};

export const mockProjects = [
  { key: "PROJ", name: "My Project", id: "1" },
];

export const mockPriorities = [
  { id: "1", name: "Highest", iconUrl: "" },
  { id: "2", name: "High", iconUrl: "" },
  { id: "3", name: "Medium", iconUrl: "" },
  { id: "4", name: "Low", iconUrl: "" },
  { id: "5", name: "Lowest", iconUrl: "" },
];

export const mockMembers = [
  { accountId: "abc123", displayName: "Alice Martin", avatarUrl: "", active: true },
  { accountId: "def456", displayName: "Bob Chen", avatarUrl: "", active: true },
  { accountId: "ghi789", displayName: "Carol Davis", avatarUrl: "", active: true },
];

export const mockIssueDetail = {
  id: "10001",
  key: "PROJ-1",
  summary: "Implement login page",
  description: "Build a login page with email and password fields.",
  descriptionAdf: {
    type: "doc",
    version: 1,
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Build a " },
          { type: "text", text: "login page", marks: [{ type: "strong" }] },
          { type: "text", text: " with email and password fields." },
        ],
      },
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Requirements" }],
      },
      {
        type: "bulletList",
        content: [
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Email validation" }] }] },
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Password strength meter" }] }] },
        ],
      },
      {
        type: "codeBlock",
        content: [{ type: "text", text: "const login = () => {};" }],
      },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "See " },
          { type: "text", text: "docs", marks: [{ type: "link", attrs: { href: "https://example.com" } }] },
          { type: "text", text: " for details." },
        ],
      },
    ],
  },
  status: { name: "In Progress", category: "indeterminate" },
  priority: { name: "High", iconUrl: "" },
  assignee: {
    accountId: "abc123",
    displayName: "Alice Martin",
    avatarUrl: "",
  },
  reporter: {
    accountId: "xyz789",
    displayName: "Carol Davis",
    avatarUrl: "",
  },
  type: { id: "10001", name: "Story", iconUrl: "" },
  project: { key: "PROJ", name: "My Project" },
  labels: ["frontend", "auth"],
  created: "2026-03-01T09:00:00.000Z",
  updated: "2026-03-09T14:30:00.000Z",
  dueDate: "2026-03-15",
  transitions: [
    { id: "21", name: "To Do", toStatusId: "1", toStatus: "To Do", toCategory: "new" },
    { id: "31", name: "Done", toStatusId: "3", toStatus: "Done", toCategory: "done" },
  ],
  timeTracking: {
    originalEstimate: "4h",
    remainingEstimate: "2h",
    timeSpent: "2h",
    originalEstimateSeconds: 14400,
    remainingEstimateSeconds: 7200,
    timeSpentSeconds: 7200,
  },
};

export const mockLabels = ["frontend", "auth", "backend", "bug", "enhancement", "documentation"];

export const mockWorklogs = {
  worklogs: [
    {
      id: "w1",
      timeSpent: "1h",
      timeSpentSeconds: 3600,
      comment: "Worked on login form",
      created: "2026-03-09T10:00:00.000Z",
      updated: "2026-03-09T10:00:00.000Z",
      author: { accountId: "abc123", displayName: "Alice Martin", avatarUrl: "" },
    },
    {
      id: "w2",
      timeSpent: "1h",
      timeSpentSeconds: 3600,
      comment: "Code review fixes",
      created: "2026-03-10T14:00:00.000Z",
      updated: "2026-03-10T14:00:00.000Z",
      author: { accountId: "def456", displayName: "Bob Chen", avatarUrl: "" },
    },
  ],
  total: 2,
};

export const mockMyself = { accountId: "me-1", displayName: "Dana Lee", avatarUrl: "" };

export const mockAttachments = [
  { id: "901", filename: "screenshot.png", mimeType: "image/png", size: 138863, created: "2026-03-05T10:00:00.000Z", author: null, hasThumbnail: true },
  { id: "902", filename: "Prototype.html", mimeType: "text/html", size: 25122, created: "2026-03-06T10:00:00.000Z", author: null, hasThumbnail: false },
];

export const mockComments = {
  comments: [
    {
      id: "c2",
      author: mockMyself,
      updateAuthor: mockMyself,
      bodyAdf: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "My own plain comment" }] }] },
      created: "2026-03-08T10:00:00.000Z",
      updated: "2026-03-08T11:00:00.000Z",
      visibility: null,
      jsdPublic: true,
    },
    {
      id: "c1",
      author: { accountId: "other-9", displayName: "Evan Park", avatarUrl: "" },
      updateAuthor: null,
      bodyAdf: {
        type: "doc",
        version: 1,
        content: [
          { type: "paragraph", content: [{ type: "mention", attrs: { id: "me-1", text: "@Dana Lee" } }, { type: "text", text: " please check the screenshot" }] },
          { type: "mediaSingle", content: [{ type: "media", attrs: { type: "file", id: "uuid-1", alt: "screenshot.png" } }] },
        ],
      },
      created: "2026-03-07T10:00:00.000Z",
      updated: "2026-03-07T10:00:00.000Z",
      visibility: null,
      jsdPublic: true,
    },
  ],
  total: 2,
  startAt: 0,
};

export const mockSprints = {
  sprints: [
    {
      id: 100,
      name: "Sprint 42",
      state: "active",
      startDate: "2026-03-01T00:00:00.000Z",
      endDate: "2026-03-15T00:00:00.000Z",
      goal: "Complete login feature",
      boardId: 1,
      boardName: "PROJ board",
    },
  ],
};

export const detailWithAttachments = { ...mockIssueDetail, attachments: mockAttachments, commentCount: 2 };
