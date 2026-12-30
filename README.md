# Employee Management Backend

Multi-tenant SaaS backend for **employee management** (attendance, leave, payroll) and
**security-guard operations** (geofence, QR patrol, live tracking, SOS).

**Stack:** Node.js 20 · TypeScript · Express 5 · MongoDB (Mongoose 9) · JWT auth · GitHub Actions CI

One backend serves three clients:

| Client | Who | Logs in with | API prefix |
|---|---|---|---|
| 💻 Web dashboard | Superadmin (platform owner) | email + password | `/api/superadmin` |
| 💻 Web dashboard | Company admin | email + password | `/api/admin` |
| 📱 Mobile app | Employee / guard | 6-digit login code | `/api/mobile` |

Each prefix has **one guard** for its role, so a mobile token can never call an admin API (`403`).

For step-by-step tests of every endpoint, see **[TESTING.md](TESTING.md)**.

---

## Table of contents

1. [Quick start](#quick-start)
2. [Environment variables](#environment-variables)
3. [Project structure](#project-structure)
4. [How it works](#how-it-works) — tenants, roles, modules, settings
5. [API reference](#api-reference)
6. [Business rules](#business-rules) — geofence, shifts, reports, payroll, patrol, tracking
7. [Data models](#data-models)
8. [Scripts](#scripts)
9. [CI / deployment](#ci--deployment)
10. [Known issues](#known-issues)
11. [Not yet built](#not-yet-built)

---

## Quick start

```bash
npm install
# create .env (see Environment variables below)
npm run seed:superadmin -- admin@yourdomain.com 'StrongPass123' "Super Admin"
npm run dev                 # http://localhost:3000/api/health
```

Use a **local** MongoDB for development. Never point `npm run dev` at the production (Atlas) database.

---

## Environment variables

```env
PORT=3000
MONGO_URI=mongodb://localhost:27017/employee-management
JWT_SECRET=any-long-random-string
# optional
APP_TIMEZONE=Asia/Kolkata
PATROL_MONITOR=on
```

| Variable | Required | Notes |
|---|---|---|
| `PORT` | no | Default `5000` (we use `3000`) |
| `MONGO_URI` | yes | Local: `mongodb://localhost:27017/employee-management`. Production: Atlas URL — kept only on the server, never committed |
| `JWT_SECRET` | yes | Signs tokens (valid **7 days**) |
| `APP_TIMEZONE` | no | Business timezone for "today", shifts and reports. Default `Asia/Kolkata` |
| `PATROL_MONITOR` | no | `off` disables the 5-minute missed-patrol job |

`.env` is in `.gitignore` and is never committed.

---

## Project structure

```
src/
├── server.ts                   # Express app, route mounting, JSON 404, error handler, patrol job
├── config/db.ts                # connectDB()
├── middleware/
│   ├── auth.ts                 # protect (JWT → req.user), requireRole(...)
│   ├── requireModule.ts        # 403 when the company's module is OFF
│   └── errorHandler.ts         # every error → JSON (duplicate key → 409, bad JSON → 400)
├── routes/
│   ├── authRoutes.ts           # /api/auth           (no token)
│   ├── superadmin/             # /api/superadmin     (role superadmin)
│   ├── admin/                  # /api/admin          (role admin)
│   │   └── users · settings · sites · shifts · attendance · leave · payroll · patrol · alerts · tracking
│   └── mobile/                 # /api/mobile         (role user)
│       └── attendance · leave · patrol  (+ settings, sites, shift, payroll, tracking, sos in index.ts)
├── controllers/                # request handlers (validation + business logic)
├── services/
│   ├── attendanceReport.ts     # day-by-day status per employee (overview, report, history, payroll)
│   ├── payrollService.ts       # salary calculation + generate drafts
│   ├── patrolMonitor.ts        # missed-checkpoint alerts (runs every 5 min)
│   └── leaveBalanceService.ts  # leave allocation maths
├── models/                     # Mongoose schemas (see Data models)
├── utils/
│   ├── date.ts                 # timezone-aware dates, month ranges, "09:00 IST" → real time
│   ├── shift.ts                # shift window, late / early / overtime
│   ├── geofence.ts             # read location, nearest site, distance in meters
│   ├── patrol.ts               # patrol rounds (slots)
│   ├── csv.ts                  # safe CSV export
│   └── jwt.ts                  # signToken()
└── scripts/                    # seed / reset superadmin, balance self-check
```

**Request flow:** route → `protect` → `requireRole` → `requireModule` (if any) → controller → model.

---

## How it works

### Tenants and roles
- **One database, many companies.** Every company document has a `companyId`; every query filters by the logged-in user's `companyId`. A company can never see another company's data (wrong company → `404`).
- **Email** and **login code** are globally unique, so login needs no company name.
- The **role comes from the database at login** and is stored in the JWT `{ userId, companyId, role }`.

| Role | `companyId` | Can do |
|---|---|---|
| `superadmin` | `null` | Create companies + their admin, list admins, turn modules on/off |
| `admin` | their company | Everything inside their company |
| `user` | their company | Own attendance, leave, payslips, patrol, tracking, SOS |

### Modules (controlled by the superadmin)
Each company has on/off switches. **All are ON by default.** When OFF, that module's admin + mobile APIs return `403`, and the frontend hides the menu (it reads `modules` from `GET /admin/settings` or `GET /mobile/settings`).

| Module | Covers |
|---|---|
| `attendance` | sites, shifts, check-in/out, overview, reports |
| `leave` | leave types, balances, requests |
| `payroll` | salary generation and payslips |
| `patrol` | QR checkpoints, patrol routes, scans, missed-checkpoint alerts |
| `liveTracking` | GPS pings, live map, path history |

Always available: auth, employees, settings, alerts, SOS.
New modules are added to `MODULES` in `moduleController.ts` + the Company model **only when they are actually built**.

### Settings (controlled by the company admin)
| Setting | Default | Meaning |
|---|---|---|
| `settings.geofence.enabled` | `false` | Must employees be inside their site to check in? (radius is set **per site**) |
| `settings.tracking.intervalMinutes` | `5` | How often the app sends GPS points while on duty |

---

## API reference

Base URL: `http://localhost:3000/api`. All responses are JSON; errors are `{ "message": "..." }`.
Full request/response examples and error cases: [TESTING.md](TESTING.md).

### Health + Auth
| Method | URL | Body | Notes |
|---|---|---|---|
| GET | `/health` | — | `{ message: "Server is running" }` |
| POST | `/auth/login` | `{ email, password }` | superadmin / admin → `{ token, user }` |
| POST | `/auth/login-code` | `{ code }` | employee → `{ token, user }` |

### Superadmin — `/api/superadmin`
| Method | URL | Body / query |
|---|---|---|
| POST | `/companies` | `{ companyName, adminName, adminEmail, adminPassword }` |
| GET | `/admins` | `?page=&limit=` → `{ admins, pagination }` |
| GET | `/companies/:id/modules` | — |
| PATCH | `/companies/:id/modules` | `{ attendance?, leave?, payroll?, patrol?, liveTracking? }` (true/false) |

### Admin — `/api/admin`
**Settings + employees**
| Method | URL | Body / query |
|---|---|---|
| GET | `/settings` | → `{ modules, settings }` |
| PATCH | `/settings` | `{ geofence?: { enabled }, tracking?: { intervalMinutes } }` |
| POST | `/users` | `{ name, phone?, designation?, department?, joinDate?, monthlySalary? }` → `{ user, loginCode }` (code shown once) |
| GET | `/users` | employees with `siteIds` + `shiftId` |
| PUT | `/users/:id` | any create field (`phone: ""` / `null` removes) |
| DELETE | `/users/:id` | — |
| POST | `/users/:id/reset-code` | → new `loginCode` |
| PUT | `/users/:id/sites` | `{ siteIds: [...] }` (replaces; `[]` = none) |
| PUT | `/users/:id/shift` | `{ shiftId }` or `{ shiftId: null }` |

**Sites + shifts** (`attendance` module)
| Method | URL | Body |
|---|---|---|
| POST / GET | `/sites` | `{ name, address?, lat, lng, radius? }` (radius 10–5000 m, default 100) |
| GET / PUT / DELETE | `/sites/:id` | any of `name, address, lat+lng, radius, isActive` |
| POST / GET | `/shifts` | `{ name, startTime, endTime, graceMinutes?, workingDays? }` |
| GET / PUT / DELETE | `/shifts/:id` | any create field + `isActive` |

**Attendance** (`attendance` module)
| Method | URL | Query |
|---|---|---|
| GET | `/attendance` | `from, to, userId, siteId` |
| GET | `/attendance/overview` | `date` (default today) → summary, per-site counts, per-employee status |
| GET | `/attendance/report` | `month=YYYY-MM, userId, format=csv` |

**Leave** (`leave` module)
| Method | URL | Body |
|---|---|---|
| POST / GET | `/leave/types` | policy fields (see below) |
| PUT / DELETE | `/leave/types/:id` | policy fields |
| GET | `/leave/requests` | `?status=` (whole company) |
| PATCH | `/leave/requests/:id/approve` | — |
| PATCH | `/leave/requests/:id/reject` | `{ reason? }` |

**Payroll** (`payroll` module)
| Method | URL | Body / query |
|---|---|---|
| POST | `/payroll/generate` | `{ month: "YYYY-MM" }` (finished months only) |
| GET | `/payroll` | `?month=YYYY-MM&format=csv` |
| GET | `/payroll/:id` | — |
| PATCH | `/payroll/:id` | `{ adjustmentAmount?, adjustmentReason? }` (DRAFT only) |
| POST | `/payroll/:id/finalize` | — |
| POST | `/payroll/:id/mark-paid` | `{ paymentReference? }` |

**Patrol** (`patrol` module)
| Method | URL | Body / query |
|---|---|---|
| POST / GET | `/patrol/checkpoints` | `{ siteId, name, lat?, lng?, radius? }` / `?siteId=` |
| GET / PUT / DELETE | `/patrol/checkpoints/:id` | any of `name, lat+lng (null = use site), radius, isActive` |
| POST | `/patrol/checkpoints/:id/regenerate-qr` | — |
| POST / GET | `/patrol/routes` | `{ siteId, name, checkpointIds, userIds?, startTime, endTime, intervalMinutes, days? }` |
| GET / PUT / DELETE | `/patrol/routes/:id` | any field except `siteId` |
| GET | `/patrol/scans` | `siteId, userId, checkpointId, from, to, page, limit` |

**Alerts + tracking**
| Method | URL | Notes |
|---|---|---|
| GET | `/alerts` | `?status=open\|resolved&type=missed_checkpoint\|sos\|geofence_exit&page=&limit=` → `{ alerts, openCount, pagination }` |
| PATCH | `/alerts/:id/resolve` | `{ note? }` |
| GET | `/tracking/live` | (`liveTracking`) everyone on duty + last location + `stale` |
| GET | `/tracking/history` | (`liveTracking`) `?userId=&date=` → `{ distanceKm, points }` |

### Mobile — `/api/mobile`
| Method | URL | Body / query | Module |
|---|---|---|---|
| GET | `/settings` | → `{ modules, settings }` | — |
| GET | `/sites` | my active sites | attendance |
| GET | `/shift` | my shift or `null` | attendance |
| POST | `/attendance/check-in` | `{ lat, lng, accuracy, isMock }` (required when geofence ON) | attendance |
| POST | `/attendance/check-out` | `{ lat?, lng?, accuracy? }` | attendance |
| GET | `/attendance` | `?date=` | attendance |
| GET | `/attendance/history` | `?month=YYYY-MM` | attendance |
| GET | `/leave/balances` | — | leave |
| GET / POST | `/leave/requests` | `{ leaveTypeId, startDate, endDate, reason, dayType?, attachmentUrl? }` | leave |
| PATCH | `/leave/requests/:id/cancel` | `{ reason? }` | leave |
| GET | `/payroll` | my FINALIZED / PAID payslips | payroll |
| POST | `/patrol/scan` | `{ qrCode, lat, lng, accuracy, isMock?, note?, photoUrl? }` | patrol |
| GET | `/patrol/routes` | my routes + current round progress | patrol |
| GET | `/patrol/scans` | my scans today | patrol |
| POST | `/tracking/pings` | `{ pings: [{ lat, lng, accuracy?, isMock?, recordedAt }] }` (max 100) | liveTracking |
| POST | `/sos` | `{ lat?, lng?, message? }` | always |

---

## Business rules

### Dates and timezone
"Today", shifts and reports use `APP_TIMEZONE` (India by default). A check-in at 1:00 AM IST is saved under that day, not the previous UTC day.

### Geofence check-in
- Geofence **OFF** → check-in works anywhere; location is saved if sent.
- Geofence **ON** → the app must send `lat, lng, accuracy`. Rejected when: no site assigned, all sites inactive, fake GPS (`isMock`), accuracy worse than **100 m**, or farther than the nearest assigned site's radius (`403 "You are N m away from <site>"`).
- Distance is computed by MongoDB (`2dsphere` + `$geoNear`).
- Check-out never blocks; location is just saved.
- Suspicious check-ins made while geofence was OFF are flagged (`mock_location`, `weak_gps`) in the overview.

### Shifts, late and night shifts
- Late = check-in after `startTime + graceMinutes`. Early leave = check-out before `endTime − grace`. Overtime = minutes after `endTime`.
- `endTime` before `startTime` = night shift; a check-in after midnight belongs to the previous day's shift, and check-out the next morning closes it.
- Each attendance keeps a **copy** of the shift, so editing a shift doesn't change history.
- No shift → Mon–Sat working days, no late marking.

### Day status (overview, report, history, payroll)
For each employee and day (from join date up to today): attendance → `checked_in`/`checked_out`;
approved leave → `on_leave` (paid/unpaid, half day = 0.5); non-working day → `weekly_off`;
today with nothing → `not_checked_in`; past working day with nothing → `absent`.

### Payroll
- per day = monthly salary ÷ calendar days in the month
- payable days = present + paid leave + weekly off (absent and unpaid leave are not paid; days before joining are not counted → pro-rata)
- net = per day × payable days + admin adjustment
- Flow: **DRAFT** (regenerate / adjust) → **FINALIZED** (locked, visible to the employee) → **PAID**

### Patrol
- Each checkpoint has a random `qrCode` printed as a sticker; regenerating it invalidates the old sticker.
- A scan needs: patrol module ON, guard checked in, assigned to the site, real GPS within the checkpoint radius (or the site radius if the checkpoint has no location).
- A route splits its time window into rounds of `intervalMinutes`. Every 5 minutes the server checks rounds that ended in the last 24 h and creates **one** `missed_checkpoint` alert per unscanned checkpoint per round (never duplicated).

### Live tracking + SOS
- The app sends batches of GPS points every `intervalMinutes`, **only while checked in**. Points older than 24 h are rejected; stored points are deleted automatically after **30 days**.
- The newest point is copied to `user.lastLocation` for a fast live map; `stale` = no update for 2 intervals.
- Geofence ON + a point outside all assigned sites → one `geofence_exit` alert per employee per day.
- SOS always works and creates an `sos` alert.
- Maps: use **Leaflet + OpenStreetMap** on the dashboard (no API key needed).

---

## Data models

| Model | Purpose / key fields |
|---|---|
| **Company** | `name`, `slug`, `modules{attendance, leave, payroll, patrol, liveTracking}`, `settings{geofence.enabled, tracking.intervalMinutes}` |
| **User** | `companyId`, `role`, `name`, `email`, `phone`, `password` (bcrypt), `loginCode`, `designation`, `department`, `joinDate`, `monthlySalary`, `siteIds[]`, `shiftId`, `lastLocation` |
| **Site** | `companyId`, `name`, `address`, `location` (GeoJSON `[lng, lat]`, 2dsphere), `radius`, `isActive` |
| **Shift** | `companyId`, `name`, `startTime`, `endTime`, `graceMinutes`, `workingDays[]`, `isActive` |
| **Attendance** | `userId`, `companyId`, `date`, check-in/out times + locations, `checkInSiteId`, `checkInDistance`, `shift` copy, `isLate/lateMinutes`, `isEarlyLeave/earlyLeaveMinutes`, `overtimeMinutes`, `totalHours` |
| **LeavePolicy** | a leave type and its rules (quota, accrual, `isPaid`, half day, notice, max days, document) |
| **LeaveBalance** | per employee + leave type + year; virtual `available` |
| **LeaveRequest** / **LeaveDay** | request + one row per day covered |
| **Payroll** | one per employee per month: day counts, `perDayAmount`, `calculatedAmount`, `adjustmentAmount`, `netAmount`, `status` |
| **Checkpoint** | `siteId`, `name`, `qrCode`, optional `lat/lng`, `radius`, `isActive` |
| **PatrolRoute** | `siteId`, `checkpointIds[]`, `userIds[]`, `startTime`, `endTime`, `intervalMinutes`, `days[]` |
| **ScanLog** | one QR scan: checkpoint, guard, time, location, distance, `note`, `photoUrl` |
| **Alert** | `type` (`missed_checkpoint` / `sos` / `geofence_exit`), `message`, `status` (`open` / `resolved`) |
| **LocationPing** | one GPS point while on duty (TTL 30 days) |

Important unique indexes: `User.email`, `User.loginCode`, `User{companyId, phone}` (only when phone exists), `Company.slug`, `Site{companyId, name}`, `Shift{companyId, name}`, `Checkpoint.qrCode`, `Attendance{userId, date}`, `Payroll{companyId, userId, month, year}`.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start with auto-reload |
| `npm run typecheck` | TypeScript check, no output |
| `npm run build` / `npm start` | Compile to `dist/` / run compiled server |
| `npm run seed:superadmin -- <email> <password> "<name>"` | Create a superadmin (password ≥ 8 chars) |
| `npm run reset:superadmin -- <email> <newPassword>` | Reset a superadmin's password |
| `npx ts-node src/scripts/checkBalanceDelta.ts` | Leave balance maths self-check → `balanceDelta ok` |

For production, run a script against Atlas without saving the URL in shell history:
```bash
read -s ATLAS_URI && MONGO_URI="$ATLAS_URI" npm run seed:superadmin -- <email> "<password>" "<name>"
```

---

## CI / deployment

- **CI** — [.github/workflows/ci.yml](.github/workflows/ci.yml): on every push / PR to `main`, runs `npm ci`, `npm run typecheck`, `npm run build`.
- **CD** — planned: AWS EC2 (PM2 + nginx), deploy job via SSH after CI passes on `main`.
- **Database** — MongoDB Atlas for production, local MongoDB for development.
- **Files** — AWS S3 planned for photos/documents (private bucket, presigned URLs).

---

## Known issues

| Area | Problem |
|---|---|
| Auth | `/auth/login` and `/auth/login-code` don't restrict which role may use them |
| Auth | Stray `2` after the last line of `authController.ts` (harmless) |
| Login codes | No retry if a random 6-digit code collides with an existing one (rare → `409`) |
| Leave types | Delete is a hard delete; requests of a deleted type can no longer be approved/cancelled |
| Leave | Weekends/holidays count as leave days; no holiday calendar |
| Reports | Weekly offs use the employee's **current** shift, even for past months |
| Companies | No `GET /superadmin/companies` (list / detail / status) |
| Project root | `package-lock 2.json` is a leftover duplicate (ignored by git) |

---

## Not yet built

- Photo / document upload to S3 (patrol scans take a `photoUrl` link for now)
- Push notifications (Firebase) and real-time updates (Socket.io) — dashboards poll for now
- Holiday calendar, admin view of leave balances, manual balance adjustment, year-end carry-forward
- Company list/status APIs for the superadmin
- Automated tests
- CD to AWS EC2
