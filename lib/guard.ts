import { requireIdentity } from "../cursor/identity.js";

const WINDOW_MS = 60_000;
const LIMIT = 60;
const hits = new Map<string, number[]>();

function allow(sub: string): boolean {
  const now = Date.now();
  const recent = (hits.get(sub) ?? []).filter((stamp) => now - stamp < WINDOW_MS);
  if (recent.length >= LIMIT) {
    hits.set(sub, recent);
    return false;
  }
  recent.push(now);
  hits.set(sub, recent);
  return true;
}

export function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "private, no-store" },
  });
}

export async function gate(request: Request): Promise<Response | null> {
  const identity: unknown = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  const sub =
    identity && typeof identity === "object" && "sub" in identity && typeof identity.sub === "string"
      ? identity.sub
      : "";
  if (!sub || !allow(sub)) {
    return json({ error: "Troppe richieste. Riprova tra un minuto." }, 429);
  }
  return null;
}
