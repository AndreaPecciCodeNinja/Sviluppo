import { graphConfig, knownEmail, type GraphConfig } from "./accounts";
import { ProviderError } from "./errors";
import { driveSearchUrl, mailListUrl, nextMailSkip, type MailFolder } from "./queries";
import { formatRome, romeLocalToIso } from "./rome-time";
import { safeHref } from "./safe-url";
import type { AccountKey, CalendarEvent, DriveHit, MailMessage } from "./types";

const SCOPES = [
  "offline_access",
  "https://graph.microsoft.com/User.Read",
  "https://graph.microsoft.com/Mail.Read",
  "https://graph.microsoft.com/Calendars.Read",
  "https://graph.microsoft.com/Files.Read",
].join(" ");

type CachedToken = { token: string; expiresAt: number };

const tokens = new Map<AccountKey, CachedToken>();

const TOKEN_MESSAGES: Record<string, string> = {
  invalid_grant: "Il refresh token non è più valido.",
  invalid_client: "Client id o secret Graph rifiutati.",
  unauthorized_client: "L'app Azure non è autorizzata per questo account.",
  invalid_scope: "Gli ambiti del token non includono posta, calendario e file.",
};

function configOrThrow(account: AccountKey): GraphConfig {
  const config = graphConfig(account);
  if (!config) {
    throw new ProviderError(409, `Account ${account} non collegato.`, "not_connected");
  }
  return config;
}

async function accessToken(account: AccountKey): Promise<string> {
  const cached = tokens.get(account);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const config = configOrThrow(account);
  const body = new URLSearchParams({
    client_id: config.clientId,
    grant_type: "refresh_token",
    refresh_token: config.refreshToken,
    scope: SCOPES,
  });
  if (config.clientSecret) body.set("client_secret", config.clientSecret);
  const response = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(config.tenant)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    },
  );
  let code = "";
  let payload: { access_token?: string; expires_in?: number; error?: string } = {};
  try {
    payload = (await response.json()) as typeof payload;
    if (typeof payload.error === "string" && /^[a-z0-9_]+$/.test(payload.error)) code = payload.error;
  } catch {
    code = "";
  }
  if (!response.ok || typeof payload.access_token !== "string") {
    tokens.delete(account);
    throw new ProviderError(502, TOKEN_MESSAGES[code] ?? "Non riesco a rinnovare l'accesso Graph.", "upstream");
  }
  const expiresIn = typeof payload.expires_in === "number" ? payload.expires_in : 3000;
  tokens.set(account, { token: payload.access_token, expiresAt: Date.now() + expiresIn * 1000 });
  return payload.access_token;
}

async function graphGet(account: AccountKey, url: string, extra: Record<string, string> = {}): Promise<unknown> {
  const parsed = new URL(url);
  if (parsed.origin !== "https://graph.microsoft.com") {
    throw new ProviderError(500, "Richiesta Graph non consentita.", "bad_request");
  }
  const run = (token: string) =>
    fetch(parsed, {
      headers: { authorization: `Bearer ${token}`, ...extra },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  let response = await run(await accessToken(account));
  if (response.status === 401) {
    tokens.delete(account);
    response = await run(await accessToken(account));
  }
  if (!response.ok) {
    let code = "";
    try {
      const data = (await response.json()) as { error?: { code?: string } };
      if (typeof data.error?.code === "string" && /^[A-Za-z0-9_.]{1,80}$/.test(data.error.code)) {
        code = data.error.code;
      }
    } catch {
      code = "";
    }
    const message =
      response.status === 401 || response.status === 403
        ? `Accesso rifiutato${code ? ` (${code})` : ""}.`
        : `Microsoft Graph non ha risposto${code ? ` (${code})` : ""}.`;
    throw new ProviderError(502, message, "upstream");
  }
  return response.json();
}

type GraphAddress = { emailAddress?: { name?: string; address?: string } };

function person(value: GraphAddress | undefined): string {
  const name = value?.emailAddress?.name?.trim() ?? "";
  const address = value?.emailAddress?.address?.trim() ?? "";
  if (name && address) return `${name} <${address}>`;
  return address || name || "—";
}

function people(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value.map((item) => person(item as GraphAddress)).filter((item) => item !== "—").join(", ");
}

function preview(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, 180);
}

export function htmlToText(content: string): string {
  const source = content.trimStart().startsWith("<")
    ? content
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&quot;/gi, '"')
    : content;
  return source.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 20_000);
}

