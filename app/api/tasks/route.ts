import { clickupToken } from "../../../lib/accounts";
import { groupedTasks } from "../../../lib/clickup";
import { failure } from "../../../lib/errors";
import { gate, json } from "../../../lib/guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await gate(request);
  if (denied) return denied;
  const closed = new URL(request.url).searchParams.get("closed") === "1";
  if (!clickupToken()) {
    return json({
      connected: false,
      missing: ["CLICKUP_API_TOKEN"],
      user: null,
      workspace: null,
      andreaIds: [],
      truncated: false,
      groups: { mine: [], unassigned: [], others: [] },
    });
  }
  try {
    const data = await groupedTasks(closed);
    return json({ connected: true, missing: [], ...data });
  } catch (error) {
    const result = failure(error);
    return json({ error: result.message }, result.status);
  }
}
