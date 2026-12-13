import { accountLabel, graphConfig, knownEmail, missingGraphSecrets, parseAccount } from "../../../lib/accounts";
import { failure, ProviderError } from "../../../lib/errors";
import { gate, json } from "../../../lib/guard";
import { listMessages } from "../../../lib/graph";
import { MAIL_MAX_SKIP, parseFolder, sanitizeMailSearch } from "../../../lib/queries";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await gate(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const account = parseAccount(params.get("account"));
  const folder = parseFolder(params.get("folder"));
  const skip = Number(params.get("skip") ?? "0");
  if (!account || !folder || !Number.isInteger(skip) || skip < 0 || skip > MAIL_MAX_SKIP) {
    return json({ error: "Richiesta non valida." }, 400);
  }
  const search = sanitizeMailSearch(params.get("q") ?? "");
  if (!graphConfig(account)) {
    return json({
      connected: false,
      account,
      label: accountLabel(account),
      email: knownEmail(account),
      missing: missingGraphSecrets(account),
      messages: [],
      nextSkip: null,
      capped: false,
    });
  }
  try {
    const page = await listMessages(account, folder, search, skip);
    return json({
      connected: true,
      account,
      label: accountLabel(account),
      email: knownEmail(account),
      missing: [],
      ...page,
    });
  } catch (error) {
    const result = failure(error);
    if (error instanceof ProviderError && error.code === "not_connected") {
      return json({
        connected: false,
        account,
        label: accountLabel(account),
        email: knownEmail(account),
        missing: missingGraphSecrets(account),
        messages: [],
        nextSkip: null,
        capped: false,
      });
    }
    return json({ error: result.message }, result.status);
  }
}