export async function graphProfile(account: AccountKey): Promise<string> {
  const data = (await graphGet(
    account,
    "https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName",
  )) as { mail?: string; userPrincipalName?: string };
  return data.mail || data.userPrincipalName || knownEmail(account);
}

type GraphMessage = {
  id?: string;
  subject?: string;
  from?: GraphAddress;
  receivedDateTime?: string;
  isRead?: boolean;
  bodyPreview?: string;
  hasAttachments?: boolean;
  webLink?: string;
  toRecipients?: unknown;
  ccRecipients?: unknown;
  body?: { contentType?: string; content?: string };
};

function asMessage(item: GraphMessage): MailMessage | null {
  if (!item.id || !/^[A-Za-z0-9_\-=+/]{8,512}$/.test(item.id)) return null;
  return {
    id: item.id,
    subject: item.subject?.trim() || "(senza oggetto)",
    from: person(item.from),
    received: item.receivedDateTime || "",
    isRead: Boolean(item.isRead),
    preview: preview(item.bodyPreview),
    hasAttachments: Boolean(item.hasAttachments),
    webLink: safeHref(item.webLink),
  };
}

export async function listMessages(
  account: AccountKey,
  folder: MailFolder,
  search: string,
  skip: number,
): Promise<{ messages: MailMessage[]; nextSkip: number | null; capped: boolean }> {
  const headers: Record<string, string> = {};
  if (search) headers.ConsistencyLevel = "eventual";
  const data = (await graphGet(account, mailListUrl(folder, search, skip), headers)) as {
    value?: GraphMessage[];
  };
  const messages = (data.value ?? []).map(asMessage).filter((item): item is MailMessage => item !== null);
  return { messages, ...nextMailSkip(skip, messages.length, Boolean(search)) };
}

export async function getMessage(account: AccountKey, id: string): Promise<GraphMessage & { text: string }> {
  if (!/^[A-Za-z0-9_\-=+/]{8,512}$/.test(id)) {
    throw new ProviderError(400, "Messaggio non valido.", "bad_request");
  }
  const url = new URL(`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(id)}`);
  url.searchParams.set(
    "$select",
    "id,subject,from,toRecipients,ccRecipients,receivedDateTime,body,webLink",
  );
  const data = (await graphGet(account, url.toString(), {
    Prefer: 'outlook.body-content-type="text"',
  })) as GraphMessage;
  const content = data.body?.content ?? "";
  const text = data.body?.contentType === "html" || content.trimStart().startsWith("<")
    ? htmlToText(content)
    : content.trim().slice(0, 20_000);
  return { ...data, text };
}

export async function readMessage(account: AccountKey, id: string) {
  const data = await getMessage(account, id);
  return {
    id: data.id || id,
    subject: data.subject?.trim() || "(senza oggetto)",
    from: person(data.from),
    to: people(data.toRecipients),
    cc: people(data.ccRecipients),
    received: data.receivedDateTime || "",
    body: data.text,
    webLink: safeHref(data.webLink),
  };
}

function eventInstant(dateTime: string, timeZone: string): string | null {
  if (!dateTime) return null;
  if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(dateTime) || timeZone === "UTC") {
    const iso = /[zZ]$|[+-]\d{2}:\d{2}$/.test(dateTime) ? dateTime : `${dateTime.replace(/\.\d+$/, "")}Z`;
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return romeLocalToIso(dateTime.slice(0, 10), (dateTime.slice(11, 19) || "00:00:00").replace(/\.\d+$/, ""));
}

