import { CLICKUP_TOKEN_SECRET, clickupToken } from "./accounts";
import { MAX_PAGE_BODY, classifyPageLoad } from "./doc-pages";
import { blankJsonStrings } from "./json-strip";
import { ProviderError } from "./errors";
import { groupForAssignees, resolveAndreaIds } from "./group-tasks";
import { safeHref } from "./safe-url";
import type { DocItem, DocPage, PageListOutcome, TaskItem } from "./types";

type ClickUser = { id: number; email: string; username: string };

type Team = {
  id?: string | number;
  name?: string;
  members?: { user?: { id?: number; email?: string; username?: string } }[];
};

function tokenOrThrow(): string {
  const token = clickupToken();
  if (!token) throw new ProviderError(409, "ClickUp non è collegato.", "not_connected");
  return token;
}

async function clickup(path: string, token: string): Promise<unknown> {
  const url = new URL(path, "https://api.clickup.com");
  if (url.origin !== "https://api.clickup.com") {
    throw new ProviderError(500, "Richiesta ClickUp non consentita.", "bad_request");
  }
  const response = await fetch(url, {
    headers: { authorization: token },
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  if (response.status === 401 || response.status === 403) {
    throw new ProviderError(502, "ClickUp ha rifiutato il token.", "upstream");
  }
  if (!response.ok) throw new ProviderError(502, "ClickUp non ha risposto.", "upstream");
  return response.json();
}

function asUser(value: { id?: number; email?: string; username?: string } | undefined): ClickUser | null {
  const id = Number(value?.id);
  const email = value?.email?.trim() ?? "";
  if (!Number.isInteger(id) || !email) return null;
  return { id, email, username: value?.username?.trim() || email };
}

export async function clickupContext(): Promise<{ user: ClickUser; workspace: { id: string; name: string }; members: ClickUser[] }> {
  const token = tokenOrThrow();
  const [userData, teamData] = await Promise.all([
    clickup("/api/v2/user", token) as Promise<{ user?: { id?: number; email?: string; username?: string } }>,
    clickup("/api/v2/team", token) as Promise<{ teams?: Team[] }>,
  ]);
  const user = asUser(userData.user);
  if (!user) throw new ProviderError(502, "ClickUp non ha restituito l'utente.", "upstream");
  const teams = teamData.teams ?? [];
  const membersOf = (team: Team): ClickUser[] =>
    (team.members ?? []).flatMap((member) => {
      const person = asUser(member.user);
      return person ? [person] : [];
    });
  const chosen =
    teams.find((team) => membersOf(team).some((member) => member.id === user.id)) ?? teams[0];
  if (!chosen?.id) throw new ProviderError(502, "Nessuno workspace ClickUp.", "upstream");
  return {
    user,
    workspace: { id: String(chosen.id), name: chosen.name?.trim() || "Workspace" },
    members: membersOf(chosen),
  };
}

type RawTask = {
  id?: string;
  name?: string;
  url?: string;
  status?: { status?: string };
  assignees?: { id?: number; username?: string; email?: string }[];
  due_date?: string | number | null;
  date_updated?: string | number | null;
  list?: { name?: string };
};

function stamp(value: string | number | null | undefined): string | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n).toISOString();
}

function asTask(raw: RawTask): TaskItem | null {
  if (!raw.id || !raw.name) return null;
  const assignees = (raw.assignees ?? []).flatMap((person) => {
    const name = person.username || person.email;
    return name ? [name] : [];
  });
  return {
    id: raw.id,
    name: raw.name,
    url: safeHref(raw.url),
    status: raw.status?.status ?? "",
    due: stamp(raw.due_date),
    updated: stamp(raw.date_updated),
    list: raw.list?.name ?? "",
    assignees,
  };
}

async function taskPage(
  token: string,
  teamId: string,
  page: number,
  closed: boolean,
  assignee: number | null,
): Promise<RawTask[]> {
  if (!/^[1-9]\d*$/.test(teamId)) throw new ProviderError(502, "Workspace ClickUp non valido.", "upstream");
  const url = new URL(`https://api.clickup.com/api/v2/team/${teamId}/task`);
  url.searchParams.set("page", String(page));
  url.searchParams.set("subtasks", "true");
  url.searchParams.set("include_closed", closed ? "true" : "false");
  url.searchParams.set("order_by", "updated");
  if (assignee != null) url.searchParams.append("assignees[]", String(assignee));
  const data = (await clickup(`${url.pathname}${url.search}`, token)) as { tasks?: RawTask[] };
  return data.tasks ?? [];
}

async function collect(
  token: string,
  teamId: string,
  closed: boolean,
  assignee: number | null,
  maxPages: number,
): Promise<{ tasks: RawTask[]; truncated: boolean }> {
  const tasks: RawTask[] = [];
  for (let page = 0; page < maxPages; page += 1) {
    const batch = await taskPage(token, teamId, page, closed, assignee);
    tasks.push(...batch);
    if (batch.length < 100) return { tasks, truncated: false };
  }
  return { tasks, truncated: true };
}

