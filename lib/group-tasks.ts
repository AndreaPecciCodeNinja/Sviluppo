export type Person = { id: number; email: string };

function localPart(email: string): string {
  return email.trim().toLowerCase().split("@")[0] ?? "";
}

export function resolveAndreaIds(user: Person, members: Person[]): number[] {
  const own = localPart(user.email);
  const ids = new Set<number>();
  if (Number.isInteger(user.id)) ids.add(user.id);
  for (const member of members) {
    if (!Number.isInteger(member.id) || !member.email) continue;
    const email = member.email.trim().toLowerCase();
    if (!email) continue;
    if (email === user.email.trim().toLowerCase() || (own && localPart(email) === own)) {
      ids.add(member.id);
    }
  }
  return [...ids];
}

export type TaskGroup = "mine" | "unassigned" | "others";

export function groupForAssignees(assigneeIds: number[], andreaIds: number[]): TaskGroup {
  if (assigneeIds.length === 0) return "unassigned";
  const mine = new Set(andreaIds);
  if (assigneeIds.some((id) => mine.has(id))) return "mine";
  return "others";
}
