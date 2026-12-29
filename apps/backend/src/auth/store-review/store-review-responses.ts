import type {
  SimulatedResponseBuilder,
  SimulationContext,
} from "./store-review.decorator";

/**
 * Simulated bodies returned to a store-review account instead of running a
 * write. Each one has the shape its client caller reads, so the app never
 * crashes or shows an error; nothing is stored, so a later GET shows the data
 * unchanged.
 */

const asRecord = (body: unknown): Record<string, unknown> =>
  body !== null && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};

/** Credentials are never echoed back (change-password, account deletion…). */
const SECRET_KEY = /password|token|secret/i;

const echoOf = (body: unknown): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(asRecord(body)).filter(([key]) => !SECRET_KEY.test(key)),
  );

const iso = (d: Date): string => d.toISOString();

/**
 * Default: `{ success: true }` + an echo of the request body (credentials
 * stripped), with the route `:id` (or a fresh one) and timestamps. Fits every
 * caller that ignores the body or only checks it is present.
 */
export const genericSimulatedResponse: SimulatedResponseBuilder = (ctx) => ({
  ...echoOf(ctx.body),
  id: ctx.params.id ?? ctx.newId(),
  success: true,
  simulated: true,
  createdAt: iso(ctx.now),
  updatedAt: iso(ctx.now),
});

/** DELETE /notifications: the client reads `count`. */
export const simulatedDeleteCount: SimulatedResponseBuilder = () => ({
  count: 0,
  success: true,
  simulated: true,
});

const renewalRequest = (
  ctx: SimulationContext,
  id: string,
  status: "DRAFT" | "PENDING",
  documents: object[],
) => ({
  id,
  userId: ctx.userId,
  status,
  documents,
  createdAt: iso(ctx.now),
  updatedAt: iso(ctx.now),
  simulated: true,
});

/** Both documents the client requires before it enables "submit". */
const REQUIRED_RENEWAL_DOCUMENT_TYPES = [
  "MEDICAL_CERTIFICATE",
  "LICENSE_CERTIFICATE",
] as const;

const simulatedDocuments = (ctx: SimulationContext, requestId: string) =>
  REQUIRED_RENEWAL_DOCUMENT_TYPES.map((type) => ({
    id: ctx.newId(),
    requestId,
    type,
    filePath: "",
    createdAt: iso(ctx.now),
  }));

/** POST /licenses/renewal/start: an empty draft (client reads `documents`). */
export const simulatedRenewalStart: SimulatedResponseBuilder = (ctx) =>
  renewalRequest(ctx, ctx.newId(), "DRAFT", []);

/**
 * POST /licenses/renewal/:id/documents. Nothing is stored, so the response
 * cannot list the documents uploaded before: it reports both required ones as
 * received, which lets the reviewer go through to "submit".
 */
export const simulatedRenewalDocument: SimulatedResponseBuilder = (ctx) => {
  const id = ctx.params.id ?? ctx.newId();
  return renewalRequest(ctx, id, "DRAFT", simulatedDocuments(ctx, id));
};

/** POST /licenses/renewal/:id/submit: the request is now pending. */
export const simulatedRenewalSubmit: SimulatedResponseBuilder = (ctx) => {
  const id = ctx.params.id ?? ctx.newId();
  return renewalRequest(ctx, id, "PENDING", simulatedDocuments(ctx, id));
};

/** POST /licenses/claim: the proof now awaits a decision. */
export const simulatedLicenseClaim: SimulatedResponseBuilder = (ctx) => ({
  hasLicense: false,
  status: "PENDING",
  licenseNumber: asRecord(ctx.body).licenseNumber ?? null,
  submittedAt: iso(ctx.now),
  reviewedAt: null,
  rejectionReason: null,
  simulated: true,
});

/** POST /competitions/:id/checkin: the scanner renders user + registrations. */
export const simulatedCheckIn: SimulatedResponseBuilder = () => ({
  user: { firstName: "Licencié", lastName: "Démonstration" },
  registrations: [
    {
      event: "Démonstration",
      status: "SUCCESS",
      message: "Check-in simulé (compte de démonstration)",
    },
  ],
  simulated: true,
});

const VOLUNTEER_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * POST /competitions/:id/volunteer/token: the link is shown and copied. The
 * token is not stored, so the link does not open a real check-in session.
 */
export const simulatedVolunteerToken: SimulatedResponseBuilder = (ctx) => {
  const competitionId = ctx.params.id ?? "";
  const token = ctx.newId();
  const name = asRecord(ctx.body).name;
  return {
    id: ctx.newId(),
    token,
    competitionId,
    expiresAt: iso(new Date(ctx.now.getTime() + VOLUNTEER_TOKEN_TTL_MS)),
    name: typeof name === "string" && name.trim() ? name : "Bénévole",
    accessUrl: `https://ffd-connect.fr/volunteer/checkin?token=${token}&id=${competitionId}`,
    simulated: true,
  };
};

