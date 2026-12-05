"use client";

import { isHostTypeEnabled } from "@/lib/verticals";
import { convertDzdToEur, formatDzd, formatEur } from "@/lib/currency";
import {
  DEFAULT_COMMISSION_RATES,
  isValidPriceDzd,
  PRICE_MAX_DZD,
  PRICE_MIN_DZD,
} from "@/lib/booking/config";
import React, { useState, useEffect, useRef } from "react";
import { AnimatePresence, m, type Variants } from "framer-motion";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/navigation";
import {
  completeHostOnboardingAction,
  discardHostDraftAction,
  saveHostDraftAction,
  saveSoloApplicationAction,
  type HostOnboardingInput,
} from "@/app/actions/host";
import { createMyListingAction, type CreatedListingResult } from "@/app/actions/listings";
import type { ActionResult } from "@/lib/action-result";
import type { IndividualApplication } from "@/lib/api/host-application";
import SoloApplicationSteps, {
  EMPTY_SOLO_FORM,
  SOLO_FIELD_STEP,
  SOLO_STEPS,
  soloStepProblem,
  type SoloForm,
} from "./onboarding/SoloApplicationSteps";
import ExperienceMeetingFields, { meetingProblem, type MeetingInfo } from "./onboarding/ExperienceMeetingFields";
import { EMPTY_GEO_PLACE } from "./onboarding/GeoPlacePicker";
import ListingAttributesFields, {
  DEFAULT_LISTING_ATTRIBUTES,
  attributesPayload,
  attributesProblem,
  type ListingAttributes,
} from "./onboarding/ListingAttributesFields";
import {
  EXPERIENCE_TYPES,
  EXPERIENCE_TYPE_LABELS,
  experienceTypeLabel,
  type ExperienceTypeId,
  type HostOffer,
} from "@/lib/catalog-types";
import { allowedOffersFor } from "@/lib/host-types";
import { useLoginModal } from "@/hook/useLoginModal";
import Counter from "@/components/inputs/Counter";
import { toast } from "react-toastify";
import ConfirmDialog from "@/components/models/ConfirmDialog";
import { getOnboardingSteps } from "@/lib/onboarding-config";
import type { HostType, OnboardingStepConfig } from "@/types";
import DynamicStepFields from "./DynamicStepFields";
import {
  BrandAlertCircleIcon,
  BrandCheckCircleIcon,
  BrandChevronLeftIcon,
  BrandChevronRightIcon,
  BrandPinIcon,
  BrandShieldIcon,
  BrandSparklesIcon,
  BrandUploadIcon,
  BrandUsersIcon,
} from "@/components/icons";
import {
  AnimatedNumber,
  ArchImage,
  Badge,
  Button,
  ProgressBar,
  RadioGroup,
  Select,
  SuccessCelebration,
  Switch,
  Textarea,
  cn,
  focusRing,
  useIsRtl,
} from "@/components/ui";
import { dur, ease } from "@/lib/motion";
import { imagery } from "@/lib/imagery";
import HostTypeStep, { type HostKind } from "./onboarding/HostTypeStep";
import OfferTypeStep from "./onboarding/OfferTypeStep";
import {
  AMENITIES,
  CATEGORIES,
  EXPERIENCE_TYPE_ICONS,
  HOSTEL_FACILITY_IDS,
  HOSTEL_PHOTO_PRESETS,
  HOTEL_AMENITY_IDS,
  HOTEL_PHOTO_PRESETS,
  LISTING_PHOTO_PRESETS,
  STEP_ERROR_ID,
  TEAM_SIZES,
  WILAYAS,
  type TeamInvite,
  type TeamSize,
} from "./onboarding/data";
import {
  BookingModeChooser,
  ChoiceCard,
  LocationFields,
  GpsLocationField,
  isMapLink,
  normalizeMapLink,
  Notice,
  PhotoGalleryEditor,
  ReviewRow,
  StarRow,
  StepHeader,
  TeamInvitesEditor,
  TextField,
  ToggleChip,
  labelClass,
} from "./onboarding/ui";
import { useActionError } from "@/hook/useActionError";
import { uploadFile, useGalleryUploads, useUpload } from "@/lib/upload/client";
import { checkFile, DOCUMENT_ACCEPT } from "@/lib/upload/rules";
import { addHostDocumentAction } from "@/app/actions/host-documents";
import HostDocumentsPanel from "@/components/upload/HostDocumentsPanel";

/** Documents the BLADUS team checks before an agency is approved (backend REQUIRED_DOCUMENTS). */
const AGENCY_DOCUMENTS = ["commercial_register", "tax_card_nif", "tourism_licence"] as const;

/** Photos a listing needs before it can be published (BR-MED-01). */
const MIN_LISTING_PHOTOS = 4;

type WorkspaceType = "individual" | "agency" | "hotel" | "hostel";

interface BecomeHostFlowProps {
  initialStep?: string;
  initialHostType?: WorkspaceType | null;
  /** Session user id (from the server page). Drafts now live on the server; kept for callers. */
  currentUserId?: string;
  /**
   * "onboarding" (default): /become-a-host, becoming a host.
   * "create": /host/listings/new, an existing host adds an offer. Only the
   * offers the workspace may publish are shown (lib/catalog-types.ts), the
   * listing is created with createMyListingAction and no org data is asked.
   */
  mode?: "onboarding" | "create";
  /** Create mode: the active workspace type (server host context). */
  workspaceType?: WorkspaceType;
  /** Create mode: preselected offer (e.g. ?offer=experience). */
  initialOffer?: string | null;
  /** Published flows from the API (GET /onboarding-flows); a missing type uses the local copy. */
  flowSteps?: Partial<Record<HostType, OnboardingStepConfig[]>>;
  /** The draft in progress saved on the server (PUT /host/onboarding/drafts), restored on open. */
  initialDraft?: {
    hostType: HostType;
    stepIndex: number;
    answers: Record<string, unknown>;
  } | null;
  /** The solo host application already started (identity, status, admin note), to continue or resubmit. */
  soloApplication?: IndividualApplication | null;
}

type FlowName = "none" | "individual" | "solo" | "agency" | "hotel" | "hostel";

/**
 * A wizard position as a history key: "0" (chooser), "3" (listing wizard
 * step 3), "agency" / "agency-2" (staged flows: first step / step n).
 * The solo host application uses "individual" so the URL reads naturally.
 */
function parseStepKey(raw: string | null | undefined, isCreate: boolean): { flow: FlowName; step: number } {
  const key = (raw ?? "").trim();
  if (!key || key === "0") return { flow: "none", step: 0 };
  if (/^\d+$/.test(key)) {
    const n = parseInt(key, 10);
    // Onboarding no longer has listing steps: a solo host sends their identity first.
    return isCreate ? { flow: "individual", step: n } : { flow: "solo", step: 1 };
  }
  const m = /^(individual|solo|agency|hotel|hostel)(?:-(\d+))?$/.exec(key);
  if (!m) return { flow: "none", step: 0 };
  const step = m[2] ? Math.max(1, parseInt(m[2], 10)) : 1;
  const flow = m[1] === "individual" || m[1] === "solo" ? (isCreate ? "individual" : "solo") : (m[1] as FlowName);
  // Hotel and hostel sign-ups are switched off for now (lib/verticals.ts): back to the host type choice.
  if (!isCreate && !isHostTypeEnabled(flow)) return { flow: "none", step: 0 };
  return { flow, step };
}

/** Default listing type (category value) when a vertical is picked. */
const defaultCategoryFor = (vertical: "home" | "vehicle" | "experience") =>
  vertical === "experience" ? "" : CATEGORIES.find((c) => c.vertical === vertical)?.value ?? "Villa";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Step-level validation result: a translated message plus the invalid field keys. */
type StepError = { message: string; fields: string[] };

const HOTEL_STEPS = 7;
const HOSTEL_STEPS = 7;
const AGENCY_STEPS = 6;

const cardClass = "rounded-3xl bg-white p-5 shadow-e1 sm:p-6";

/**
 * Admin-config fields that the built-in step UI already covers (placement radios, capacity
 * counters, amenity cards, cancellation cards). Rendering them again showed duplicate
 * controls (audit: redundant "Space privacy" select under the radio cards).
 */
const BUILT_IN_FIELD_IDS = new Set([
  "placement",
  "guestCount",
  "bedroomCount",
  "bedsCount",
  "bathroomCount",
  "selectedAmenities",
  "cancellationPolicy",
  "instantBook",
]);

