import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { evaluateAchievementRule } from "@/server/achievements";
import { manualCheckIn, reverseCheckIn, scanQrCheckIn } from "@/server/attendance";
import { hashPassword } from "@/server/auth/password";
import { cancelOwnRegistration, registerForEvent } from "@/server/registrations";
import { deriveTicketToken } from "@/server/tickets/tokens";

describe("Check-in Outcomes, Concurrency, Stamps, and Achievement Rules", () => {
  const tag = crypto.randomBytes(4).toString("hex");
  let orgId: string;
  let staffId: string;
  let attendeeId: string;
  let cancelledUserId: string;
  let ongoingEventId: string;
  let otherEventId: string;
  let ongoingToken: string;
  let otherEventToken: string;
  let cancelledToken: string;

  beforeAll(async () => {
    process.env.DISABLE_RATE_LIMIT = "true";
    const pw = await hashPassword("TestPass123!");
    const cat = await prisma.category.findFirstOrThrow();

    const org = await prisma.organisation.create({
      data: { name: `Checkin Org ${tag}`, slug: `checkin-org-${tag}` },
    });
    orgId = org.id;

    const [staff, attendee, cancelled] = await Promise.all([
      prisma.user.create({ data: { name: "Staff", email: `staff-${tag}@test.local`, passwordHash: pw } }),
      prisma.user.create({ data: { name: "Attendee", email: `att-${tag}@test.local`, passwordHash: pw } }),
      prisma.user.create({ data: { name: "Cancelled", email: `can-${tag}@test.local`, passwordHash: pw } }),
    ]);
    staffId = staff.id;
    attendeeId = attendee.id;
    cancelledUserId = cancelled.id;

    await prisma.passport.createMany({
      data: [
        { userId: attendeeId, passportCode: `EVT-TEST-${tag.slice(0, 4)}A` },
        { userId: cancelledUserId, passportCode: `EVT-TEST-${tag.slice(0, 4)}B` },
      ],
    });

    const now = new Date();
    const end = new Date(now.getTime() + 4 * 3600000);
    const deadline = new Date(now.getTime() + 2 * 3600000);

    const e1 = await prisma.event.create({
      data: {
        organisationId: orgId,
        categoryId: cat.id,
        createdById: staffId,
        title: `Live Checkin Event ${tag}`,
        slug: `live-checkin-${tag}`,
        status: "ONGOING",
        format: "OFFLINE",
        startAt: now,
        endAt: end,
        registrationDeadline: deadline,
        capacity: 50,
      },
    });
    ongoingEventId = e1.id;

    const e2 = await prisma.event.create({
      data: {
        organisationId: orgId,
        categoryId: cat.id,
        createdById: staffId,
        title: `Other Event ${tag}`,
        slug: `other-checkin-${tag}`,
        status: "ONGOING",
        format: "OFFLINE",
        startAt: now,
        endAt: end,
        registrationDeadline: deadline,
        capacity: 50,
      },
    });
    otherEventId = e2.id;

    const reg1 = await registerForEvent(ongoingEventId, attendeeId);
    ongoingToken = deriveTicketToken({
      ticketId: reg1.ticket!.id,
      registrationId: reg1.registration.id,
      rotation: reg1.ticket!.rotation,
    });

    const reg2 = await registerForEvent(otherEventId, attendeeId);
    otherEventToken = deriveTicketToken({
      ticketId: reg2.ticket!.id,
      registrationId: reg2.registration.id,
      rotation: reg2.ticket!.rotation,
    });

    const regCancel = await registerForEvent(ongoingEventId, cancelledUserId);
    cancelledToken = deriveTicketToken({
      ticketId: regCancel.ticket!.id,
      registrationId: regCancel.registration.id,
      rotation: regCancel.ticket!.rotation,
    });
    await cancelOwnRegistration(regCancel.registration.id, cancelledUserId);
  });

  afterAll(async () => {
    await prisma.event.deleteMany({ where: { id: { in: [ongoingEventId, otherEventId] } } });
    await prisma.organisation.deleteMany({ where: { id: orgId } });
    await prisma.user.deleteMany({
      where: { id: { in: [staffId, attendeeId, cancelledUserId] } },
    });
  });

  it("evaluates invalid, wrong-event, and cancelled ticket scan outcomes accurately", async () => {
    const invalid = await scanQrCheckIn(ongoingEventId, staffId, { qrPayload: "not-a-real-token" });
    expect(invalid.outcome).toBe("INVALID_CODE");

    const wrongEvent = await scanQrCheckIn(ongoingEventId, staffId, { qrPayload: otherEventToken });
    expect(wrongEvent.outcome).toBe("WRONG_EVENT");

    const cancelled = await scanQrCheckIn(ongoingEventId, staffId, { qrPayload: cancelledToken });
    expect(cancelled.outcome).toBe("CANCELLED_REGISTRATION");
  });

  it("handles parallel scans of one ticket with exactly one attendance record and one stamp", async () => {
    const results = await Promise.all([
      scanQrCheckIn(ongoingEventId, staffId, { qrPayload: ongoingToken }),
      scanQrCheckIn(ongoingEventId, staffId, { qrPayload: ongoingToken }),
      scanQrCheckIn(ongoingEventId, staffId, { qrPayload: ongoingToken }),
    ]);

    const successes = results.filter((r) => r.outcome === "SUCCESS");
    const duplicates = results.filter((r) => r.outcome === "ALREADY_CHECKED_IN");

    expect(successes).toHaveLength(1);
    expect(duplicates).toHaveLength(2);
    expect(successes[0].stampCreated).toBe(true);

    const attendanceCount = await prisma.attendanceRecord.count({
      where: { eventId: ongoingEventId, revokedAt: null },
    });
    const stampCount = await prisma.passportStamp.count({
      where: { eventId: ongoingEventId, revokedAt: null },
    });

    expect(attendanceCount).toBe(1);
    expect(stampCount).toBe(1);

    // Reversing check-in revokes the stamp and recalculates achievements
    await reverseCheckIn(ongoingEventId, successes[0].attendanceId!, staffId, "Test reversal");
    const activeStampAfterReverse = await prisma.passportStamp.count({
      where: { eventId: ongoingEventId, revokedAt: null },
    });
    expect(activeStampAfterReverse).toBe(0);

    // Manual check-in restores attendance & stamp and writes audit log
    const reg = await prisma.registration.findFirstOrThrow({
      where: { eventId: ongoingEventId, userId: attendeeId },
    });
    const manualRes = await manualCheckIn(ongoingEventId, staffId, {
      registrationId: reg.id,
      reason: "Confirmed attendee ID at help desk",
    });
    expect(manualRes.outcome).toBe("SUCCESS");
    expect(manualRes.stampCreated).toBe(true);
  });

  it("evaluates achievement rules deterministically from attendance facts", () => {
    const facts = [
      {
        eventId: "e1",
        eventTitle: "Tech Talk",
        categoryGroup: "TECH",
        organisationId: "o1",
        checkedInAt: new Date(),
      },
      {
        eventId: "e2",
        eventTitle: "Civic Hack",
        categoryGroup: "HACKATHON",
        organisationId: "o2",
        checkedInAt: new Date(),
      },
      {
        eventId: "e3",
        eventTitle: "Systems Lab",
        categoryGroup: "TECH",
        organisationId: "o1",
        checkedInAt: new Date(),
      },
    ];

    expect(
      evaluateAchievementRule({ ruleType: "TOTAL_ATTENDED", threshold: 3, categoryGroup: null }, facts)
        .earned
    ).toBe(true);
    expect(
      evaluateAchievementRule({ ruleType: "CATEGORY_COUNT", threshold: 2, categoryGroup: "TECH" }, facts)
        .earned
    ).toBe(true);
    expect(
      evaluateAchievementRule({ ruleType: "CATEGORY_COUNT", threshold: 2, categoryGroup: "COMMUNITY" }, facts)
        .earned
    ).toBe(false);
    expect(
      evaluateAchievementRule({ ruleType: "DISTINCT_CATEGORIES", threshold: 2, categoryGroup: null }, facts)
        .earned
    ).toBe(true);
    expect(
      evaluateAchievementRule({ ruleType: "DISTINCT_ORGS", threshold: 2, categoryGroup: null }, facts)
        .earned
    ).toBe(true);
  });
});
