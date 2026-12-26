# API Testing Runbook

End-to-end manual test of every endpoint, in dependency order. Work top to bottom —
each step produces a token or an id that later steps need.

```bash
B=http://localhost:3000/api          # PORT from .env (3000)
```

---

## 0. Prerequisites

- [ ] MongoDB running; `.env` has `PORT`, `MONGO_URI`, `JWT_SECRET` (optional: `APP_TIMEZONE`, default `Asia/Kolkata`)
- [ ] `npm run dev` is up
- [ ] `curl $B/health` → `{ "message": "Server is running" }`

Save each login token in a shell variable: `$SUPER`, `$ADMIN`, `$EMP`.
Test against your **local** database, never Atlas.

---

## API map — all endpoints

Every API returns JSON. Errors are always `{ "message": "..." }`.
Common errors for every protected route: no token → `401 "No token provided"`,
bad/expired token → `401 "Invalid or expired token"`, wrong role → `403 "Forbidden"`,
module turned off → `403 "The <module> module is not enabled for your company"`, unknown URL → `404 "Route not found: ..."`.

### 🔑 Auth — `/api/auth` (no token)
| Method | URL | Who | Body |
|---|---|---|---|
| POST | `/auth/login` | superadmin, admin | `{ email, password }` |
| POST | `/auth/login-code` | employee | `{ code }` |

### 💻 Superadmin — `/api/superadmin` (role `superadmin`)
| Method | URL | Purpose |
|---|---|---|
| POST | `/superadmin/companies` | Create company + its admin |
| GET | `/superadmin/admins?page=&limit=` | List admins (paginated) |
| GET | `/superadmin/companies/:id/modules` | See a company's modules |
| PATCH | `/superadmin/companies/:id/modules` | Turn modules on/off |

### 💻 Admin — `/api/admin` (role `admin`, own company only)
| Module | Method | URL | Purpose |
|---|---|---|---|
| — | GET | `/admin/settings` | Modules (read-only) + settings |
| — | PATCH | `/admin/settings` | Geofence on/off, tracking interval |
| — | POST | `/admin/users` | Create employee (returns `loginCode` once) |
| — | GET | `/admin/users` | List employees (with sites + shift) |
| — | PUT | `/admin/users/:id` | Update employee |
| — | DELETE | `/admin/users/:id` | Delete employee |
| — | POST | `/admin/users/:id/reset-code` | New login code |
| attendance | PUT | `/admin/users/:id/sites` | Assign sites |
| attendance | PUT | `/admin/users/:id/shift` | Assign shift |
| attendance | POST/GET | `/admin/sites` | Create / list sites |
| attendance | GET/PUT/DELETE | `/admin/sites/:id` | One site |
| attendance | POST/GET | `/admin/shifts` | Create / list shifts |
| attendance | GET/PUT/DELETE | `/admin/shifts/:id` | One shift |
| attendance | GET | `/admin/attendance?from=&to=&userId=&siteId=` | Attendance records |
| attendance | GET | `/admin/attendance/overview?date=` | Today's dashboard |
| attendance | GET | `/admin/attendance/report?month=&userId=&format=csv` | Monthly report |
| leave | POST/GET | `/admin/leave/types` | Create / list leave types |
| leave | PUT/DELETE | `/admin/leave/types/:id` | Update / delete leave type |
| leave | GET | `/admin/leave/requests?status=` | All leave requests |
| leave | PATCH | `/admin/leave/requests/:id/approve` | Approve |
| leave | PATCH | `/admin/leave/requests/:id/reject` | Reject `{ reason }` |
| payroll | POST | `/admin/payroll/generate` | Create/refresh drafts `{ month }` |
| payroll | GET | `/admin/payroll?month=&format=csv` | Month's payroll |
| payroll | GET | `/admin/payroll/:id` | One payslip |
| payroll | PATCH | `/admin/payroll/:id` | Bonus/deduction (draft only) |
| payroll | POST | `/admin/payroll/:id/finalize` | Lock + show to employee |
| payroll | POST | `/admin/payroll/:id/mark-paid` | Mark paid `{ paymentReference }` |
| patrol | POST/GET | `/admin/patrol/checkpoints?siteId=` | Create / list QR checkpoints |
| patrol | GET/PUT/DELETE | `/admin/patrol/checkpoints/:id` | One checkpoint |
| patrol | POST | `/admin/patrol/checkpoints/:id/regenerate-qr` | New QR (old one stops working) |
| patrol | POST/GET | `/admin/patrol/routes?siteId=` | Create / list patrol routes |
| patrol | GET/PUT/DELETE | `/admin/patrol/routes/:id` | One route |
| patrol | GET | `/admin/patrol/scans?siteId=&userId=&checkpointId=&from=&to=&page=&limit=` | Scan history |
| — | GET | `/admin/alerts?status=&type=&page=&limit=` | Alerts + `openCount` |
| — | PATCH | `/admin/alerts/:id/resolve` | Resolve `{ note }` |
| liveTracking | GET | `/admin/tracking/live` | Everyone on duty + last location |
| liveTracking | GET | `/admin/tracking/history?userId=&date=` | One employee's path for a day |

