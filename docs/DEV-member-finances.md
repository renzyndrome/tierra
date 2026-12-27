# Member finances and finance authorization: developer notes

Companion to [USER-GUIDE-member-finances.md](./USER-GUIDE-member-finances.md).
Covers the Giving Statement, Church Expense Report, account linking and the
rules that protect finance data.

> `supabase/*.sql` is gitignored. This file is the tracked record of the schema.

## Features and key files

### Giving Statement (member, read only)
- `getMyGivingStatement` in `src/server/functions/finances.ts`. The member comes
  from the caller's token (`user_profiles.member_id`), never from input. No
  `finances.*` permission and no PIN.
- `src/routes/profile/giving.tsx`, `src/components/GivingStatement.tsx`,
  PDF and Excel in `src/lib/export.ts`.

### Church Expense Report
- Table `expense_report_requests`. The report is computed live.
- `src/server/functions/expenseReports.ts`: member functions are token scoped
  and need a linked member. `listExpenseReportRequests` needs `finances.read`;
  release and reject need `finances.write`. One review per request.
- Members see totals by category and satellite only, never line items.
- `src/routes/profile/expense-report.tsx`,
  `src/routes/finances/report-requests.tsx`.

### Account to member linking
- `searchLinkableMembers` and `linkAccountToMember` in
  `src/server/functions/users.ts` (`users.manage`). One member, one account.

## Authorization

- Server functions are directly invokable RPC endpoints with no middleware.
  Route guards protect nothing by themselves.
- Staff finance functions call `requirePermission` (`finances.read` or
  `finances.write`), then `requireFinanceUnlock`.
- Member self-service reads are the exception and never take a member or user id
  from input.

## Server-side finance PIN

Code: `financePin.ts` (functions), `_financeUnlock.ts`,
`src/server/financePinAttempt.ts`, `src/lib/financePinRules.ts`.

| Rule | Value (`src/lib/constants.ts`) |
|---|---|
| PIN length | 4 to 12 characters |
| Unlock time | 60 minutes (`FINANCE_UNLOCK_MINUTES`) |
| Wrong attempts before a lock | 5 (`FINANCE_PIN_MAX_ATTEMPTS`) |
| Lock time | 15 minutes (`FINANCE_PIN_LOCK_MINUTES`) |

- State: `user_finance_pins.failed_attempts`, `locked_until`, `unlocked_until`.
- The attempt is counted before the PIN is compared, so parallel guesses cannot
  skip the limit. Changing a PIN counts too.
- "Finance PIN required." sends the client back to the PIN screen.
- Sign-out ends the unlock (`lockFinanceOnSignOut`), best effort.
- While the three columns are missing, the unlock check is inactive and the
  server logs a warning. Any other database error denies.
- `clearFinancePin` (`users.manage`) removes another account's PIN, within the
  role rules in `financePinClearError`.

## No delete: void and restore

- `voidFinancialTransaction` needs a reason of 3 to 200 characters. It sets
  `voided_at`, `voided_by`, `void_reason`.
- `restoreFinancialTransaction` clears the three.
- A voided row cannot be edited. Restore first.

## Audit table

`financial_transaction_audit`: `transaction_id`, `action`
(`create | update | void | restore`), `actor_id`, `created_at`, `old_row`,
`new_row`, `reason`. Service role only, no foreign key on `transaction_id`.
No screen shows it yet.

The money change is saved before the audit row. A failed audit write is logged
in full and returns "Change saved, audit record failed. Report to an admin."

## Totals

Every total, report and export goes through `countedOnly` or `readCountedRows`
(`src/lib/financeLedger.ts`): voided rows are left out, and reads page past the
1,000-row cap. Use these for any new total.

## No direct table access

The browser reaches `financial_transactions` only through server functions.
`supabase/2026-12-28_finance_direct_access.sql` drops the client policies and
keeps RLS on. Verify with the queries in that file.

## Schema files

| File | Change |
|---|---|
| `2026-07-21_member_giving_rls.sql` | member read policy, later dropped |
| `2026-07-21_expense_report_requests.sql` | request table, service role only |
| `2026-12-27_policy_hardening.sql` | role and account policy limits |
| `2026-12-27_finance_accountability.sql` | void columns, audit table, PIN columns |
| `2026-12-28_finance_direct_access.sql` | no client policies on transactions |

Each has a rollback file.

## Gotchas

- Join hints: `satellites!members_satellite_id_fkey`,
  `satellites!financial_transactions_satellite_id_fkey`.
- The incomplete `Database` type gives `never` noise in `tsc`. The build does
  not type check.
- Tests: `src/tests/server/finances`, `financePin`, `financeUnlock`,
  `src/tests/lib/financeLedger`, `financePinRules`. The suite must be green.
