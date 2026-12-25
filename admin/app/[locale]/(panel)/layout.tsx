import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth/current-admin";
import { getApprovalsCount } from "@/lib/data/approvals";
import { getUnreadMessagesCount } from "@/lib/data/messages";
import { locales, defaultLocale, type Locale } from "@/i18n";
import AdminLayoutClient from "@/components/layout/AdminLayoutClient";
import { SessionUnavailableView } from "@/components/auth/SessionUnavailableView";

export default async function PanelLayout(
  props: {
    children: React.ReactNode;
    params: Promise<{ locale: string }>;
  }
) {
  const params = await props.params;

  const {
    children
  } = props;

  // Middleware only checks that the cookie exists. Here the backend confirms
  // the staff session (GET /admin/auth/session): expired, idle, revoked or
  // deactivated sessions go back to the login page.
  const session = await getAdminSession();
  if (session.state === "unavailable") {
    return (
      <main className="min-h-[100dvh] bg-darnaBg p-4">
        <SessionUnavailableView />
      </main>
    );
  }
  if (session.state === "signed_out") {
    const locale = locales.includes(params.locale as Locale) ? params.locale : defaultLocale;
    redirect(`/${locale}/login?expired=1`);
  }
  const admin = session.admin;

  const [approvalsCount, unreadMessagesCount] = await Promise.all([
    admin.permissions.includes("hosts.view") ? getApprovalsCount() : 0,
    admin.permissions.includes("users.view") ? getUnreadMessagesCount() : 0,
  ]);

  return (
    <AdminLayoutClient currentAdmin={admin} approvalsCount={approvalsCount} unreadMessagesCount={unreadMessagesCount}>
      {children}
    </AdminLayoutClient>
  );
}