### 📱 Mobile — `/api/mobile` (role `user`, own data only)
| Module | Method | URL | Purpose |
|---|---|---|---|
| — | GET | `/mobile/settings` | Which modules/screens are on + settings |
| — | POST | `/mobile/sos` | Emergency alert (always works) |
| attendance | GET | `/mobile/sites` | My assigned active sites |
| attendance | GET | `/mobile/shift` | My shift (or null) |
| attendance | POST | `/mobile/attendance/check-in` | Check in `{ lat, lng, accuracy, isMock }` |
| attendance | POST | `/mobile/attendance/check-out` | Check out (location optional) |
| attendance | GET | `/mobile/attendance?date=` | My record for a day |
| attendance | GET | `/mobile/attendance/history?month=` | My month, day by day |
| leave | GET | `/mobile/leave/balances` | My leave balances |
| leave | GET/POST | `/mobile/leave/requests` | My requests / apply |
| leave | PATCH | `/mobile/leave/requests/:id/cancel` | Cancel `{ reason }` |
| payroll | GET | `/mobile/payroll` | My payslips (finalized/paid only) |
| patrol | POST | `/mobile/patrol/scan` | Scan a QR checkpoint |
| patrol | GET | `/mobile/patrol/routes` | My routes + this round's progress |
| patrol | GET | `/mobile/patrol/scans` | My scans today |
| liveTracking | POST | `/mobile/tracking/pings` | Upload GPS points (while checked in) |

### ⚙️ Scripts
| Command | Purpose |
|---|---|
| `npm run seed:superadmin -- <email> <password> "<name>"` | Create a superadmin |
| `npm run reset:superadmin -- <email> <newPassword>` | Reset a forgotten superadmin password |
| `npx ts-node src/scripts/checkBalanceDelta.ts` | Leave balance math self-check → `balanceDelta ok` |

### ⏱️ Background job
The server checks patrol routes **every 5 minutes** and raises `missed_checkpoint` alerts.
Disable with `PATROL_MONITOR=off` in `.env`.

---

## 1. Auth

### 1.1 Create + log in as superadmin
```bash
npm run seed:superadmin -- super@test.local 'Super@12345' "Super Admin"
curl -X POST $B/auth/login -H "Content-Type: application/json" \
  -d '{"email":"super@test.local","password":"Super@12345"}'
```
Expect `200 { token, user }` → save as **SUPER**.
- [ ] wrong password → `401 "Invalid credentials"`
- [ ] missing field → `400 "email and password are required"`
- [ ] password < 8 chars in seed → `"Password must be at least 8 characters"`

---

## 2. Superadmin

### 2.1 Create company + admin
```bash
curl -X POST $B/superadmin/companies -H "Content-Type: application/json" -H "Authorization: Bearer $SUPER" \
  -d '{"companyName":"Acme Security","adminName":"Alice","adminEmail":"alice@acme.com","adminPassword":"Admin@123"}'
```
Expect `201 { company: { id, name, slug }, admin }` → save `company.id` as **COMPANY**.
- [ ] same company name → `409 "Company already exists"`
- [ ] with ADMIN token → `403 "Forbidden"`

