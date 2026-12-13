export type AccountKey = "go2tec" | "codeninja";

export type Slot = {
  account: AccountKey;
  label: string;
  email: string;
  connected: boolean;
  missing: string[];
  liveEmail: string | null;
  error: string | null;
};

export type StatusResponse = {
  mail: Record<AccountKey, Slot>;
  calendar: Record<AccountKey, Slot>;
  drive: Record<AccountKey, Slot>;
  clickup: {
    connected: boolean;
    missing: string[];
    user: { id: number; email: string; username: string } | null;
    workspace: { id: string; name: string } | null;
    andreaIds: number[];
    error: string | null;
  };
};

export type MailMessage = {
  id: string;
  subject: string;
  from: string;
  received: string;
  isRead: boolean;
  preview: string;
  hasAttachments: boolean;
  webLink: string | null;
};

export type MailListResponse = {
  connected: boolean;
  account: AccountKey;
  label: string;
  email: string;
  missing: string[];
  messages: MailMessage[];
  nextSkip: number | null;
  capped: boolean;
};

export type MailDetailResponse = {
  connected: boolean;
  account: AccountKey;
  missing: string[];
  message: {
    id: string;
    subject: string;
    from: string;
    to: string;
    cc: string;
    received: string;
    body: string;
    webLink: string | null;
  } | null;
};

export type CalendarEvent = {
  id: string;
  subject: string;
  start: string;
  end: string;
  startLabel: string;
  endLabel: string;
  allDay: boolean;
  location: string;
  organizer: string;
  showAs: string;
  cancelled: boolean;
  webLink: string | null;
};

export type CalendarResponse = {
  connected: boolean;
  account: AccountKey;
  label: string;
  email: string;
  missing: string[];
  start: string;
  end: string;
  events: CalendarEvent[];
  truncated: boolean;
};

export type TaskItem = {
  id: string;
  name: string;
  url: string | null;
  status: string;
  due: string | null;
  updated: string | null;
  list: string;
  assignees: string[];
};

export type TasksResponse = {
  connected: boolean;
  missing: string[];
  user: { id: number; email: string; username: string } | null;
  workspace: { id: string; name: string } | null;
  andreaIds: number[];
  truncated: boolean;
  groups: {
    mine: TaskItem[];
    unassigned: TaskItem[];
    others: TaskItem[];
  };
};

export type DocPage = {
  id: string;
  name: string;
  url: string;
};

export type PageListOutcome = "listed" | "oversized" | "unavailable";

export type DocItem = {
  id: string;
  name: string;
  url: string;
  updated: string | null;
  pages: DocPage[];
  pagesStatus: PageListOutcome;
};

export type DocsResponse = {
  connected: boolean;
  missing: string[];
  workspace: { id: string; name: string } | null;
  docs: DocItem[];
  truncated: boolean;
};

export type DriveHit = {
  id: string;
  name: string;
  url: string | null;
  modified: string | null;
  size: number | null;
  folder: boolean;
  path: string;
};

export type DriveResponse = {
  connected: boolean;
  account: AccountKey;
  label: string;
  email: string;
  missing: string[];
  query: string;
  code: "ok" | "empty_query" | "not_connected";
  message: string | null;
  results: DriveHit[];
};
