import { describe, expect, it } from "vitest";
import {
  ALL_ACTIONS,
  assertCan,
  can,
  NotFoundError,
  type Action,
  type PolicyUser,
} from "@/server/access/policy";

const ORG_A = "org-a";
const ORG_B = "org-b";
const OWNER_USER_ID = "user-participant";

const roles: Record<string, PolicyUser | null> = {
  ANONYMOUS: null,
  USER: {
    id: OWNER_USER_ID,
    role: "USER",
    status: "ACTIVE",
    memberships: [],
  },
  VOLUNTEER_LEAD: {
    id: "user-vol",
    role: "USER",
    status: "ACTIVE",
    memberships: [{ organisationId: ORG_A, role: "VOLUNTEER_LEAD" }],
  },
  ORGANISER: {
    id: "user-org",
    role: "USER",
    status: "ACTIVE",
    memberships: [{ organisationId: ORG_A, role: "ORGANISER" }],
  },
  OWNER: {
    id: "user-owner",
    role: "USER",
    status: "ACTIVE",
    memberships: [{ organisationId: ORG_A, role: "OWNER" }],
  },
  OTHER_ORG_OWNER: {
    id: "user-other-owner",
    role: "USER",
    status: "ACTIVE",
    memberships: [{ organisationId: ORG_B, role: "OWNER" }],
  },
  SUSPENDED_USER: {
    id: "user-suspended",
    role: "USER",
    status: "SUSPENDED",
    memberships: [{ organisationId: ORG_A, role: "OWNER" }],
  },
  SUPER_ADMIN: {
    id: "user-admin",
    role: "SUPER_ADMIN",
    status: "ACTIVE",
    memberships: [],
  },
};

const SELF_PARTICIPANT_ACTIONS: Action[] = [
  "event:browse_public",
  "registration:create",
  "registration:cancel_own",
  "ticket:read_own",
  "feedback:create",
  "passport:read_own",
  "passport:manage_own",
  "certificate:read_own",
];

const expectedAllowedByRole: Record<keyof typeof roles, Set<Action>> = {
  ANONYMOUS: new Set(["event:browse_public"]),
  SUSPENDED_USER: new Set(["event:browse_public"]),
  USER: new Set(SELF_PARTICIPANT_ACTIONS),
  VOLUNTEER_LEAD: new Set([
    ...SELF_PARTICIPANT_ACTIONS,
    "event:read_org",
    "attendance:scan_qr",
    "attendance:read_org",
    "task:read_org",
  ]),
  ORGANISER: new Set([
    ...SELF_PARTICIPANT_ACTIONS,
    "event:read_org",
    "attendance:scan_qr",
    "attendance:read_org",
    "task:read_org",
    "event:create",
    "event:update",
    "event:publish",
    "event:cancel",
    "event:start",
    "event:complete",
    "event:delete_draft",
    "registration:read_org",
    "registration:approve",
    "attendance:manual_checkin",
    "attendance:reverse",
    "session:manage",
    "task:manage",
    "budget:manage",
    "announcement:create",
    "certificate:issue",
    "certificate:revoke",
    "dna:view",
    "dna:compute",
    "dna:manage_issues",
    "report:read",
    "report:update_notes",
  ]),
  OWNER: new Set([
    ...SELF_PARTICIPANT_ACTIONS,
    "event:read_org",
    "attendance:scan_qr",
    "attendance:read_org",
    "task:read_org",
    "event:create",
    "event:update",
    "event:publish",
    "event:cancel",
    "event:start",
    "event:complete",
    "event:delete_draft",
    "registration:read_org",
    "registration:approve",
    "attendance:manual_checkin",
    "attendance:reverse",
    "session:manage",
    "task:manage",
    "budget:manage",
    "announcement:create",
    "certificate:issue",
    "certificate:revoke",
    "dna:view",
    "dna:compute",
    "dna:manage_issues",
    "report:read",
    "report:update_notes",
    "organisation:update",
    "organisation:manage_members",
  ]),
  OTHER_ORG_OWNER: new Set(SELF_PARTICIPANT_ACTIONS),
  SUPER_ADMIN: new Set([
    ...SELF_PARTICIPANT_ACTIONS,
    "admin:moderate_event",
    "admin:manage_users",
    "admin:manage_organisations",
    "admin:manage_categories",
    "admin:manage_achievements",
    "admin:manage_dna_weights",
    "admin:manage_settings",
    "admin:view_analytics",
    "admin:view_audit_logs",
  ]),
};

describe("Central RBAC Permission Matrix", () => {
  for (const [roleName, user] of Object.entries(roles)) {
    describe(`Role: ${roleName}`, () => {
      const allowedSet = expectedAllowedByRole[roleName as keyof typeof roles];

      for (const action of ALL_ACTIONS) {
        it(`${allowedSet.has(action) ? "allows" : "denies"} ${action}`, () => {
          const resource = {
            organisationId: ORG_A,
            ownerUserId: user?.id ?? OWNER_USER_ID,
            hasVerifiedAttendance: true,
          };
          expect(can(user, action, resource)).toBe(allowedSet.has(action));
        });
      }
    });
  }

  it("denies feedback:create when user has not verified attendance", () => {
    expect(
      can(roles.USER, "feedback:create", {
        ownerUserId: OWNER_USER_ID,
        hasVerifiedAttendance: false,
      })
    ).toBe(false);
  });

  it("denies reading another user's ticket or cancelling another user's registration", () => {
    expect(
      can(roles.USER, "ticket:read_own", { ownerUserId: "someone-else" })
    ).toBe(false);
    expect(
      can(roles.USER, "registration:cancel_own", { ownerUserId: "someone-else" })
    ).toBe(false);
  });

  it("throws NotFoundError (404) on cross-organisation access when crossOrgAsNotFound is true", () => {
    expect(() =>
      assertCan(
        roles.OTHER_ORG_OWNER,
        "event:update",
        { organisationId: ORG_A },
        { crossOrgAsNotFound: true }
      )
    ).toThrow(NotFoundError);
  });
});