### 2.2 List admins
```bash
curl "$B/superadmin/admins?page=1&limit=10" -H "Authorization: Bearer $SUPER"
```
Expect `{ admins: [{ name, email, companyId: { _id, name, slug } }], pagination: { total, page, limit, totalPages } }`.

### 2.3 Modules
```bash
curl $B/superadmin/companies/$COMPANY/modules -H "Authorization: Bearer $SUPER"
curl -X PATCH $B/superadmin/companies/$COMPANY/modules -H "Content-Type: application/json" \
  -H "Authorization: Bearer $SUPER" -d '{"leave":false}'
```
Modules: `attendance`, `leave`, `payroll`, `patrol`, `liveTracking` — **all `true` by default**.
- [ ] unknown module → `400 "Unknown module(s): ..."`
- [ ] `"no"` instead of `false` → `400 "Must be true or false: leave"`
- [ ] empty body → `400`
- [ ] bad id → `404 "Company not found"`
- [ ] turn `leave` back on (`{"leave":true}`) before continuing

### 2.4 Admin login
```bash
curl -X POST $B/auth/login -H "Content-Type: application/json" \
  -d '{"email":"alice@acme.com","password":"Admin@123"}'
```
Save as **ADMIN**.

---

## 3. Admin — settings

```bash
curl $B/admin/settings -H "Authorization: Bearer $ADMIN"
```
Expect `{ modules: {...}, settings: { geofence: { enabled: false }, tracking: { intervalMinutes: 5 } } }`.

```bash
curl -X PATCH $B/admin/settings -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" \
  -d '{"geofence":{"enabled":true},"tracking":{"intervalMinutes":5}}'
```
- [ ] `{"geofence":{"radius":100}}` → `400 "Unknown geofence field(s): radius"` (radius is per site)
- [ ] `{"tracking":{"intervalMinutes":0}}` → `400` (must be 1–60)
- [ ] `{"patrol":true}` → `400 "Unknown setting(s): patrol"`
- [ ] empty body → `400`
- [ ] set geofence back to `false` until section 6

---

## 4. Admin — employees

### 4.1 Create
```bash
curl -X POST $B/admin/users -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" \
  -d '{"name":"Bob","phone":"9999999999","designation":"Guard","department":"Security","joinDate":"2026-11-01","monthlySalary":30000}'
```
Expect `201 { user, loginCode }` → save `user.id` as **USER** and the 6-digit **loginCode** (shown only once).
- [ ] missing `name` → `400 "name is required"`
- [ ] `joinDate:"01-11-2026"` → `400 "joinDate must be a date like 2026-01-31"`
- [ ] `monthlySalary:-5` → `400`
- [ ] same phone twice in a company → `409 "This phone number is already used in your company"`
- [ ] no phone (two employees) → both succeed

### 4.2 List / update / delete / reset code
```bash
curl $B/admin/users -H "Authorization: Bearer $ADMIN"
curl -X PUT $B/admin/users/$USER -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" -d '{"designation":"Senior Guard"}'
curl -X POST $B/admin/users/$USER/reset-code -H "Authorization: Bearer $ADMIN"
curl -X DELETE $B/admin/users/<OTHER_ID> -H "Authorization: Bearer $ADMIN"
```
- [ ] list includes `siteIds: [{ _id, name }]` and `shiftId: { name, startTime, endTime }`
- [ ] `{"phone":""}` on update → phone removed
- [ ] reset-code → `{ message: "Login code reset", loginCode }`; old code stops working
- [ ] bad / other company's id → `404 "User not found"`

### 4.3 Employee login
```bash
curl -X POST $B/auth/login-code -H "Content-Type: application/json" -d '{"code":"<loginCode>"}'
```
Save as **EMP**.
- [ ] wrong code → `401 "Invalid code"`

---

## 5. Admin — sites, shifts, assignment

