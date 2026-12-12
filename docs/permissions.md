# Eventra Permissions & Security Policy

All authorisation is enforced server-side in `src/server/access/policy.ts` and `src/server/access/guards.ts`. UI visibility is never treated as access control.

## 1. Roles

- **Global Roles (`users.role`)**: `USER`, `SUPER_ADMIN`
- **Organisation Roles (`organisation_members.role`)**: `OWNER`, `ORGANISER`, `VOLUNTEER_LEAD`

Organisation identifiers are always resolved from the database record (`event.organisationId`, `organisation.id`), never trusted from request bodies. Cross-organisation access returns `404 Not Found` (`NotFoundError`) so non-public resources and organisation structures are never enumerated.

## 2. Permission Matrix

| Action | Anonymous | User | Volunteer Lead | Organiser | Owner | Other Org Owner | Super Admin |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `event:browse_public` | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `registration:create` | No | Yes | Yes | Yes | Yes | Yes | Yes |
| `registration:cancel_own` / `ticket:read_own` | No | Own only | Own only | Own only | Own only | Own only | Own only |
| `feedback:create` | No | Verified attendees | Verified attendees | Verified attendees | Verified attendees | Verified attendees | Verified attendees |
| `passport:read_own` / `passport:manage_own` | No | Own only | Own only | Own only | Own only | Own only | Own only |
| `certificate:read_own` | No | Own only | Own only | Own only | Own only | Own only | Own only |
| `event:read_org` / `task:read_org` / `attendance:read_org` / `attendance:scan_qr` | No | No | Same org | Same org | Same org | No (404) | No (404) |
| `event:create` / `update` / `publish` / `cancel` / `start` / `complete` / `delete_draft` | No | No | No | Same org | Same org | No (404) | No (404) |
| `registration:read_org` / `registration:approve` | No | No | No | Same org | Same org | No (404) | No (404) |
| `attendance:manual_checkin` / `attendance:reverse` | No | No | No | Same org | Same org | No (404) | No (404) |
| `session:manage` / `task:manage` / `budget:manage` / `announcement:create` | No | No | No | Same org | Same org | No (404) | No (404) |
| `certificate:issue` / `certificate:revoke` | No | No | No | Same org | Same org | No (404) | No (404) |
| `dna:view` / `dna:compute` / `dna:manage_issues` / `report:read` / `report:update_notes` | No | No | No | Same org | Same org | No (404) | No (404) |
| `organisation:update` / `organisation:manage_members` | No | No | No | No | Same org | No (404) | No (404) |
| `admin:*` (moderation, suspend users/orgs, categories, achievements, DNA weights, settings, analytics, audit logs) | No | No | No | No | No | No | Yes |

## 3. Security Controls

- **Password hashing**: `bcryptjs` (10 rounds).
- **Database sessions**: Auth.js credentials flow creates and validates rows in `sessions_auth`; logout and user suspension immediately delete DB session rows.
- **QR tokens**: 32-byte (256-bit) HMAC-SHA256 tokens; only SHA-256 hashes are persisted in `tickets.token_hash`.
- **Rate limiting**: sliding-window rate limits on login (`15 / 15m`), registration (`20 / 15m`), and check-in scanning (`120 / 1m`).
- **CSRF protection**: state-changing API routes validate same-origin `Origin` headers against `APP_URL` / `Host`.
- **Uploads**: restricted to PNG/JPEG/WebP up to 5 MB, filenames re-encoded as random UUIDs, served with `X-Content-Type-Options: nosniff`.
- **Audit logs**: recorded for role/member changes, event approvals/rejections/starts/completions/cancellations, manual check-ins, check-in reversals, certificate issuance/revocation, user/org suspension, and settings/weight changes.