/** Moves one photo (index 0 is the cover). */
function movePhoto(list: string[], from: number, to: number): string[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export default function BecomeHostFlow({
  initialStep = "0",
  initialHostType = null,
  mode = "onboarding",
  workspaceType = "individual",
  initialOffer = null,
  flowSteps,
  initialDraft = null,
  soloApplication = null,
}: BecomeHostFlowProps) {
  const isCreate = mode === "create";
  // Create mode: what this workspace may publish. Onboarding: individuals only get homes and vehicles.
  const createOffers: HostOffer[] = isCreate ? allowedOffersFor(workspaceType) : [];
  const startOffer: HostOffer | null =
    isCreate && initialOffer && (createOffers as string[]).includes(initialOffer) && initialOffer !== "trip"
      ? (initialOffer as HostOffer)
      : null;
  const startVertical: "home" | "vehicle" | "experience" =
    startOffer === "vehicle" || startOffer === "experience" ? startOffer : "home";
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations("hostFlow");
  const tUploads = useTranslations("uploads");
  const galleryUploads = useGalleryUploads("listing_photo");
  const tAgency = useTranslations("agencyRegistration");
  const tSettings = useTranslations("hostSettings");
  const tCommon = useTranslations("common");
  const tOnb = useTranslations("hostOnboarding");
  const errorText = useActionError();
  const openLoginModal = useLoginModal((s) => s.onOpen);
  const isRtl = useIsRtl();

  // Mode: "none" (host type selection), "individual" (12 steps), "agency" (5 steps), "hotel" (7 steps), "hostel" (7 steps)
  const initialPosition = parseStepKey(initialStep, isCreate);
  const [currentStep, setCurrentStep] = useState<number>(() => {
    if (isCreate) {
      if (initialPosition.flow === "individual" && initialPosition.step >= 2) return initialPosition.step;
      return startOffer && startOffer !== "hotel" ? 2 : 0;
    }
    return 0;
  });

  const [hostType, setHostType] = useState<
    "individual" | "agency" | "hotel" | "hostel" | null
  >(isCreate ? workspaceType : initialHostType);
  const [activeFlow, setActiveFlow] = useState<FlowName>(() => {
    if (isCreate) {
      if (startOffer === "hotel") return workspaceType === "hostel" ? "hostel" : "hotel";
      if (initialPosition.flow === "individual") return "individual";
      // A reload on /host/listings/new?step=hotel-3 stays in the property wizard of this workspace.
      if ((initialPosition.flow === "hotel" || initialPosition.flow === "hostel") && (workspaceType === "hotel" || workspaceType === "hostel")) {
        return workspaceType;
      }
      return startOffer ? "individual" : "none";
    }
    return initialPosition.flow;
  });

  const isAgencyFlow = activeFlow === "agency";
  const isHotelFlow = activeFlow === "hotel";
  const isHostelFlow = activeFlow === "hostel";
  /** Onboarding of a solo host: identity first, listings only after approval. */
  const isSoloFlow = activeFlow === "solo";
  /** A staged flow with its own step counter (organisation registration or the solo application). */
  const isOrgFlow = isAgencyFlow || isHotelFlow || isHostelFlow || isSoloFlow;

  // Dynamic Onboarding Config State (Section 7)
  const [configuredSteps, setConfiguredSteps] = useState<
    OnboardingStepConfig[]
  >([]);
  const [customFieldsData, setCustomFieldsData] = useState<Record<string, any>>(
    {},
  );

  useEffect(() => {
    // Create mode reuses the listing (or property) wizard, never the org registration config.
    const currentHostType = isCreate
      ? isHotelFlow
        ? "hotel"
        : isHostelFlow
          ? "hostel"
          : "individual"
      : hostType ||
      (isHotelFlow
        ? "hotel"
        : isHostelFlow
          ? "hostel"
          : isAgencyFlow
            ? "agency"
            : "individual");
    setConfiguredSteps(getOnboardingSteps(currentHostType, flowSteps?.[currentHostType]));
  }, [hostType, activeFlow, isAgencyFlow, isHotelFlow, isHostelFlow, isCreate, flowSteps]);

  const renderDynamicFieldsForStep = (stepId: string) => {
    const stepCfg = configuredSteps.find((s) => s.id === stepId);
    if (!stepCfg) return null;
    const extraFields = stepCfg.fields.filter((f) => !f.isCore && !BUILT_IN_FIELD_IDS.has(f.id));
    if (extraFields.length === 0) return null;
    return (
      <DynamicStepFields
        fields={extraFields}
        values={customFieldsData}
        onChange={(fieldId, val) =>
          setCustomFieldsData((prev) => ({ ...prev, [fieldId]: val }))
        }
      />
    );
  };

  // Individual Listing Form State
  const [category, setCategory] = useState<string>(() => defaultCategoryFor(startVertical));
  const [vertical, setVertical] = useState<"home" | "vehicle" | "experience">(startVertical);
  /** Canonical experience type (required for experiences, lib/catalog-types.ts). */
  const [experienceType, setExperienceType] = useState<ExperienceTypeId | null>(null);
  const [placement, setPlacement] = useState<string>("entire");
  const [wilaya, setWilaya] = useState<string>("Algiers");
  const [city, setCity] = useState<string>("Hydra");
  const [address, setAddress] = useState<string>("Rue Djenane El Malik");
  const [latlng, setLatlng] = useState<[number, number]>([36.7538, 3.0588]);
  // Exact place: a map share link or the GPS position (private until a booking is confirmed).
  const [locationUrl, setLocationUrl] = useState<string>("");

  // Capacity
  const [guestCount, setGuestCount] = useState<number>(4);
  // Pets the host accepts (homes only); 0 = no pets.
  const [maxPets, setMaxPets] = useState<number>(0);
  const [bedroomCount, setBedroomCount] = useState<number>(2);
  const [bedsCount, setBedsCount] = useState<number>(3);
  const [bathroomCount, setBathroomCount] = useState<number>(2);

  // Amenities
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([
    "wifi",
    "air_conditioning",
    "kitchen",
    "free_parking",
  ]);

  // Photos
  const [photos, setPhotos] = useState<string[]>([]);
  const [customPhotoUrl, setCustomPhotoUrl] = useState<string>("");

  // Details start empty: a prefilled villa sample was wrong for vehicles and experiences
  // and could be published by mistake. The title step offers example titles instead.
  const [title, setTitle] = useState<string>("");
  const [description, setDescription] = useState<string>("");
  const [price, setPrice] = useState<number>(18500); // DZD
  const [instantBook, setInstantBook] = useState<boolean>(true);
  const [cancellationPolicy, setCancellationPolicy] = useState<
    "flexible" | "moderate" | "strict"
  >("flexible");

  // Solo host application (identity), restored from the server when it was started.
  const [soloStep, setSoloStep] = useState<number>(() =>
    initialPosition.flow === "solo" ? Math.min(SOLO_STEPS, initialPosition.step) : 1,
  );
  const [soloForm, setSoloForm] = useState<SoloForm>(() =>
    soloApplication
      ? {
          fullName: soloApplication.fullName,
          birthDate: soloApplication.birthDate,
          phone: soloApplication.phone,
          idDocumentType: soloApplication.idDocumentType || "national_id",
          idDocumentNumber: soloApplication.idDocumentNumber,
          idDocumentUrl: soloApplication.idDocumentUrl,
          idDocumentMediaId: soloApplication.idDocumentMediaId,
          idDocumentName: "",
          idDocumentStatus: soloApplication.idDocumentStatus,
          place: {
            ...EMPTY_GEO_PLACE,
            wilayaCode: soloApplication.wilayaCode,
            communeId: soloApplication.communeId,
            communeName: soloApplication.communeName,
          },
          addressLine: soloApplication.addressLine,
        }
      : EMPTY_SOLO_FORM,
  );
  const updateSolo = (patch: Partial<SoloForm>) => setSoloForm((prev) => ({ ...prev, ...patch }));
  const idUpload = useUpload("document");
  const [soloHostAccountId, setSoloHostAccountId] = useState<string | null>(soloApplication?.hostAccountId ?? null);

  // Experience meeting point and times (create mode, experiences).
  const [meeting, setMeeting] = useState<MeetingInfo>({ place: EMPTY_GEO_PLACE, address: "", startTime: "09:00", endTime: "12:00" });
  const updateMeeting = (patch: Partial<MeetingInfo>) => setMeeting((prev) => ({ ...prev, ...patch }));
  // Search facts of the new offer (smoking, board, languages, vehicle details...).
  const [attrs, setAttrs] = useState<ListingAttributes>(DEFAULT_LISTING_ATTRIBUTES);
  const updateAttrs = (patch: Partial<ListingAttributes>) => setAttrs((prev) => ({ ...prev, ...patch }));

  // Agency Registration Form State
  const [agencyStep, setAgencyStep] = useState<number>(() =>
    initialPosition.flow === "agency" ? Math.min(AGENCY_STEPS, initialPosition.step) : 1,
  );
  const [businessName, setBusinessName] = useState<string>("");
  // Not asked any more (agencies on BLADUS are licensed tourism agencies); still sent with the answers.
  const [businessType, setBusinessType] = useState<string>(
    "Licensed Tourism Agency",
  );
  const [regNumber, setRegNumber] = useState<string>("");
  const [businessEmail, setBusinessEmail] = useState<string>("");
  const [businessPhone, setBusinessPhone] = useState<string>("");
  const [headquarters, setHeadquarters] = useState<string>("");
  const [teamSize, setTeamSize] = useState<TeamSize>("2-10");
  const [teamInvites, setTeamInvites] = useState<TeamInvite[]>([
    { email: "", role: "manager" },
  ]);

  // Hotel Registration Form State (Section 2)
  const [hotelStep, setHotelStep] = useState<number>(() =>
    initialPosition.flow === "hotel" ? Math.min(HOTEL_STEPS, initialPosition.step) : 1,
  );
  const [hotelName, setHotelName] = useState<string>("");
  const [hotelStarRating, setHotelStarRating] = useState<number>(5);
  const [hotelTotalRooms] = useState<number>(48);
  const [checkInTime, setCheckInTime] = useState<string>("15:00");
  const [checkOutTime, setCheckOutTime] = useState<string>("12:00");
  const [hotelAmenities, setHotelAmenities] = useState<string[]>([
    "breakfast",
    "pool",
    "spa",
    "wifi",
    "valet",
    "conference",
    "reception_24_7",
    "shuttle",
  ]);
  const [hotelRegNumber, setHotelRegNumber] = useState<string>("");
  const [hotelTaxId, setHotelTaxId] = useState<string>("");
  const [hotelAddress, setHotelAddress] = useState<string>("");
  const [hotelCity, setHotelCity] = useState<string>("Algiers");
  const [hotelWilaya, setHotelWilaya] = useState<string>("Algiers");
  const [hotelLatlng, setHotelLatlng] = useState<[number, number]>([
    36.7538, 3.0588,
  ]);
  const [hotelPhotos, setHotelPhotos] = useState<string[]>([]);
  const [hotelCustomPhotoUrl, setHotelCustomPhotoUrl] = useState<string>("");
  const [hotelPhone, setHotelPhone] = useState<string>("");
  const [hotelEmail, setHotelEmail] = useState<string>("");
  const [hotelBookingMode, setHotelBookingMode] = useState<
    "instant" | "request"
  >("instant");
  const [hotelTeamInvites, setHotelTeamInvites] = useState<TeamInvite[]>([
    { email: "", role: "manager" },
  ]);

  // Hostel Registration Form State (Section 2)
  const [hostelStep, setHostelStep] = useState<number>(() =>
    initialPosition.flow === "hostel" ? Math.min(HOSTEL_STEPS, initialPosition.step) : 1,
  );
  const [hostelName, setHostelName] = useState<string>("");
  const [hostelCity, setHostelCity] = useState<string>("Algiers");
  const [hostelWilaya, setHostelWilaya] = useState<string>("Algiers");
  const [hostelAddress, setHostelAddress] = useState<string>("");
  const [hostelLatlng, setHostelLatlng] = useState<[number, number]>([
    36.7865, 3.0592,
  ]);
  const [hostelPhotos, setHostelPhotos] = useState<string[]>([]);
  const [hostelCustomPhotoUrl, setHostelCustomPhotoUrl] = useState<string>("");
  const [hostelDormBeds] = useState<number>(24);
  const [hostelPrivateRooms] = useState<number>(4);
  const [hostelTotalBeds] = useState<number>(28);
  const [hostelFacilities, setHostelFacilities] = useState<string[]>([
    "lockers",
    "shared_kitchen",
    "rooftop",
    "coworking",
    "wifi",
    "luggage_storage",
    "breakfast",
  ]);
  const [curfewPolicy, setCurfewPolicy] = useState<string>(() =>
    t("hostel.curfewDefault"),
  );
  const [agePolicy, setAgePolicy] = useState<string>(() =>
    t("hostel.ageDefault"),
  );
  const [hostelRegNumber, setHostelRegNumber] = useState<string>("");
  const [hostelTaxId, setHostelTaxId] = useState<string>("");
  const [hostelEmail, setHostelEmail] = useState<string>("");
  const [hostelPhone, setHostelPhone] = useState<string>("");
  const [hostelBookingMode, setHostelBookingMode] = useState<
    "instant" | "request"
  >("instant");
  const [hostelTeamInvites, setHostelTeamInvites] = useState<TeamInvite[]>([
    { email: "", role: "manager" },
  ]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  /** Success message once the server accepted onboarding (shows the celebration screen). */
  const [completed, setCompleted] = useState<string | null>(null);
  /** Text under the celebration title (what happens next), when it differs from the default. */
  const [completedNote, setCompletedNote] = useState<string | null>(null);
  const [isExitDialogOpen, setIsExitDialogOpen] = useState(false);
  const [stepError, setStepError] = useState<StepError | null>(null);
  const invalid = (field: string) => Boolean(stepError?.fields.includes(field));

  /** Set when a position change must replace the current history entry (draft restored on open). */
  const replaceNextHistory = useRef(false);

  // On every step change: clear the previous step's errors and move focus to the new heading.
  const mainRef = useRef<HTMLElement>(null);
  const isFirstStepRender = useRef(true);
  useEffect(() => {
    setStepError(null);
    if (isFirstStepRender.current) {
      isFirstStepRender.current = false;
      return;
    }
    mainRef.current?.querySelector<HTMLElement>("[data-step-heading]")?.focus();
  }, [activeFlow, currentStep, agencyStep, hotelStep, hostelStep, soloStep]);

  // Restore the draft saved on the server (answers are keyed by flow field id = the state names below).
  useEffect(() => {
    // Create mode starts fresh: drafts belong to the onboarding flow.
    if (isCreate || !initialDraft) return;
    const a = initialDraft.answers as Record<string, any>;
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null);
    try {
      if (str(a.title)) setTitle(a.title);
      if (str(a.description)) setDescription(a.description);
      if (num(a.price)) setPrice(a.price);
      if (str(a.wilaya)) setWilaya(a.wilaya);
      if (str(a.city)) setCity(a.city);
      if (str(a.address)) setAddress(a.address);
      if (list(a.photos)?.length) setPhotos(list(a.photos)!);
      // Individuals publish homes and vehicles only.
      if (a.vertical === "home" || a.vertical === "vehicle") {
        setVertical(a.vertical);
        if (str(a.category)) setCategory(a.category);
      }
      if (str(a.placement)) setPlacement(a.placement);
      if (num(a.guestCount)) setGuestCount(a.guestCount);
      if (num(a.bedroomCount)) setBedroomCount(a.bedroomCount);
      if (num(a.bedsCount)) setBedsCount(a.bedsCount);
      if (num(a.bathroomCount)) setBathroomCount(a.bathroomCount);
      if (list(a.selectedAmenities)) setSelectedAmenities(list(a.selectedAmenities)!);
      if (a.instantBook === "instant" || a.instantBook === "request") setInstantBook(a.instantBook === "instant");
      if (a.cancellationPolicy === "flexible" || a.cancellationPolicy === "moderate" || a.cancellationPolicy === "strict") {
        setCancellationPolicy(a.cancellationPolicy);
      }
      // Agency
      if (str(a.businessName)) setBusinessName(a.businessName);
      if (str(a.businessType)) setBusinessType(a.businessType);
      if (str(a.regNumber)) setRegNumber(a.regNumber);
      if (str(a.businessEmail)) setBusinessEmail(a.businessEmail);
      if (str(a.businessPhone)) setBusinessPhone(a.businessPhone);
      if (str(a.headquarters)) setHeadquarters(a.headquarters);
      if (a.teamSize === "1" || a.teamSize === "2-10" || a.teamSize === "11-50" || a.teamSize === "50+") setTeamSize(a.teamSize);
      // Hotel
      if (str(a.hotelName)) setHotelName(a.hotelName);
      if (Number(a.hotelStarRating) >= 1) setHotelStarRating(Number(a.hotelStarRating));
      if (str(a.hotelCity)) setHotelCity(a.hotelCity);
      if (str(a.hotelAddress)) setHotelAddress(a.hotelAddress);
      if (str(a.hotelRegNumber)) setHotelRegNumber(a.hotelRegNumber);
      if (str(a.hotelTaxId)) setHotelTaxId(a.hotelTaxId);
      if (str(a.checkInTime)) setCheckInTime(a.checkInTime);
      if (str(a.checkOutTime)) setCheckOutTime(a.checkOutTime);
      if (list(a.hotelAmenities)) setHotelAmenities(list(a.hotelAmenities)!);
      if (a.hotelBookingMode === "instant" || a.hotelBookingMode === "request") setHotelBookingMode(a.hotelBookingMode);
      // Hostel
      if (str(a.hostelName)) setHostelName(a.hostelName);
      if (str(a.hostelCity)) setHostelCity(a.hostelCity);
      if (str(a.hostelAddress)) setHostelAddress(a.hostelAddress);
      if (str(a.hostelRegNumber)) setHostelRegNumber(a.hostelRegNumber);
      if (str(a.curfewPolicy)) setCurfewPolicy(a.curfewPolicy);
      if (str(a.agePolicy)) setAgePolicy(a.agePolicy);
      if (list(a.hostelFacilities)) setHostelFacilities(list(a.hostelFacilities)!);
      if (a.hostelBookingMode === "instant" || a.hostelBookingMode === "request") setHostelBookingMode(a.hostelBookingMode);
      // Questions added by BLADUS staff (rendered by DynamicStepFields).
      setCustomFieldsData(a);

      // Restore the position unless the URL asked for a specific step.
      if (initialStep === "0" || !initialStep) {
        const step = initialDraft.stepIndex + 1;
        setHostType(initialDraft.hostType);
        replaceNextHistory.current = true;
        if (initialDraft.hostType === "individual") {
          // Solo hosts now start with their identity (listings come after approval).
          setActiveFlow("solo");
          setSoloStep(1);
        } else {
          setActiveFlow(initialDraft.hostType);
          if (initialDraft.hostType === "agency") setAgencyStep(Math.max(1, step));
          if (initialDraft.hostType === "hotel") setHotelStep(Math.max(1, step));
          if (initialDraft.hostType === "hostel") setHostelStep(Math.max(1, step));
        }
      }
    } catch {}
    // Restore once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The host type of the flow on screen (the draft is kept per host type). */
  const flowHostType: HostType = isAgencyFlow ? "agency" : isHotelFlow ? "hotel" : isHostelFlow ? "hostel" : "individual";

  /**
   * Every answer on screen, keyed by the field ids of the published flows
   * (the server keeps only the ids of this host type's flow and checks the values).
   */
  const collectAnswers = (): Record<string, unknown> => ({
    ...customFieldsData,
    vertical,
    category,
    placement,
    wilaya,
    city,
    address,
    guestCount,
    bedroomCount,
    bedsCount,
    bathroomCount,
    selectedAmenities,
    photos,
    title,
    description,
    instantBook: instantBook ? "instant" : "request",
    price,
    cancellationPolicy,
    businessName,
    businessType,
    regNumber,
    businessEmail,
    businessPhone,
    headquarters,
    teamSize,
    // Agencies confirm each booking unless a staff-added question says otherwise.
    agencyBookingMode: customFieldsData.agencyBookingMode ?? "request",
    hotelName,
    hotelStarRating: String(hotelStarRating),
    hotelTotalRooms,
    hotelCity,
    hotelAddress,
    hotelRegNumber,
    hotelTaxId,
    checkInTime,
    checkOutTime,
    hotelAmenities,
    hotelBookingMode,
    hostelName,
    hostelDormBeds,
    hostelPrivateRooms,
    hostelCity,
    hostelAddress,
    hostelRegNumber,
    curfewPolicy,
    agePolicy,
    hostelFacilities,
    hostelBookingMode,
  });

  /** Position of the screen in the flow (0-based), for the server draft. */
  const flowStepIndex = () => {
    if (isSoloFlow) return soloStep - 1;
    if (isAgencyFlow) return agencyStep - 1;
    if (isHotelFlow) return hotelStep - 1;
    if (isHostelFlow) return hostelStep - 1;
    return Math.max(0, currentStep - 1);
  };

  const exitHref = isCreate ? "/host/listings" : "/";
  const handleHeaderExitClick = () => {
    if (currentStep > 0 || isOrgFlow) {
      setIsExitDialogOpen(true);
    } else {
      router.push(exitHref);
    }
  };

  /** Create mode: leave without publishing (nothing is saved). */
  const handleLeaveCreate = () => {
    setIsExitDialogOpen(false);
    router.push(exitHref);
  };

  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const handleExecuteSaveAndExit = async () => {
    if (isSavingDraft) return;
    setIsSavingDraft(true);
    try {
      const result = isSoloFlow
        ? await saveSoloApplicationAction(soloPayload(), false)
        : await saveHostDraftAction(flowHostType, flowStepIndex(), collectAnswers());
      if (!result.ok) {
        if (result.code === "UNAUTHENTICATED") openLoginModal();
        toast.error(errorText(result));
        return;
      }
      toast.info(t("draftSaved"));
      setIsExitDialogOpen(false);
      router.push("/");
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleExecuteDiscard = async () => {
    try {
      await discardHostDraftAction(flowHostType);
    } catch {
      /* nothing saved yet is fine */
    }
    toast.info(t("discarded"));
    setIsExitDialogOpen(false);
    router.push("/");
  };

  /** Uploads picked or dropped files into a gallery (checked and compressed by the API). */
  const uploadIntoGallery = (setGallery: React.Dispatch<React.SetStateAction<string[]>>) => async (files: File[]) => {
    const failures = await galleryUploads.addFiles(files, (media) => setGallery((prev) => [...prev, media.url]));
    if (failures.length > 0) {
      toast.error(
        failures.length === files.length
          ? errorText(failures[0])
          : `${errorText(failures[0])} ${tUploads("someFailed", { count: failures.length })}`
      );
    } else {
      toast.success(t("photos.added"));
    }
  };
  const galleryUploadStatus = galleryUploads.state
    ? `${tUploads("uploading", { progress: galleryUploads.state.progress })} (${galleryUploads.state.index}/${galleryUploads.state.total})`
    : null;

  /** Adds a photo URL to a gallery, clearing the URL input. */
  const addPhotoFromUrl = (
    url: string,
    setGallery: React.Dispatch<React.SetStateAction<string[]>>,
    clearUrl: () => void,
  ) => {
    if (!url.trim()) return;
    setGallery((prev) => [...prev, url.trim()]);
    clearUrl();
    toast.success(t("photos.added"));
  };

  /** Removes a photo unless it is the last one. */
  const removePhoto = (
    gallery: string[],
    index: number,
    setGallery: React.Dispatch<React.SetStateAction<string[]>>,
  ) => {
    if (gallery.length <= 1) {
      toast.error(t("photos.minOne"));
      return;
    }
    setGallery((prev) => prev.filter((_, i) => i !== index));
  };

  const redirectTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(redirectTimer.current), []);
  /** Where the celebration screen continues to (full reload: the session may have changed). */
  const doneHref = isCreate ? "/host/listings" : "/host";
  const goTo = (path: string) => {
    clearTimeout(redirectTimer.current);
    window.location.href = `/${locale}${path}`;
  };
  const goToWorkspace = () => goTo(doneHref);
  /** Agency onboarding ends on a choice (experience or trip) instead of an automatic redirect. */
  const [agencyNextSteps, setAgencyNextSteps] = useState(false);
  // Workspace of the agency just registered: its documents are sent from the success screen.
  const [agencyAccountId, setAgencyAccountId] = useState<string | null>(null);
  // PDFs picked in the documents step; they are sent once the agency exists (uploads need its workspace).
  const [agencyDocFiles, setAgencyDocFiles] = useState<Record<string, File>>({});
  const agencyDocInput = useRef<HTMLInputElement>(null);
  const agencyDocTarget = useRef<string | null>(null);
  const [sendingAgencyDocs, setSendingAgencyDocs] = useState(false);

  /** Runs a server action, then shows the celebration and continues to the workspace. */
  const submitWith = async (
    run: () => Promise<ActionResult<unknown>>,
    successMessage: string,
    options: { autoRedirect?: boolean } = {},
  ): Promise<boolean> => {
    setIsSubmitting(true);
    try {
      const result = await run();
      if (!result.ok) {
        if (result.code === "UNAUTHENTICATED") openLoginModal();
        toast.error(errorText(result));
        setIsSubmitting(false);
        return false;
      }

      try {
        localStorage.setItem("darna_mode", "host");
      } catch {}

      // Celebrate, then continue to the workspace (the button goes there right away).
      setCompleted(successMessage);
      setIsSubmitting(false);
      if (options.autoRedirect !== false) {
        redirectTimer.current = setTimeout(goToWorkspace, 4000);
      }
      return true;
    } catch {
      toast.error(t("errors.generic"));
      setIsSubmitting(false);
      return false;
    }
  };

  /**
   * Sends onboarding to the server. The server decides ids, ownership and
   * verification status and re-issues the signed session; we only redirect.
   */
  const submitOnboarding = (input: HostOnboardingInput, successMessage: string, options?: { autoRedirect?: boolean }) =>
    submitWith(() => completeHostOnboardingAction(input), successMessage, options);

  /** Readable list of the fields named by a refusal (params.fields), in the host's language. */
  const fieldNames = (raw: unknown): string => {
    const ids = String(raw ?? "").split(",").map((f) => f.trim()).filter(Boolean);
    return ids.map((id) => (tOnb.has(`fields.${id}`) ? tOnb(`fields.${id}`) : id)).join(", ");
  };
  /** The translated refusal plus the fields it names, so the host knows exactly what to fix. */
  const describeFailure = (result: { code: string; params?: Record<string, string | number> }) => {
    const base = errorText(result as Parameters<typeof errorText>[0]);
    const fields = fieldNames(result.params?.fields);
    return fields ? `${base} ${tOnb("errors.fields", { fields })}` : base;
  };

  /**
   * Create mode: saves one listing for the current workspace as a DRAFT, and
   * sends it to review only when the host pressed "Confirm and submit"
   * (`submit`). Rules are checked on the server; a refused confirm keeps the
   * draft and says what is missing.
   */
  const submitListing = async (listing: Record<string, unknown>, submit: boolean) => {
    setIsSubmitting(true);
    let result: ActionResult<CreatedListingResult>;
    try {
      result = await createMyListingAction({ ...listing, submit });
    } catch {
      toast.error(t("errors.generic"));
      setIsSubmitting(false);
      return;
    }
    setIsSubmitting(false);
    if (!result.ok) {
      if (result.code === "UNAUTHENTICATED") openLoginModal();
      const message = describeFailure(result);
      setStepError({ message, fields: [] });
      toast.error(message);
      return;
    }
    const created = result.data;
    if (created.submitError) {
      toast.warn(
        tOnb("create.submitRefused", {
          reason: describeFailure({ code: created.submitError.code, params: { fields: created.submitError.fields.join(",") } }),
        }),
        { autoClose: 9000 },
      );
    }
    setCompletedNote(created.submitted ? tOnb("create.submittedNote") : tOnb("create.draftNote"));
    setCompleted(created.submitted ? tOnb("create.submittedTitle") : tOnb("create.draftTitle"));
    redirectTimer.current = setTimeout(goToWorkspace, 6000);
  };

  /** Hotel/hostel: registers the organization (onboarding) or only adds the property (create mode). */
  const submitOrgOrProperty = (input: HostOnboardingInput & { property?: unknown }, successMessage: string) =>
    isCreate && "property" in input && input.property && typeof input.property === "object"
      ? submitListing(input.property as Record<string, unknown>, confirmRef.current)
      : submitOnboarding(input, successMessage);
  /** Create mode: which final button was pressed (save as draft, or confirm and submit). */
  const confirmRef = useRef(false);

  /** The solo application as the server action expects it. */
  const soloPayload = () => ({
    fullName: soloForm.fullName,
    birthDate: soloForm.birthDate,
    phone: soloForm.phone,
    idDocumentType: soloForm.idDocumentType,
    idDocumentNumber: soloForm.idDocumentNumber,
    communeId: soloForm.place.communeId,
    addressLine: soloForm.addressLine,
  });

  /**
   * Solo host ID document: the file is uploaded into the solo host workspace,
   * so the application is saved first when it does not exist yet; then the
   * upload is attached (it replaces an earlier, not yet approved document).
   */
  const handleSoloIdFile = async (file: File) => {
    if (idUpload.busy) return;
    let hostAccountId = soloHostAccountId;
    if (!hostAccountId) {
      const draft = await saveSoloApplicationAction(soloPayload(), false);
      if (!draft.ok) {
        if (draft.code === "UNAUTHENTICATED") openLoginModal();
        toast.error(errorText(draft));
        return;
      }
      hostAccountId = draft.data.hostAccountId;
      setSoloHostAccountId(hostAccountId);
    }
    const uploaded = await idUpload.upload(file, hostAccountId);
    if (!uploaded.ok) {
      toast.error(errorText(uploaded));
      return;
    }
    const saved = await saveSoloApplicationAction({ ...soloPayload(), idDocumentMediaId: uploaded.data.id }, false);
    if (!saved.ok) {
      toast.error(errorText(saved));
      return;
    }
    updateSolo({
      idDocumentMediaId: saved.data.idDocumentMediaId || uploaded.data.id,
      idDocumentName: file.name,
      idDocumentStatus: saved.data.idDocumentStatus,
      idDocumentUrl: saved.data.idDocumentUrl,
    });
    setStepError(null);
    toast.success(tUploads("documentSent"));
  };

  /** Solo host: send the identity to the BLADUS team; the account stays pending until approved. */
  const handleSubmitSolo = async () => {
    for (let n = 1; n < SOLO_STEPS; n += 1) {
      const problem = soloStepProblem(n, soloForm);
      if (problem) {
        setSoloStep(n);
        setStepError({ message: tOnb(`solo.errors.${problem.key}`), fields: problem.fields });
        return;
      }
    }
    setIsSubmitting(true);
    let result: Awaited<ReturnType<typeof saveSoloApplicationAction>>;
    try {
      result = await saveSoloApplicationAction(soloPayload(), true);
    } catch {
      toast.error(t("errors.generic"));
      setIsSubmitting(false);
      return;
    }
    setIsSubmitting(false);
    if (!result.ok) {
      if (result.code === "UNAUTHENTICATED") openLoginModal();
      const message = describeFailure(result);
      const first = String(result.params?.fields ?? "").split(",").map((f) => SOLO_FIELD_STEP[f]).find(Boolean);
      if (first) setSoloStep(first);
      setStepError({ message, fields: [] });
      toast.error(message);
      return;
    }
    try {
      localStorage.setItem("darna_mode", "host");
    } catch {}
    setCompletedNote(tOnb("solo.sentNote"));
    setCompleted(tOnb("solo.sentTitle"));
  };

  /** Create mode (hotel/hostel): only the property name and address are required. */
  const propertyFieldsError = (kind: "hotel" | "hostel", name: string, address: string): StepError | null => {
    if (!name.trim()) return { message: t(kind === "hotel" ? "errors.hotelName" : "errors.hostelName"), fields: ["name"] };
    if (!address.trim())
      return { message: t(kind === "hotel" ? "errors.hotelAddress" : "errors.hostelAddress"), fields: ["address"] };
    return null;
  };

  /** Returns the first missing/invalid org field as a step error, else null. */
  const validateOrgFields = (fields: {
    name: string;
    reg: string;
    email: string;
    phone: string;
    address: string;
  }): StepError | null => {
    if (!fields.name.trim())
      return { message: t("errors.orgName"), fields: ["name"] };
    if (!fields.reg.trim())
      return { message: t("errors.orgReg"), fields: ["reg"] };
    if (!EMAIL_RE.test(fields.email.trim()))
      return { message: t("errors.orgEmail"), fields: ["email"] };
    if (!fields.phone.trim())
      return { message: t("errors.orgPhone"), fields: ["phone"] };
    if (!fields.address.trim())
      return { message: t("errors.orgAddress"), fields: ["address"] };
    return null;
  };

  /** Registration number + email + phone check used by the hotel/hostel step 2. */
  const contactDetailsError = (
    reg: string,
    email: string,
    phone: string,
  ): StepError | null => {
    const fields = [
      !reg.trim() && "reg",
      !EMAIL_RE.test(email.trim()) && "email",
      !phone.trim() && "phone",
    ].filter(Boolean) as string[];
    return fields.length
      ? { message: t("errors.contactDetails"), fields }
      : null;
  };

  const handlePublishListing = async () => {
    const finalPhotos = [...photos];
    if (finalPhotos.length < MIN_LISTING_PHOTOS) {
      setCurrentStep(7);
      setStepError({ message: t("errors.minPhotos"), fields: ["photos"] });
      return;
    }
    if (!title.trim() || !isValidPriceDzd(price)) {
      setStepError({
        message: t("errors.titlePrice", {
          min: formatDzd(PRICE_MIN_DZD, locale),
          max: formatDzd(PRICE_MAX_DZD, locale),
        }),
        fields: ["title", "price"],
      });
      return;
    }

    if (vertical === "experience" && !experienceType) {
      setStepError({ message: t("errors.experienceType"), fields: ["experienceType"] });
      return;
    }
    const attributesIssue = attributesProblem(vertical, attrs);
    if (attributesIssue) {
      setCurrentStep(5);
      setStepError({ message: tOnb(`attributes.errors.${attributesIssue.key}`), fields: attributesIssue.fields });
      return;
    }
    const meetingIssue = vertical === "experience" ? meetingProblem(meeting) : null;
    if (meetingIssue) {
      setCurrentStep(4);
      setStepError({ message: tOnb(`meeting.errors.${meetingIssue.key}`), fields: meetingIssue.fields });
      return;
    }
    const isExperience = vertical === "experience";
    const experiencePlace = isExperience
      ? {
          city: `${meeting.place.communeName}, ${meeting.place.wilayaName}`,
          commune: meeting.place.communeName,
          communeId: meeting.place.communeId ?? undefined,
          locationValue: meeting.place.wilayaName,
          address: meeting.address.trim(),
          latlng: meeting.place.latlng ?? latlng,
          meetingPoint: {
            address: meeting.address.trim(),
            communeId: meeting.place.communeId,
            commune: meeting.place.communeName,
            wilaya: meeting.place.wilayaName,
            latlng: meeting.place.latlng ?? undefined,
          },
          startTime: meeting.startTime,
          endTime: meeting.endTime,
          groupSize: guestCount,
        }
      : {};

    // Content fields only, ownership/ids/ratings are set on the server.
    const listing = {
      title: title.trim(),
      description: description.trim(),
      price,
      category: vertical,
      type: vertical === "experience" && experienceType ? EXPERIENCE_TYPE_LABELS[experienceType].en : category,
      ...(vertical === "experience" && experienceType ? { experienceType } : {}),
      city: `${city || "Hydra"}, ${wilaya || "Algiers"}`,
      locationValue: wilaya || "Algiers",
      imageSrc: finalPhotos,
      imageMedia: galleryUploads.mediaIdsFor(finalPhotos),
      guestCount,
      ...(vertical === "home" ? { maxPets } : {}),
      address: address.trim(),
      locationUrl: normalizeMapLink(locationUrl),
      bedroomCount,
      roomCount: bedroomCount + 1,
      bathroomCount,
      amenities: selectedAmenities,
      latlng,
      instantBook,
      bookingApprovalMode: instantBook ? "instant" : "request",
      cancellationPolicy,
      // Experiences: no home amenities (the API refuses them), the meeting point and times instead.
      ...(isExperience ? { amenities: [] } : {}),
      ...experiencePlace,
      ...(vertical === "home" ? { bedsCount } : {}),
      ...(vertical === "vehicle" ? { seats: guestCount } : {}),
      ...attributesPayload(vertical, attrs),
    };

    // Listings are only created from host mode (solo hosts once approved): always a draft first.
    await submitListing(listing, confirmRef.current);
  };

  /** Picked agency PDFs: upload each into the new workspace and attach it as a document to check. */
  const sendAgencyDocuments = async (hostAccountId: string) => {
    const picked = AGENCY_DOCUMENTS.filter((docType) => agencyDocFiles[docType]);
    if (!picked.length) return;
    setSendingAgencyDocs(true);
    let failed = 0;
    try {
      for (const docType of picked) {
        const uploaded = await uploadFile(agencyDocFiles[docType], "document", { hostAccountId });
        const added = uploaded.ok ? await addHostDocumentAction(docType, uploaded.data.id) : uploaded;
        if (!added.ok) failed += 1;
      }
    } finally {
      setSendingAgencyDocs(false);
    }
    if (failed) toast.error(tAgency("docs.sendFailed", { count: failed }));
    else toast.success(tAgency("docs.sent"));
  };

  /** A PDF chosen for one agency document (checked here, sent after registration). */
  const pickAgencyDoc = (file: File) => {
    const docType = agencyDocTarget.current;
    agencyDocTarget.current = null;
    if (!docType) return;
    const problem = checkFile(file, "document");
    if (problem) {
      toast.error(errorText({ code: problem, params: problem === "FILE_TOO_LARGE" ? { max: 10 } : undefined }));
      return;
    }
    setAgencyDocFiles((prev) => ({ ...prev, [docType]: file }));
    setStepError(null);
  };

  const handleRegisterAgency = async () => {
    const error = validateOrgFields({
      name: businessName,
      reg: regNumber,
      email: businessEmail,
      phone: businessPhone,
      address: headquarters,
    });
    if (error) {
      setStepError(error);
      return;
    }

    let accountId: string | null = null;
    const ok = await submitWith(
      async () => {
        const result = await completeHostOnboardingAction({
          hostType: "agency",
          answers: collectAnswers(),
          organization: { teamSizeEstimate: teamSize },
        });
        if (result.ok) accountId = result.data.hostAccountId;
        return result;
      },
      tAgency("success"),
      { autoRedirect: false },
    );
    if (ok) {
      setAgencyNextSteps(true);
      // The documents panel appears once the picked files are sent, so it lists them.
      if (accountId) await sendAgencyDocuments(accountId);
      setAgencyAccountId(accountId);
    }
  };

  const handleRegisterHotel = async () => {
    const error = isCreate
      ? propertyFieldsError("hotel", hotelName, hotelAddress)
      : validateOrgFields({
          name: hotelName,
          reg: hotelRegNumber,
          email: hotelEmail,
          phone: hotelPhone,
          address: hotelAddress,
        });
    if (error) {
      setStepError(error);
      return;
    }

    if (hotelPhotos.length < MIN_LISTING_PHOTOS) {
      setStepError({ message: t("errors.minPhotos"), fields: ["photos"] });
      return;
    }
    const finalHotelPhotos = hotelPhotos;
    const name = hotelName.trim();

    // Note: the generated property/room descriptions below are stored listing
    // content (server data), not UI copy, so they are intentionally not localized here.
    if (!isCreate) {
      // The hotel itself (rooms, prices) is added afterwards from the host space.
      await submitOnboarding(
        {
          hostType: "hotel",
          answers: collectAnswers(),
          organization: {
            businessEmail: hotelEmail.trim(),
            businessPhone: hotelPhone.trim(),
            hotelAmenities,
            totalRoomCount: hotelTotalRooms,
          },
        },
        t("hotel.success"),
      );
      return;
    }
    await submitOrgOrProperty(
      {
        hostType: "hotel",
        answers: {},
        // Public property listing (room type ids are minted on the server).
        property: {
          title: name,
          description: `${name} offers exceptional hospitality in ${hotelCity || "Algiers"}, ${hotelWilaya || "Algiers"}. Featuring luxury room options, 24/7 reception, gourmet dining and curated Algerian experiences.`,
          price: 24000,
          category: "home",
          type: "Hotel",
          city: `${hotelCity || "Algiers"}, ${hotelWilaya || "Algiers"}`,
          locationValue: hotelWilaya || "Algiers",
          imageSrc: finalHotelPhotos,
          imageMedia: galleryUploads.mediaIdsFor(finalHotelPhotos),
          guestCount: 2,
          bedroomCount: hotelTotalRooms,
          roomCount: hotelTotalRooms,
          bathroomCount: hotelTotalRooms,
          amenities: hotelAmenities,
          latlng: hotelLatlng,
          instantBook: hotelBookingMode === "instant",
          bookingApprovalMode: hotelBookingMode,
          cancellationPolicy: "flexible",
          hotelStarRating,
          ...attributesPayload("hotel", attrs),
          roomTypes: [
            {
              name: "Standard Deluxe Room",
              capacity: 2,
              price: 24000,
              basePrice: 24000,
              description:
                "Comfortable double room with city view, king bed and marble bath.",
              amenities: ["wifi", "air_conditioning", "breakfast"],
              bookingUnit: "room",
              imageSrc: finalHotelPhotos.slice(0, 2),
              inventoryCount: 20,
              totalInventory: 20,
            },
            {
              name: "Executive Sea View Suite",
              capacity: 3,
              price: 42000,
              basePrice: 42000,
              description:
                "Spacious luxury suite with separate sitting lounge and panoramic views.",
              amenities: [
                "wifi",
                "air_conditioning",
                "breakfast",
                "pool",
                "spa",
              ],
              bookingUnit: "room",
              imageSrc: finalHotelPhotos.slice(1, 3),
              inventoryCount: 8,
              totalInventory: 8,
            },
          ],
        },
      },
      t("hotel.success"),
    );
  };

  const handleRegisterHostel = async () => {
    const error = isCreate
      ? propertyFieldsError("hostel", hostelName, hostelAddress)
      : validateOrgFields({
          name: hostelName,
          reg: hostelRegNumber,
          email: hostelEmail,
          phone: hostelPhone,
          address: hostelAddress,
        });
    if (error) {
      setStepError(error);
      return;
    }

    if (hostelPhotos.length < MIN_LISTING_PHOTOS) {
      setStepError({ message: t("errors.minPhotos"), fields: ["photos"] });
      return;
    }
    const finalHostelPhotos = hostelPhotos;
    const name = hostelName.trim();

    if (!isCreate) {
      // The hostel itself (dorms, beds, prices) is added afterwards from the host space.
      await submitOnboarding(
        {
          hostType: "hostel",
          answers: collectAnswers(),
          organization: {
            businessEmail: hostelEmail.trim(),
            businessPhone: hostelPhone.trim(),
            hostelFacilities,
            totalRoomCount: hostelTotalBeds,
          },
        },
        t("hostel.success"),
      );
      return;
    }
    await submitOrgOrProperty(
      {
        hostType: "hostel",
        answers: {},
        property: {
          title: name,
          description: `${name} is a vibrant traveler community located in the historic heart of ${hostelCity || "Algiers"}. Enjoy panoramic rooftop views, shared kitchen, and cultural social evenings.`,
          price: 3200,
          category: "home",
          type: "Hostel",
          city: `${hostelCity || "Algiers"}, ${hostelWilaya || "Algiers"}`,
          locationValue: hostelWilaya || "Algiers",
          imageSrc: finalHostelPhotos,
          imageMedia: galleryUploads.mediaIdsFor(finalHostelPhotos),
          guestCount: hostelTotalBeds,
          bedroomCount: hostelPrivateRooms + 4,
          roomCount: hostelTotalBeds,
          bathroomCount: 6,
          amenities: hostelFacilities,
          latlng: hostelLatlng,
          instantBook: hostelBookingMode === "instant",
          bookingApprovalMode: hostelBookingMode,
          cancellationPolicy: "flexible",
          ...attributesPayload("hostel", attrs),
          roomTypes: [
            {
              name: "6-Bed Mixed Dormitory Bed",
              capacity: 1,
              price: 3200,
              basePrice: 3200,
              description:
                "Individual bunk bed in a spacious, climate-controlled 6-bed dormitory with privacy curtain and personal secure locker.",
              amenities: [
                "wifi",
                "air_conditioning",
                "shared_kitchen",
                "lockers",
              ],
              bookingUnit: "bed",
              imageSrc: finalHostelPhotos.slice(0, 2),
              inventoryCount: 18,
              totalInventory: 18,
            },
            {
              name: "Private Double Room (Ensuite)",
              capacity: 2,
              price: 7800,
              basePrice: 7800,
              description:
                "Cozy private room with queen bed, ensuite shower, desk, and peaceful courtyard view.",
              amenities: ["wifi", "air_conditioning", "breakfast"],
              bookingUnit: "room",
              imageSrc: finalHostelPhotos.slice(1, 3),
              inventoryCount: 4,
              totalInventory: 4,
            },
          ],
        },
      },
      t("hostel.success"),
    );
  };

  /*
   * Step skipping. Listing wizard: placement (3) only applies to homes, the
   * home amenities (6) don't apply to experiences. Hotel/hostel in create mode:
   * the team step (6) belongs to the organization, not to a new property.
   */
  const skipListingStep = (n: number) => (vertical !== "home" && n === 3) || (vertical === "experience" && n === 6);
  const nextListingStep = (from: number, dir: 1 | -1) => {
    let n = from + dir;
    while (skipListingStep(n)) n += dir;
    return n;
  };
  const nextOrgStep = (from: number, dir: 1 | -1) => (isCreate && from + dir === 6 ? from + 2 * dir : from + dir);
  /** Step number shown to the host (create mode hides the team step). */
  const orgShown = (n: number) => (isCreate && n > 6 ? n - 1 : n);
  const hotelTotal = isCreate ? HOTEL_STEPS - 1 : HOTEL_STEPS;
  const hostelTotal = isCreate ? HOSTEL_STEPS - 1 : HOSTEL_STEPS;

  /** Footer "Next": validates the current step, then advances. */
  const handleNext = () => {
    if (isSoloFlow) {
      const problem = soloStepProblem(soloStep, soloForm);
      if (problem) return setStepError({ message: tOnb(`solo.errors.${problem.key}`), fields: problem.fields });
      setSoloStep((prev) => Math.min(SOLO_STEPS, prev + 1));
      return;
    }
    if (isHotelFlow) {
      if (hotelStep === 1 && !hotelName.trim()) {
        return setStepError({
          message: t("errors.hotelName"),
          fields: ["name"],
        });
      }
      if (hotelStep === 2 && !isCreate) {
        const error = contactDetailsError(
          hotelRegNumber,
          hotelEmail,
          hotelPhone,
        );
        if (error) return setStepError(error);
      }
      if (hotelStep === 3 && !hotelAddress.trim()) {
        return setStepError({
          message: t("errors.hotelAddress"),
          fields: ["address"],
        });
      }
      if (hotelStep === 4 && hotelPhotos.length < MIN_LISTING_PHOTOS) {
        return setStepError({
          message: t("errors.minPhotos"),
          fields: ["photos"],
        });
      }
      setHotelStep((prev) => nextOrgStep(prev, 1));
      return;
    }
    if (isHostelFlow) {
      if (hostelStep === 1 && !hostelName.trim()) {
        return setStepError({
          message: t("errors.hostelName"),
          fields: ["name"],
        });
      }
      if (hostelStep === 2 && !isCreate) {
        const error = contactDetailsError(
          hostelRegNumber,
          hostelEmail,
          hostelPhone,
        );
        if (error) return setStepError(error);
      }
      if (hostelStep === 3 && !hostelAddress.trim()) {
        return setStepError({
          message: t("errors.hostelAddress"),
          fields: ["address"],
        });
      }
      if (hostelStep === 4 && hostelPhotos.length < MIN_LISTING_PHOTOS) {
        return setStepError({
          message: t("errors.minPhotos"),
          fields: ["photos"],
        });
      }
      setHostelStep((prev) => nextOrgStep(prev, 1));
      return;
    }
    if (isAgencyFlow) {
      if (agencyStep === 1 && !businessName.trim()) {
        return setStepError({ message: t("errors.orgName"), fields: ["name"] });
      }
      if (agencyStep === 2) {
        const error = validateOrgFields({
          name: businessName,
          reg: regNumber,
          email: businessEmail,
          phone: businessPhone,
          address: headquarters,
        });
        if (error) return setStepError(error);
      }
      if (agencyStep === 3) {
        const missing = AGENCY_DOCUMENTS.filter((docType) => !agencyDocFiles[docType]);
        if (missing.length) {
          return setStepError({
            message: tAgency("docs.missing", { list: missing.map((d) => tSettings(`account.docs.${d}`)).join(", ") }),
            fields: missing.map((d) => `doc_${d}`),
          });
        }
      }
      setAgencyStep((prev) => prev + 1);
      return;
    }
    if (currentStep === 2 && vertical === "experience" && !experienceType) {
      return setStepError({ message: t("errors.experienceType"), fields: ["experienceType"] });
    }
    if (currentStep === 4 && vertical === "experience") {
      const problem = meetingProblem(meeting);
      if (problem) return setStepError({ message: tOnb(`meeting.errors.${problem.key}`), fields: problem.fields });
      setCurrentStep((prev) => nextListingStep(prev, 1));
      return;
    }
    if (currentStep === 4 && (!city.trim() || !address.trim())) {
      return setStepError({
        message: t("errors.cityAddress"),
        fields: [!city.trim() && "city", !address.trim() && "street"].filter(
          Boolean,
        ) as string[],
      });
    }
    if (currentStep === 4 && !isMapLink(locationUrl)) {
      return setStepError({ message: t("errors.locationUrl"), fields: ["locationUrl"] });
    }
    if (currentStep === 5) {
      const problem = attributesProblem(vertical, attrs);
      if (problem) return setStepError({ message: tOnb(`attributes.errors.${problem.key}`), fields: problem.fields });
    }
    if (currentStep === 7 && photos.length < MIN_LISTING_PHOTOS) {
      return setStepError({ message: t("errors.minPhotos"), fields: ["photos"] });
    }
    if (currentStep === 8 && !title.trim()) {
      return setStepError({ message: t("errors.title"), fields: ["title"] });
    }
    if (currentStep === 9 && !description.trim()) {
      return setStepError({ message: t("errors.description"), fields: ["description"] });
    }
    setCurrentStep((prev) => nextListingStep(prev, 1));
  };

  /** Footer "Back": previous step, or back to the host-type chooser from an org flow's first step. */
  const orgStep = isHotelFlow
    ? hotelStep
    : isHostelFlow
      ? hostelStep
      : isAgencyFlow
        ? agencyStep
        : isSoloFlow
          ? soloStep
          : 0;
  // Create mode: the listing wizard starts at step 2 (no intro), back from there returns to the offer cards.
  const backToChooser = (isOrgFlow && orgStep <= 1) || (isCreate && !isOrgFlow && currentStep <= 2);
  const handleBack = () => {
    if (backToChooser) {
      setActiveFlow("none");
      setCurrentStep(0);
    } else if (isSoloFlow) setSoloStep((prev) => Math.max(1, prev - 1));
    else if (isHotelFlow) setHotelStep((prev) => nextOrgStep(prev, -1));
    else if (isHostelFlow) setHostelStep((prev) => nextOrgStep(prev, -1));
    else if (isAgencyFlow) setAgencyStep((prev) => prev - 1);
    else setCurrentStep((prev) => nextListingStep(prev, -1));
  };

  /** Create mode: the host picked what to create (only offers the workspace may publish are shown). */
  const handleSelectOffer = (offer: HostOffer) => {
    if (offer === "trip") {
      router.push("/host/agency/trips/new");
      return;
    }
    if (offer === "hotel") {
      setActiveFlow(workspaceType === "hostel" ? "hostel" : "hotel");
      setHotelStep(1);
      setHostelStep(1);
      return;
    }
    if (offer !== vertical) {
      setVertical(offer);
      setCategory(defaultCategoryFor(offer));
    }
    setActiveFlow("individual");
    setCurrentStep(2);
  };

  const handleSelectHostType = (kind: HostKind) => {
    setHostType(kind);
    if (kind === "individual") {
      // An approved solo host creates listings from host mode.
      if (soloApplication?.status === "approved") {
        router.push("/host/listings/new");
        return;
      }
      // Solo hosts send their identity first; listings come once BLADUS approved the account.
      setActiveFlow("solo");
      setSoloStep(1);
      return;
    }
    setActiveFlow(kind);
    if (kind === "agency") setAgencyStep(1);
    if (kind === "hotel") setHotelStep(1);
    if (kind === "hostel") setHostelStep(1);
  };

  // Calculate Progress Percentage dynamically from configured active steps
  const activeStepsCount = Math.max(
    configuredSteps.filter((s) => s.isActive).length,
    1,
  );

  const currentStepNumber = isOrgFlow ? orgShown(orgStep) : currentStep;
  const isChoosingHostType = currentStep === 0 && !isOrgFlow;
  const isIndividualStep = (n: number) => currentStep === n && !isOrgFlow;

  const progressPercent = isChoosingHostType
    ? 0
    : Math.min(100, Math.round((currentStepNumber / (isSoloFlow ? SOLO_STEPS : isAgencyFlow ? AGENCY_STEPS : activeStepsCount)) * 100));

  // Direction-aware step transitions: forward slides in from the reading end, back from the start.
  const position = isChoosingHostType ? 0 : currentStepNumber;
  const [stepNav, setStepNav] = useState<{ pos: number; dir: 1 | -1 }>({ pos: position, dir: 1 });
  if (stepNav.pos !== position) setStepNav({ pos: position, dir: position > stepNav.pos ? 1 : -1 });
  const direction = stepNav.pos !== position ? (position > stepNav.pos ? 1 : -1) : stepNav.dir;

  /*
   * Browser history: every step is its own entry (/become-a-host#agency-2,
   * /host/listings/new#5), so the browser Back button goes to the previous
   * step instead of leaving the flow. Leaving happens only from the first
   * entry (Back past it) or through the explicit exit button.
   *
   * The step lives in the URL fragment, never in the path or the query: a server
   * action (registering re-issues the session) refreshes the current page, and a
   * path or query the router did not render itself made Next.js remount the flow,
   * which emptied every answer and the success screen. Old links with the step in
   * the path (/become-a-host/agency-3) or the query (?step=5) still open that step.
   */
  const historyKey = isChoosingHostType
    ? "0"
    : isOrgFlow
      ? `${isSoloFlow ? "individual" : activeFlow}${orgStep > 1 ? `-${orgStep}` : ""}`
      : String(currentStep);
  const historyUrl = (key: string) => {
    const url = new URL(window.location.href);
    url.hash = key === "0" ? "" : key;
    return `${url.pathname}${url.search}${url.hash}`;
  };
  const applyHistoryKey = (key: string) => {
    const { flow, step } = parseStepKey(key, isCreate);
    setActiveFlow(flow);
    if (flow === "none") setCurrentStep(0);
    else if (flow === "individual") setCurrentStep(Math.max(isCreate ? 2 : 1, step));
    else if (flow === "solo") setSoloStep(Math.min(SOLO_STEPS, step));
    else if (flow === "agency") setAgencyStep(Math.min(AGENCY_STEPS, step));
    else if (flow === "hotel") setHotelStep(Math.min(HOTEL_STEPS, step));
    else if (flow === "hostel") setHostelStep(Math.min(HOSTEL_STEPS, step));
  };
  const historyReady = useRef(false);
  const fromPopState = useRef(false);
  useEffect(() => {
    if (completed) return;
    const state = { bhStep: historyKey };
    if (!historyReady.current || replaceNextHistory.current) {
      historyReady.current = true;
      replaceNextHistory.current = false;
      window.history.replaceState(state, "", historyUrl(historyKey));
      return;
    }
    if (fromPopState.current) {
      fromPopState.current = false;
      return;
    }
    if ((window.history.state as { bhStep?: string } | null)?.bhStep === historyKey) return;
    window.history.pushState(state, "", historyUrl(historyKey));
    // historyUrl/isCreate are stable for the life of the flow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyKey, completed]);
  // A step in the fragment (reload, shared link) wins over the one in the path or query.
  useEffect(() => {
    const fromHash = decodeURIComponent(window.location.hash.replace(/^#/, ""));
    if (!fromHash || fromHash === "0") return;
    const { flow } = parseStepKey(fromHash, isCreate);
    if (flow === "none") return;
    replaceNextHistory.current = true;
    applyHistoryKey(fromHash);
    // Once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const key = (event.state as { bhStep?: unknown } | null)?.bhStep;
      if (typeof key !== "string") return; // an entry outside the flow: the router leaves the page
      fromPopState.current = true;
      setIsExitDialogOpen(false);
      applyHistoryKey(key);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
    // Registered once; the setters are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Display helpers -------------------------------------------------- */
  const wilayaLabel = (value: string) => {
    const w = WILAYAS.find((item) => item.value === value);
    return w ? t(`wilayas.${w.id}`) : value;
  };
  const categoryLabel = (value: string) => {
    if (vertical === "experience") return experienceTypeLabel(experienceType, locale) || t("verticals.experience");
    const c = CATEGORIES.find((item) => item.value === value);
    return c ? t(`categories.${c.id}`) : value;
  };
  /** Homes, or vehicles: the grid only offers categories of the chosen vertical in create mode. */
  const categoryChoices = isCreate ? CATEGORIES.filter((c) => c.vertical === vertical) : CATEGORIES;
  /** Capacity facts shown in previews: homes list rooms, vehicles and experiences only people. */
  const capacityFacts =
    vertical === "home"
      ? [
          t("counts.guests", { count: guestCount }),
          t("counts.bedrooms", { count: bedroomCount }),
          t("counts.beds", { count: bedsCount }),
          t("counts.bathrooms", { count: bathroomCount }),
        ]
      : [t("counts.guests", { count: guestCount })];
  // The listing wizard can run for an agency (experiences) in create mode: show that workspace's rate.
  const commissionRate = DEFAULT_COMMISSION_RATES[isCreate ? workspaceType : "individual"];
  const commission = Math.round(
    (price * commissionRate) / 100,
  );
  const payout = Math.round(
    (price * (100 - commissionRate)) / 100,
  );
  const lang = (["en", "fr", "ar"].includes(locale) ? locale : "en") as
    | "en"
    | "fr"
    | "ar";

  const flowBadge = isCreate
    ? t("create.badge")
    : isSoloFlow
      ? tOnb("solo.badge")
      : isHotelFlow
    ? t("header.hotel")
    : isHostelFlow
      ? t("header.hostel")
      : isAgencyFlow
        ? t("header.agency")
        : t("header.becomeHost");

  /* Wizard chrome ---------------------------------------------------- */
  const flowTotal = isHotelFlow
    ? hotelTotal
    : isHostelFlow
      ? hostelTotal
      : isAgencyFlow
        ? AGENCY_STEPS
        : isSoloFlow
          ? SOLO_STEPS
          : activeStepsCount;
  const stepLabel = t("step", { current: currentStepNumber, total: flowTotal });

  const stepKey = isChoosingHostType ? "choose" : `${activeFlow}-${currentStepNumber}`;
  // A new step starts at the top: after a long step (photos) the next, shorter one
  // would otherwise sit above the screen, with only the sticky preview visible.
  const firstStepRender = useRef(true);
  useEffect(() => {
    if (firstStepRender.current) {
      firstStepRender.current = false;
      return;
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [stepKey]);
  const mirror = isRtl ? -1 : 1;
  const stepVariants: Variants = {
    enter: (d: number) => ({ opacity: 0, x: d * mirror * 36 }),
    center: { opacity: 1, x: 0, transition: { duration: dur.slow, ease: ease.out } },
    exit: (d: number) => ({ opacity: 0, x: -d * mirror * 24, transition: { duration: dur.fast, ease: ease.standard } }),
  };

  // Live preview beside the form (lg+) while the host is filling in details.
  const showPreview =
    !completed &&
    ((activeFlow === "individual" && currentStep >= 2 && currentStep <= 11) ||
      (isHotelFlow && hotelStep <= 6) ||
      (isHostelFlow && hostelStep <= 6));

  const unitLabel = t(`units.${vertical}`);
  const previewCard = isHotelFlow ? (
    <LivePreviewCard
      photo={hotelPhotos[0]}
      badge={t("header.hotel")}
      title={hotelName.trim() || t("preview.hotelPlaceholder")}
      kicker={t("review.location", { city: hotelCity, wilaya: wilayaLabel(hotelWilaya) })}
      extra={
        <span className="flex items-center gap-2 text-meta text-primary-600">
          <StarRow count={hotelStarRating} />
          <span>{t("hotel.review.rooms", { count: hotelTotalRooms })}</span>
        </span>
      }
    />
  ) : isHostelFlow ? (
    <LivePreviewCard
      photo={hostelPhotos[0]}
      badge={t("header.hostel")}
      title={hostelName.trim() || t("preview.hostelPlaceholder")}
      kicker={t("review.location", { city: hostelCity, wilaya: wilayaLabel(hostelWilaya) })}
      extra={<span className="text-meta text-primary-600">{t("preview.beds", { count: hostelTotalBeds })}</span>}
    />
  ) : (
    <LivePreviewCard
      photo={photos[0]}
      badge={categoryLabel(category)}
      title={title.trim() || t("preview.titlePlaceholder")}
      kicker={t("review.location", { city, wilaya: wilayaLabel(wilaya) })}
      extra={
        <span className="block space-y-0.5">
          <span className="block text-meta text-primary-600">{capacityFacts.slice(0, 2).join(" · ")}</span>
          <span className="block pt-1 text-[0.9375rem] text-primary-900">
            <span className="font-semibold tabular-nums">{formatDzd(price, locale)}</span>{" "}
            <span className="text-primary-600">{unitLabel}</span>
          </span>
        </span>
      }
    />
  );

  /* Footer actions ---------------------------------------------------- */
  const nextButton = (id: string) => (
    <Button
      type="button"
      id={id}
      onClick={handleNext}
      size="lg"
      trailingIcon={<BrandChevronRightIcon size={18} aria-hidden="true" className="rtl:rotate-180" />}
    >
      {tCommon("next")}
    </Button>
  );
  const submitButton = (id: string, onClick: () => void, busyLabel: string, label: string) => (
    <Button type="button" id={id} size="lg" loading={isSubmitting} aria-busy={isSubmitting} onClick={onClick}>
      {isSubmitting ? busyLabel : label}
    </Button>
  );
  /**
   * Create mode, last step (review summary): nothing is sent to review on its
   * own. "Save as draft" keeps it in the host's listings; "Confirm and submit"
   * is the explicit go-ahead that sends it to the BLADUS team.
   */
  const confirmButtons = (idPrefix: string, run: () => Promise<void> | void) => (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Button
        type="button"
        id={`${idPrefix}-save-draft-btn`}
        variant="secondary"
        size="lg"
        disabled={isSubmitting}
        onClick={() => {
          confirmRef.current = false;
          void run();
        }}
      >
        {tOnb("create.saveDraft")}
      </Button>
      <Button
        type="button"
        id={`${idPrefix}-confirm-submit-btn`}
        size="lg"
        loading={isSubmitting}
        aria-busy={isSubmitting}
        onClick={() => {
          confirmRef.current = true;
          void run();
        }}
      >
        {isSubmitting ? t("review.publishing") : tOnb("create.confirmSubmit")}
      </Button>
    </div>
  );

  const primaryAction = (() => {
    if (isHotelFlow) {
      return hotelStep < HOTEL_STEPS
        ? nextButton("hotel-next-btn")
        : isCreate
          ? confirmButtons("hotel", handleRegisterHotel)
          : submitButton("hotel-register-footer-btn", handleRegisterHotel, t("hotel.registering"), t("hotel.register"));
    }
    if (isHostelFlow) {
      return hostelStep < HOSTEL_STEPS
        ? nextButton("hostel-next-btn")
        : isCreate
          ? confirmButtons("hostel", handleRegisterHostel)
          : submitButton("hostel-register-footer-btn", handleRegisterHostel, t("hostel.registering"), t("hostel.register"));
    }
    if (isAgencyFlow) {
      return agencyStep < AGENCY_STEPS
        ? nextButton("agency-next-btn")
        : submitButton("agency-register-footer-btn", handleRegisterAgency, tAgency("creatingAgency"), tAgency("createAgency"));
    }
    if (isSoloFlow) {
      return soloStep < SOLO_STEPS
        ? nextButton("solo-next-btn")
        : submitButton("solo-submit-btn", handleSubmitSolo, tOnb("solo.sending"), tOnb("solo.send"));
    }
    if (currentStep === 1)
      return (
        <Button type="button" id="get-started-btn" size="lg" onClick={() => setCurrentStep(2)}>
          {t("intro.getStarted")}
        </Button>
      );
    if (currentStep > 1 && currentStep < 12) return nextButton("individual-next-btn");
    if (currentStep === 12) return confirmButtons("individual", handlePublishListing);
    return null;
  })();

  return (
    <div className="flex min-h-[100dvh] flex-col bg-darnaBg">
      {/* Top bar + progress */}
      <header className="glass sticky top-0 z-header border-b border-primary/[0.08]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Link href={isCreate ? "/host/listings" : "/"} className={cn("flex shrink-0 items-center rounded-xl", focusRing)}>
              <Image
                src="/assets/logo-horizontal.png"
                alt={t("header.logoAlt")}
                width={120}
                height={38}
                priority
                className="h-7 w-auto object-contain sm:h-8"
              />
            </Link>
            <Badge tone="sand" size="md" className="hidden sm:inline-flex">
              {flowBadge}
            </Badge>
          </div>
          {!completed && (
            <Button type="button" variant="tertiary" size="sm" onClick={handleHeaderExitClick}>
              {isCreate ? t("create.exit") : t("saveAndExit")}
            </Button>
          )}
        </div>
        {!isChoosingHostType && !completed && (
          <div className="mx-auto max-w-6xl px-4 pb-3 sm:px-6 lg:px-8">
            <ProgressBar value={progressPercent} label={stepLabel} showLabel showValue size="sm" />
          </div>
        )}
      </header>

      {/* Main form content */}
      <main
        ref={mainRef}
        className={cn(
          "mx-auto w-full max-w-6xl flex-1 px-4 pt-8 sm:px-6 sm:pt-12 lg:px-8",
          completed ? "pb-16" : "pb-36 sm:pb-40",
        )}
      >
        {completed ? (
          <div className="mx-auto flex max-w-xl flex-col items-center py-10 sm:py-16">
            <SuccessCelebration
              title={<span className="block font-serif text-display-md font-normal text-primary-900">{completed}</span>}
              description={
                <span className="block text-body-lg text-primary-600">
                  {completedNote ??
                    (agencyNextSteps ? t("agencyNext.body") : isCreate ? t("create.redirecting") : t("complete.redirecting"))}
                </span>
              }
              actions={
                agencyNextSteps ? (
                  <div className="flex flex-col items-center gap-3">
                    <p className="text-body text-primary-700">{t("agencyNext.lead")}</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button type="button" size="lg" onClick={() => goTo("/host/listings/new?offer=experience")}>
                        {t("agencyNext.experience")}
                      </Button>
                      <Button type="button" size="lg" variant="secondary" onClick={() => goTo("/host/agency/trips/new")}>
                        {t("agencyNext.trip")}
                      </Button>
                    </div>
                    <Button type="button" variant="ghost" size="md" onClick={goToWorkspace}>
                      {t("complete.cta")}
                    </Button>
                    {sendingAgencyDocs && (
                      <p role="status" aria-live="polite" className="mt-4 text-body font-semibold text-primary-800">
                        {tAgency("docs.sending")}
                      </p>
                    )}
                    {agencyAccountId && (
                      <div className="mt-6 w-full rounded-3xl border border-primary/[0.08] bg-white p-5 text-start shadow-e1 sm:p-6">
                        <HostDocumentsPanel
                          hostAccountId={agencyAccountId}
                          required={AGENCY_DOCUMENTS.map((docType) => ({ docType, status: "missing" as const }))}
                          canEdit
                          docLabel={(docType) => tSettings(`account.docs.${docType}`)}
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <Button type="button" size="lg" onClick={goToWorkspace}>
                    {isCreate ? t("create.done") : t("complete.cta")}
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <div
            className={cn(
              "grid gap-10",
              showPreview && "lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-14",
            )}
          >
            <div className="min-w-0">
              <AnimatePresence mode="wait" initial={false} custom={direction}>
                <m.div key={stepKey} custom={direction} variants={stepVariants} initial="enter" animate="center" exit="exit">
                  {/* STEP 0: 4-WAY HOST-TYPE SELECTION (Section 2) */}
                  {isChoosingHostType &&
                    (isCreate ? (
                      <OfferTypeStep offers={createOffers} hostType={workspaceType} onSelect={handleSelectOffer} />
                    ) : (
                      <HostTypeStep onSelect={handleSelectHostType} />
                    ))}

                  {/* INDIVIDUAL FLOW: STEP 1 - INTRO */}
                  {isIndividualStep(1) && (
                    <div className="mx-auto grid max-w-5xl items-center gap-10 lg:grid-cols-[1fr_0.75fr]">
                      <div className="space-y-8">
                        <StepHeader
                          level={1}
                          size="lg"
                          eyebrow={t("intro.eyebrow")}
                          title={t("intro.title")}
                          subtitle={t("intro.subtitle")}
                        />
                        <ol className="space-y-3">
                          {([1, 2, 3] as const).map((n) => (
                            <li key={n} className="flex items-start gap-4 rounded-2xl bg-white p-5 shadow-e1">
                              <span
                                aria-hidden="true"
                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tertiary-100 font-serif text-title text-primary-900"
                              >
                                {n}
                              </span>
                              <div>
                                <div className="text-title text-primary-900">{t(`intro.step${n}Title`)}</div>
                                <div className="mt-0.5 text-body text-primary-600">{t(`intro.step${n}Desc`)}</div>
                              </div>
                            </li>
                          ))}
                        </ol>
                      </div>
                      <div className="mx-auto hidden w-full max-w-xs lg:block">
                        <ArchImage
                          src={`${imagery.riadCourtyard}?auto=format&fit=crop&w=900&q=80`}
                          alt={t("intro.imageAlt")}
                          sizes="(min-width: 1024px) 640px, 0px"
                        />
                      </div>
                    </div>
                  )}

                  {/* INDIVIDUAL FLOW: STEP 2 - PROPERTY TYPE / CATEGORY */}
                  {isIndividualStep(2) && vertical === "experience" && (
                    <div className="space-y-8">
                      <StepHeader title={t("experienceType.title")} subtitle={t("experienceType.subtitle")} />
                      <div
                        className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4"
                        role="group"
                        aria-label={t("experienceType.label")}
                        aria-describedby={invalid("experienceType") ? STEP_ERROR_ID : undefined}
                      >
                        {EXPERIENCE_TYPES.map((id) => {
                          const Icon = EXPERIENCE_TYPE_ICONS[id];
                          return (
                            <ChoiceCard
                              key={id}
                              size="sm"
                              selected={experienceType === id}
                              onSelect={() => {
                                setExperienceType(id);
                                setCategory(EXPERIENCE_TYPE_LABELS[id].en);
                              }}
                              icon={<Icon size={22} aria-hidden="true" />}
                              title={<span className="text-body font-semibold">{experienceTypeLabel(id, locale)}</span>}
                            />
                          );
                        })}
                      </div>
                      {renderDynamicFieldsForStep("category_vertical")}
                    </div>
                  )}

                  {isIndividualStep(2) && vertical !== "experience" && (
                    <div className="space-y-8">
                      <StepHeader
                        title={vertical === "vehicle" && isCreate ? t("vehicleCategory.title") : t("step1Title")}
                        subtitle={vertical === "vehicle" && isCreate ? t("vehicleCategory.subtitle") : t("step1Subtitle")}
                      />
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                        {categoryChoices.map((item) => {
                          const Icon = item.icon;
                          return (
                            <ChoiceCard
                              key={item.id}
                              size="sm"
                              selected={category === item.value}
                              onSelect={() => {
                                setCategory(item.value);
                                setVertical(item.vertical);
                              }}
                              icon={<Icon size={22} aria-hidden="true" />}
                              title={<span className="text-body font-semibold">{t(`categories.${item.id}`)}</span>}
                              description={t(`verticals.${item.vertical}`)}
                            />
                          );
                        })}
                      </div>
                      {renderDynamicFieldsForStep("category_vertical")}
                    </div>
                  )}

                  {/* INDIVIDUAL FLOW: STEP 3 - PLACEMENT */}
                  {isIndividualStep(3) && (
                    <div className="space-y-8">
                      <StepHeader title={t("placement.title")} subtitle={t("placement.subtitle")} />
                      <RadioGroup
                        legend={t("placement.title")}
                        hideLegend
                        name="placement"
                        appearance="card"
                        value={placement}
                        onChange={setPlacement}
                        options={(["entire", "private", "shared"] as const).map((id) => ({
                          value: id,
                          label: t(`placement.${id}.title`),
                          description: t(`placement.${id}.desc`),
                        }))}
                      />
                      {renderDynamicFieldsForStep("placement")}
                    </div>
                  )}

                  {/* LISTING WIZARD: STEP 4 (EXPERIENCES) - MEETING POINT AND TIMES */}
                  {isIndividualStep(4) && vertical === "experience" && (
                    <div className="space-y-8">
                      <StepHeader title={tOnb("meeting.title")} subtitle={tOnb("meeting.subtitle")} />
                      <div className="rounded-3xl bg-white p-5 shadow-e1 sm:p-6">
                        <ExperienceMeetingFields idPrefix="experience" value={meeting} onChange={updateMeeting} invalid={invalid} />
                      </div>
                      {renderDynamicFieldsForStep("location")}
                    </div>
                  )}

                  {/* INDIVIDUAL FLOW: STEP 4 - LOCATION & MAP PIN */}
                  {isIndividualStep(4) && vertical !== "experience" && (
                    <div className="space-y-8">
                      <StepHeader title={t("step2Title")} subtitle={t("step2Subtitle")} />
                      <LocationFields
                        idPrefix="listing"
                        tone="white"
                        wilaya={wilaya}
                        onWilayaChange={(value, coords) => {
                          setWilaya(value);
                          setLatlng(coords);
                        }}
                        city={city}
                        onCityChange={setCity}
                        cityPlaceholder={t("cityPlaceholder")}
                        street={address}
                        onStreetChange={setAddress}
                        streetLabel={t("location.street")}
                        streetPlaceholder={t("location.streetPlaceholder")}
                        latlng={latlng}
                        invalidCity={invalid("city")}
                        invalidStreet={invalid("street")}
                        showMapLabel={false}
                      />
                      <GpsLocationField
                        id="listing-location-url"
                        value={locationUrl}
                        onChange={setLocationUrl}
                        onCoords={setLatlng}
                        invalid={invalid("locationUrl")}
                      />
                      {renderDynamicFieldsForStep("location")}
                    </div>
                  )}

                  {/* INDIVIDUAL FLOW: STEP 5 - CAPACITY BASICS */}
                  {isIndividualStep(5) && (
                    <div className="space-y-8">
                      <StepHeader title={t("step3Title")} subtitle={t("step3Subtitle")} />
                      <div className="divide-y divide-primary/[0.06] rounded-3xl bg-white px-5 shadow-e1 sm:px-6">
                        {(
                          [
                            [
                              "guests",
                              vertical === "experience"
                                ? "capacity.groupHint"
                                : vertical === "vehicle"
                                  ? "capacity.seatsHint"
                                  : "capacity.guestsHint",
                              guestCount,
                              setGuestCount,
                            ],
                            ["bedrooms", "capacity.bedroomsHint", bedroomCount, setBedroomCount],
                            ["beds", "capacity.bedsHint", bedsCount, setBedsCount],
                            ["bathrooms", "capacity.bathroomsHint", bathroomCount, setBathroomCount],
                            ["pets", "capacity.petsHint", maxPets, setMaxPets],
                          ] as const
                        )
                          .filter(([key]) => vertical === "home" || key === "guests")
                          .map(([key, hint, value, setter]) => (
                          <div key={key} className="py-4">
                            <Counter
                              title={t(key)}
                              subtitle={t(hint)}
                              value={value}
                              onChange={setter}
                              {...(key === "pets" ? { minValue: 0, maxValue: 10 } : {})}
                            />
                          </div>
                        ))}
                      </div>
                      {vertical === "home" && (
                      <p
                        aria-live="polite"
                        className="rounded-2xl bg-tertiary-100 px-4 py-3 text-center text-body font-medium text-primary-800"
                      >
                        {t("capacity.summary", {
                          guests: t("counts.guests", { count: guestCount }),
                          bedrooms: t("counts.bedrooms", { count: bedroomCount }),
                          beds: t("counts.beds", { count: bedsCount }),
                          bathrooms: t("counts.bathrooms", { count: bathroomCount }),
                        })}
                      </p>
                      )}
                      {isCreate && (
                        <ListingAttributesFields vertical={vertical} value={attrs} onChange={updateAttrs} invalid={invalid} />
                      )}
                      {renderDynamicFieldsForStep("capacity")}
                    </div>
                  )}

                  {/* INDIVIDUAL FLOW: STEP 6 - AMENITIES */}
                  {isIndividualStep(6) && (
                    <div className="space-y-8">
                      <StepHeader title={t("step4Title")} subtitle={t("step4Subtitle")} />
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                        {AMENITIES.map((amenity) => {
                          const Icon = amenity.icon;
                          const isChecked = selectedAmenities.includes(amenity.id);
                          return (
                            <ChoiceCard
                              key={amenity.id}
                              size="sm"
                              selected={isChecked}
                              onSelect={() =>
                                setSelectedAmenities((prev) =>
                                  isChecked ? prev.filter((id) => id !== amenity.id) : [...prev, amenity.id],
                                )
                              }
                              icon={<Icon size={22} aria-hidden="true" />}
                              title={<span className="text-body font-semibold">{t(`amenities.${amenity.id}`)}</span>}
                            />
                          );
                        })}
                      </div>
                      {renderDynamicFieldsForStep("amenities")}
                    </div>
                  )}

                  {/* INDIVIDUAL FLOW: STEP 7 - PHOTOS GALLERY */}
                  {isIndividualStep(7) && (
                    <div className="space-y-8">
                      <StepHeader title={t("photos.title")} subtitle={t("photos.subtitle")} />
                      <PhotoGalleryEditor
                        idPrefix="listing"
                        photos={photos}
                        onRemove={(index) => removePhoto(photos, index, setPhotos)}
                        onReorder={(from, to) => setPhotos((prev) => movePhoto(prev, from, to))}
                        urlValue={customPhotoUrl}
                        onUrlChange={setCustomPhotoUrl}
                        onAddUrl={() => addPhotoFromUrl(customPhotoUrl, setPhotos, () => setCustomPhotoUrl(""))}
                        onAddDroppedUrl={(url) => addPhotoFromUrl(url, setPhotos, () => undefined)}
                        onAddFiles={uploadIntoGallery(setPhotos)}
                        uploadStatus={galleryUploadStatus}
                        invalid={invalid("photos")}
                        presets={LISTING_PHOTO_PRESETS}
                        onAddPreset={(src) => setPhotos((prev) => [...prev, src])}
                      />
                      {renderDynamicFieldsForStep("photos")}
                    </div>
                  )}

                  {/* INDIVIDUAL FLOW: STEP 8 - TITLE */}
                  {isIndividualStep(8) && (
                    <div className="space-y-8">
                      <StepHeader title={t("titleStep.title")} subtitle={t("titleStep.subtitle")} />
                      <Textarea
                        id="listing-title"
                        label={t("titleStep.label")}
                        rows={2}
                        value={title}
                        maxLength={60}
                        showCount
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder={t("titlePlaceholder")}
                        helper={t("titleStep.tip")}
                        aria-invalid={invalid("title") || undefined}
                        aria-describedby={invalid("title") ? STEP_ERROR_ID : undefined}
                        className="min-h-[6rem] text-title"
                      />
                      <div className="space-y-3" role="group" aria-labelledby="title-ideas">
                        <p id="title-ideas" className="text-meta font-semibold text-primary-800">
                          {t("titleStep.ideas")}
                        </p>
                        <div className="flex flex-col gap-2">
                          {(["chenoua", "casbah", "tassili"] as const).map((key) => {
                            const suggestion = t(`titleStep.suggestions.${key}`);
                            const active = title === suggestion;
                            return (
                              <button
                                key={key}
                                type="button"
                                onClick={() => setTitle(suggestion)}
                                aria-pressed={active}
                                className={cn(
                                  "flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 text-start text-body text-primary-800 shadow-e1",
                                  "transition-[box-shadow,transform] duration-base ease-out hover:-translate-y-0.5 hover:shadow-e2",
                                  active && "ring-2 ring-primary-800",
                                  focusRing,
                                )}
                              >
                                <span>&ldquo;{suggestion}&rdquo;</span>
                                <BrandSparklesIcon size={16} aria-hidden="true" className="shrink-0 text-accent-600" />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* INDIVIDUAL FLOW: STEP 9 - DESCRIPTION */}
                  {isIndividualStep(9) && (
                    <div className="space-y-8">
                      <StepHeader title={t("descriptionStep.title")} subtitle={t("descriptionStep.subtitle")} />
                      <Textarea
                        id="listing-description"
                        label={t("descriptionStep.label")}
                        rows={7}
                        value={description}
                        maxLength={500}
                        showCount
                        onChange={(e) => setDescription(e.target.value)}
                        aria-invalid={invalid("description") || undefined}
                        placeholder={t("descPlaceholder")}
                        helper={t("descriptionStep.tip")}
                      />
                      {renderDynamicFieldsForStep("title_description")}
                    </div>
                  )}

                  {/* INDIVIDUAL FLOW: STEP 10 - PRICING & EARNINGS ESTIMATE */}
                  {isIndividualStep(10) && (
                    <div className="space-y-8">
                      <StepHeader title={t("step7Title")} subtitle={t("step7Subtitle")} />
                      <div className="space-y-6 rounded-3xl bg-white p-6 text-center shadow-e1 sm:p-8">
                        <label htmlFor="listing-price" className="block text-meta font-semibold text-primary-700">
                          {t(`pricing.priceLabel.${vertical}`)}
                        </label>
                        <div className="flex items-baseline justify-center gap-3" dir="ltr">
                          <input
                            id="listing-price"
                            type="number"
                            inputMode="numeric"
                            step="500"
                            min={PRICE_MIN_DZD}
                            max={PRICE_MAX_DZD}
                            value={price}
                            onChange={(e) => setPrice(Number(e.target.value))}
                            aria-invalid={invalid("price") || undefined}
                            aria-describedby={`listing-price-preview${invalid("price") ? ` ${STEP_ERROR_ID}` : ""}`}
                            className={cn(
                              "w-52 rounded-none border-b-2 border-primary-800 bg-transparent text-center font-serif text-display-lg font-normal tabular-nums text-primary-900",
                              "focus:outline-none focus-visible:border-accent-600 aria-[invalid=true]:border-accent-700",
                            )}
                          />
                          <span className="text-title text-primary-600">{t("pricing.currency")}</span>
                        </div>
                        <div id="listing-price-preview" className="space-y-0.5 text-meta text-primary-600">
                          <p className="font-semibold text-primary-800">
                            {t("pricing.previewUnit", { amount: formatDzd(price, locale), unit: unitLabel })}
                          </p>
                          <p>{t("pricing.eurUnit", { amount: formatEur(convertDzdToEur(price), locale), unit: unitLabel })}</p>
                        </div>
                        <dl
                          aria-label={t("pricing.breakdown")}
                          className="divide-y divide-primary/[0.06] rounded-2xl bg-darnaBg px-5 py-4 text-start"
                        >
                          <ReviewRow label={t("pricing.base")}>
                            <AnimatedNumber value={price} format={(n) => formatDzd(n, locale)} />
                          </ReviewRow>
                          <ReviewRow
                            label={t("pricing.commission", { rate: commissionRate })}
                            valueClassName="text-accent-700"
                          >
                            <AnimatedNumber value={-commission} format={(n) => formatDzd(n, locale)} />
                          </ReviewRow>
                          <div className="flex items-baseline justify-between gap-4 pt-3">
                            <dt className="text-body font-semibold text-primary-900">{t("pricing.payout")}</dt>
                            <dd className="text-end">
                              <AnimatedNumber
                                value={payout}
                                format={(n) => formatDzd(n, locale)}
                                className="font-serif text-heading text-secondary-800"
                              />
                              <span className="block text-meta text-primary-500 tabular-nums">
                                {formatEur(convertDzdToEur(payout), locale)}
                              </span>
                            </dd>
                          </div>
                        </dl>
                      </div>
                      {renderDynamicFieldsForStep("pricing")}
                    </div>
                  )}

                  {/* INDIVIDUAL FLOW: STEP 11 - BOOKING SETTINGS */}
                  {isIndividualStep(11) && (
                    <div className="space-y-8">
                      <StepHeader title={t("booking.title")} subtitle={t("booking.subtitle")} />
                      <div className="rounded-3xl bg-white p-5 shadow-e1 sm:p-6">
                        <Switch
                          id="instant-book"
                          label={<span className="text-title text-primary-900">{t("booking.instantBook")}</span>}
                          description={t("booking.instantBookDesc")}
                          checked={instantBook}
                          onCheckedChange={setInstantBook}
                        />
                      </div>
                      <div className="space-y-3" role="group" aria-labelledby="cancellation-label">
                        <p id="cancellation-label" className="text-title text-primary-900">
                          {t("booking.cancellation")}
                        </p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          {(["flexible", "moderate", "strict"] as const).map((id) => (
                            <ChoiceCard
                              key={id}
                              size="sm"
                              selected={cancellationPolicy === id}
                              onSelect={() => setCancellationPolicy(id)}
                              title={<span className="text-body font-semibold">{t(`booking.${id}.label`)}</span>}
                              description={t(`booking.${id}.desc`)}
                            />
                          ))}
                        </div>
                      </div>
                      {renderDynamicFieldsForStep("approval_mode")}
                      {renderDynamicFieldsForStep("policies")}
                    </div>
                  )}

                  {/* INDIVIDUAL FLOW: STEP 12 - REVIEW & PUBLISH */}
                  {isIndividualStep(12) && (
                    <div className="mx-auto max-w-3xl space-y-8">
                      <StepHeader eyebrow={t("review.eyebrow")} title={t("reviewTitle")} subtitle={t("reviewSubtitle")} />
                      <article className="overflow-hidden rounded-3xl bg-white shadow-e3">
                        <div className="grid gap-1 sm:grid-cols-[2fr_1fr]">
                          <div className="relative aspect-[4/3] bg-tertiary-100 sm:aspect-auto sm:min-h-[18rem]">
                            <Image
                              src={photos[0] || "https://images.unsplash.com/photo-1552573033-b7bb437bf953?auto=format&fit=crop&w=1600&q=80"}
                              alt={title}
                              fill
                              sizes="(min-width: 768px) 520px, 100vw"
                              className="object-cover"
                            />
                            <span className="absolute start-3 top-3 rounded-full glass-light px-3 py-1 text-[0.6875rem] font-semibold text-primary-900 shadow-e1">
                              {categoryLabel(category)}
                            </span>
                          </div>
                          <div className="hidden grid-rows-2 gap-1 sm:grid">
                            {photos.slice(1, 3).map((src, i) => (
                              <div key={`${src}-${i}`} className="relative bg-tertiary-100">
                                <Image src={src} alt="" fill sizes="260px" className="object-cover" />
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="space-y-5 p-6 sm:p-8">
                          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                              <h3 className="font-serif text-heading font-normal text-primary-900">{title}</h3>
                              <p className="mt-1.5 flex items-center gap-1.5 text-meta text-primary-600">
                                <BrandPinIcon size={15} aria-hidden="true" className="text-secondary-600" />
                                <span>{t("review.location", { city, wilaya: wilayaLabel(wilaya) })}</span>
                              </p>
                            </div>
                            <div className="shrink-0 sm:text-end">
                              <div className="font-serif text-heading text-primary-900 tabular-nums">
                                {formatDzd(price, locale)}
                              </div>
                              <div className="text-meta text-primary-500">
                                {t("review.perUnit", { unit: unitLabel, eur: formatEur(convertDzdToEur(price), locale) })}
                              </div>
                            </div>
                          </div>
                          <ul className="flex flex-wrap gap-2">
                            {capacityFacts.map((label) => (
                              <li key={label}>
                                <Badge tone="neutral" size="md">
                                  {label}
                                </Badge>
                              </li>
                            ))}
                          </ul>
                          <p className="line-clamp-3 text-body text-primary-700">{description}</p>
                          {vertical === "experience" && (
                            <dl className="divide-y divide-primary/[0.06] rounded-2xl bg-darnaBg px-5 py-4">
                              <ReviewRow label={tOnb("meeting.reviewPlace")}>
                                {[meeting.address, meeting.place.communeName, meeting.place.wilayaName].filter(Boolean).join(", ") ||
                                  t("review.empty")}
                              </ReviewRow>
                              <ReviewRow label={tOnb("meeting.reviewTime")}>
                                <span dir="ltr">{`${meeting.startTime} - ${meeting.endTime}`}</span>
                              </ReviewRow>
                            </dl>
                          )}
                          <Notice icon={<BrandShieldIcon size={18} />} title={tOnb("create.confirmTitle")} tone="sand">
                            {tOnb("create.confirmBody")}
                          </Notice>
                          <div className="flex flex-wrap gap-2 border-t border-primary/[0.08] pt-4">
                            <Button type="button" variant="tertiary" size="sm" onClick={() => setCurrentStep(4)}>
                              {t("review.editLocation")}
                            </Button>
                            <Button type="button" variant="tertiary" size="sm" onClick={() => setCurrentStep(7)}>
                              {t("review.editPhotos", { count: photos.length })}
                            </Button>
                            <Button type="button" variant="tertiary" size="sm" onClick={() => setCurrentStep(10)}>
                              {t("review.editPrice")}
                            </Button>
                          </div>
                        </div>
                      </article>
                    </div>
                  )}

                  {/* SOLO HOST APPLICATION (identity first, approval before listings) */}
                  {isSoloFlow && (
                    <SoloApplicationSteps
                      step={soloStep}
                      form={soloForm}
                      onChange={updateSolo}
                      invalid={invalid}
                      onEdit={setSoloStep}
                      status={soloApplication?.status}
                      note={soloApplication?.note}
                      onIdFile={handleSoloIdFile}
                      idUpload={{ busy: idUpload.busy, progress: idUpload.progress }}
                    />
                  )}

                  {/* AGENCY REGISTRATION FLOW (Steps A1 - A5) */}
                  {isAgencyFlow && (
                    <div className="mx-auto max-w-2xl space-y-8">
                      {agencyStep === 1 && (
                        <>
                          <StepHeader
                            eyebrow={tAgency("eyebrow", { current: 1, total: AGENCY_STEPS })}
                            title={tAgency("step1Title")}
                          />
                          <div className={`space-y-4 ${cardClass}`}>
                            <TextField
                              id="agency-name"
                              label={tAgency("businessName")}
                              value={businessName}
                              onValueChange={setBusinessName}
                              placeholder={tAgency("businessNamePlaceholder")}
                              required
                              autoComplete="organization"
                              invalid={invalid("name")}
                            />
                          </div>
                        </>
                      )}

                      {agencyStep === 2 && (
                        <>
                          <StepHeader
                            eyebrow={tAgency("eyebrow", { current: 2, total: AGENCY_STEPS })}
                            title={tAgency("step2Title")}
                          />
                          <div className={`space-y-4 ${cardClass}`}>
                            <TextField
                              id="agency-reg"
                              label={tAgency("regNumber")}
                              value={regNumber}
                              onValueChange={setRegNumber}
                              placeholder={tAgency("regNumberPlaceholder")}
                              required
                              mono
                              invalid={invalid("reg")}
                            />
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              <TextField
                                id="agency-email"
                                type="email"
                                label={tAgency("contactEmail")}
                                value={businessEmail}
                                onValueChange={setBusinessEmail}
                                placeholder={tAgency("emailPlaceholder")}
                                required
                                autoComplete="email"
                                invalid={invalid("email")}
                              />
                              <TextField
                                id="agency-phone"
                                type="tel"
                                label={tAgency("contactPhone")}
                                value={businessPhone}
                                onValueChange={setBusinessPhone}
                                placeholder={tAgency("phonePlaceholder")}
                                required
                                autoComplete="tel"
                                dir="ltr"
                                invalid={invalid("phone")}
                              />
                            </div>
                            <TextField
                              id="agency-address"
                              label={tAgency("address")}
                              value={headquarters}
                              onValueChange={setHeadquarters}
                              placeholder={tAgency("addressPlaceholder")}
                              required
                              autoComplete="street-address"
                              invalid={invalid("address")}
                            />
                          </div>
                        </>
                      )}

                      {agencyStep === 3 && (
                        <>
                          <StepHeader
                            eyebrow={tAgency("eyebrow", { current: 3, total: AGENCY_STEPS })}
                            title={tAgency("docs.title")}
                            subtitle={tAgency("docs.subtitle")}
                          />
                          <div className={`space-y-4 ${cardClass}`}>
                            <input
                              ref={agencyDocInput}
                              type="file"
                              accept={DOCUMENT_ACCEPT}
                              className="sr-only"
                              tabIndex={-1}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                if (file) pickAgencyDoc(file);
                                else agencyDocTarget.current = null;
                              }}
                            />
                            <ul className="divide-y divide-primary/[0.08]">
                              {AGENCY_DOCUMENTS.map((docType) => {
                                const file = agencyDocFiles[docType];
                                return (
                                  <li
                                    key={docType}
                                    className={cn(
                                      "flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between",
                                      invalid(`doc_${docType}`) && "rounded-2xl bg-red-50/60 px-3",
                                    )}
                                  >
                                    <div className="min-w-0">
                                      <p className="text-body font-semibold text-primary-900">{tSettings(`account.docs.${docType}`)}</p>
                                      {file ? (
                                        <p className="mt-1 flex items-center gap-1.5 text-meta font-semibold text-olive-700">
                                          <BrandCheckCircleIcon size={16} aria-hidden="true" />
                                          <span className="truncate">{tAgency("docs.picked", { name: file.name })}</span>
                                        </p>
                                      ) : (
                                        <p className="mt-1 text-meta text-primary-500">{tUploads("documentTypes", { max: 10 })}</p>
                                      )}
                                    </div>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={file ? "secondary" : "primary"}
                                      leadingIcon={<BrandUploadIcon size={16} aria-hidden="true" />}
                                      onClick={() => {
                                        agencyDocTarget.current = docType;
                                        agencyDocInput.current?.click();
                                      }}
                                      className="self-start sm:self-auto"
                                    >
                                      {file ? tUploads("replace") : tUploads("chooseFile")}
                                    </Button>
                                  </li>
                                );
                              })}
                            </ul>
                            <Notice icon={<BrandShieldIcon size={18} />} title={tAgency("docs.privateTitle")} tone="ochre">
                              {tAgency("docs.privateBody")}
                            </Notice>
                          </div>
                        </>
                      )}

                      {agencyStep === 4 && (
                        <>
                          <StepHeader
                            eyebrow={tAgency("eyebrow", { current: 4, total: AGENCY_STEPS })}
                            title={tAgency("step3Title")}
                            subtitle={tAgency("step3Subtitle")}
                          />
                          <div className="grid grid-cols-2 gap-3 sm:gap-4" role="group" aria-label={tAgency("step3Title")}>
                            {TEAM_SIZES.map((size) => (
                              <ChoiceCard
                                key={size}
                                selected={teamSize === size}
                                onSelect={() => setTeamSize(size)}
                                icon={<BrandUsersIcon size={22} aria-hidden="true" />}
                                title={tAgency(`teamSizes.${size}`)}
                              />
                            ))}
                          </div>
                        </>
                      )}

                      {agencyStep === 5 && (
                        <>
                          <StepHeader
                            eyebrow={tAgency("eyebrow", { current: 5, total: AGENCY_STEPS })}
                            title={tAgency("step4Title")}
                            subtitle={tAgency("step4Subtitle")}
                          />
                          <TeamInvitesEditor
                            idPrefix="agency"
                            invites={teamInvites}
                            setInvites={setTeamInvites}
                            placeholder={tAgency("invitePlaceholder")}
                            managerLabel={t("team.roles.agencyManager")}
                            adminLabel={t("team.roles.agencyAdmin")}
                            addLabel={t("team.addTeammate")}
                          />
                        </>
                      )}

                      {agencyStep === 6 && (
                        <>
                          <StepHeader
                            eyebrow={tAgency("eyebrow", { current: 6, total: AGENCY_STEPS })}
                            title={tAgency("step5Title")}
                            subtitle={tAgency("step5Subtitle")}
                          />
                          <div className={`space-y-5 ${cardClass}`}>
                            <dl className="divide-y divide-primary/[0.06]">
                              <ReviewRow label={tAgency("review.name")}>{businessName || t("review.empty")}</ReviewRow>
                              <ReviewRow label={tAgency("review.license")}>{regNumber || t("review.empty")}</ReviewRow>
                              <ReviewRow label={tAgency("review.email")}>{businessEmail || t("review.empty")}</ReviewRow>
                              <ReviewRow label={tAgency("review.documents")}>
                                {tAgency("review.documentsCount", {
                                  count: AGENCY_DOCUMENTS.filter((d) => agencyDocFiles[d]).length,
                                  total: AGENCY_DOCUMENTS.length,
                                })}
                              </ReviewRow>
                            </dl>
                            <Notice icon={<BrandShieldIcon size={18} />} title={tAgency("verificationTitle")} tone="ochre">
                              {tAgency("verificationNotice")}
                            </Notice>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* HOTEL REGISTRATION FLOW (Steps H1 - H7) */}
                  {isHotelFlow && (
                    <div className={cn("space-y-8", hotelStep === 7 && "mx-auto max-w-2xl")}>
                      {hotelStep === 1 && (
                        <>
                          <StepHeader
                            eyebrow={t("hotel.s1.eyebrow", { current: orgShown(1), total: hotelTotal })}
                            title={t("hotel.s1.title")}
                            subtitle={t("hotel.s1.subtitle")}
                          />
                          <div className={`space-y-6 ${cardClass}`}>
                            <TextField
                              id="hotel-name"
                              label={t("hotel.name")}
                              value={hotelName}
                              onValueChange={setHotelName}
                              placeholder={t("hotel.namePlaceholder")}
                              autoComplete="organization"
                              invalid={invalid("name")}
                            />
                            <div>
                              <p id="hotel-stars-label" className={labelClass}>
                                {t("hotel.stars")}
                              </p>
                              <div
                                className="grid grid-cols-3 gap-2 sm:grid-cols-5"
                                role="group"
                                aria-labelledby="hotel-stars-label"
                              >
                                {[1, 2, 3, 4, 5].map((stars) => {
                                  const selected = hotelStarRating === stars;
                                  return (
                                    <button
                                      key={stars}
                                      type="button"
                                      aria-pressed={selected}
                                      onClick={() => setHotelStarRating(stars)}
                                      className={cn(
                                        "flex min-h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-2xl px-2 py-3",
                                        "transition-[box-shadow,transform,background-color] duration-base ease-out hover:-translate-y-0.5",
                                        selected
                                          ? "bg-primary-800 text-white shadow-e2"
                                          : "bg-darnaBg text-primary-800 hover:shadow-e1",
                                        focusRing,
                                      )}
                                    >
                                      <span className={selected ? "text-tertiary-300" : "text-accent-600"}>
                                        <StarRow count={stars} size={12} />
                                      </span>
                                      <span className="text-meta font-semibold">{t("hotel.starCount", { count: stars })}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </>
                      )}

                      {hotelStep === 2 && (
                        <>
                          <StepHeader
                            eyebrow={t("hotel.s2.eyebrow", { current: orgShown(2), total: hotelTotal })}
                            title={isCreate ? t("create.hotelDetailsTitle") : t("hotel.s2.title")}
                          />
                          <div className={`space-y-4 ${cardClass}`}>
                            {!isCreate && (
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              <TextField
                                id="hotel-reg"
                                label={t("org.commercialRegister")}
                                value={hotelRegNumber}
                                onValueChange={setHotelRegNumber}
                                placeholder={t("org.regPlaceholder")}
                                mono
                                invalid={invalid("reg")}
                              />
                              <TextField
                                id="hotel-tax"
                                label={t("org.taxId")}
                                value={hotelTaxId}
                                onValueChange={setHotelTaxId}
                                placeholder={t("org.taxIdPlaceholder")}
                                mono
                              />
                            </div>
                            )}
                            <div className="grid grid-cols-2 gap-4">
                              <TextField
                                id="hotel-checkin"
                                label={t("hotel.checkIn")}
                                value={checkInTime}
                                onValueChange={setCheckInTime}
                                placeholder="15:00"
                                dir="ltr"
                                mono
                              />
                              <TextField
                                id="hotel-checkout"
                                label={t("hotel.checkOut")}
                                value={checkOutTime}
                                onValueChange={setCheckOutTime}
                                placeholder="12:00"
                                dir="ltr"
                                mono
                              />
                            </div>
                            {!isCreate && (
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              <TextField
                                id="hotel-email"
                                type="email"
                                label={t("hotel.email")}
                                value={hotelEmail}
                                onValueChange={setHotelEmail}
                                placeholder={t("hotel.emailPlaceholder")}
                                autoComplete="email"
                                invalid={invalid("email")}
                              />
                              <TextField
                                id="hotel-phone"
                                type="tel"
                                label={t("hotel.phone")}
                                value={hotelPhone}
                                onValueChange={setHotelPhone}
                                placeholder={t("org.phonePlaceholder")}
                                autoComplete="tel"
                                dir="ltr"
                                mono
                                invalid={invalid("phone")}
                              />
                            </div>
                            )}
                            <div className="pt-2">
                              <p id="hotel-amenities-label" className={labelClass}>
                                {t("hotel.amenitiesLabel")}
                              </p>
                              <div className="flex flex-wrap gap-2" role="group" aria-labelledby="hotel-amenities-label">
                                {HOTEL_AMENITY_IDS.map((id) => {
                                  const isSelected = hotelAmenities.includes(id);
                                  return (
                                    <ToggleChip
                                      key={id}
                                      pressed={isSelected}
                                      onToggle={() =>
                                        setHotelAmenities((prev) =>
                                          isSelected ? prev.filter((a) => a !== id) : [...prev, id],
                                        )
                                      }
                                    >
                                      {t(`hotel.amenities.${id}`)}
                                    </ToggleChip>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </>
                      )}

                      {hotelStep === 3 && (
                        <>
                          <StepHeader
                            eyebrow={t("hotel.s3.eyebrow", { current: orgShown(3), total: hotelTotal })}
                            title={t("hotel.s3.title")}
                            subtitle={t("hotel.s3.subtitle")}
                          />
                          <div className={cardClass}>
                            <LocationFields
                              idPrefix="hotel"
                              tone="muted"
                              wilaya={hotelWilaya}
                              onWilayaChange={(value, coords) => {
                                setHotelWilaya(value);
                                setHotelLatlng(coords);
                              }}
                              city={hotelCity}
                              onCityChange={setHotelCity}
                              cityPlaceholder={t("hotel.cityPlaceholder")}
                              street={hotelAddress}
                              onStreetChange={setHotelAddress}
                              streetLabel={t("location.exactStreet")}
                              streetPlaceholder={t("hotel.streetPlaceholder")}
                              latlng={hotelLatlng}
                              invalidStreet={invalid("address")}
                            />
                          </div>
                        </>
                      )}

                      {hotelStep === 4 && (
                        <>
                          <StepHeader
                            eyebrow={t("hotel.s4.eyebrow", { current: orgShown(4), total: hotelTotal })}
                            title={t("photos.orgTitle")}
                            subtitle={t("photos.hotelSubtitle")}
                          />
                          <PhotoGalleryEditor
                            idPrefix="hotel"
                            photos={hotelPhotos}
                            onRemove={(index) => removePhoto(hotelPhotos, index, setHotelPhotos)}
                            onReorder={(from, to) => setHotelPhotos((prev) => movePhoto(prev, from, to))}
                            urlValue={hotelCustomPhotoUrl}
                            onUrlChange={setHotelCustomPhotoUrl}
                            onAddUrl={() =>
                              addPhotoFromUrl(hotelCustomPhotoUrl, setHotelPhotos, () => setHotelCustomPhotoUrl(""))
                            }
                            onAddDroppedUrl={(url) => addPhotoFromUrl(url, setHotelPhotos, () => undefined)}
                            onAddFiles={uploadIntoGallery(setHotelPhotos)}
                            uploadStatus={galleryUploadStatus}
                            presets={HOTEL_PHOTO_PRESETS}
                            onAddPreset={(src) => setHotelPhotos((prev) => [...prev, src])}
                            invalid={invalid("photos")}
                          />
                        </>
                      )}

                      {hotelStep === 5 && (
                        <>
                          <StepHeader
                            eyebrow={t("hotel.s5.eyebrow", { current: orgShown(5), total: hotelTotal })}
                            title={t("bookingMode.title")}
                          />
                          <BookingModeChooser
                            value={hotelBookingMode}
                            onChange={setHotelBookingMode}
                            instantTitle={t("bookingMode.instant")}
                            instantDesc={t("bookingMode.hotelInstantDesc")}
                            requestDesc={t("bookingMode.hotelRequestDesc")}
                          />
                        </>
                      )}

                      {hotelStep === 6 && (
                        <>
                          <StepHeader
                            eyebrow={t("hotel.s6.eyebrow", { current: orgShown(6), total: hotelTotal })}
                            title={t("hotel.s6.title")}
                            subtitle={t("hotel.s6.subtitle")}
                          />
                          <TeamInvitesEditor
                            idPrefix="hotel"
                            invites={hotelTeamInvites}
                            setInvites={setHotelTeamInvites}
                            placeholder={t("hotel.invitePlaceholder")}
                            managerLabel={t("team.roles.hotelManager")}
                            adminLabel={t("team.roles.hotelAdmin")}
                            addLabel={t("team.addHotelMember")}
                          />
                        </>
                      )}

                      {hotelStep === 7 && (
                        <>
                          <StepHeader
                            eyebrow={t("hotel.s7.eyebrow", { current: orgShown(7), total: hotelTotal })}
                            title={t("hotel.s7.title")}
                          />
                          <div className={`space-y-5 ${cardClass}`}>
                            <dl className="divide-y divide-primary/[0.06]">
                              <ReviewRow label={t("hotel.review.name")}>{hotelName || t("review.empty")}</ReviewRow>
                              <ReviewRow
                                label={t("hotel.review.classification")}
                                valueClassName="inline-flex items-center gap-2 text-primary-900"
                              >
                                <StarRow count={hotelStarRating} size={14} />
                                <span>{t("hotel.starCount", { count: hotelStarRating })}</span>
                              </ReviewRow>
                              <ReviewRow label={t("hotel.review.totalRooms")}>
                                {t("hotel.review.rooms", { count: hotelTotalRooms })}
                              </ReviewRow>
                              {!isCreate && (
                                <ReviewRow label={t("org.registerSummary")}>{hotelRegNumber || t("review.empty")}</ReviewRow>
                              )}
                              <ReviewRow label={t("org.bookingModeSummary")} valueClassName="text-secondary-800">
                                {t(`bookingMode.${hotelBookingMode}`)}
                              </ReviewRow>
                            </dl>
                            <Notice
                              icon={<BrandShieldIcon size={18} />}
                              title={isCreate ? t("create.propertyNotice.title") : t("hotel.notice.title")}
                              tone="olive"
                            >
                              {isCreate ? t("create.propertyNotice.body") : t("hotel.notice.body")}
                            </Notice>
                          </div>
                          {isCreate && (
                            <ListingAttributesFields vertical="hotel" value={attrs} onChange={updateAttrs} invalid={invalid} />
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* HOSTEL REGISTRATION FLOW (Steps B1 - B7) */}
                  {isHostelFlow && (
                    <div className={cn("space-y-8", hostelStep === 7 && "mx-auto max-w-2xl")}>
                      {hostelStep === 1 && (
                        <>
                          <StepHeader
                            eyebrow={t("hostel.s1.eyebrow", { current: orgShown(1), total: hostelTotal })}
                            title={t("hostel.s1.title")}
                            subtitle={t("hostel.s1.subtitle")}
                          />
                          <div className={`space-y-4 ${cardClass}`}>
                            <TextField
                              id="hostel-name"
                              label={t("hostel.name")}
                              value={hostelName}
                              onValueChange={setHostelName}
                              placeholder={t("hostel.namePlaceholder")}
                              autoComplete="organization"
                              invalid={invalid("name")}
                            />
                            <TextField
                              id="hostel-address-basic"
                              label={t("hostel.addressLabel")}
                              value={hostelAddress}
                              onValueChange={setHostelAddress}
                              placeholder={t("hostel.addressPlaceholder")}
                              autoComplete="street-address"
                            />
                          </div>
                        </>
                      )}

                      {hostelStep === 2 && (
                        <>
                          <StepHeader
                            eyebrow={t("hostel.s2.eyebrow", { current: orgShown(2), total: hostelTotal })}
                            title={isCreate ? t("create.hostelDetailsTitle") : t("hostel.s2.title")}
                          />
                          <div className={`space-y-4 ${cardClass}`}>
                            {!isCreate && (
                            <>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              <TextField
                                id="hostel-reg"
                                label={t("org.commercialRegister")}
                                value={hostelRegNumber}
                                onValueChange={setHostelRegNumber}
                                placeholder={t("hostel.regPlaceholder")}
                                mono
                                invalid={invalid("reg")}
                              />
                              <TextField
                                id="hostel-tax"
                                label={t("org.taxId")}
                                value={hostelTaxId}
                                onValueChange={setHostelTaxId}
                                placeholder={t("hostel.taxIdPlaceholder")}
                                mono
                              />
                            </div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              <TextField
                                id="hostel-email"
                                type="email"
                                label={t("hostel.email")}
                                value={hostelEmail}
                                onValueChange={setHostelEmail}
                                placeholder={t("hostel.emailPlaceholder")}
                                autoComplete="email"
                                invalid={invalid("email")}
                              />
                              <TextField
                                id="hostel-phone"
                                type="tel"
                                label={t("hostel.phone")}
                                value={hostelPhone}
                                onValueChange={setHostelPhone}
                                placeholder={t("hostel.phonePlaceholder")}
                                autoComplete="tel"
                                dir="ltr"
                                mono
                                invalid={invalid("phone")}
                              />
                            </div>
                            </>
                            )}
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              <TextField
                                id="hostel-curfew"
                                label={t("hostel.curfew")}
                                value={curfewPolicy}
                                onValueChange={setCurfewPolicy}
                                placeholder={t("hostel.curfewDefault")}
                              />
                              <TextField
                                id="hostel-age"
                                label={t("hostel.age")}
                                value={agePolicy}
                                onValueChange={setAgePolicy}
                                placeholder={t("hostel.ageDefault")}
                              />
                            </div>
                            <div className="pt-2">
                              <p id="hostel-facilities-label" className={labelClass}>
                                {t("hostel.facilitiesLabel")}
                              </p>
                              <div className="flex flex-wrap gap-2" role="group" aria-labelledby="hostel-facilities-label">
                                {HOSTEL_FACILITY_IDS.map((id) => {
                                  const isSelected = hostelFacilities.includes(id);
                                  return (
                                    <ToggleChip
                                      key={id}
                                      pressed={isSelected}
                                      onToggle={() =>
                                        setHostelFacilities((prev) =>
                                          isSelected ? prev.filter((f) => f !== id) : [...prev, id],
                                        )
                                      }
                                    >
                                      {t(`hostel.facilities.${id}`)}
                                    </ToggleChip>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </>
                      )}

                      {hostelStep === 3 && (
                        <>
                          <StepHeader
                            eyebrow={t("hostel.s3.eyebrow", { current: orgShown(3), total: hostelTotal })}
                            title={t("hostel.s3.title")}
                            subtitle={t("hostel.s3.subtitle")}
                          />
                          <div className={cardClass}>
                            <LocationFields
                              idPrefix="hostel"
                              tone="muted"
                              wilaya={hostelWilaya}
                              onWilayaChange={(value, coords) => {
                                setHostelWilaya(value);
                                setHostelLatlng(coords);
                              }}
                              city={hostelCity}
                              onCityChange={setHostelCity}
                              cityPlaceholder={t("hostel.cityPlaceholder")}
                              street={hostelAddress}
                              onStreetChange={setHostelAddress}
                              streetLabel={t("location.exactStreet")}
                              streetPlaceholder={t("hostel.streetPlaceholder")}
                              latlng={hostelLatlng}
                              invalidStreet={invalid("address")}
                            />
                          </div>
                        </>
                      )}

                      {hostelStep === 4 && (
                        <>
                          <StepHeader
                            eyebrow={t("hostel.s4.eyebrow", { current: orgShown(4), total: hostelTotal })}
                            title={t("photos.orgTitle")}
                            subtitle={t("photos.hostelSubtitle")}
                          />
                          <PhotoGalleryEditor
                            idPrefix="hostel"
                            photos={hostelPhotos}
                            onRemove={(index) => removePhoto(hostelPhotos, index, setHostelPhotos)}
                            onReorder={(from, to) => setHostelPhotos((prev) => movePhoto(prev, from, to))}
                            urlValue={hostelCustomPhotoUrl}
                            onUrlChange={setHostelCustomPhotoUrl}
                            onAddUrl={() =>
                              addPhotoFromUrl(hostelCustomPhotoUrl, setHostelPhotos, () => setHostelCustomPhotoUrl(""))
                            }
                            onAddDroppedUrl={(url) => addPhotoFromUrl(url, setHostelPhotos, () => undefined)}
                            onAddFiles={uploadIntoGallery(setHostelPhotos)}
                            uploadStatus={galleryUploadStatus}
                            presets={HOSTEL_PHOTO_PRESETS}
                            onAddPreset={(src) => setHostelPhotos((prev) => [...prev, src])}
                            invalid={invalid("photos")}
                          />
                        </>
                      )}

                      {hostelStep === 5 && (
                        <>
                          <StepHeader
                            eyebrow={t("hostel.s5.eyebrow", { current: orgShown(5), total: hostelTotal })}
                            title={t("bookingMode.title")}
                          />
                          <BookingModeChooser
                            value={hostelBookingMode}
                            onChange={setHostelBookingMode}
                            instantTitle={t("bookingMode.hostelInstant")}
                            instantDesc={t("bookingMode.hostelInstantDesc")}
                            requestDesc={t("bookingMode.hostelRequestDesc")}
                          />
                        </>
                      )}

                      {hostelStep === 6 && (
                        <>
                          <StepHeader
                            eyebrow={t("hostel.s6.eyebrow", { current: orgShown(6), total: hostelTotal })}
                            title={t("hostel.s6.title")}
                            subtitle={t("team.optional")}
                          />
                          <TeamInvitesEditor
                            idPrefix="hostel"
                            invites={hostelTeamInvites}
                            setInvites={setHostelTeamInvites}
                            placeholder={t("hostel.invitePlaceholder")}
                            managerLabel={t("team.roles.hostelManager")}
                            adminLabel={t("team.roles.hostelAdmin")}
                            addLabel={t("team.addCrewMember")}
                          />
                        </>
                      )}

                      {hostelStep === 7 && (
                        <>
                          <StepHeader
                            eyebrow={t("hostel.s7.eyebrow", { current: orgShown(7), total: hostelTotal })}
                            title={t("hostel.s7.title")}
                          />
                          <div className={`space-y-5 ${cardClass}`}>
                            <dl className="divide-y divide-primary/[0.06]">
                              <ReviewRow label={t("hostel.review.name")}>{hostelName || t("review.empty")}</ReviewRow>
                              <ReviewRow label={t("hostel.review.totalBeds")}>
                                {t("hostel.review.beds", {
                                  total: hostelTotalBeds,
                                  dorm: hostelDormBeds,
                                  private: hostelPrivateRooms,
                                })}
                              </ReviewRow>
                              <ReviewRow label={t("org.location")}>{hostelAddress || t("review.empty")}</ReviewRow>
                              {!isCreate && (
                                <ReviewRow label={t("org.registerSummary")}>{hostelRegNumber || t("review.empty")}</ReviewRow>
                              )}
                              <ReviewRow label={t("org.bookingModeSummary")} valueClassName="text-secondary-800">
                                {t(`bookingMode.${hostelBookingMode}`)}
                              </ReviewRow>
                            </dl>
                            <Notice
                              icon={<BrandShieldIcon size={18} />}
                              title={isCreate ? t("create.propertyNotice.title") : t("hostel.notice.title")}
                              tone="sand"
                            >
                              {isCreate ? t("create.propertyNotice.body") : t("hostel.notice.body")}
                            </Notice>
                          </div>
                          {isCreate && (
                            <ListingAttributesFields vertical="hostel" value={attrs} onChange={updateAttrs} invalid={invalid} />
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Dynamic Custom Step Renderer (for admin-created custom steps) */}
                  {configuredSteps.map((customStep, customIdx) => {
                    if (!customStep.id.startsWith("custom_step_") || !customStep.isActive) return null;
                    const isCustomActive = currentStepNumber === customIdx + 1;
                    if (!isCustomActive) return null;

                    return (
                      <div key={customStep.id} className="mx-auto max-w-2xl space-y-8">
                        <StepHeader
                          eyebrow={t("step", { current: customIdx + 1, total: activeStepsCount })}
                          title={customStep.title[lang] || customStep.title.en}
                          subtitle={customStep.description?.[lang] || customStep.description?.en}
                        />
                        <div className={cardClass}>
                          <DynamicStepFields
                            fields={customStep.fields}
                            values={customFieldsData}
                            onChange={(fieldId, val) => setCustomFieldsData((prev) => ({ ...prev, [fieldId]: val }))}
                          />
                        </div>
                      </div>
                    );
                  })}
                </m.div>
              </AnimatePresence>
            </div>

            {showPreview && (
              <aside aria-label={t("preview.eyebrow")} className="hidden lg:block">
                <div className="sticky top-36 space-y-3">
                  <p className="text-eyebrow uppercase text-secondary-700">{t("preview.eyebrow")}</p>
                  {previewCard}
                  <p className="text-meta text-primary-500">{t("preview.note")}</p>
                </div>
              </aside>
            )}
          </div>
        )}
      </main>

      {/* Sticky footer actions */}
      {!completed && !isChoosingHostType && (
        <footer className="glass sticky bottom-0 z-sticky border-t border-primary/[0.08] pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto max-w-6xl space-y-3 px-4 py-3 sm:px-6 lg:px-8">
            {/* Step validation summary (inputs reference it via aria-describedby) */}
            {stepError && (
              <p
                id={STEP_ERROR_ID}
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-accent-50 px-4 py-2.5 text-meta font-semibold text-accent-800"
              >
                <BrandAlertCircleIcon size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
                <span>{stepError.message}</span>
              </p>
            )}
            <div className="flex min-h-[3rem] items-center justify-between gap-3">
              <div className="min-w-0">
                {(isOrgFlow || currentStep > 0) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    onClick={handleBack}
                    leadingIcon={<BrandChevronLeftIcon size={18} aria-hidden="true" className="rtl:rotate-180" />}
                  >
                    {backToChooser ? (isCreate ? t("create.chooseOffer") : t("nav.chooseAccountType")) : tCommon("back")}
                  </Button>
                )}
              </div>
              <p className="hidden text-meta font-medium text-primary-600 sm:block" aria-live="polite">
                {stepLabel}
              </p>
              <div className="shrink-0">{primaryAction}</div>
            </div>
          </div>
        </footer>
      )}

      {/* Discard / Save & Exit 3-Button Confirm Dialog (create mode: leave without publishing) */}
      {isCreate ? (
        <ConfirmDialog
          isOpen={isExitDialogOpen}
          variant="destructive"
          title={t("create.exitTitle")}
          message={t("create.exitDesc")}
          cancelLabel={t("keepEditing")}
          confirmLabel={t("create.leave")}
          onCancel={() => setIsExitDialogOpen(false)}
          onConfirm={handleLeaveCreate}
        />
      ) : (
      <ConfirmDialog
        isOpen={isExitDialogOpen}
        variant="discard"
        title={t("exitModalTitle")}
        message={t("exitModalDesc")}
        cancelLabel={t("keepEditing")}
        discardLabel={t("discard")}
        saveAndExitLabel={t("saveAndExit")}
        onCancel={() => setIsExitDialogOpen(false)}
        onDiscard={handleExecuteDiscard}
        onSaveAndExit={handleExecuteSaveAndExit}
        onConfirm={handleExecuteSaveAndExit}
      />
      )}
    </div>
  );
}

/** Listing-card style preview (pilot ListingCarouselCard look) that updates as the host types. */
function LivePreviewCard({
  photo,
  badge,
  title,
  kicker,
  extra,
}: {
  photo?: string;
  badge: string;
  title: string;
  kicker: string;
  extra?: React.ReactNode;
}) {
  const [loaded, setLoaded] = useState<string | null>(null);
  return (
    <article className="rounded-3xl bg-white p-3 shadow-e2">
      <div className="relative aspect-[20/19] w-full overflow-hidden rounded-2xl bg-tertiary-100">
        {photo && (
          <Image
            key={photo}
            src={photo}
            alt=""
            fill
            sizes="360px"
            onLoad={() => setLoaded(photo)}
            className={cn(
              "object-cover transition-opacity duration-slow ease-out",
              loaded === photo ? "opacity-100" : "opacity-0",
            )}
          />
        )}
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-primary-900/25 to-transparent" />
        <span className="absolute start-3 top-3 max-w-[80%] truncate rounded-full glass-light px-2.5 py-1 text-[0.6875rem] font-semibold text-primary-900 shadow-e1">
          {badge}
        </span>
      </div>
      <div className="space-y-1 px-1.5 pb-2 pt-3.5">
        <h3 className="line-clamp-2 text-[0.9375rem] font-semibold leading-snug text-primary-900">{title}</h3>
        <p className="truncate text-meta text-primary-500">{kicker}</p>
        {extra && <div className="pt-1">{extra}</div>}
      </div>
    </article>
  );
}
