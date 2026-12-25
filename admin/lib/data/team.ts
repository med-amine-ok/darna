import "server-only";

import { api } from "@/lib/api/client";
import { write } from "@/lib/api/mapping";
import { toAdminUser, type ApiStaffMember } from "@/lib/api/staff";
import type { AdminActor, AdminUser } from "@/lib/types";
import { DomainError } from "./errors";

/**
 * Admin accounts, from the Django API (/admin/staff*, permission team.manage,
 * which only super admins hold). Accounts made here are always plain admins:
 * the backend refuses any other role.
 */

const memberPath = (id: string) => `/admin/staff/${encodeURIComponent(id)}`;

export async function listTeamMembers(): Promise<AdminUser[]> {
  const answer = await api<{ results: ApiStaffMember[] }>("/admin/staff");
  return (answer.results ?? []).map((row) => toAdminUser(row));
}

/** New active admin. 409 username_taken when the name is used. */
export async function createMember(input: { username: string; password: string }): Promise<AdminUser> {
  return toAdminUser(await write(() => api<ApiStaffMember>("/admin/staff", { method: "POST", body: input })));
}

/** Remove the account for good; its past actions stay in the activity log. */
export async function removeMember(id: string, actor: AdminActor): Promise<void> {
  if (id === actor.id) throw new DomainError("You cannot remove your own account");
  await write(() => api<null>(memberPath(id), { method: "DELETE" }));
}

/** Set a new password; the admin is signed out everywhere. */
export async function setMemberPassword(id: string, password: string): Promise<void> {
  await write(() => api<null>(`${memberPath(id)}/password`, { method: "POST", body: { password } }));
}

async function staffAction(id: string, action: "deactivate" | "activate" | "reset-mfa"): Promise<AdminUser> {
  return toAdminUser(await write(() => api<ApiStaffMember>(`${memberPath(id)}/${action}`, { method: "POST" })));
}

/** Deactivate (sessions end at once) or activate again. */
export async function setMemberActive(id: string, active: boolean, actor: AdminActor): Promise<AdminUser> {
  if (id === actor.id) throw new DomainError("You cannot deactivate your own account");
  return staffAction(id, active ? "activate" : "deactivate");
}

/** Remove the member's authenticator; they enrol a new one at the next sign-in. Sessions end at once. */
export async function resetMemberMfa(id: string): Promise<AdminUser> {
  return staffAction(id, "reset-mfa");
}
