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
