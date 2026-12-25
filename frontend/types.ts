export type UserRole = "guest" | "host" | "admin";
export type HostType = "individual" | "agency" | "hotel" | "hostel";

export interface User {
  id: string;
  /** Public profile link name: /users/<handle>. */
  handle?: string;
  /** Private; asked once after sign-up (YYYY-MM-DD). */
  dateOfBirth?: string | null;
  /** True once 'complete your profile' was finished after sign-up. */
  profileComplete?: boolean;
  /** Required steps still to do: "name", "phone", "date_of_birth". */
  profileMissing?: string[];
  name: string;
  email: string;
  image?: string | null;
  role: UserRole;
  hostType?: HostType | null;
  organizationId?: string | null;
  bookingApprovalMode?: "instant" | "request";
  createdAt: string;
  emailVerified?: string | null;
  favoriteIds: string[];
  bio?: string;
  phone?: string;
  address?: string;
  languages?: string[];
  isIdentityVerified?: boolean;
  /** Full name in Arabic script (optional, PATCH /me full_name_ar). */
  fullNameAr?: string;
  /** Phone confirmed by SMS code (needed to book and to become an individual host). */
  phoneVerified?: boolean;
  /** An authenticator app protects sign-in (BR-ACC-04). */
  hasMfa?: boolean;
  yearsHosting?: number;
  responseRate?: number;
  responseTime?: string;
}

/**
 * Public projection of a user, safe to send to any visitor.
 * Never contains email, phone or address.
 */
export interface PublicUser {
  id: string;
  /** Public profile link name: /users/<handle>. */
  handle?: string;
  name: string;
  image?: string | null;
  role: UserRole;
  hostType?: HostType | null;
  createdAt: string;
  bio?: string;
  languages?: string[];
  isIdentityVerified?: boolean;
  /** Badges only: the email / phone was confirmed (the values stay private). */
  emailConfirmed?: boolean;
  phoneVerified?: boolean;
  /** Home wilaya (province only), names per locale. */
  wilaya?: { code: number; name: { en: string; fr: string; ar: string } } | null;
  yearsHosting?: number;
  responseRate?: number;
  responseTime?: string;
}

export type CancellationPolicy = "flexible" | "moderate" | "strict";

export type ListingVertical =
  | "home"
  | "hotel"
  | "experience"
  | "vehicle"
  | "trip";
export type ListingOwnerType = "individual" | "organization";
export type ListingStatus = "active" | "pending" | "suspended" | "draft";

export interface Amenity {
  id: string;
  nameKey: string;
  icon: string;
  category: "essentials" | "features" | "location" | "safety";
}

export interface Category {
  id: string;
  labelKey: string;
  icon: string;
  vertical: ListingVertical;
  descriptionKey?: string;
}

export interface Review {
  id: string;
  listingId: string;
  userId: string;
  rating: number;
  cleanliness: number;
  accuracy: number;
  communication: number;
  location: number;
  value: number;
  comment: string;
  createdAt: string;
  user?: {
    id: string;
    name: string;
    image?: string | null;
  };
}

export type BookingUnit = "room" | "bed";

export interface RoomType {
  id: string;
  propertyListingId: string;
  name: string;
  description?: string;
  price: number; // nightly price per room or per bed
  basePrice?: number;
  bookingUnit: BookingUnit;
  totalInventory: number;
  inventoryCount?: number;
  availableInventory?: number;
  capacity: number; // max guests
  bedsDescription?: string;
  amenities: string[];
  imageSrc: string[];
  isAvailable?: boolean;
}

/** Meeting or departure point of an experience or a trip. */
export interface ListingMeetingPoint {
  address: string;
  commune?: string;
  communeId?: number;
  wilaya?: string;
  wilayaCode?: number;
  latlng?: [number, number];
}