type GraphEvent = {
  id?: string;
  subject?: string;
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string; timeZone?: string };
  location?: { displayName?: string };
  isAllDay?: boolean;
  showAs?: string;
  isCancelled?: boolean;
  organizer?: GraphAddress;
  webLink?: string;
};

const SHOW_AS: Record<string, string> = {
  busy: "occupato",
  tentative: "provvisorio",
  free: "libero",
  oof: "assente",
  workingElsewhere: "altro luogo",
};

export async function listEvents(
  account: AccountKey,
  start: string,
  end: string,
): Promise<{ events: CalendarEvent[]; truncated: boolean }> {
  const collected: GraphEvent[] = [];
  let truncated = false;
  let next: string | null = (() => {
    const url = new URL("https://graph.microsoft.com/v1.0/me/calendarView");
    url.searchParams.set("startDateTime", start);
    url.searchParams.set("endDateTime", end);
    url.searchParams.set("$top", "50");
    url.searchParams.set("$orderby", "start/dateTime");
    url.searchParams.set(
      "$select",
      "id,subject,start,end,location,isAllDay,showAs,isCancelled,organizer,webLink",
    );
    return url.toString();
  })();
  for (let page = 0; page < 3 && next; page += 1) {
    const pageUrl = new URL(next);
    if (pageUrl.origin !== "https://graph.microsoft.com") break;
    const data = (await graphGet(account, pageUrl.toString(), {
      Prefer: 'outlook.timezone="W. Europe Standard Time"',
    })) as { value?: GraphEvent[]; "@odata.nextLink"?: string };
    collected.push(...(data.value ?? []));
    next = data["@odata.nextLink"] ?? null;
    if (page === 2 && next) truncated = true;
  }
  const events: CalendarEvent[] = [];
  for (const item of collected) {
    if (!item.id) continue;
    const startIso = eventInstant(item.start?.dateTime ?? "", item.start?.timeZone ?? "");
    const endIso = eventInstant(item.end?.dateTime ?? "", item.end?.timeZone ?? "");
    if (!startIso || !endIso) continue;
    const showAs = item.showAs ?? "";
    events.push({
      id: item.id,
      subject: item.subject?.trim() || "(senza titolo)",
      start: startIso,
      end: endIso,
      startLabel: formatRome(startIso, !item.isAllDay),
      endLabel: formatRome(endIso, !item.isAllDay),
      allDay: Boolean(item.isAllDay),
      location: item.location?.displayName?.trim() ?? "",
      organizer: person(item.organizer),
      showAs: SHOW_AS[showAs] ?? "",
      cancelled: Boolean(item.isCancelled) || (item.subject ?? "").startsWith("Annullata"),
      webLink: safeHref(item.webLink),
    });
  }
  events.sort((a, b) => a.start.localeCompare(b.start));
  return { events, truncated };
}

type GraphDriveItem = {
  id?: string;
  name?: string;
  webUrl?: string;
  size?: number;
  lastModifiedDateTime?: string;
  folder?: object;
  parentReference?: { path?: string };
};

export async function searchDrive(account: AccountKey, query: string): Promise<DriveHit[]> {
  const data = (await graphGet(account, driveSearchUrl(query))) as { value?: GraphDriveItem[] };
  return (data.value ?? []).flatMap((item) => {
    if (!item.id || !item.name) return [];
    const parent = item.parentReference?.path?.replace(/^\/drive\/root:?/, "").replace(/^\/+/, "") ?? "";
    return [
      {
        id: item.id,
        name: item.name,
        url: safeHref(item.webUrl),
        modified: item.lastModifiedDateTime ?? null,
        size: typeof item.size === "number" ? item.size : null,
        folder: Boolean(item.folder),
        path: parent ? `${parent}/${item.name}` : item.name,
      },
    ];
  });
}