### 5.1 Sites (office / guard locations)
```bash
curl -X POST $B/admin/sites -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" \
  -d '{"name":"Head Office","address":"CP, Delhi","lat":28.6139,"lng":77.2090,"radius":150}'
```
Expect `201 { site: { id, name, lat, lng, radius, isActive } }` → save as **SITE**.
- [ ] radius omitted → `100`
- [ ] missing lat/lng → `400 "lat and lng are required"`; only lat on update → `400 "send lat and lng together"`
- [ ] `lat: 95` or `"28.6"` (text) → `400`; `radius: 5` → `400` (10–5000)
- [ ] duplicate name → `409 "This name is already used in your company"`
- [ ] `GET /admin/sites`, `GET/PUT/DELETE /admin/sites/:id`; `{"isActive":false}` turns it off
- [ ] other company's site id → `404 "Site not found"`
- [ ] deleting a site removes it from every employee

### 5.2 Shifts
```bash
curl -X POST $B/admin/shifts -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" \
  -d '{"name":"General","startTime":"09:00","endTime":"18:00","graceMinutes":10,"workingDays":[1,2,3,4,5,6]}'
```
Save `shift.id` as **SHIFT**. `workingDays`: 0 = Sun … 6 = Sat (default Mon–Sat).
`endTime` earlier than `startTime` = night shift (`overnight: true`).
- [ ] `startTime:"25:00"` → `400`; same start/end → `400`; `workingDays:[7]` → `400`
- [ ] deleting a shift → its employees become "no shift"; old attendance keeps its own copy

### 5.3 Assign site + shift to the employee
```bash
curl -X PUT $B/admin/users/$USER/sites -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" -d "{\"siteIds\":[\"$SITE\"]}"
curl -X PUT $B/admin/users/$USER/shift -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" -d "{\"shiftId\":\"$SHIFT\"}"
```
- [ ] `siteIds: []` → removed from all sites; `shiftId: null` → no shift
- [ ] other company's site/shift → `400 "... not found in your company"`
- [ ] `siteIds` not a list → `400`

---

## 6. Mobile — attendance

### 6.1 What the app needs first
```bash
curl $B/mobile/settings -H "Authorization: Bearer $EMP"   # modules + geofence + tracking interval
curl $B/mobile/sites    -H "Authorization: Bearer $EMP"   # my active sites
curl $B/mobile/shift    -H "Authorization: Bearer $EMP"   # my shift
```

### 6.2 Check-in — geofence OFF
```bash
curl -X POST $B/mobile/attendance/check-in -H "Authorization: Bearer $EMP"
```
Expect `201`. Location optional (saved if sent). With a shift: `isLate`, `lateMinutes`, `shift` copy saved.
- [ ] again → `400 "Already checked in today"`
- [ ] with ADMIN token → `403`

### 6.3 Check-in — geofence ON (admin sets `{"geofence":{"enabled":true}}`; use a fresh employee)
```bash
curl -X POST $B/mobile/attendance/check-in -H "Content-Type: application/json" -H "Authorization: Bearer $EMP" \
  -d '{"lat":28.6141,"lng":77.2093,"accuracy":12,"isMock":false}'
```
| Situation | Expected |
|---|---|
| inside site radius | `201`, `checkInSiteId`, `checkInDistance` saved |
| no lat/lng | `400 "Location is required to check in (lat, lng)"` |
| no accuracy | `400 "accuracy is required to check in"` |
| accuracy > 100 m | `400 "GPS signal is weak (±N m)..."` |
| `isMock: true` | `403 "Fake location detected..."` |
| no site assigned | `403 "No site assigned to you..."` |
| all assigned sites inactive | `403 "None of your assigned sites is active..."` |
| outside radius | `403 "You are N m away from <site>. Move within R m..."` |

With several sites, the **nearest** one is used. Dates use India time (`APP_TIMEZONE`).

### 6.4 Check-out
```bash
curl -X POST $B/mobile/attendance/check-out -H "Content-Type: application/json" -H "Authorization: Bearer $EMP" \
  -d '{"lat":28.6141,"lng":77.2093,"accuracy":10}'
```
Expect `200` with `checkOutTime`, `totalHours`; with a shift also `isEarlyLeave`, `earlyLeaveMinutes`, `overtimeMinutes`.
Location never blocks check-out.
- [ ] again → `400 "Already checked out today"`
- [ ] never checked in → `400 "You have not checked in today"`
- [ ] night shift (22:00→06:00): check-out next morning closes last night's record