export interface Listing {
  id: string;
  title: string;
  description: string;
  category: ListingVertical;
  type: string; // Specific property, experience, or vehicle subtype
  /** Canonical experience type (lib/catalog-types.ts); set for category "experience". */
  experienceType?: import("@/lib/catalog-types").ExperienceTypeId;
  ownerType: ListingOwnerType;
  hostUserId?: string | null;
  organizationId?: string | null;
  status: ListingStatus;
  price: number; // Nightly for home, per-day for vehicle, per-person for experience
  originalPrice?: number;
  subtitle?: string;
  imageSrc: string[];
  createdAt: string;
  updatedAt?: string;
  locationValue: string; // City or country code
  city: string;
  /** Commune (municipality), see lib/algeria.ts; the wilaya is derived from it. */
  commune?: string;
  /** Wilaya code (1 to 69) given by the API, when known. */
  wilayaCode?: number;
  /** Human reference given by the API (LST-7K2M9Q). */
  reference?: string;
  /** Host account that offers the listing (API id). */
  hostAccountId?: string;
  /** Public page key (slug) of the organization that offers it, when it is one. */
  organizationSlug?: string;
  /** Name of the host or organization that offers it (public card). */
  hostName?: string;
  /** Status changes the host may ask for now (host views only). */
  allowedStatusChanges?: string[];
  country: string;
  latlng: [number, number];
  featured?: boolean;
  isGuestFavorite?: boolean;
  instantBook?: boolean;

  // Rating & stats
  rating?: number;
  reviewCount?: number;
  bookingsCount?: number;

  // Availability & Overlap Matching
  availableFrom?: string;
  availableTo?: string;
  matchedAvailability?: MatchedAvailability;

  // Hotel & Hostel Property Sub-structure (Section 2)
  businessCategory?: "agency" | "hotel" | "hostel";
  hotelStarRating?: number;
  roomTypes?: RoomType[];
  bookingApprovalMode?: "instant" | "request";

  // Homes-specific fields
  guestCount?: number;
  /** Pets the host accepts (0 = no pets). */
  maxPets?: number;
  /** Map link of the exact place (host and admin only, never public). */
  locationUrl?: string;
  roomCount?: number;
  bathroomCount?: number;
  bedroomCount?: number;
  amenities?: string[];
  houseRules?: string[];
  cancellationPolicy?: CancellationPolicy;

  // Pricing (DZD integers). `cleaningFee: 0` is valid ("no cleaning fee").
  cleaningFee?: number;
  /** Admin-only override of BLADUS's guest service fee rate (0–1). */
  serviceFeeRate?: number;
  /** Admin-only override of the tax rate (0–1). */
  taxRate?: number;

  // Stay rules (defaults: STAY_RULE_DEFAULTS in lib/booking/config.ts)
  minNights?: number;
  maxNights?: number;
  advanceNoticeDays?: number;
  checkInTime?: string; // "HH:mm"
  checkOutTime?: string; // "HH:mm"

  /** Search-only: total price incl. fees for the searched dates (server-computed). */
  quotedTotal?: number;

  // Vehicle-specific fields
  make?: string;
  model?: string;
  year?: number;
  transmission?: "automatic" | "manual";
  seats?: number;
  fuelType?: "petrol" | "diesel" | "electric" | "hybrid" | "lpg";
  pickupLocation?: string;
  mileagePolicy?: string;
  insuranceNotes?: string;

  // Experience-specific fields
  activityName?: string;
  durationHours?: number;
  groupSize?: number;
  perPersonPrice?: number;
  includedItems?: string[];
  experienceLanguages?: string[];
  /** Experience meeting point: address, commune, wilaya and map pin (public by nature). */
  meetingPoint?: ListingMeetingPoint;
  /** Experience start and end times, "HH:MM" local time. */
  startTime?: string;
  endTime?: string;
  /** Host views: field ids still missing before the host can confirm and submit. */
  submissionProblems?: string[];
  /** Host views: last reason given by a BLADUS admin (changes requested, rejected). */
  moderationNote?: string;

