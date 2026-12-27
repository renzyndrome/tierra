# Member registration at check-in: developer notes

Companion to `USER-GUIDE-member-registration.md`. A member registers once from
the check-in page. The phone is remembered, so the next scan needs no typing.

## Map

| Concern | Code |
|---|---|
| Check-in page | `src/routes/checkin/$token.tsx` |
| Form, setup card, welcome back | `src/components/registration/` |
| Form rules, auto-link rule, limits (pure) | `src/lib/registration.ts` |
| Phone key and hash | `src/lib/deviceKey.ts` |
| Public server functions | `src/server/functions/memberRegistration.ts` |
| Admin server functions | `src/server/functions/memberRegistrationAdmin.ts` |
| Review rules, login switch (pure) | `src/lib/registrationReview.ts` |
| Admin UI (queue, dialog, phones) | `src/components/registrationReview/` |
| Row types | `src/lib/registrationTypes.ts` |
| SQL | `supabase/2026-12-29_member_registration.sql` (+ rollback, gitignored) |

## Tables

All new tables: RLS on, no policies, service role only.

- `member_devices`: `key_hash` (unique), `member_id`, `label`, `created_at`,
  `last_seen_at`, `revoked_at`.
- `member_registrations`: `device_id`, `session_id`, the form answers,
  `status` (`pending | linked | rejected`), `matched_member_id`, `top_score`,
  `auto_linked`, `resolved_by`, `resolved_at`, `note`.
- `attendance_records.device_id`: nullable. The phone that made the check-in.

The new tables are not in the `Database` type. The server casts the client.

## Remembered phone

- The browser makes 32 random bytes (43 base64url characters) and keeps them in
  `localStorage` under `ql-device-key`.
- Blocked storage (private browsing): the key lasts one page load.
- The server stores only the SHA-256 hash.
- A device row is created on a typed guest check-in or a registration. One-tap
  and signed-in check-ins never create one.
- A revoked key is dropped by the page. The phone starts over as new.
- A device failure never blocks a check-in.

Phone states from `getCheckinDevice`: `new`, `pending`, `linked`, `revoked`,
`unavailable` (lookup failed or member archived).

## Check-in page

- `linked`: **Welcome back** with one-tap **Check in** (`oneTap`). The member
  comes from the device row, never from the client. **Not <name>** forgets the
  key on the phone.
- A signed-in account with a linked member sees **Mark attendance** first.
- The setup card shows after a typed check-in on a `new` phone, only when
  **First time here** is not ticked (`showSetupCard`).
- `pending`: "Registration under review." under the confirmation.

## Auto-link rule

`passesAutoLink` needs all of:

1. First and last name each match the record at 0.9 or more
   (`AUTO_MATCH_CONFIDENCE`). Every typed word is on the record. A record with
   no saved name parts is compared by whole name, and the typed name must start
   and end like the record.
2. Full birthday equal. A record with no birthday never passes.
3. Mobile or email equal, when the record has either one.

`pickAutoLink` also needs exactly one passing record, not archived.

Review holds (`autoLinkHeld`), even for a passing record:

- the record has an account
- the record has another active remembered phone
- 3 or more forms in the last 24 hours carried the same name, this one included
  (`AUTO_LINK_ATTEMPTS_PER_DAY`), from any phone

A failed read while checking also holds the registration. Everything not linked
stays `pending`.

On link: the device gets `member_id`, and earlier unlinked check-ins of that
phone under the registrant's name become `confirmed`. Auto-link changes no
field on the member record.

## Limits

| Limit | Value |
|---|---|
| Pending registrations per phone | 1 |
| Registrations per phone in 24 hours | 3 |
| Registrations per service in 24 hours | 150 |
| Login emails per address in 24 hours | 3 |

The service must still accept QR check-in. Satellite, Quest Circle and
ministries must be active rows that agree. A phone already linked is refused.

## Public functions

`getCheckinDevice`, `getRegistrationOptions`, `submitRegistration`: keyed by the
session `qr_token`.

- They return only `linked` or `pending`, and the first name of the member a
  linked phone belongs to. The options call returns satellite, circle and
  ministry names.
- No member id is taken from the client.
- No score, candidate or match hint leaves the server.

## Admin actions

Page: `/admin/claims`, tab **Registrations** (`?tab=registrations`).

| Action | Permission |
|---|---|
| Read the queue, pending count | `cell_groups.write` |
| Link, New member, Reject, record diff | `members.write` |
| List and remove remembered phones | `members.write` |
| Send or resend a login | `users.manage` |

- Candidates are recomputed on each read, not stored.
- Only a `pending` row can be decided. Of two concurrent decisions, one wins.
- A phone already on another record is refused before any write.
- **Link** writes only the ticked fields that differ. Fields empty on the record
  start ticked. Mobile and email also need the birthday equal to the record.
  A typed discipler name is a hint: the discipler is the record the admin picks.
- **New member** goes through `createMember` (validation, name review, Agapay
  enrollment). `city` is blank.
- After a link: phone claimed, check-ins moved (one per service, extra rows
  `ignored`), Quest Circle added as member, ministries added as volunteer,
  Agapay enrollment. A failed later step is saved in `note`.
- **Remove** on a phone sets `revoked_at`.

## Member login email

Built and off. Two switches, both required:

1. `MEMBER_LOGIN_ENABLED` constant in `src/lib/registrationReview.ts`
   (`false`): hides the buttons.
2. Server env `MEMBER_LOGIN_ENABLED=true`: without it `sendRegistrationLogin`
   refuses.

When on: the address must equal the email on the member record, the registering
phone must not be removed, and a non-admin grants no role above their own. A
failed account setup deletes the half-made account.

## Security rules to keep

- Public functions keep the return values above.
- Store the key hash only. Never return it.
- A linked phone gives check-in only. No profile, giving or account access.
- Never auto-create a member.
- Keep the review holds and limits.

## Tests

- `src/tests/lib/`: `registration`, `registrationNames`, `registrationReview`,
  `registrationLogin`, `deviceKey`
- `src/tests/server/`: `memberRegistration`, `memberRegistrationAdmin`,
  `registrationLogin`, `publicCheckIn`, `authGuards`
- `src/tests/components/`: `Registration`, `RegistrationForm`
