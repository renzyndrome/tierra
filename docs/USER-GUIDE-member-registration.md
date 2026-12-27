# Member registration at check-in: user guide

One registration on a member's own phone. Later scans: one tap, no typing.

## For members

### First visit

Tick **First time here** on the check-in form. A **Who invited you** box opens
(optional). No registration is offered on a first visit.

### Register

1. Scan the service QR code.
2. Type **Your name**, then **Check in**. Leave **First time here** unticked.
3. Under the confirmation, card **Quest Laguna account**: tap **Register**, or
   **Not now**.

**Step 1 of 3, Name and birthday**

- First name, Last name
- Birthday: Month, Day, Year

**Step 2 of 3, Contact**

- Mobile number (11 digits, starts with 09)
- Email address

**Step 3 of 3, Church**

- Satellite
- Quest Circle (optional): satellite first, then search. **No circle** is allowed.
- Discipler name (optional)
- Ministries (optional)
- Year joined (optional): **Not sure** is allowed.

**Next** and **Back** move between steps. **Submit registration** sends it.
**Cancel** leaves the form.

Result:

- **Registered.** The phone is set up.
- **Registration under review.** An admin checks it. Attendance already counts.

Then **Done**.

### Next scan

The page shows **Welcome back, <first name>.** Tap **Check in**.

Another person on the same phone: tap **Not <first name>**, then use the form.

### New phone or cleared browser

The new phone shows the normal form. Check in, then **Register** again. The
request goes to review. An admin links it and removes the old phone.

## For admins

Open `/admin/claims` (admins: Settings, **Member Sign-ups**), tab
**Registrations**.
The Settings page also has a **Registrations** button with the waiting count.

Filters: **Pending**, **Linked**, **Rejected**. Ten per page, **Previous** and
**Next**.

### A pending card

The card shows the answers, the service, and **Possible matches**. Each match
has a score such as **85% match**, the match reasons and the satellite.
**Already linked** means an account or another phone uses that record.

A high score is not proof. Check the birthday and contact details first.

| Button | Use |
|---|---|
| **Link** | The match is the same person |
| **Pick other record** | The right record is not listed. Search under **Member record** |
| **New member** | No record yet |
| **Reject** | Unknown person or test entry. Optional note |

### Link

The **Link record** window lists each answer that differs: **Answer** and
**Record**. Ticked answers replace record values. Empty fields start ticked.
Untick anything doubtful.

For **Discipler**, pick the person under **Discipler record**. The typed name is
only a hint.

Then **Link**. The phone is remembered, earlier check-ins from that phone move
to the member, and the Quest Circle and ministries are added. A note on the
card lists anything not done.

"Email already on another record. Untick Email.": untick **Email**, then
**Link** again.

### New member

**New member**, pick the discipler record when a name was typed, then
**Create record**. City stays blank: add it on the member record.

### Linked and rejected cards

**Auto-linked to** means the system matched name, birthday and contact by
itself. **Linked to** means an admin did it. **No login** is normal: member
logins are not open yet.

### Remembered phones

Member profile, section **Remembered phones**: first seen and last seen dates.
**Remove** ends one-tap check-in on that phone.

Member changed, lost or sold a phone:

1. Open the member profile.
2. **Remove** the old phone.
3. The member registers on the new phone. Link the request.

### Buttons missing

Viewing the list and making decisions need different permissions. Decisions and
**Remembered phones** need member edit access. Ask an admin.