  // Search filters (filter bar per vertical, components/search/searchFacets.ts)
  /** Property type slug given by the API ("villa", "suv_4x4"). */
  propertyTypeSlug?: string;
  /** Per-vertical search attributes (backend catalog/attributes.py): board, vehicle class, driver... */
  attributes?: Record<string, string | number | boolean>;
  /** Facts the filters count on, from the listing card (backend ListingCardSerializer.search_facts). */
  searchFacts?: ListingSearchFacts;
}

export interface ListingSearchFacts {
  beds?: number | null;
  /** Room kinds of a hotel or hostel: "room" (private) and/or "bed" (dorm). */
  roomKinds?: string[];
  roomAmenities?: string[];
  /** Active hotel services: pool, spa, restaurant, parking... */
  services?: string[];
  distanceCenterKm?: number | null;
  /** Times of day of upcoming experience slots: morning, afternoon, evening. */
  timesOfDay?: string[];
  topHost?: boolean;
  unlimitedMileage?: boolean;
  driverMinAge?: number | null;
  /** Vehicle security deposit, DZD. */
  deposit?: number | null;
}

export type ReservationStatus =
  | "confirmed"
  | "pending"
  | "cancelled"
  | "completed"
  | "declined"
  | "expired";

export type PaymentStatus =
  | "paid"
  | "pending"
  | "refunded"
  | "partially_refunded"
  | "voided";

export interface Reservation {
  id: string;
  userId: string;
  listingId: string;
  startDate: string;
  endDate: string;
  totalPrice: number;
  nightlyPrice?: number;
  cleaningFee?: number;
  serviceFee?: number;
  taxes?: number;
  guestsCount: number;
  status: ReservationStatus;
  createdAt: string;
  paymentMethod?: string;
  paymentStatus?: PaymentStatus;
  /** Accommodation subtotal (price × units), excl. cleaning, service fee and taxes. */
  subtotal?: number;
  /** Rooms or beds booked (hotels / hostels). */
  unitCount?: number;
  cancellationPolicy?: CancellationPolicy;
  refundAmount?: number;
  cancelledAt?: string;
  cancelledBy?: "guest" | "host" | "system";
  /** BLADUS commission charged to the host (on the subtotal). */
  commissionAmount?: number;
  commissionRate?: number;
  approvalMode?: "instant" | "request";
  expiresAt?: string;
  guestMessage?: string;
  declineReason?: string;
  respondedAt?: string;
  selectedRoomTypeId?: string;
  tripId?: string;
  listing?: Listing;
  trip?: Trip;
  user?: User;
  /** Booking reference shown to people (BLD-...); `id` stays the UUID used in URLs (DEC-031). */
  reference?: string;
  /** Title frozen on the booking (listing or trip name at booking time). */
  title?: string;
  /** Vertical frozen on the booking (home, hotel, hostel, experience, vehicle, trip). */
  vertical?: string;
  /** Length-of-stay discount, DZD. */
  discount?: number;
  /** Actions the backend allows the host now (accept, decline, cancel, confirm_stay). */
  allowedActions?: string[];
  /** Guest may cancel now (backend flag). */
  canCancel?: boolean;
  /** 6-digit code the guest shows the host on arrival (guest view, once confirmed). */
  checkInCode?: string | null;
  stayConfirmedAt?: string | null;
  /** Guest view: the stay is over and still waits for my review (backend flag). */
  canReview?: boolean;
  /** Guest view: stars I gave to this stay. */
  myReviewRating?: number | null;
  checkInAt?: string;
  checkOutAt?: string;
  cancelReason?: string;
  /** Guest view: host name and, once confirmed, phone and exact address. */
  hostName?: string;
  /** Guest view: public profile of the host (person or organisation page). */
  hostProfileHref?: string | null;
  /** Host view: public profile of the guest. */
  guestProfileHref?: string | null;
  hostPhone?: string | null;
  addressLine?: string | null;
}