export async function groupedTasks(closed: boolean): Promise<{
  user: ClickUser;
  workspace: { id: string; name: string };
  andreaIds: number[];
  truncated: boolean;
  groups: { mine: TaskItem[]; unassigned: TaskItem[]; others: TaskItem[] };
}> {
  const token = tokenOrThrow();
  const context = await clickupContext();
  const andreaIds = resolveAndreaIds(context.user, context.members);
  const scans = await Promise.all([
    ...andreaIds.map((id) => collect(token, context.workspace.id, closed, id, 8)),
    collect(token, context.workspace.id, closed, null, 6),
  ]);
  const truncated = scans.some((scan) => scan.truncated);
  const byId = new Map<string, { task: TaskItem; assigneeIds: number[] }>();
  for (const scan of scans) {
    for (const raw of scan.tasks) {
      const task = asTask(raw);
      if (!task || byId.has(task.id)) continue;
      const assigneeIds = (raw.assignees ?? []).map((person) => Number(person.id)).filter((id) => Number.isInteger(id));
      byId.set(task.id, { task, assigneeIds });
    }
  }
  const groups = { mine: [] as TaskItem[], unassigned: [] as TaskItem[], others: [] as TaskItem[] };
  for (const entry of byId.values()) {
    const group = groupForAssignees(entry.assigneeIds, andreaIds);
    groups[group].push(entry.task);
  }
  const byUpdated = (a: TaskItem, b: TaskItem) => (b.updated ?? "").localeCompare(a.updated ?? "");
  groups.mine.sort(byUpdated);
  groups.unassigned.sort(byUpdated);
  groups.others.sort(byUpdated);
  const cap = (items: TaskItem[]) => items.slice(0, 250);
  return {
    user: context.user,
    workspace: context.workspace,
    andreaIds,
    truncated: truncated || groups.mine.length > 250 || groups.unassigned.length > 250 || groups.others.length > 250,
    groups: { mine: cap(groups.mine), unassigned: cap(groups.unassigned), others: cap(groups.others) },
  };
}

type RawDoc = { id?: string; name?: string; date_updated?: number | string | null };
type RawPage = { id?: string; name?: string; pages?: RawPage[] };

function flattenPages(pages: RawPage[], workspaceId: string, docId: string, out: DocPage[], depth: number) {
  if (depth > 4 || out.length >= 40) return;
  for (const page of pages) {
    if (out.length >= 40) return;
    if (typeof page.id === "string" && /^[A-Za-z0-9-]{1,80}$/.test(page.id)) {
      out.push({
        id: page.id,
        name: page.name?.trim() || "Pagina",
        url: `https://app.clickup.com/${workspaceId}/docs/${docId}/${page.id}`,
      });
    }
    if (Array.isArray(page.pages)) flattenPages(page.pages, workspaceId, docId, out, depth + 1);
  }
}

async function mapPool<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

export async function listDocuments(): Promise<{
  workspace: { id: string; name: string };
  docs: DocItem[];
  truncated: boolean;
}> {
  const token = tokenOrThrow();
  const context = await clickupContext();
  const workspaceId = context.workspace.id;
  if (!/^[1-9]\d*$/.test(workspaceId)) {
    throw new ProviderError(502, "Workspace ClickUp non valido.", "upstream");
  }
  const docs: RawDoc[] = [];
  let cursor = "";
  let truncated = false;
  for (let page = 0; page < 2; page += 1) {
    const url = new URL(`https://api.clickup.com/api/v3/workspaces/${workspaceId}/docs`);
    url.searchParams.set("limit", "50");
    url.searchParams.set("archived", "false");
    url.searchParams.set("deleted", "false");
    if (cursor) url.searchParams.set("cursor", cursor);
    const data = (await clickup(`${url.pathname}${url.search}`, token)) as {
      docs?: RawDoc[];
      next_cursor?: string;
    };
    docs.push(...(data.docs ?? []));
    if (!data.next_cursor) break;
    cursor = data.next_cursor;
    if (page === 1) truncated = true;
  }
  const sorted = docs
    .filter((doc) => typeof doc.id === "string" && /^[A-Za-z0-9-]{1,80}$/.test(doc.id))
    .sort((a, b) => Number(b.date_updated ?? 0) - Number(a.date_updated ?? 0));
  const withPages = sorted.slice(0, 20);
  const pagesByDoc = await mapPool(withPages, 4, async (doc) => {
    const failed = { pages: [] as DocPage[], status: classifyPageLoad("failed") };
    try {
      const url = new URL(`https://api.clickup.com/api/v3/workspaces/${workspaceId}/docs/${doc.id}/pages`);
      url.searchParams.set("max_page_depth", "1");
      url.searchParams.set("content_format", "text/plain");
      const response = await fetch(url, {
        headers: { authorization: token },
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      });
      if (!response.ok) return failed;
      const text = await response.text();
      if (text.length > MAX_PAGE_BODY) return { pages: [], status: classifyPageLoad("oversize") };
      let data: { pages?: RawPage[] } | RawPage[];
      try {
        data = JSON.parse(blankJsonStrings(text, "content")) as { pages?: RawPage[] } | RawPage[];
      } catch {
        return failed;
      }
      const pages = Array.isArray(data) ? data : (data.pages ?? []);
      const out: DocPage[] = [];
      flattenPages(pages, workspaceId, String(doc.id), out, 0);
      return { pages: out, status: classifyPageLoad("ok") };
    } catch {
      return failed;
    }
  });
  const pageMap = new Map<string, { pages: DocPage[]; status: PageListOutcome }>(
    withPages.map((doc, index) => [String(doc.id), pagesByDoc[index] ?? { pages: [], status: "listed" }]),
  );
  return {
    workspace: context.workspace,
    truncated,
    docs: sorted.slice(0, 100).map((doc) => ({
      id: String(doc.id),
      name: doc.name?.trim() || "Documento",
      url: `https://app.clickup.com/${workspaceId}/docs/${doc.id}`,
      updated: stamp(doc.date_updated),
      pages: pageMap.get(String(doc.id))?.pages ?? [],
      pagesStatus: pageMap.get(String(doc.id))?.status ?? "listed",
    })),
  };
}

export const clickupSecretName = CLICKUP_TOKEN_SECRET;
