"use server";

import * as team from "@/lib/data/team";
import { runAction, id, obj, str, InvalidInputError } from "@/lib/auth/run-action";
import { ADMIN_PASSWORD_MAX, ADMIN_PASSWORD_MIN, ADMIN_USERNAME_RE } from "@/lib/admin-account-rules";

function newPassword(value: unknown): string {
  const password = str(value, "password", ADMIN_PASSWORD_MAX);
  if (password.length < ADMIN_PASSWORD_MIN) {
    throw new InvalidInputError(`The password needs at least ${ADMIN_PASSWORD_MIN} characters`);
  }
  return password;
}

export async function listTeamMembers() {
  return runAction("team.manage", () => team.listTeamMembers());
}

export async function createMember(input: { username: string; password: string }) {
  return runAction("team.manage", () => {
    const i = obj<typeof input>(input, "account");
    const username = str(i.username, "username", 32).trim();
    if (!ADMIN_USERNAME_RE.test(username)) throw new InvalidInputError("Invalid username");
    return team.createMember({ username, password: newPassword(i.password) });
  });
}

export async function removeMember(userId: string) {
  return runAction("team.manage", (actor) => team.removeMember(id(userId), actor));
}

export async function setMemberPassword(userId: string, password: string) {
  return runAction("team.manage", () => team.setMemberPassword(id(userId), newPassword(password)));
}

export async function setMemberActive(userId: string, active: boolean) {
  return runAction("team.manage", (actor) => team.setMemberActive(id(userId), active === true, actor));
}

export async function resetMemberMfa(userId: string) {
  return runAction("team.manage", () => team.resetMemberMfa(id(userId)));
}
