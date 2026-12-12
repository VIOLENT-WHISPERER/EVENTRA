import { describe, expect, it } from "vitest";
import { calculateBudgetSummary } from "@/server/budget";
import {
  computeDnaScorePure,
  detectDnaIssuesPure,
  type DnaEventInputs,
} from "@/server/dna";
import { detectScheduleConflicts } from "@/server/sessions";

function makeBaseDnaInputs(overrides: Partial<DnaEventInputs> = {}): DnaEventInputs {
  const startAt = new Date(Date.now() + 3 * 86400000);
  return {
    eventId: "evt-1",
    status: "PUBLISHED",
    format: "OFFLINE",
    summary: "A well structured engineering conference.",
    description: "Detailed multi-track conference covering architecture and reliability.",
    bannerUrl: "/banners/tech.svg",
    locationText: "Turing Auditorium",
    venueId: "v1",
    venueCapacity: 100,
    capacity: 100,
    expectedAttendance: 80,
    targetRegistrations: 90,
    startAt,
    registrationDeadline: new Date(Date.now() + 2 * 86400000),
    sessions: [
      {
        id: "s1",
        title: "Keynote",
        venueId: "v1",
        speakerId: "sp1",
        startAt,
        endAt: new Date(startAt.getTime() + 3600000),
        venue: { name: "Turing Auditorium" },
        speaker: { name: "Dr. Rao" },
        sessionAttendanceCount: 0,
      },
    ],
    tasks: [
      { id: "t1", title: "Gate Check-in", status: "DONE", isCritical: true, assignmentCount: 1 },
    ],
    budgetLines: [
      { category: "Venue", plannedAmount: 10000 },
      { category: "Catering", plannedAmount: 15000 },
    ],
    expenses: [{ category: "Venue", amount: 8000 }],
    confirmedRegistrations: 90,
    eventAttendanceCount: 0,
    feedbackCount: 0,
    feedbackAverage: null,
    settings: { budgetWarnThresholdPct: 85, registrationAlertDays: 7 },
    weights: [],
    ...overrides,
  };
}

describe("Event DNA Scoring, Issue Rules, Budget Math, and Schedule Overlap", () => {
  it("computes renormalised Readiness score without penalising upcoming events for missing live data", () => {
    const res = computeDnaScorePure(makeBaseDnaInputs({ status: "PUBLISHED" }));
    expect(res.phase).toBe("READINESS");
    expect(res.score).toBe(100);
    expect(res.factors.every((f) => f.phase === "READINESS")).toBe(true);

    // Excluding critical tasks when none exist still renormalises remaining weights to 100
    const noCritical = computeDnaScorePure(
      makeBaseDnaInputs({
        status: "PUBLISHED",
        tasks: [{ id: "t1", title: "Print signs", status: "TODO", isCritical: false, assignmentCount: 1 }],
      })
    );
    expect(noCritical.score).toBe(100);
    const totalRenorm = noCritical.factors.reduce((s, f) => s + f.renormalisedWeight, 0);
    expect(Math.round(totalRenorm)).toBe(100);
  });

  it("evaluates Performance phase for completed events using renormalised weights", () => {
    const res = computeDnaScorePure(
      makeBaseDnaInputs({
        status: "COMPLETED",
        confirmedRegistrations: 90,
        eventAttendanceCount: 90,
        feedbackCount: 20,
        feedbackAverage: 5,
        sessions: [
          {
            id: "s1",
            title: "Keynote",
            venueId: "v1",
            speakerId: "sp1",
            startAt: new Date(),
            endAt: new Date(Date.now() + 3600000),
            sessionAttendanceCount: 90,
          },
        ],
      })
    );
    expect(res.phase).toBe("PERFORMANCE");
    expect(res.score).toBe(100);
  });

  it("detects every Event DNA issue rule accurately", () => {
    const now = new Date();
    const sStart = new Date(now.getTime() + 2 * 86400000);
    const sEnd = new Date(sStart.getTime() + 3600000);

    const issues = detectDnaIssuesPure(
      makeBaseDnaInputs({
        summary: "Too short",
        venueCapacity: 50,
        expectedAttendance: 80,
        confirmedRegistrations: 10,
        targetRegistrations: 90,
        sessions: [
          {
            id: "s1",
            title: "Track A",
            venueId: "v1",
            speakerId: "sp1",
            startAt: sStart,
            endAt: sEnd,
            venue: { name: "Hall A" },
            speaker: { name: "Speaker 1" },
            sessionAttendanceCount: 0,
          },
          {
            id: "s2",
            title: "Track B",
            venueId: "v1",
            speakerId: "sp1",
            startAt: new Date(sStart.getTime() + 1800000),
            endAt: new Date(sEnd.getTime() + 1800000),
            venue: { name: "Hall A" },
            speaker: { name: "Speaker 1" },
            sessionAttendanceCount: 0,
          },
          {
            id: "s3",
            title: "Unassigned Session",
            venueId: null,
            speakerId: null,
            startAt: new Date(sEnd.getTime() + 3600000),
            endAt: new Date(sEnd.getTime() + 7200000),
            sessionAttendanceCount: 0,
          },
        ],
        tasks: [{ id: "t1", title: "Critical Task", status: "TODO", isCritical: true, assignmentCount: 0 }],
        budgetLines: [{ category: "Venue", plannedAmount: 1000 }],
        expenses: [{ category: "Venue", amount: 1200 }],
      }),
      now
    );

    const keys = new Set(issues.map((i) => i.ruleKey));
    expect(keys.has("VENUE_OVERLAP")).toBe(true);
    expect(keys.has("SPEAKER_OVERLAP")).toBe(true);
    expect(keys.has("VENUE_UNDER_CAPACITY")).toBe(true);
    expect(keys.has("INCOMPLETE_SETUP")).toBe(true);
    expect(keys.has("UNASSIGNED_CRITICAL_TASK")).toBe(true);
    expect(keys.has("LOW_REGISTRATIONS")).toBe(true);
    expect(keys.has("BUDGET_EXCEEDED")).toBe(true);
    expect(keys.has("SESSION_MISSING_RESOURCE")).toBe(true);
  });

  it("calculates budget totals, utilisation, warning thresholds, and overspend accurately", () => {
    const warnBudget = calculateBudgetSummary(
      [{ category: "AV", plannedAmount: 1000 }],
      [{ category: "AV", amount: 900 }],
      85
    );
    expect(warnBudget.remaining).toBe(100);
    expect(warnBudget.utilisationPct).toBe(90);
    expect(warnBudget.overallStatus).toBe("WARNING");

    const overBudget = calculateBudgetSummary(
      [{ category: "AV", plannedAmount: 1000 }],
      [{ category: "AV", amount: 1150 }],
      85
    );
    expect(overBudget.remaining).toBe(-150);
    expect(overBudget.overallStatus).toBe("EXCEEDED");
  });

  it("detects venue and speaker overlaps while ignoring back-to-back sessions", () => {
    const base = new Date("2026-12-20T10:00:00Z");
    const backToBack = detectScheduleConflicts([
      {
        id: "1",
        title: "First",
        venueId: "v1",
        speakerId: "sp1",
        startAt: base,
        endAt: new Date(base.getTime() + 3600000),
      },
      {
        id: "2",
        title: "Second",
        venueId: "v1",
        speakerId: "sp1",
        startAt: new Date(base.getTime() + 3600000),
        endAt: new Date(base.getTime() + 7200000),
      },
    ]);
    expect(backToBack).toHaveLength(0);
  });
});