export interface TripItineraryDay {
  day: number;
  title: string;
  description: string;
  activities?: string[];
  meals?: string;
  accommodation?: string;
}

export interface Trip {
  id: string;
  title: string;
  slug: string;
  description: string;
  coverPhoto: string;
  gallery: string[];
  itinerary: TripItineraryDay[];
  durationDays: number;
  maxGroupSize: number;
  minGroupSize?: number;
  pricePerPerson: number; // in DZD
  inclusions: string[];
  exclusions: string[];
  meetingPoint: string;
  /** Map pin of the departure point, when the agency placed one. */
  meetingLatlng?: [number, number];
  /** Departure (meeting) time on the first day and return time on the last day, "HH:MM". */
  departureTime?: string;
  returnTime?: string;
  /** Host views: field ids still missing before the agency can confirm and submit. */
  submissionProblems?: string[];
  /** Host views: backend status changes allowed now ("pending_review" = can be confirmed). */
  allowedStatusChanges?: string[];
  /** Host views: true while BLADUS reviews the trip. */
  inReview?: boolean;
  city: string;
  /** Commune (municipality), see lib/algeria.ts. */
  commune?: string;
  /** Wilaya code (1 to 69) given by the API, when known. */
  wilayaCode?: number;
  /** Agency host account that runs the trip (API id). */
  hostAccountId?: string;
  locationValue: string;
  latlng?: [number, number];
  cancellationPolicy: CancellationPolicy;
  organizationId: string; // Must belong to an Agency
  /** Canonical trip type (lib/catalog-types.ts). */
  tripType?: import("@/lib/catalog-types").TripTypeId;
  status: "active" | "draft";
  rating?: number;
  reviewsCount?: number;
  departureDates?: string[];
  /** Search attributes (backend catalog/attributes.py): transport, accommodation, meals included, difficulty. */
  attributes?: Record<string, string | number | boolean>;
  /** The agency has a tourism licence on file (search filter). */
  licensedAgency?: boolean;
  createdAt: string;
  /** Public projection of the organizing agency (no contact/legal details). */
  organization?: PublicOrganization;
}

export type OrganizationVerificationStatus =
  | "pending"
  | "verified"
  | "rejected";

export interface Organization {
  id: string;
  name: string;
  businessCategory: "agency" | "hotel" | "hostel";
  logo?: string | null;
  description?: string;
  businessRegistrationNumber: string;
  businessType?: string;
  businessEmail: string;
  businessPhone: string;
  address?: string;
  country?: string;
  verificationStatus: OrganizationVerificationStatus;
  createdAt: string;
  ownerUserId: string;
  teamSizeEstimate?: "1" | "2-10" | "11-50" | "50+";
  rating?: number;
  reviewCount?: number;

  // Hotel & Hostel operational settings (Section 2 & 3)
  hotelStarRating?: number;
  totalRoomCount?: number;
  checkInTime?: string;
  checkOutTime?: string;
  hotelAmenities?: string[];
  hostelFacilities?: string[];
  curfewPolicy?: string;
  agePolicy?: string;
  bookingApprovalMode?: "instant" | "request";
  /** Public URL key (backend slug); profile links use it when present. */
  slug?: string;
  /** Backend host account of this organisation. */
  hostAccountId?: string;
}

/** Public projection of an organization (no contact or legal details). */
export interface PublicOrganization {
  id: string;
  /** Key of the public page (/agencies/{slug}); falls back to the id when missing. */
  slug?: string;
  /** Host account of the organization (API id), used to list its offers. */
  hostAccountId?: string;
  name: string;
  businessCategory: "agency" | "hotel" | "hostel";
  logo?: string | null;
  description?: string;
  businessType?: string;
  country?: string;
  isVerified: boolean;
  createdAt: string;
  rating?: number;
  reviewCount?: number;
  hotelStarRating?: number;
  totalRoomCount?: number;
  checkInTime?: string;
  checkOutTime?: string;
  hotelAmenities?: string[];
  hostelFacilities?: string[];
  curfewPolicy?: string;
  agePolicy?: string;
  bookingApprovalMode?: "instant" | "request";
}

