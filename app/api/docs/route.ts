import { clickupToken } from "../../../lib/accounts";
import { listDocuments } from "../../../lib/clickup";
import { failure } from "../../../lib/errors";
import { gate, json } from "../../../lib/guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await gate(request);
  if (denied) return denied;
  if (!clickupToken()) {
    return json({
      connected: false,
      missing: ["CLICKUP_API_TOKEN"],
      workspace: null,
      docs: [],
      truncated: false,
    });
  }
  try {
    const data = await listDocuments();
    return json({ connected: true, missing: [], ...data });
  } catch (error) {
    const result = failure(error);
    return json({ error: result.message }, result.status);
  }
}
