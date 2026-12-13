import { accountLabel, graphConfig, missingGraphSecrets, parseAccount } from "../../../../lib/accounts";
import { failure } from "../../../../lib/errors";
import { gate, json } from "../../../../lib/guard";
import { readMessage } from "../../../../lib/graph";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await gate(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const account = parseAccount(params.get("account"));
  const id = params.get("id") ?? "";
  if (!account || !/^[A-Za-z0-9_\-=+/]{8,512}$/.test(id)) {
    return json({ error: "Richiesta non valida." }, 400);
  }
  if (!graphConfig(account)) {
    return json({
      connected: false,
      account,
      label: accountLabel(account),
      missing: missingGraphSecrets(account),
      message: null,
    });
  }
  try {
    const message = await readMessage(account, id);
    return json({ connected: true, account, missing: [], message });
  } catch (error) {
    const result = failure(error);
    return json({ error: result.message }, result.status);
  }
}