/** Public projection of a team member (no email). */
export interface PublicMember {
  id: string;
  name: string;
  role: "owner" | "admin" | "manager";
  avatar?: string | null;
  joinedAt?: string | null;
}

export type MembershipRole = "owner" | "admin" | "manager";
export type MembershipStatus = "active" | "invited" | "removed";

export interface Membership {
  id: string;
  organizationId: string;
  userId?: string | null;
  name?: string;
  email: string;
  role: MembershipRole;
  status: MembershipStatus;
  invitedBy: string;
  createdAt: string;
  joinedAt?: string | null;
  avatar?: string | null;
}

/** A pending (or past) invitation to join an organisation team (GET /host/organization/invitations). */
export interface OrganizationInvitation {
  id: string;
  email: string;
  phone?: string | null;
  role: MembershipRole;
  status: "pending" | "accepted" | "revoked" | "expired";
  expiresAt: string;
  createdAt: string;
  acceptedAt?: string | null;
}

export interface Conversation {
  id: string;
  participants: string[];
  listingId?: string | null;
  lastMessage?: string | null;
  lastMessageAt?: string | null;
  unreadCount?: Record<string, number>;
  createdAt: string;
  listing?: Listing;
  otherUser?: {
    id: string;
    name: string;
    image?: string | null;
    role?: string;
    /** Public profile of the other side (person or organisation page), when known. */
    profileHref?: string | null;
  };
  /** What the thread is about (listing, trip or booking title, from the API). */
  subjectTitle?: string;
  tripId?: string | null;
  bookingId?: string | null;
  bookingReference?: string | null;
  /** Side the viewer reads this thread from. */
  myRole?: "guest" | "host";
  lastReadMessageId?: string | null;
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  receiverId: string;
  text: string;
  createdAt: string;
  read: boolean;
  /** Contact details were hidden in this message until a booking is confirmed (BR-MSG-01). */
  isMasked?: boolean;
  senderRole?: string;
  senderName?: string;
  kind?: string;
  clientMessageId?: string | null;
}

export interface DateAvailabilityOverride {
  id: string;
  listingId: string;
  date: string; // YYYY-MM-DD
  isBlocked: boolean;
  customPrice?: number;
  note?: string;
  /** Hotels and hostels: the room type this night belongs to. */
  roomTypeId?: string | null;
  /** Units already booked that day (from the host calendar). */
  unitsBooked?: number;
  unitsTotal?: number;
}

export interface MatchedAvailability {
  isPartial: boolean;
  searchedStart: string;
  searchedEnd: string;
  overlapStart: string;
  overlapEnd: string;
  listingAvailableFrom: string;
  listingAvailableTo: string;
}

export interface SearchParams {
  destination?: string;
  checkIn?: string;
  checkOut?: string;
  startDate?: string;
  endDate?: string;
  guests?: number;
  vertical?: ListingVertical;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  propertyType?: string;
  rooms?: number;
  bathrooms?: number;
  amenities?: string[];
  instantBook?: boolean;
}

export interface AdminKPI {
  totalRevenue: number;
  totalBookings: number;
  activeListings: number;
  totalUsers: number;
  guestCount: number;
  hostCount: number;
  averageBookingValue: number;
  occupancyRate: number;
  revenueTrend: number;
  bookingsTrend: number;
  listingsTrend: number;
  usersTrend: number;
}

export interface AuditLogEntry {
  id: string;
  adminId: string;
  adminName: string;
  action: string;
  targetType:
    | "listing"
    | "booking"
    | "user"
    | "review"
    | "setting"
    | "organization";
  targetId: string;
  details: string;
  timestamp: string;
}

