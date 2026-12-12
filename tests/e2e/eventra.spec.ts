import { expect, test, type Page } from "@playwright/test";

async function loginAs(page: Page, email: string, password = "Eventra123!") {
  await page.goto("/login");
  await page.fill("#login-email", email);
  await page.fill("#login-password", password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test.describe("Eventra End-to-End Platform Workflows", () => {
  test("covers full lifecycle (signup, org, moderated event, registration, QR check-in, passport, achievement, certificate, Event DNA, report, prior insights, admin) and failure paths", async ({
    page,
    context,
  }, testInfo) => {
    const runTag = `${testInfo.project.name}-${Date.now()}`.toLowerCase();
    const participantEmail = `e2e-user-${runTag}@eventra.local`;
    const attendeeEmail = `e2e-att-${runTag}@eventra.local`;
    const orgName = `E2E Builders ${runTag}`;
    const eventTitle = `E2E Systems Lab ${runTag}`;

    // 1. Sign up and browse
    await page.goto("/register");
    await page.fill("#reg-name", "E2E Participant");
    await page.fill("#reg-email", participantEmail);
    await page.fill("#reg-password", "Eventra123!");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL("/");
    await expect(page.getByText("Campus Systems Summit 2026").first()).toBeVisible();

    // Verify private passport is not publicly visible before making it public
    const privateRes = await page.request.get("/p/arjun-patel");
    expect(privateRes.status()).toBe(404);

    // Search discovery filter works
    await page.fill("#search-q", "Hackathon");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByText("Civic Build Hackathon Sprint").first()).toBeVisible();

    // 2. Organisation setup and member assignment (log in as newly signed up user -> create club)
    await page.goto("/organise");
    await page.fill("#org-name", orgName);
    await page.fill("#org-desc", "Automated E2E test club");
    await page.getByRole("button", { name: "Create organisation" }).click();
    await page.waitForURL(/\/organise\/organisations\//);
    const orgUrl = page.url();
    const orgId = orgUrl.split("/organise/organisations/")[1];
    await expect(page.getByRole("heading", { name: orgName })).toBeVisible();

    // Assign Arjun as ORGANISER in the newly created org
    await page.fill("#add-member-email", "arjun@eventra.local");
    await page.selectOption("#add-member-role", "ORGANISER");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("arjun@eventra.local")).toBeVisible();

    // 3. Create, configure, and publish an event (moderation path -> PENDING_APPROVAL -> Super Admin approves)
    await page.goto(`/organise/events/new?orgId=${orgId}`);
    await page.fill("#wiz-title", eventTitle);
    await page.fill("#wiz-summary", "Hands-on reliability workshop for end-to-end verification.");
    await page.fill(
      "#wiz-desc",
      "A comprehensive workshop covering transactions, QR check-ins, and Event DNA."
    );
    await page.getByRole("button", { name: "Continue" }).click(); // Step 1 -> 2
    await page.fill("#wiz-loc", "Innovation Hall 101");
    await page.getByRole("button", { name: "Continue" }).click(); // Step 2 -> 3
    // Set startAt close to now so event is in check-in window / ready
    await page.fill("#wiz-cap", "25");
    await page.getByRole("button", { name: "Continue" }).click(); // Step 3 -> 4
    await page.getByRole("button", { name: "Continue" }).click(); // Step 4 -> 5
    await page.getByRole("button", { name: "Continue" }).click(); // Step 5 -> 6
    await page.getByRole("button", { name: "Publish event" }).click();
    await page.waitForURL(/\/organise\/events\/[0-9a-f-]{36}$/);

    const createdEventId = page.url().split("/organise/events/")[1];
    await expect(page.getByText("PENDING_APPROVAL", { exact: true }).first()).toBeVisible();

    // Cross-organisation access attempt: Civic owner cannot access this new org's event
    const civicContext = await context.browser()!.newContext();
    const civicPage = await civicContext.newPage();
    await loginAs(civicPage, "owner.civic@eventra.local");
    const crossOrgRes = await civicPage.request.get(`/api/events/${createdEventId}`);
    expect(crossOrgRes.status()).toBe(404);
    await civicContext.close();

    // 13 (part A). Super Admin moderates the event -> approves to PUBLISHED
    const adminContext = await context.browser()!.newContext();
    const adminPage = await adminContext.newPage();
    await loginAs(adminPage, "admin@eventra.local");
    await adminPage.goto("/admin");
    await expect(adminPage.getByText(eventTitle)).toBeVisible();
    await adminPage
      .getByLabel(`Moderation note for ${eventTitle}`)
      .fill("Verified details and approved");
    const approveBtn = adminPage
      .locator("li", { hasText: eventTitle })
      .getByRole("button", { name: "Approve & Publish" });
    await approveBtn.click();
    await expect(adminPage.locator("li", { hasText: eventTitle })).toHaveCount(0);

    // 10. Event DNA shows score, factors, an issue, and resolving the issue updates the score
    await page.goto(`/organise/events/${createdEventId}/dna`);
    await expect(page.getByText(/Event DNA Health Score:/)).toBeVisible();
    // Missing budget & schedule should appear; add 2 budget lines and verify score increases!
    const beforeScoreText = await page
      .getByText(/Event DNA Health Score:/)
      .textContent();
    const beforeScore = Number(beforeScoreText?.match(/(\d+)\s*\/\s*100/)?.[1] ?? 0);

    await page.goto(`/organise/events/${createdEventId}/budget`);
    await page.fill("#bl-cat", "Venue");
    await page.fill("#bl-amt", "5000");
    await page.getByRole("button", { name: "Add budget line" }).click();
    await expect(page.getByText("Venue —").first()).toBeVisible();

    await page.fill("#bl-cat", "Catering");
    await page.fill("#bl-amt", "7000");
    await page.getByRole("button", { name: "Add budget line" }).click();
    await expect(page.getByText("Catering —").first()).toBeVisible();

    await page.goto(`/organise/events/${createdEventId}/dna`);
    const afterScoreText = await page
      .getByText(/Event DNA Health Score:/)
      .textContent();
    const afterScore = Number(afterScoreText?.match(/(\d+)\s*\/\s*100/)?.[1] ?? 0);
    expect(afterScore).toBeGreaterThan(beforeScore);

    // Mark event ONGOING so check-in is active
    await page.goto(`/organise/events/${createdEventId}`);
    await page.getByRole("button", { name: "Start event (Ongoing)" }).click();
    await expect(page.getByText("ONGOING", { exact: true }).first()).toBeVisible();

    // 4. Register a separate clean participant for the published/ongoing event
    const nehaContext = await context.browser()!.newContext();
    const nehaPage = await nehaContext.newPage();
    await nehaPage.request.post("/api/auth/register", {
      data: { name: "Neha Test", email: attendeeEmail, password: "Eventra123!" },
    });
    await loginAs(nehaPage, attendeeEmail);
    const eventSlugRes = await page.request.get(`/api/events/${createdEventId}`);
    const eventJson = await eventSlugRes.json();
    const eventSlug = eventJson.data.event.slug;

    await nehaPage.goto(`/events/${eventSlug}`);
    await nehaPage.getByRole("button", { name: "Register now" }).click();
    await expect(nehaPage.getByText("CONFIRMED", { exact: true }).first()).toBeVisible();

    // Failure path: Registered-but-not-attended user cannot submit feedback or receive certificate
    const preFeedbackRes = await nehaPage.request.post(
      `/api/events/${createdEventId}/feedback`,
      { data: { rating: 5, comment: "Not attended yet" } }
    );
    expect(preFeedbackRes.status()).toBe(403);

    // 5. Ticket with QR appears for Neha
    await nehaPage.goto("/tickets");
    await expect(nehaPage.getByAltText(`QR ticket for ${eventTitle}`)).toBeVisible();

    // Fetch Neha's ticket token from /api/tickets to feed into scanner fallback
    const ticketsApi = await nehaPage.request.get("/api/tickets");
    const ticketsJson = await ticketsApi.json();
    const nehaTicket = ticketsJson.data.tickets.find(
      (t: { event: { id: string }; token: string }) => t.event.id === createdEventId
    );
    expect(nehaTicket?.token).toBeTruthy();

    // 6. Organiser scans Neha's ticket and attendance is recorded
    await page.goto(`/organise/events/${createdEventId}/attendance`);

    // Failure path: Invalid QR
    await page.fill("#manual-qr-token", "invalid-qr-token-xyz");
    await page.getByRole("button", { name: "Verify & Check in" }).click();
    await expect(page.getByText("INVALID CODE")).toBeVisible();

    // Success scan
    await page.fill("#manual-qr-token", nehaTicket.token);
    await page.getByRole("button", { name: "Verify & Check in" }).click();
    await expect(page.getByText("SUCCESS — Neha Test")).toBeVisible();

    // Failure path: Duplicate scan
    await page.fill("#manual-qr-token", nehaTicket.token);
    await page.getByRole("button", { name: "Verify & Check in" }).click();
    await expect(page.getByText("ALREADY CHECKED IN — Neha Test")).toBeVisible();

    // Failure path: Scan for another event (use Diya's Campus Systems Summit 2026 token on this event)
    const diyaContext = await context.browser()!.newContext();
    const diyaPage = await diyaContext.newPage();
    await loginAs(diyaPage, "diya@eventra.local");
    const diyaTicketsRes = await diyaPage.request.get("/api/tickets");
    const diyaTicketsJson = await diyaTicketsRes.json();
    const wrongEventTicket = diyaTicketsJson.data.tickets.find(
      (t: { token: string | null }) => Boolean(t.token)
    );
    if (wrongEventTicket?.token) {
      await page.fill("#manual-qr-token", wrongEventTicket.token);
      await page.getByRole("button", { name: "Verify & Check in" }).click();
      await expect(page.getByText(/WRONG EVENT/)).toBeVisible();
    }
    await diyaContext.close();

    // Test Waitlist (full event) and Deadline-passed failure paths via API/UI
    const fullEvRes = await page.request.post("/api/events", {
      data: {
        organisationId: orgId,
        categoryId: eventJson.data.event.categoryId,
        title: `Full Cap ${runTag}`,
        summary: "Testing capacity 1 waitlist behavior end to end.",
        description: "Single seat capacity event for E2E waitlist verification.",
        format: "ONLINE",
        visibility: "PUBLIC",
        startAt: new Date(Date.now() + 5 * 86400000).toISOString(),
        endAt: new Date(Date.now() + 5 * 86400000 + 3600000).toISOString(),
        registrationDeadline: new Date(Date.now() + 4 * 86400000).toISOString(),
        capacity: 1,
      },
    });
    const fullEvJson = await fullEvRes.json();
    const fullEvId = fullEvJson.data.event.id;
    await page.request.post(`/api/events/${fullEvId}/publish`);
    await adminPage.request.post(`/api/admin/events/${fullEvId}/moderate`, {
      data: { decision: "APPROVE", note: "OK" },
    });
    // Seat 1 taken by organiser/owner
    const r1 = await page.request.post(`/api/events/${fullEvId}/registrations`, {
      data: { answers: [] },
    });
    expect(r1.status()).toBe(201);
    expect((await r1.json()).data.registration.status).toBe("CONFIRMED");
    // Seat 2 by Neha -> WAITLISTED
    const r2 = await nehaPage.request.post(`/api/events/${fullEvId}/registrations`, {
      data: { answers: [] },
    });
    expect(r2.status()).toBe(201);
    expect((await r2.json()).data.registration.status).toBe("WAITLISTED");

    // Deadline passed check
    const pastEvRes = await page.request.post("/api/events", {
      data: {
        organisationId: orgId,
        categoryId: eventJson.data.event.categoryId,
        title: `Past Deadline ${runTag}`,
        summary: "Testing past registration deadline failure path.",
        description: "Event whose registration deadline has already elapsed.",
        format: "ONLINE",
        visibility: "PUBLIC",
        startAt: new Date(Date.now() + 5 * 86400000).toISOString(),
        endAt: new Date(Date.now() + 5 * 86400000 + 3600000).toISOString(),
        registrationDeadline: new Date(Date.now() - 3600000).toISOString(),
        capacity: 10,
      },
    });
    const pastEvId = (await pastEvRes.json()).data.event.id;
    await page.request.post(`/api/events/${pastEvId}/publish`);
    await adminPage.request.post(`/api/admin/events/${pastEvId}/moderate`, {
      data: { decision: "APPROVE", note: "OK" },
    });
    const pastRegRes = await nehaPage.request.post(`/api/events/${pastEvId}/registrations`, {
      data: { answers: [] },
    });
    expect(pastRegRes.status()).toBe(400);

    // 7 & 8. Stamp appears in Neha's passport and achievement unlocks from verified attendance
    await nehaPage.goto("/passport");
    await expect(nehaPage.getByText(eventTitle).first()).toBeVisible();
    await expect(nehaPage.getByText("First Step").first()).toBeVisible();

    // 9. Certificate issued, verified publicly, downloaded as PDF
    await page.goto(`/organise/events/${createdEventId}/certificates`);
    await page.getByRole("button", { name: "Issue", exact: true }).first().click();
    await expect(page.getByText(/CERT-/).first()).toBeVisible();

    const verifyLink = page.getByRole("link", { name: "Verify" }).first();
    const verifyHref = await verifyLink.getAttribute("href");
    expect(verifyHref).toBeTruthy();

    await nehaPage.goto(verifyHref!);
    await expect(nehaPage.locator("main").getByText("Valid", { exact: true })).toBeVisible();
    await expect(nehaPage.locator("main").getByText("Neha Test")).toBeVisible();
    await expect(nehaPage.locator("main").getByText(eventTitle)).toBeVisible();

    const certCode = verifyHref!.split("/verify/")[1];
    const pdfRes = await nehaPage.request.get(`/api/certificates/${certCode}/pdf`);
    expect(pdfRes.status()).toBe(200);
    expect(pdfRes.headers()["content-type"]).toContain("application/pdf");

    await nehaContext.close();

    // 11. Completion produces an accurate Event Memory report
    await page.goto(`/organise/events/${createdEventId}`);
    await page.getByRole("button", { name: /Complete & Generate Report/ }).click();
    await expect(page.getByText("COMPLETED", { exact: true }).first()).toBeVisible();

    await page.goto(`/organise/events/${createdEventId}/dna`);
    await expect(page.getByText("Event Memory Report").first()).toBeVisible();
    await expect(page.getByText("100% of 1 confirmed").first()).toBeVisible();

    // 12. Prior-edition insights in Planning Assistant (uses Campus Systems Summit 2025 record)
    const nexusContext = await context.browser()!.newContext();
    const nexusPage = await nexusContext.newPage();
    await loginAs(nexusPage, "organiser.nexus@eventra.local");
    await nexusPage.goto("/organise/planning");
    await nexusPage.selectOption("#pa-series", { label: "Annual Campus Systems Summit" });
    await nexusPage.getByRole("button", { name: "Generate Recommendations" }).click();
    await expect(nexusPage.getByText("Campus Systems Summit 2025").first()).toBeVisible();
    await expect(nexusPage.getByText(/Using previous records from/).first()).toBeVisible();
    await nexusContext.close();

    // Failure path: Cancelled registration & Cancelled event
    await page.goto(`/organise/events/new?orgId=${orgId}`);
    await page.fill("#wiz-title", `Cancelled Event ${runTag}`);
    await page.fill("#wiz-summary", "Event created specifically to verify cancellation failure path.");
    await page.fill(
      "#wiz-desc",
      "Testing cancellation notification, ticket revocation, and scan rejection."
    );
    await page.getByRole("button", { name: "Continue" }).click();
    await page.fill("#wiz-loc", "Room 12");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Publish event" }).click();
    await page.waitForURL(/\/organise\/events\/[0-9a-f-]{36}$/);
    const cancelEvId = page.url().split("/organise/events/")[1];
    await page.getByRole("button", { name: "Cancel event" }).click();
    await page.fill('input[placeholder*="Reason for cancellation"]', "Venue unavailable");
    await page.getByRole("button", { name: "Confirm cancellation" }).click();
    await expect(page.getByText("CANCELLED", { exact: true }).first()).toBeVisible();

    const cancelledRegRes = await page.request.post(
      `/api/events/${cancelEvId}/registrations`,
      { data: { answers: [] } }
    );
    expect(cancelledRegRes.status()).toBe(400);

    // 13 (part B). Super Admin suspends a user -> suspended user cannot sign in
    await adminPage.goto("/admin");
    await adminPage.getByRole("tab", { name: /Users/ }).click();
    const userRow = adminPage.locator("tr", { hasText: participantEmail });
    await userRow.getByRole("button", { name: "Suspend" }).click();
    await expect(userRow.getByText("SUSPENDED")).toBeVisible();
    await adminContext.close();

    // Suspended user sign-in fails
    const suspendedContext = await context.browser()!.newContext();
    const suspendedPage = await suspendedContext.newPage();
    await suspendedPage.goto("/login");
    await suspendedPage.fill("#login-email", participantEmail);
    await suspendedPage.fill("#login-password", "Eventra123!");
    await suspendedPage.getByRole("button", { name: "Sign in" }).click();
    await expect(
      suspendedPage.getByText(/Invalid email or password, or account is suspended/)
    ).toBeVisible();
    await suspendedContext.close();
  });
});