### 6.5 My attendance
```bash
curl "$B/mobile/attendance?date=2026-12-26" -H "Authorization: Bearer $EMP"
curl "$B/mobile/attendance/history?month=2026-12" -H "Authorization: Bearer $EMP"
```
History: `{ month, totals, days: [{ date, status, isLate, ... }] }`.
Status values: `checked_in`, `checked_out`, `on_leave`, `weekly_off`, `not_checked_in` (today), `absent`.
- [ ] no record → `404 "Attendance record not found"`
- [ ] `month=2026-1` → `400`; future month → `400`

---

## 7. Admin — attendance views

```bash
curl "$B/admin/attendance?from=2026-12-01&to=2026-12-31&siteId=$SITE" -H "Authorization: Bearer $ADMIN"
curl "$B/admin/attendance/overview?date=2026-12-26" -H "Authorization: Bearer $ADMIN"
curl "$B/admin/attendance/report?month=2026-11" -H "Authorization: Bearer $ADMIN"
curl -o attendance.csv "$B/admin/attendance/report?month=2026-11&format=csv" -H "Authorization: Bearer $ADMIN"
```
- [ ] overview → `summary: { total, present, checkedOut, late, onLeave, weeklyOff, notCheckedIn }`, `sites: [...]`
  (plus "No site assigned"), `employees: [{ status, isLate, checkInSite, checkInDistance, flags }]`
- [ ] `flags` shows `mock_location` / `weak_gps` for suspicious check-ins made while geofence was OFF
- [ ] past date counts only employees who had joined by then
- [ ] report row: `workingDays, present, late, earlyLeave, absent, paidLeave, unpaidLeave, weeklyOff, totalHours, overtimeMinutes`
- [ ] CSV downloads as `attendance-2026-11.csv`
- [ ] bad `siteId` / `userId` / `from` → `400`; future date → `400`

---

## 8. Leave

### 8.1 Leave types (admin)
```bash
curl -X POST $B/admin/leave/types -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" \
  -d '{"name":"Annual Leave","yearlyQuota":12,"accrualType":"ANNUAL","isPaid":true,"allowHalfDay":true,"minimumNoticeDays":0,"maximumConsecutiveDays":10}'
```
Expect `201 { policy }` → save `policy._id` as **POLICY**. `isPaid:false` = unpaid leave (deducted in payroll).
- [ ] missing `name` → `400`; duplicate → `400 "Leave policy with this name already exists"`
- [ ] `GET /admin/leave/types`, `PUT/DELETE /admin/leave/types/:id`; bad id → `404`

### 8.2 Balance (employee)
```bash
curl $B/mobile/leave/balances -H "Authorization: Bearer $EMP"
```
`available = allocated + carryForward + manualAdjustment − used − pending`; each item has `leaveTypeId: { name, isPaid, ... }`.

### 8.3 Apply → approve / reject / cancel
```bash
curl -X POST $B/mobile/leave/requests -H "Content-Type: application/json" -H "Authorization: Bearer $EMP" \
  -d "{\"leaveTypeId\":\"$POLICY\",\"startDate\":\"2027-01-05\",\"endDate\":\"2027-01-07\",\"reason\":\"Family trip\"}"
curl "$B/admin/leave/requests?status=PENDING" -H "Authorization: Bearer $ADMIN"
curl -X PATCH $B/admin/leave/requests/<REQ>/approve -H "Authorization: Bearer $ADMIN"
curl -X PATCH $B/admin/leave/requests/<REQ2>/reject -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" -d '{"reason":"Busy week"}'
curl -X PATCH $B/mobile/leave/requests/<REQ3>/cancel -H "Content-Type: application/json" -H "Authorization: Bearer $EMP" -d '{"reason":"Plans changed"}'
```
- [ ] apply → `PENDING`, balance `pending` goes up
- [ ] approve → `used` goes up, `pending` down; again → `400 "Request is already APPROVED"`
- [ ] reject / cancel → held days released
- [ ] employee sees only own requests; admin sees whole company