export interface Coupon {
  id: string;
  code: string;
  discountType: "percentage" | "fixed";
  discountValue: number;
  validFrom: string;
  validTo: string;
  usageLimit: number;
  usageCount: number;
  verticalScope?: ListingVertical | "all";
  isActive: boolean;
  createdAt: string;
}

export type NotificationType =
  | "booking"
  | "message"
  | "price"
  | "system"
  | "review";

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
  read: boolean;
  createdAt: string;
  timestamp?: string;
  /** Backend notification kind (for example booking.confirmed). */
  kind?: string;
}

/** One notification switch: kind x channel; locked ones cannot be turned off (BR-PRV-03). */
export interface NotificationPreference {
  kind: string;
  channel: "email" | "sms" | "push";
  enabled: boolean;
  locked: boolean;
}

export type OnboardingFieldType =
  | "text"
  | "number"
  | "textarea"
  | "select"
  | "multi-select"
  | "image-upload"
  | "toggle";

export interface OnboardingFieldOption {
  value: string;
  label: {
    en: string;
    fr: string;
    ar: string;
  };
}

export interface OnboardingFieldConfig {
  id: string;
  label: {
    en: string;
    fr: string;
    ar: string;
  };
  placeholder?: {
    en?: string;
    fr?: string;
    ar?: string;
  };
  helpText?: {
    en?: string;
    fr?: string;
    ar?: string;
  };
  type: OnboardingFieldType;
  required: boolean;
  options?: OnboardingFieldOption[];
  defaultValue?: any;
  order: number;
  isCore?: boolean;
}

export interface OnboardingStepConfig {
  id: string;
  stepNumber: number;
  title: {
    en: string;
    fr: string;
    ar: string;
  };
  description?: {
    en?: string;
    fr?: string;
    ar?: string;
  };
  isActive: boolean;
  isCore?: boolean;
  fields: OnboardingFieldConfig[];
}

export interface HostTypeOnboardingConfig {
  hostType: HostType;
  steps: OnboardingStepConfig[];
  updatedAt?: string;
}

export type TransactionType =
  | "recharge"
  | "commission_deduction"
  | "payout"
  | "adjustment";

export interface Transaction {
  id: string;
  walletId: string;
  type: TransactionType;
  amount: number; // positive for credits (recharge), negative for debits (commission deduction)
  currency: "DZD";
  relatedBookingId?: string | null;
  adminUserId?: string | null;
  note?: string;
  timestamp: string;
}

export interface Wallet {
  id: string;
  ownerType: "user" | "organization";
  ownerId: string; // userId or organizationId
  ownerName: string;
  hostType: HostType;
  currency: "DZD";
  balance: number; // calculated from sum of transaction amounts
  transactions: Transaction[];
  createdAt: string;
  updatedAt: string;
}

export interface HostTypeCommissionRates {
  individual: number; // percentage (e.g. 12.0)
  agency: number; // percentage (e.g. 15.0)
  hotel: number; // percentage (e.g. 18.0)
  hostel: number; // percentage (e.g. 10.0)
}

/** What the host settings screen shows about the active host account. */
export interface HostAccountSummary {
  hostAccountId: string;
  kind: "individual" | "organization";
  displayName: string;
  /** Backend status: applied, under_review, changes_requested, approved, rejected, suspended... */
  verificationStatus: string;
  defaultApprovalMode: "instant" | "request";
  /** Commission in percent (basis points / 100). */
  commissionPercent: number;
  submittedAt: string | null;
  approvedAt: string | null;
  /** Last reason given by a BLADUS admin (rejected, changes requested), shown to the host. */
  verificationNote?: string;
  canEdit: boolean;
  requiredDocuments: { docType: string; status: "approved" | "pending" | "rejected" | "missing" }[];
}
