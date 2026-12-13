import { ACCOUNT_KEYS, clickupToken, graphConfig, slot } from "../../../lib/accounts";
import { clickupContext } from "../../../lib/clickup";
import { failure, ProviderError } from "../../../lib/errors";
import { gate, json } from "../../../lib/guard";
import { graphProfile } from "../../../lib/graph";
import { resolveAndreaIds } from "../../../lib/group-tasks";
import type { AccountKey, Slot, StatusResponse } from "../../../lib/types";

export const dynamic = "force-dynamic";

async function mailSlot(account: AccountKey): Promise<Slot> {
  if (!graphConfig(account)) return slot(account, false, null);
  try {
    const email = await graphProfile(account);
    return slot(account, true, email);
  } catch (error) {
    const message = error instanceof ProviderError ? error.message : "Collegamento Graph non riuscito.";
    return slot(account, false, null, message);
  }
}

export async function GET(request: Request) {
  const denied = await gate(request);
  if (denied) return denied;
  const entries = await Promise.all(ACCOUNT_KEYS.map(async (account) => [account, await mailSlot(account)] as const));
  const mail = Object.fromEntries(entries) as StatusResponse["mail"];
  let clickup: StatusResponse["clickup"] = {
    connected: false,
    missing: clickupToken() ? [] : ["CLICKUP_API_TOKEN"],
    user: null,
    workspace: null,
    andreaIds: [],
    error: null,
  };
  if (clickupToken()) {
    try {
      const context = await clickupContext();
      clickup = {
        connected: true,
        missing: [],
        user: context.user,
        workspace: context.workspace,
        andreaIds: resolveAndreaIds(context.user, context.members),
        error: null,
      };
    } catch (error) {
      clickup = { ...clickup, missing: [], error: failure(error).message };
    }
  }
  return json(base(mail, clickup));
}

function base(mail: StatusResponse["mail"], clickup: StatusResponse["clickup"]) {
  return { mail, calendar: mail, drive: mail, clickup };
}
