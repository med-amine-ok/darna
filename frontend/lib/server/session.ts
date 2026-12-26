import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import type { User } from "@/types";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  SessionPayload,
  sessionCookieOptions,
  signSession,
  verifySession,
} from "@/lib/auth/session-token";
import { API_TOKEN_COOKIE, api, currentApiToken, rethrowNextSignal } from "@/lib/api/client";
import { activeWorkspace, loadMe, type ApiWorkspace, type MeBundle } from "@/lib/api/me";

/**
 * Sessions backed by the Django API.
 *
 * Two httpOnly cookies:
 * - API_TOKEN_COOKIE holds the Django session token; every API call adds it
 *   as a Bearer header (lib/api/client.ts). The backend is the authority:
 *   a revoked or expired token makes getSessionUser() return null.
 * - SESSION_COOKIE is the small HMAC-signed claim set the Edge middleware
 *   can check without calling the API (signed in? host?). It is a hint for
 *   routing only; pages and actions always ask the API.
 */

/** Verified middleware claims of the current request, or null when signed out. */
export const getSession = cache(async (): Promise<SessionPayload | null> => {
  if (!(await currentApiToken())) return null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySession(token);
});

/**
 * The signed-in user, its profile and its workspaces, loaded once per request from the API.
 *
 * When the API cannot answer (Render's free instance asleep or waking, a timeout,
 * a 5xx), the page renders as signed out for this request instead of failing:
 * the cookies are kept, so the next request shows the user again. A revoked or
 * expired token is still handled by loadMe() (null on 401/403).
 */
export const getMe = cache(async (): Promise<MeBundle | null> => {
  if (!(await currentApiToken())) return null;
  try {
    return await loadMe();
  } catch (error) {
    rethrowNextSignal(error);
    console.warn("[session] user not loaded, rendering as signed out:", error instanceof Error ? error.message : error);
    return null;
  }
});

/** The signed-in user as the frontend User type, or null. */
export const getSessionUser = cache(async (): Promise<User | null> => (await getMe())?.user ?? null);

function claimsFor(bundle: MeBundle, sid: string, exp: number): SessionPayload {
  const active = activeWorkspace(bundle.workspaces);
  return {
    sid,
    userId: bundle.me.id,
    hostType: active?.host_type ?? null,
    organizationId: active?.organization_id ?? null,
    exp,
  };
}

async function writeCookies(apiToken: string, payload: SessionPayload): Promise<void> {
  const { maxAge, ...base } = sessionCookieOptions(SESSION_MAX_AGE_SECONDS);
  // Without maxAge the browser drops the cookies when it closes.
  const options = payload.browserOnly ? base : { ...base, maxAge };
  (await cookies()).set(API_TOKEN_COOKIE, apiToken, options);
  (await cookies()).set(SESSION_COOKIE, await signSession(payload), options);
}

/**
 * Start a session from a Django session token just issued by /auth/login,
 * /auth/signup or a second-factor step (route handlers and server actions only).
 * Returns the user, or null when the token is not usable. ``remember: false``
 * ("Keep me signed in" unticked) ends the session with the browser.
 */
export async function startSession(apiToken: string, { remember = true }: { remember?: boolean } = {}): Promise<User | null> {
  const bundle = await loadMe(apiToken);
  if (!bundle) return null;
  await writeCookies(
    apiToken,
    {
      ...claimsFor(bundle, globalThis.crypto.randomUUID(), Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS),
      ...(remember ? {} : { browserOnly: true }),
    },
  );
  return bundle.user;
}

/**
 * Re-read the user after a change (became a host, switched organisation) and
 * re-issue the middleware claims. ``preferredOrganizationId`` (an organisation
 * or host account id) switches the active workspace on the backend first.
 */
export async function refreshSession(_user?: User | null, preferredOrganizationId?: string | null): Promise<User | null> {
  const apiToken = await currentApiToken();
  if (!apiToken) return null;
  if (preferredOrganizationId) {
    const list = await api<{ results: ApiWorkspace[] }>("/me/workspaces");
    const target = list.results.find(
      (w) => w.organization_id === preferredOrganizationId || w.host_account_id === preferredOrganizationId,
    );
    if (target && !target.is_active) {
      await api("/me/workspaces/active", { method: "PUT", body: { host_account_id: target.host_account_id } });
    }
  }
  const bundle = await loadMe(apiToken);
  if (!bundle) return null;
  const current = await getSession();
  await writeCookies(
    apiToken,
    {
      ...claimsFor(
        bundle,
        current?.sid ?? globalThis.crypto.randomUUID(),
        current?.exp ?? Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
      ),
      ...(current?.browserOnly ? { browserOnly: true } : {}),
    },
  );
  return bundle.user;
}

/** Revoke the token on the backend (best effort) and clear both cookies. */
export async function endSession(): Promise<void> {
  if (await currentApiToken()) {
    await api("/auth/session", { method: "DELETE" }).catch(() => undefined);
  }
  const cleared = { ...sessionCookieOptions(0), maxAge: 0 };
  (await cookies()).set(API_TOKEN_COOKIE, "", cleared);
  (await cookies()).set(SESSION_COOKIE, "", cleared);
}
