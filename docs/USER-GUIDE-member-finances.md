# User Guide: Member Finances (Giving Statement & Expense Reports)

This guide covers the member-facing finance features and the admin/finance steps
that support them. Three audiences: **Admins**, **Members**, and **Finance**.

---

## 1. Admins: link a signup to its member record

**Why:** Member records (with their giving already tagged) were imported first.
As people sign up, each new account must be connected to its existing member
record so their **Giving Statement** shows the right history. An account links by
itself only when its **email matches** the email on the member record. Link the
rest here.

**How:**
1. Go to **Admin → Users**.
2. Find the account. Under their email you'll see either:
   - **"Link member record"** (account is not linked), or
   - **"Linked: <name> · Change"** (already linked).
3. Click it. In the dialog, **search by name or email**.
4. Each result shows the member's **satellite** and **total giving on record**, and
   flags anyone **already linked to another account**. Pick the correct person and
   click **Link**.
5. To disconnect, open the dialog and click **Unlink**.

**Rules & tips:**
- One member record can be linked to only **one** account (the dialog blocks
  double-linking).
- If a duplicate member record exists, link the account to the **original**
  (income-tagged) record; then archive the duplicate from the members directory.

---

## 2. Members: my Giving Statement (SOA)

**Where:** Profile → **My Giving Statement** (`/profile/giving`).

- Shows **your own** contributions only (tithes, offerings, missions recorded
  against you). You never see anyone else's giving.
- **Period filter:** All time / This year / Last 12 months.
- Shows your **total given**, a breakdown **by category**, and your full
  **transaction history**.
- **Download** as PDF or Excel.

> If you see "No giving record yet, your account isn't linked," ask an admin to
> link your account (Section 1).

---

## 3. Members: request a Church Expense Report

**Where:** Profile → **Church Expense Report** (`/profile/expense-report`).

- This is a report of **how the church used its funds** (church-wide expenses),
  separate from your personal giving.
- Only **linked** accounts can request one. (If unlinked, you'll see a notice to
  contact an admin.)
- **To request:** pick a **From** and **To** date, add an optional note, and
  **Submit request**. Finance reviews it.
- **Statuses:** *Pending review* → *Released* (or *Rejected*, with a note).
- When **Released**, click **View report** to see an **aggregate summary by
  category** (Utilities, Supplies, Equipment, Events, Programs) with a total, and
  **Download PDF**. Individual expense line items are not shown, figures are
  aggregate only.

---

## 4. Finance: PIN

The first visit to Finances shows **Set your finance PIN**: **New PIN**,
**Confirm PIN**, **Set PIN & Continue** (4 to 12 characters). Later visits:
**Enter your finance PIN to continue**.

- The unlock lasts 60 minutes. Then the PIN screen returns.
- 5 wrong entries lock the PIN for 15 minutes.
- Sign-out ends the unlock.
- PIN forgotten: an admin resets it in **Admin → Users**.

---

## 5. Finance: void and restore

Transactions are never deleted.

**Void** (a wrong or duplicate entry):

1. Open the transaction.
2. **Void**.
3. **Void reason** (3 to 200 characters), then **Void**.

A voided transaction leaves all totals, reports, exports and giving statements.

**Show voided** (switch above the list) lists voided entries with a **Voided**
badge and the reason.

**Restore:** turn on **Show voided**, open the transaction, **Restore**. It
counts again. Restore needs **Manage finances**. A voided entry cannot be edited
before restore.

Every create, edit, void and restore is recorded with the account and the time.
"Change saved, audit record failed. Report to an admin.": do not enter it again.

---

## 6. Finance: review expense report requests

**Where:** Finances → **Report Requests** (`/finances/report-requests`).
Requires **View finances** and the finance PIN. Release and reject require
**Manage finances**.

1. The queue lists the requester, period and status. Filter by
   **Pending / Released / Rejected / All**.
2. For a **Pending** request:
   - **Release**: the member can view and download the report for that period.
   - **Reject**: optional note, shown to the member.
3. Each request is reviewed once.

---

## Who can see what

| Data | Member (self) | Finance / Admin |
|------|---------------|-----------------|
| Own giving statement | Yes | Yes |
| Another member's giving | No | Yes |
| Church expense line items | No | Yes |
| Released expense report (totals) | Yes | Yes |

Staff finance screens need a permission and the finance PIN. Members only reach
their own data.