| Leave input | Expected |
|---|---|
| bad date `2026-02-30` or `1/5/2027` | `400 "startDate and endDate must be dates like 2026-01-31"` |
| start > end | `400 "Start date cannot be after end date"` |
| missing field | `400 "Missing required fields"` |
| leave type not in company | `404 "Leave policy not found"` |
| more days than available | `400 "Insufficient leave balance"` |
| overlaps existing request | `409 "You already have leave in this period"` |
| half day not allowed | `400 "Half-day is not allowed for this leave type"` |
| too many consecutive days | `400 "Exceeds maximum consecutive days (N)"` |
| inside notice period | `400 "Requires N days notice"` |
| document required, none sent | `400 "Supporting document required for this leave type"` |
| cancel started approved leave | `400 "Cannot cancel leave that has already started"` |

---

## 9. Payroll (admin + employee)

Rule: per day = salary ÷ days in month; payable = present + paid leave + weekly off;
net = per day × payable + adjustment. A mid-month joiner is paid pro-rata.

```bash
curl -X POST $B/admin/payroll/generate -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" -d '{"month":"2026-11"}'
curl "$B/admin/payroll?month=2026-11" -H "Authorization: Bearer $ADMIN"
curl -X PATCH $B/admin/payroll/<PAY> -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" -d '{"adjustmentAmount":1000,"adjustmentReason":"Bonus"}'
curl -X POST $B/admin/payroll/<PAY>/finalize -H "Authorization: Bearer $ADMIN"
curl -X POST $B/admin/payroll/<PAY>/mark-paid -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" -d '{"paymentReference":"UPI-123"}'
curl $B/mobile/payroll -H "Authorization: Bearer $EMP"
curl -o payroll.csv "$B/admin/payroll?month=2026-11&format=csv" -H "Authorization: Bearer $ADMIN"
```
- [ ] generate → `{ generated: [names], skipped: [{ name, reason }] }` (no salary / joined later / already finalized)
- [ ] current or future month → `400 "Payroll can only be generated for a month that has ended"`
- [ ] regenerate keeps the admin's adjustment; FINALIZED/PAID rows untouched
- [ ] adjust a finalized one → `400 "Payroll is FINALIZED and can't be changed"`; net < 0 → `400`
- [ ] mark-paid before finalize → `400 "Finalize the payroll before marking it paid"`
- [ ] employee sees only FINALIZED/PAID payslips (never drafts)
- [ ] other company's payroll id → `404`

---

## 10. Patrol (guard)

### 10.1 Checkpoints (admin)
```bash
curl -X POST $B/admin/patrol/checkpoints -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" \
  -d "{\"siteId\":\"$SITE\",\"name\":\"Gate\",\"lat\":28.6145,\"lng\":77.2095,\"radius\":30}"
```
Save `checkpoint.id` as **CP** and `checkpoint.qrCode` as **QR** (print it as a QR sticker).
Without lat/lng the site's location + radius is used.
- [ ] other company's site → `400 "Site not found in your company"`
- [ ] `POST /admin/patrol/checkpoints/$CP/regenerate-qr` → old QR returns `404` on scan
- [ ] delete → removed from every route

### 10.2 Patrol route (admin)
```bash
curl -X POST $B/admin/patrol/routes -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" \
  -d "{\"siteId\":\"$SITE\",\"name\":\"Night Round\",\"checkpointIds\":[\"$CP\"],\"userIds\":[\"$USER\"],\"startTime\":\"22:00\",\"endTime\":\"06:00\",\"intervalMinutes\":60}"
```
- [ ] checkpoint from another site → `400`; `intervalMinutes` < 15 → `400`; changing `siteId` → `400`

### 10.3 Scan (guard — must be checked in and assigned to the site)
```bash
curl -X POST $B/mobile/patrol/scan -H "Content-Type: application/json" -H "Authorization: Bearer $EMP" \
  -d "{\"qrCode\":\"$QR\",\"lat\":28.61452,\"lng\":77.20952,\"accuracy\":10,\"note\":\"All clear\"}"
curl $B/mobile/patrol/routes -H "Authorization: Bearer $EMP"
curl $B/mobile/patrol/scans  -H "Authorization: Bearer $EMP"
```
| Situation | Expected |
|---|---|
| OK | `201 "Scanned Gate"` with distance |
| not checked in | `403 "Check in before patrolling"` |
| not assigned to site | `403 "You are not assigned to this site"` |
| too far | `403 "You are N m from Gate..."` |
| fake GPS / weak GPS / no location | `403` / `400` / `400` |
| unknown or old QR | `404 "Invalid or inactive QR code"` |
| `photoUrl` not http(s) | `400` |

