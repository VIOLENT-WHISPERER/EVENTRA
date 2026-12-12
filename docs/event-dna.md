# Event DNA & Event Memory Specification

Eventra's **Event DNA** module is 100% deterministic and rule-based. All planning guidance and issue suggestions are labelled **Recommendations**, never presented as guaranteed facts or AI predictions.

## 1. Phase-Aware Health Score (0–100)

Event DNA evaluates an event according to its lifecycle phase:

- **READINESS phase** (`DRAFT`, `PENDING_APPROVAL`, `PUBLISHED`): evaluates only pre-event readiness factors so upcoming events are never penalised for attendance, feedback, or spend data that cannot yet exist.
- **PERFORMANCE phase** (`ONGOING`, `COMPLETED`): evaluates readiness factors plus applicable live/post-event performance factors.

### Renormalised Weighting

Each factor has a configurable integer weight stored in `dna_weight_config` (editable by `SUPER_ADMIN` in `/admin`). For any given event:

1. Determine which factors are **applicable** (e.g., `readiness_critical_tasks` is excluded if no tasks are marked critical; `perf_feedback` is excluded when 0 feedback responses exist; `perf_session_attendance` is excluded when no session-level check-ins exist; `perf_budget_variance` is excluded when planned budget is 0).
2. Sum the configured weights of applicable factors: `W = sum(weight_i for applicable factors)`.
3. Compute each applicable factor's renormalised weight: `renormWeight_i = (weight_i / W) * 100`.
4. Multiply each factor's completion ratio (`0.0` to `1.0`) by `renormWeight_i` to obtain `pointsEarned_i`.
5. Sum `pointsEarned_i` and round to `0–100`.

Every computation writes an immutable row to `dna_snapshots` storing the score, phase, factor inputs used, and `missingData` links.

## 2. Default Factor Weights

### Readiness Factors

| Key | Label | Default Weight | Rule |
| --- | --- | --- | --- |
| `readiness_details` | Required Event Details | 20 | 4 checks: summary (>=10 chars), description (>=20 chars), banner, location/venue (for non-online) |
| `readiness_schedule` | Schedule Completeness | 20 | Ratio of scheduled sessions that have both speaker and venue (or speaker for online) |
| `readiness_venue_capacity` | Venue & Capacity Readiness | 15 | Venue/location assigned (0.5) + venue capacity >= expected attendance (0.5) |
| `readiness_volunteers` | Volunteer & Task Allocation | 15 | Ratio of event tasks that have at least one volunteer assignment |
| `readiness_budget` | Budget Planning Completeness | 15 | `min(1, budgetLineCount / 2)` |
| `readiness_critical_tasks` | Critical Task Completion | 15 | Ratio of critical tasks with status `DONE` (excluded if 0 critical tasks exist) |

### Performance Factors (added when `ONGOING` or `COMPLETED`)

| Key | Label | Default Weight | Rule |
| --- | --- | --- | --- |
| `perf_registrations` | Registrations vs Target | 20 | `min(1, confirmedRegistrations / targetRegistrations)` |
| `perf_attendance_rate` | Verified Attendance Rate | 25 | `min(1, verifiedEventCheckins / confirmedRegistrations)` |
| `perf_feedback` | Participant Feedback Score | 20 | `averageRating / 5` (excluded when `feedbackCount == 0`) |
| `perf_budget_variance` | Budget Discipline | 20 | `1.0` if `actualSpend <= plannedBudget`; otherwise `max(0, 1 - overspendRatio)` |
| `perf_session_attendance` | Session Attendance Engagement | 15 | Tracked session check-ins relative to event attendees × sessions |

## 3. Issue Detection Rules

Running Event DNA evaluates 7 deterministic rules (`dna_issues`). Re-running detection automatically marks previously `OPEN` issues as `RESOLVED` once their underlying condition no longer holds:

1. `VENUE_OVERLAP` (`CRITICAL`): two sessions share the same `venueId` with overlapping `[startAt, endAt]` intervals.
2. `SPEAKER_OVERLAP` (`CRITICAL`): two sessions share the same `speakerId` with overlapping `[startAt, endAt]` intervals.
3. `VENUE_UNDER_CAPACITY` (`HIGH`): assigned `venue.capacity < expectedAttendance` (or `capacity`).
4. `INCOMPLETE_SETUP` (`MEDIUM`): missing summary, description, or physical location for non-online events.
5. `UNASSIGNED_CRITICAL_TASK` (`HIGH`): critical task has 0 `volunteer_assignments`.
6. `LOW_REGISTRATIONS` (`MEDIUM`): published/ongoing event within `registrationAlertDays` (default 7) with confirmed registrations below target.
7. `BUDGET_WARNING` / `BUDGET_EXCEEDED` (`MEDIUM` / `CRITICAL`): actual spend reaches `budgetWarnThresholdPct` (default 85%) or exceeds 100% of planned budget.
8. `SESSION_MISSING_RESOURCE` (`LOW`): a session is missing its venue (for non-online) or speaker.

## 4. Planning Assistant & Event Memory

- **Planning Assistant** (`/organise/planning`): applies documented default ratios stored in `platform_settings` (`defaultVolunteerRatio = 15` attendees per volunteer) and format-based budget split rules.
- **Event Memory** (`event_reports`): when an event is marked `COMPLETED`, Eventra records actual attendance, attendance rate, registration counts, feedback average, planned vs actual budget, session check-in popularity, and organiser notes. When creating an event in the same `event_series` or querying the Planning Assistant, Eventra displays those real historical records alongside its recommendations ("uses previous records", never claiming autonomous learning).