/** POST /clubs/me/partnerships: the client reads the suggestions. */
export const simulatedPartnership: SimulatedResponseBuilder = (ctx) => ({
  partnership: {
    ...echoOf(ctx.body),
    id: ctx.newId(),
    status: "ACTIVE",
    createdAt: iso(ctx.now),
    updatedAt: iso(ctx.now),
  },
  suggestedCategories: [],
  coupleAgeGroup: null,
  suggestedLevel: null,
  simulated: true,
});

/**
 * POST /partner-requests (#875): the shape the client reads, the number
 * echoed as typed, waiting for the partner.
 */
export const simulatedPartnerRequest: SimulatedResponseBuilder = (ctx) => {
  const { licenseNumber } = asRecord(ctx.body);
  return {
    id: ctx.newId(),
    partnerLicenseNumber:
      typeof licenseNumber === "string" ? licenseNumber : "",
    status: "PENDING_PARTNER",
    createdAt: iso(ctx.now),
    simulated: true,
  };
};

/** GET /partner-requests/me (#875): no request sent nor received. */
export const simulatedNoPartnerRequests: SimulatedResponseBuilder = () => ({
  sent: [],
  received: [],
});

/** Paginated read the store-review account may not do: an empty page. */
export const simulatedEmptyPage: SimulatedResponseBuilder = () => ({
  data: [],
  meta: { total: 0, skip: 0, take: 0, hasMore: false },
  simulated: true,
});

/** List read the store-review account may not do: empty. */
export const simulatedEmptyList: SimulatedResponseBuilder = () => [];

/**
 * Count read the store-review account may not do: 0, coherent with the empty
 * list it gets for the same data (the client reads `count`).
 */
export const simulatedZeroCount: SimulatedResponseBuilder = () => ({
  count: 0,
  simulated: true,
});

/** Someone else's career: nothing. */
export const simulatedEmptyCareer: SimulatedResponseBuilder = () => ({
  partnerships: [],
  registrations: [],
  results: [],
});

const asSeason = (ctx: SimulationContext): number =>
  Number(ctx.params.season) || ctx.now.getUTCFullYear();

/**
 * Membership campaign of the club (#647): read, nothing saved; written, the
 * plans echoed with an id each.
 */
export const simulatedMembershipCampaign: SimulatedResponseBuilder = (ctx) => {
  const { isOpen, plans } = asRecord(ctx.body);
  return {
    season: asSeason(ctx),
    isOpen: isOpen === true,
    plans: (Array.isArray(plans) ? plans : []).map((plan) => ({
      id: ctx.newId(),
      description: null,
      ...echoOf(plan),
    })),
    simulated: true,
  };
};

/** GET /club-memberships/campaigns/:season/members (#647): nobody. */
export const simulatedMembershipFollowUp: SimulatedResponseBuilder = () => ({
  counts: { members: 0, paid: 0, pendingPayment: 0, notRenewed: 0 },
  data: [],
  meta: { total: 0, skip: 0, take: 0, hasMore: false },
  simulated: true,
});

/** The club's announcements: none sent (#646). */
export const simulatedClubAnnouncements: SimulatedResponseBuilder = () => ({
  data: [],
  meta: { total: 0, skip: 0, take: 0, hasMore: false },
  memberCount: 0,
  remainingToday: 0,
  simulated: true,
});

/** An announcement a club just sent (#646). Nobody receives it. */
export const simulatedClubAnnouncement: SimulatedResponseBuilder = (ctx) => {
  const { id, title, body } = asRecord(ctx.body);
  return {
    id: typeof id === "string" ? id : ctx.newId(),
    title: typeof title === "string" ? title : "",
    body: typeof body === "string" ? body : "",
    recipientCount: 0,
    sentByName: null,
    createdAt: iso(ctx.now),
    simulated: true,
  };
};

/** A membership just chosen or recorded (#647). */
export const simulatedClubMembership: SimulatedResponseBuilder = (ctx) => {
  const { planId, paymentMethod, status } = asRecord(ctx.body);
  const isPaid = status === "PAID";
  return {
    id: ctx.newId(),
    planId: typeof planId === "string" ? planId : null,
    planLabel: "",
    amountCents: 0,
    status: isPaid ? "PAID" : "PENDING_PAYMENT",
    paymentMethod: typeof paymentMethod === "string" ? paymentMethod : "CASH",
    paidAt: isPaid ? iso(ctx.now) : null,
    createdAt: iso(ctx.now),
    simulated: true,
  };
};

/**
 * /partner-search/me (#8): the demo account never meets real dancers, so the
 * partner search says it needs a valid licence.
 */
export const simulatedPartnerSearch: SimulatedResponseBuilder = () => ({
  refusal: "NO_VALID_LICENCE",
  profile: null,
  simulated: true,
});

/** POST /partner-search/choices: never a mutual choice. */
export const simulatedPartnerChoice: SimulatedResponseBuilder = () => ({
  matchId: null,
  simulated: true,
});
