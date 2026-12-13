const EXACT_HOSTS = new Set([
  "app.clickup.com",
  "outlook.office.com",
  "outlook.office365.com",
  "outlook.live.com",
  "onedrive.live.com",
  "teams.microsoft.com",
]);

function hostAllowed(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (EXACT_HOSTS.has(host)) return true;
  if (host.endsWith(".sharepoint.com")) return true;
  if (host.endsWith(".office.com")) return true;
  if (host.endsWith(".teams.microsoft.com")) return true;
  return false;
}

export function safeHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!hostAllowed(url.hostname)) return null;
  return url.toString();
}
