import type { AccountKey, Slot } from "./types";

export const ACCOUNT_KEYS: AccountKey[] = ["go2tec", "codeninja"];

const KNOWN_EMAIL: Record<AccountKey, string> = {
  go2tec: "a.pecci@go2tec.it",
  codeninja: "a.pecci@codeninja.it",
};

export function accountLabel(account: AccountKey): string {
  switch (account) {
    case "go2tec":
      return "Go2Tec";
    case "codeninja":
      return "CodeNinja";
    default: {
      const unexpected: never = account;
      return unexpected;
    }
  }
}

export function knownEmail(account: AccountKey): string {
  switch (account) {
    case "go2tec":
      return KNOWN_EMAIL.go2tec;
    case "codeninja":
      return KNOWN_EMAIL.codeninja;
    default: {
      const unexpected: never = account;
      return unexpected;
    }
  }
}

export function secretPrefix(account: AccountKey): string {
  switch (account) {
    case "go2tec":
      return "GO2TEC";
    case "codeninja":
      return "CODENINJA";
    default: {
      const unexpected: never = account;
      return unexpected;
    }
  }
}

export function graphSecretNames(account: AccountKey): {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  tenant: string;
} {
  const prefix = secretPrefix(account);
  return {
    clientId: `${prefix}_GRAPH_CLIENT_ID`,
    clientSecret: `${prefix}_GRAPH_CLIENT_SECRET`,
    refreshToken: `${prefix}_GRAPH_REFRESH_TOKEN`,
    tenant: `${prefix}_GRAPH_TENANT`,
  };
}

export const CLICKUP_TOKEN_SECRET = "CLICKUP_API_TOKEN";

export function parseAccount(value: string | null): AccountKey | null {
  if (value === "go2tec" || value === "codeninja") return value;
  return null;
}

export type GraphConfig = {
  clientId: string;
  clientSecret: string | null;
  refreshToken: string;
  tenant: string;
};

function readEnv(name: string): string {
  return process.env[name]?.trim() ?? "";
}

export function graphConfig(account: AccountKey): GraphConfig | null {
  const names = graphSecretNames(account);
  const clientId = readEnv(names.clientId);
  const refreshToken = readEnv(names.refreshToken);
  if (!clientId || !refreshToken) return null;
  const clientSecret = readEnv(names.clientSecret);
  const tenantRaw = readEnv(names.tenant);
  const tenant = /^[A-Za-z0-9.-]{1,80}$/.test(tenantRaw) ? tenantRaw : "common";
  return {
    clientId,
    clientSecret: clientSecret || null,
    refreshToken,
    tenant,
  };
}

export function missingGraphSecrets(account: AccountKey): string[] {
  const names = graphSecretNames(account);
  const missing: string[] = [];
  if (!readEnv(names.clientId)) missing.push(names.clientId);
  if (!readEnv(names.clientSecret)) missing.push(names.clientSecret);
  if (!readEnv(names.refreshToken)) missing.push(names.refreshToken);
  return missing;
}

export function clickupToken(): string | null {
  const token = readEnv(CLICKUP_TOKEN_SECRET);
  return token || null;
}

export function slot(
  account: AccountKey,
  connected: boolean,
  liveEmail: string | null,
  error: string | null = null,
): Slot {
  return {
    account,
    label: accountLabel(account),
    email: liveEmail || knownEmail(account),
    connected,
    missing: connected || error ? [] : missingGraphSecrets(account),
    liveEmail,
    error,
  };
}
