import type { PageListOutcome } from "./types";

export const MAX_PAGE_BODY = 12_000_000;

export type PageLoadKind = "ok" | "oversize" | "failed";

export function classifyPageLoad(kind: PageLoadKind): PageListOutcome {
  switch (kind) {
    case "ok":
      return "listed";
    case "oversize":
      return "oversized";
    case "failed":
      return "unavailable";
    default: {
      const unexpected: never = kind;
      return unexpected;
    }
  }
}

export function pageListNote(status: PageListOutcome): string | null {
  switch (status) {
    case "listed":
      return null;
    case "oversized":
      return "Pagine non elencate: il documento è troppo grande. Aprilo su ClickUp.";
    case "unavailable":
      return "Pagine non elencate. Aprilo il documento su ClickUp.";
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}
