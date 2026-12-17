"use server";

import * as data from "@/lib/data/users";
import { runAction, id, num, obj, oneOf, reason, str, InvalidInputError } from "@/lib/auth/run-action";
import type { GuestStatus, Permission } from "@/lib/types";

type ListParams = data.UserFilterParams;

const GUEST_STATUSES: readonly GuestStatus[] = ["active", "suspended", "banned", "deleted"];

/** Permission required to move a user INTO the given status. */
function permissionForUserStatus(status: GuestStatus): Permission {
  if (status === "banned") return "users.ban";
  if (status === "deleted") return "users.delete";
  return "users.suspend";
}

export async function listUsers(params: ListParams = {}) {
  return runAction("users.view", () => data.listUsers(obj<ListParams>(params ?? {}, "params")));
}

export async function getUserById(userId: string) {
  return runAction("users.view", () => data.getUserById(id(userId)));
}

export async function suspendUser(userId: string, suspendReason: string) {
  return runAction("users.suspend", (actor) => data.suspendUser(id(userId), reason(suspendReason), actor));
}

export async function unsuspendUser(userId: string) {
  return runAction("users.suspend", (actor) => data.unsuspendUser(id(userId), actor));
}

export async function banUser(userId: string, banReason: string) {
  return runAction("users.ban", (actor) => data.banUser(id(userId), reason(banReason), actor));
}

export async function deleteUser(userId: string) {
  return runAction("users.delete", (actor) => data.deleteUser(id(userId), actor));
}

export async function restoreUser(userId: string) {
  return runAction("users.delete", (actor) => data.restoreUser(id(userId), actor));
}

const TEXT_FIELDS = {
  first_name_latin: 80,
  last_name_latin: 80,
  full_name_ar: 160,
  handle: 30,
  address_line: 255,
  bio: 500,
} as const;
const NULLABLE_TEXT_FIELDS = { email: 254, phone_e164: 16, date_of_birth: 10 } as const;
const LOCALES = ["en", "fr", "ar"] as const;

/** Keeps only the editable fields, each checked; an empty email, phone or birth date clears it. */
function userDetailsPatch(value: unknown): data.UserDetailsPatch {
  const input = obj<Record<string, unknown>>(value ?? {}, "details");
  const out: Record<string, unknown> = {};
  for (const [field, max] of Object.entries(TEXT_FIELDS)) {
    if (input[field] !== undefined) out[field] = str(input[field], field, max).trim();
  }
  for (const [field, max] of Object.entries(NULLABLE_TEXT_FIELDS)) {
    if (input[field] === undefined) continue;
    const text = input[field] === null ? "" : str(input[field], field, max).trim();
    out[field] = text || null;
  }
  if (input.preferred_locale !== undefined) out.preferred_locale = oneOf(input.preferred_locale, LOCALES, "preferred_locale");
  if (input.home_commune !== undefined) {
    out.home_commune = input.home_commune === null ? null : num(input.home_commune, "home_commune");
  }
  if (Object.keys(out).length === 0) throw new InvalidInputError("Nothing to update");
  return out as data.UserDetailsPatch;
}

/** Correct a person's name, contact or profile details (users.edit). */
export async function updateUserDetails(userId: string, details: data.UserDetailsPatch) {
  return runAction("users.edit", (actor) => data.updateUserDetails(id(userId), userDetailsPatch(details), actor));
}

/** Communes of a wilaya, for the address picker of the edit form. */
export async function listWilayaCommunes(wilayaCode: number) {
  return runAction("users.edit", () => {
    const code = num(wilayaCode, "wilayaCode");
    if (!Number.isInteger(code) || code < 1 || code > 69) throw new InvalidInputError("Invalid wilayaCode");
    return data.listWilayaCommunes(code);
  });
}

export async function updateUserStatus(userId: string, status: GuestStatus, statusReason?: string) {
  const permission = GUEST_STATUSES.includes(status) ? permissionForUserStatus(status) : "users.suspend";
  return runAction(permission, (actor) =>
    data.updateUserStatus(
      id(userId),
      oneOf(status, GUEST_STATUSES, "status"),
      actor,
      statusReason ? str(statusReason, "reason", 2000) : undefined,
    ),
  );
}

export async function listDataRequests(params: { status?: string; kind?: string; page?: number } = {}) {
  return runAction("privacy.handle_requests", () => data.listDataRequests(obj(params ?? {}, "params")));
}

export async function completeDataRequest(requestId: string, outcome: string, notes: string) {
  return runAction("privacy.handle_requests", (actor) =>
    data.completeDataRequest(
      id(requestId),
      oneOf(outcome, ["completed", "rejected"] as const, "outcome"),
      reason(notes, "notes", 5000),
      actor,
    ),
  );
}
