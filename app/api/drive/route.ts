import { accountLabel, graphConfig, knownEmail, missingGraphSecrets, parseAccount } from "../../../lib/accounts";
import { failure } from "../../../lib/errors";
import { gate, json } from "../../../lib/guard";
import { searchDrive } from "../../../lib/graph";
import { sanitizeDriveQuery } from "../../../lib/queries";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await gate(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const account = parseAccount(params.get("account"));
  if (!account) return json({ error: "Account non valido." }, 400);
  const query = sanitizeDriveQuery(params.get("q") ?? "");
  const base = {
    account,
    label: accountLabel(account),
    email: knownEmail(account),
    query,
    results: [],
  };
  if (!query) {
    return json({
      ...base,
      connected: Boolean(graphConfig(account)),
      missing: graphConfig(account) ? [] : missingGraphSecrets(account),
      code: "empty_query",
      message: "Scrivi cosa cercare. Una ricerca vuota non elenca i file.",
    });
  }
  if (!graphConfig(account)) {
    return json({
      ...base,
      connected: false,
      missing: missingGraphSecrets(account),
      code: "not_connected",
      message: null,
    });
  }
  try {
    const results = await searchDrive(account, query);
    return json({
      ...base,
      connected: true,
      missing: [],
      code: "ok",
      message: results.length === 0 ? `Nessun file per «${query}».` : null,
      results,
    });
  } catch (error) {
    const result = failure(error);
    return json({ error: result.message }, result.status);
  }
}
