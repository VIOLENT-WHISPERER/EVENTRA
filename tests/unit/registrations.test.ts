import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/server/auth/password";
import { cancelOwnRegistration, registerForEvent } from "@/server/registrations";

describe("Registration Capacity, Waitlist Promotion, and Concurrency", () => {
  const tag = crypto.randomBytes(4).toString("hex");
  let orgId: string;
  let categoryId: string;
  let creatorId: string;
  let userAId: string;
  let userBId: string;
  let userCId: string;
  let singleSeatEventId: string;
  let waitlistEventId: string;

  beforeAll(async () => {
    process.env.DISABLE_RATE_LIMIT = "true";
    const pw = await hashPassword("TestPass123!");
    const cat = await prisma.category.findFirstOrThrow();
    categoryId = cat.id;

    const org = await prisma.organisation.create({
      data: { name: `Test Org ${tag}`, slug: `test-org-${tag}` },
    });
    orgId = org.id;

    const [creator, uA, uB, uC] = await Promise.all([
      prisma.user.create({ data: { name: "Creator", email: `creator-${tag}@test.local`, passwordHash: pw } }),
      prisma.user.create({ data: { name: "User A", email: `ua-${tag}@test.local`, passwordHash: pw } }),
      prisma.user.create({ data: { name: "User B", email: `ub-${tag}@test.local`, passwordHash: pw } }),
      prisma.user.create({ data: { name: "User C", email: `uc-${tag}@test.local`, passwordHash: pw } }),
    ]);
    creatorId = creator.id;
    userAId = uA.id;
    userBId = uB.id;
    userCId = uC.id;

    const futureStart = new Date(Date.now() + 7 * 86400000);
    const futureEnd = new Date(Date.now() + 7 * 86400000 + 3600000);
    const futureDeadline = new Date(Date.now() + 6 * 86400000);

    const e1 = await prisma.event.create({
      data: {
        organisationId: orgId,
        categoryId,
        createdById: creatorId,
        title: `Last Seat Concurrency ${tag}`,
        slug: `last-seat-${tag}`,
        status: "PUBLISHED",
        format: "ONLINE",
        startAt: futureStart,
        endAt: futureEnd,
        registrationDeadline: futureDeadline,
        capacity: 1,
      },
    });
    singleSeatEventId = e1.id;

    const e2 = await prisma.event.create({
      data: {
        organisationId: orgId,
        categoryId,
        createdById: creatorId,
        title: `Waitlist Promo ${tag}`,
        slug: `waitlist-${tag}`,
        status: "PUBLISHED",
        format: "ONLINE",
        startAt: futureStart,
        endAt: futureEnd,
        registrationDeadline: futureDeadline,
        capacity: 1,
      },
    });
    waitlistEventId = e2.id;
  });

  afterAll(async () => {
    await prisma.event.deleteMany({ where: { id: { in: [singleSeatEventId, waitlistEventId] } } });
    await prisma.organisation.deleteMany({ where: { id: orgId } });
    await prisma.user.deleteMany({
      where: { id: { in: [creatorId, userAId, userBId, userCId] } },
    });
  });

  it("produces exactly one CONFIRMED registration when parallel requests race for the last seat", async () => {
    const results = await Promise.all([
      registerForEvent(singleSeatEventId, userAId),
      registerForEvent(singleSeatEventId, userBId),
      registerForEvent(singleSeatEventId, userCId),
    ]);

    const confirmed = results.filter((r) => r.registration.status === "CONFIRMED");
    const waitlisted = results.filter((r) => r.registration.status === "WAITLISTED");

    expect(confirmed).toHaveLength(1);
    expect(confirmed[0].ticket).not.toBeNull();
    expect(waitlisted).toHaveLength(2);
    expect(waitlisted.every((w) => w.ticket === null)).toBe(true);
  });

  it("promotes the next waitlisted registration atomically when a confirmed attendee cancels", async () => {
    const first = await registerForEvent(waitlistEventId, userAId);
    const second = await registerForEvent(waitlistEventId, userBId);
    const third = await registerForEvent(waitlistEventId, userCId);

    expect(first.registration.status).toBe("CONFIRMED");
    expect(second.registration.status).toBe("WAITLISTED");
    expect(second.registration.waitlistPosition).toBe(1);
    expect(third.registration.status).toBe("WAITLISTED");
    expect(third.registration.waitlistPosition).toBe(2);

    const cancelRes = await cancelOwnRegistration(first.registration.id, userAId);
    expect(cancelRes.registration.status).toBe("CANCELLED");
    expect(cancelRes.promoted?.id).toBe(second.registration.id);
    expect(cancelRes.promoted?.status).toBe("CONFIRMED");

    const secondTicket = await prisma.ticket.findUnique({
      where: { registrationId: second.registration.id },
    });
    expect(secondTicket).not.toBeNull();
    expect(secondTicket?.revokedAt).toBeNull();

    const firstTicket = await prisma.ticket.findUnique({
      where: { registrationId: first.registration.id },
    });
    expect(firstTicket?.revokedAt).not.toBeNull();
  });
});