- [ ] `/mobile/patrol/routes` → `currentRound`, `nextRoundStart`, checkpoints `done/scannedBy`
- [ ] admin: `GET /admin/patrol/scans?userId=$USER` (paginated)

### 10.4 Missed checkpoints → alerts
Wait for a round to end without scanning (job runs every 5 min), then:
```bash
curl "$B/admin/alerts?status=open&type=missed_checkpoint" -H "Authorization: Bearer $ADMIN"
curl -X PATCH $B/admin/alerts/<ALERT>/resolve -H "Content-Type: application/json" -H "Authorization: Bearer $ADMIN" -d '{"note":"Checked"}'
```
- [ ] one alert per checkpoint per round (never duplicated)
- [ ] resolve again → `400 "Alert is already resolved"`

---

## 11. Live tracking + SOS

```bash
curl -X POST $B/mobile/tracking/pings -H "Content-Type: application/json" -H "Authorization: Bearer $EMP" \
  -d '{"pings":[{"lat":28.6140,"lng":77.2091,"accuracy":8,"isMock":false,"recordedAt":"2026-12-26T10:15:00Z"}]}'
curl $B/admin/tracking/live -H "Authorization: Bearer $ADMIN"
curl "$B/admin/tracking/history?userId=$USER&date=2026-12-26" -H "Authorization: Bearer $ADMIN"
curl -X POST $B/mobile/sos -H "Content-Type: application/json" -H "Authorization: Bearer $EMP" -d '{"lat":28.61,"lng":77.20,"message":"Intruder"}'
```
- [ ] pings only while checked in → else `403 "Tracking works only while you are checked in"`
- [ ] max 100 per call; `recordedAt` within last 24 h; bad lat → `400 "pings[i]: ..."`
- [ ] response `{ saved, insideSite, alertCreated }`; geofence ON + outside → one `geofence_exit` alert per day
- [ ] live map → `{ intervalMinutes, employees: [{ location, stale, minutesSinceUpdate }] }` (`stale` = no update for 2 intervals)
- [ ] history → `{ distanceKm, points: [...] }`; other company's user → `404`
- [ ] SOS → `201`, alert type `sos`; works even with `liveTracking` OFF
- [ ] pings are deleted automatically after 30 days

---

## 12. Module switches (superadmin)

Turn each module OFF, check the APIs are blocked with `403 "The <module> module is not enabled for your company"`, then turn it back ON.

| Module | Blocks |
|---|---|
| `attendance` | `/admin/attendance`, `/admin/sites`, `/admin/shifts`, `/admin/users/:id/sites|shift`, `/mobile/attendance`, `/mobile/sites`, `/mobile/shift` |
| `leave` | `/admin/leave/*`, `/mobile/leave/*` |
| `payroll` | `/admin/payroll/*`, `/mobile/payroll` |
| `patrol` | `/admin/patrol/*`, `/mobile/patrol/*` (and the missed-checkpoint job skips the company) |
| `liveTracking` | `/admin/tracking/*`, `/mobile/tracking/pings` |

Always available: auth, users, settings, alerts, SOS.

---

## 13. Known gaps (not built yet)

- Photo upload to S3 — patrol scans take a `photoUrl` link for now.
- Push notifications (Firebase) — the dashboard should poll `/admin/alerts` and `/admin/tracking/live`.
- Real-time updates (Socket.io) — polling for now.
- No list/detail/status APIs for companies (`GET /superadmin/companies`) — company ids come from `/superadmin/admins`.
- Admin can't see an employee's leave balance; no manual balance adjustment; no year-end carry-forward.
- Leave days count weekends/holidays; no holiday calendar yet.
- Login doesn't check role per endpoint (`/auth/login` would accept an employee with a password).
- Weekly offs in reports use the employee's **current** shift, even for past months.
