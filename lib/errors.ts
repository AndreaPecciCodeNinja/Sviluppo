export class ProviderError extends Error {
  readonly status: number;
  readonly code: "not_connected" | "upstream" | "bad_request";

  constructor(status: number, message: string, code: "not_connected" | "upstream" | "bad_request") {
    super(message);
    this.name = "ProviderError";
    this.status = status;
    this.code = code;
  }
}

export function failure(error: unknown): { status: number; message: string } {
  if (error instanceof ProviderError) return { status: error.status, message: error.message };
  return { status: 500, message: "Qualcosa è andato storto nel cruscotto." };
}
