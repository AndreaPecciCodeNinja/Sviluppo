export const MAIL_FOLDERS = ["all", "inbox", "sentitems", "drafts", "archive", "deleteditems", "junkemail"] as const;

export type MailFolder = (typeof MAIL_FOLDERS)[number];

export function parseFolder(value: string | null): MailFolder | null {
  if (value === null || value === "") return "all";
  if ((MAIL_FOLDERS as readonly string[]).includes(value)) return value as MailFolder;
  return null;
}

export function folderLabel(folder: MailFolder): string {
  switch (folder) {
    case "all":
      return "Tutte le cartelle";
    case "inbox":
      return "Posta in arrivo";
    case "sentitems":
      return "Posta inviata";
    case "drafts":
      return "Bozze";
    case "archive":
      return "Archivio";
    case "deleteditems":
      return "Posta eliminata";
    case "junkemail":
      return "Posta indesiderata";
    default: {
      const unexpected: never = folder;
      return unexpected;
    }
  }
}

export function sanitizeMailSearch(raw: string): string {
  return raw.replace(/["\r\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

export function sanitizeDriveQuery(raw: string): string {
  return raw
    .replace(/['\\]/g, " ")
    .replace(/[^\p{L}\p{N}\s._-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function mailListUrl(folder: MailFolder, search: string, skip: number): string {
  const path =
    folder === "all"
      ? "/v1.0/me/messages"
      : `/v1.0/me/mailFolders/${folder}/messages`;
  const url = new URL(path, "https://graph.microsoft.com");
  url.searchParams.set("$top", "25");
  url.searchParams.set(
    "$select",
    "id,subject,from,receivedDateTime,isRead,bodyPreview,hasAttachments,webLink",
  );
  if (search) {
    url.searchParams.set("$search", `"${search}"`);
  } else {
    url.searchParams.set("$orderby", "receivedDateTime desc");
    url.searchParams.set("$skip", String(skip));
  }
  return url.toString();
}

export function driveSearchUrl(query: string): string {
  const url = new URL(
    `/v1.0/me/drive/root/search(q='${encodeURIComponent(query)}')`,
    "https://graph.microsoft.com",
  );
  url.searchParams.set("$top", "25");
  url.searchParams.set("$select", "id,name,webUrl,size,lastModifiedDateTime,folder,file,parentReference");
  return url.toString();
}
