/** Bodies of the staff messaging API (backend apps/messaging/staff_views.py). */

export interface MessagePerson {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  status: string;
  is_host: boolean;
  last_activity_at: string | null;
}

/** Someone who chatted with other users. */
export interface MessageProfile extends MessagePerson {
  conversation_count: number;
}

/** Someone BLADUS can write to, with the state of their thread with BLADUS. */
export interface MessageContact extends MessagePerson {
  last_message: string | null;
  last_message_side: string | null;
  unread: number;
}

/** A private thread seen from one of its two sides. */
export interface ProfileThread {
  id: string;
  profile_side: "guest" | "host";
  other: { name: string; avatar_url: string | null; user_id: string | null; is_organization: boolean };
  title: string;
  booking_reference: string | null;
  flagged: boolean;
  last_message: { preview: string; created_at: string; side: string };
}

export interface StaffMessage {
  id: string;
  side: "guest" | "host_member" | "staff" | "system";
  sender_name: string;
  body: string;
  /** Contact details the other side sees masked until a booking is confirmed (BR-MSG-01). */
  hidden_from_other: boolean;
  created_at: string;
}

export interface MessagePage {
  /** Oldest first. */
  messages: StaffMessage[];
  /** More messages in the direction that was asked (older ones by default). */
  hasMore: boolean;
}

export interface MessageRange {
  after?: string;
  before?: string;
}

/** Groups a notification can go to, with the number of people in each. */
export const NOTIFICATION_GROUPS = ["all_users", "all_providers", "home_hosts", "agencies"] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];
export const NOTIFICATION_AUDIENCES = [...NOTIFICATION_GROUPS, "person", "me"] as const;
export type NotificationAudience = (typeof NOTIFICATION_AUDIENCES)[number];

export interface NotificationInput {
  /** Made by the screen: the same id is never sent twice. */
  id: string;
  audience: NotificationAudience;
  user_id: string | null;
  title: string;
  body: string;
}

/** A notification an admin sent. */
export interface SentNotification {
  id: string;
  sent_at: string;
  title: string;
  body: string;
  audience: NotificationAudience;
  recipients: number;
  person_name: string | null;
  sent_by: string;
}

/** A notification received by the signed-in admin (GET /me/notifications). */
export interface MyNotification {
  id: string;
  title: string;
  body: string;
  /** Panel path to open, for example the reported host. */
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export interface MyNotifications {
  results: MyNotification[];
  unread_count: number;
}
