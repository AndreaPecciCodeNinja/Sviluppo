import { accountLabel, graphConfig, knownEmail, missingGraphSecrets, parseAccount } from "../../../lib/accounts";
import { failure } from "../../../lib/errors";
import { gate, json } from "../../../lib/guard";
import { listEvents } from "../../../lib/graph";
import { romeRangeToUtc } from "../../../lib/rome-time";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await gate(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const account = parseAccount(params.get("account"));
  const range = romeRangeToUtc(params.get("start") ?? "", params.get("end") ?? "");
  if (!account || !range) return json({ error: "Intervallo non valido." }, 400);
  const base = {
    account,
    label: accountLabel(account),
    email: knownEmail(account),
    start: params.get("start"),
    end: params.get("end"),
    events: [],
    truncated: false,
  };
  if (!graphConfig(account)) {
    return json({ ...base, connected: false, missing: missingGraphSecrets(account) });
  }
  try {
    const page = await listEvents(account, range.start, range.end);
    return json({ ...base, connected: true, missing: [], ...page });
  } catch (error) {
    const result = failure(error);
    return json({ error: result.message }, result.status);
  }
}
