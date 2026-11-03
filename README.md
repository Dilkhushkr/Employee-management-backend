# Employee Management Backend

Multi-tenant Employee Management SaaS backend.
**Stack:** Node.js · TypeScript · Express 5 · MongoDB (Mongoose 9) · JWT auth

One backend serves two frontends:

- **Admin web panel**: admins log in with email + password.
- **Employee phone app**: employees log in with a 6-digit login code.

The role inside the JWT decides what each API call is allowed to do.

---

## Table of contents

1. [Quick start](#quick-start)
2. [Project structure](#project-structure)
3. [Multi-tenancy and roles](#multi-tenancy-and-roles)
4. [Auth middleware](#auth-middleware)
5. [API reference](#api-reference)
   - [Health](#health) · [Auth](#auth) · [Companies](#companies) · [Users](#users-employees) · [Attendance](#attendance)
   - [Leave types](#leave-types-policies) · [Leave balances](#leave-balances) · [Leave requests](#leave-requests)
6. [Data models](#data-models)
7. [Payroll (in progress)](#payroll-in-progress)
8. [Scripts](#scripts)
9. [Changelog: what has been built](#changelog-what-has-been-built)
10. [Known issues](#known-issues)
11. [Not yet built](#not-yet-built)

---

## Quick start

```bash
npm install
npm run seed:superadmin   # one time: creates the first superadmin account
npm run dev               # starts the server with ts-node-dev (auto-restarts on save)
```

Create a `.env` file in the project root:

```env
PORT=5000
MONGO_URI=mongodb://localhost:27017/employee-management
JWT_SECRET=any-long-random-string
```

| Variable | Required | Notes |
|---|---|---|
| `PORT` | no | Defaults to `5000` |
| `MONGO_URI` | yes | Local MongoDB connection string |
| `JWT_SECRET` | yes | Used to sign and verify tokens (tokens expire in **7 days**) |

The seed script creates this login:

| Email | Password |
|---|---|
| `superadmin@gmail.com` | `Super@123` |

`.env` is listed in `.gitignore`, so it is never committed.

For a step-by-step manual test of every endpoint, see [TESTING.md](TESTING.md).

---

## Project structure

```
src/
├── server.ts                  # Express app: middleware, route mounting, starts server after DB connects
├── config/
│   └── db.ts                  # connectDB(): mongoose.connect(MONGO_URI)
├── utils/
│   └── jwt.ts                 # signToken(payload): 7-day JWT
├── middleware/
│   └── auth.ts                # protect, requireRole(...roles), AuthRequest type
├── models/                    # Mongoose schemas
│   ├── Company.ts
│   ├── User.ts
│   ├── Attendance.ts
│   ├── LeavePolicy.ts         # a "leave type" (Casual, Sick, ...) and its rules
│   ├── LeaveBalance.ts        # per employee + leave type + year
│   ├── LeaveRequest.ts
│   ├── LeaveDay.ts            # one row per day covered by a leave request
│   └── Payroll.ts             # schema only, not wired up yet
├── controllers/               # request handlers (business logic)
│   ├── authController.ts
│   ├── companyController.ts
│   ├── userController.ts
│   ├── attendanceController.ts
│   ├── leavePolicyController.ts
│   ├── leaveBalanceController.ts
│   └── leaveRequestController.ts
├── routes/                    # URL → middleware → controller
│   ├── authRoutes.ts          # /api/auth
│   ├── companyRoutes.ts       # /api/companies
│   ├── userRoutes.ts          # /api/users
│   ├── attendanceRoutes.ts    # /api/attendance
│   ├── leavePolicyRoutes.ts   # /api/leave/types
│   ├── leaveBalanceRoutes.ts  # /api/leave/balances
│   └── leaveRequestRoutes.ts  # /api/leave/requests
├── services/                  # reusable logic shared by controllers
│   ├── leaveBalanceService.ts # getOrCreateBalance() + allocation maths
│   └── payrollService.ts      # getAttendanceSummary(), not wired up yet
└── scripts/
    ├── seedSuperAdmin.ts      # npm run seed:superadmin
    └── checkBalanceDelta.ts   # quick assert test for leave balance maths
```

**Request flow:** `route` → `protect` (checks the JWT) → `requireRole` (checks the role) → `controller` → `model`.

---

## Multi-tenancy and roles

- **Shared database, single deployment.** Every company-owned document has a `companyId`, and every query filters by the logged-in user's `companyId`. An admin can never see another company's data.
- **Email is globally unique**, so login needs only an email, not a company name or slug.
- **Login codes are globally unique**, because code login has no company context.

| Role | `companyId` | Logs in with | Can do |
|---|---|---|---|
| `superadmin` | `null` | email + password | Create companies and their first admin; list all admins |
| `admin` | their company | email + password | Manage employees, leave types, approve or reject leave, view all attendance |
| `user` (employee) | their company | 6-digit `loginCode` | Check in and out, view own attendance, view balances, apply for and cancel leave |

---

## Auth middleware

File: [src/middleware/auth.ts](src/middleware/auth.ts)

- **`protect`** reads `Authorization: Bearer <token>`, verifies it, and sets `req.user = { userId, companyId, role }`. It returns `401` if the token is missing, invalid or expired.
- **`requireRole(...roles)`** goes after `protect`. It returns `403 Forbidden` unless `req.user.role` is one of the allowed roles.

Every route except `/api/health` and the two login routes requires a token.

---

## API reference

Base URL: `http://localhost:5000/api`

### Health

| Method | Route | Auth | Response |
|---|---|---|---|
| GET | `/health` | none | `{ "message": "Server is running" }` |

### Auth

Both routes return `{ token, user }`. Send the token as `Authorization: Bearer <token>` on every other call.
The JWT payload is `{ userId, companyId, role }`.

| Method | Route | Who | Body |
|---|---|---|---|
| POST | `/auth/login` | superadmin / admin | `{ email, password }` |
| POST | `/auth/login-code` | employee | `{ code }` |

Wrong credentials always return `401` with a generic message, so the response never reveals which part was wrong.

### Companies

Superadmin only.

| Method | Route | Auth | Body |
|---|---|---|---|
| POST | `/companies` | `superadmin` | `{ companyName, adminName, adminEmail, adminPassword }` |
| GET | `/companies/admins` | `superadmin` | — |

- `POST` creates the company **and** its first admin in one call. The `slug` is the name lowercased with spaces replaced by `-`, for example `Acme Corp` → `acme-corp`. A duplicate slug returns `409`.
- `GET /admins` returns `{ count, admins }`, with each admin's company `name` and `slug` populated. Password hashes are never returned.

### Users (employees)

Admin only. Always scoped to the admin's own company.

| Method | Route | Auth | Body |
|---|---|---|---|
| POST | `/users` | `admin` | `{ name, phone?, designation?, department? }` |
| GET | `/users` | `admin` | — |
| PUT | `/users/:id` | `admin` | any of `{ name, phone, designation, department }` |
| DELETE | `/users/:id` | `admin` | — (hard delete) |

- `POST` generates a random **6-digit `loginCode`** and returns it **only once**. The admin must hand it to the employee.
- `PUT` updates only the fields you send.

### Attendance

One record per employee per day, enforced by a unique `{ userId, date }` index. `date` is stored as a `"YYYY-MM-DD"` string.

| Method | Route | Auth | Notes |
|---|---|---|---|
| POST | `/attendance/check-in` | `user` | Creates today's record with `status: "present"` and `checkInTime`. A second call returns `400`. |
| POST | `/attendance/check-out` | `user` | Sets `checkOutTime` and calculates `totalHours`. Returns `400` if not checked in or already checked out. |
| GET | `/attendance/my-attendance` | `user` | `?date=YYYY-MM-DD` (defaults to today). Returns one record or `404`. |
| GET | `/attendance/all-attendance` | `admin` | `?userId=&from=&to=`, all optional. Returns the whole company by default, newest first, with employee `name`, `designation` and `department` populated. |

### Leave types (policies)

Admin only. A **leave type** (stored as `LeavePolicy`) is something like "Casual Leave" or "Sick Leave", together with its rules. Names must be unique within a company.

| Method | Route | Auth | Body |
|---|---|---|---|
| POST | `/leave/types` | `admin` | `{ name, ...any policy fields below }` |
| GET | `/leave/types` | `admin` | — (active types only) |
| PUT | `/leave/types/:id` | `admin` | any policy fields |
| DELETE | `/leave/types/:id` | `admin` | — (hard delete) |

**Policy fields:**

| Field | Default | Meaning |
|---|---|---|
| `name` | — (required) | e.g. `"Casual Leave"` |
| `description` | — | free text |
| `isPaid` | `true` | paid or unpaid leave (for payroll later) |
| `yearlyQuota` | `0` | maximum days per year |
| `accrualType` | `"ANNUAL"` | `ANNUAL` gives the full quota on day 1. `MONTHLY` earns `accrualAmount` per month, capped at `yearlyQuota`. |
| `accrualAmount` | `0` | days earned per month (only used for `MONTHLY`) |
| `allowHalfDay` | `false` | whether single-day half-day requests are allowed |
| `requireApproval` | `true` | *stored but not enforced yet: every request currently needs approval* |
| `requiresDocument` | `false` | if `true`, the request must include `attachmentUrl` |
| `carryForward` / `maxCarryForward` | `false` / `0` | *stored but not applied yet* |
| `minimumNoticeDays` | `0` | the start date must be at least this many days from today |
| `maximumConsecutiveDays` | `0` (no limit) | the longest request allowed |
| `isActive` | `true` | inactive types are hidden and cannot be requested |

### Leave balances

| Method | Route | Auth | Response |
|---|---|---|---|
| GET | `/leave/balances` | any logged-in company user | One balance per active leave type for the **current year** |

Balances are created automatically the first time they are needed (`getOrCreateBalance` in [src/services/leaveBalanceService.ts](src/services/leaveBalanceService.ts)). Each time they are read, `allocated` is recalculated from the policy and the employee's `joinDate`.

```
available = allocated + carryForward + manualAdjustment − used − pending
```

`available` is a virtual field. It is calculated when read and never stored.

### Leave requests

| Method | Route | Auth | Body / query |
|---|---|---|---|
| POST | `/leave/requests` | any logged-in user | `{ leaveTypeId, startDate, endDate, reason, dayType?, attachmentUrl? }` |
| GET | `/leave/requests` | any logged-in user | `?status=PENDING\|APPROVED\|REJECTED\|CANCELLED`. Employees see only their own requests; admins see the whole company. |
| PATCH | `/leave/requests/:id/approve` | `admin` | — |
| PATCH | `/leave/requests/:id/reject` | `admin` | `{ reason? }` |
| PATCH | `/leave/requests/:id/cancel` | the request's owner | `{ reason? }` |

**Checks when applying for leave (in this order):**

1. Required fields are present, and `startDate` ≤ `endDate`.
2. The leave type exists, belongs to the company, and is active.
3. Half day (`dayType` = `FIRST_HALF` or `SECOND_HALF`) is allowed only when the request is for a single day and the policy has `allowHalfDay`.
4. The request is not longer than `maximumConsecutiveDays`.
5. The start date respects `minimumNoticeDays`.
6. `attachmentUrl` is present if the policy has `requiresDocument`.
7. The request does not overlap another `PENDING` or `APPROVED` request (`409` if it does).
8. Enough `available` balance remains.

When a request is created, a `LeaveDay` row is also written for each day it covers, and the days are added to the balance's `pending`.

**Status flow and balance effect:**

```
           ┌── approve ──► APPROVED ── cancel (before start date) ──► CANCELLED
PENDING ───┼── reject ───► REJECTED
           └── cancel ───► CANCELLED
```

| Transition | `pending` | `used` | LeaveDay rows |
|---|---|---|---|
| (new) → PENDING | + days | — | created |
| PENDING → APPROVED | − days | + days | kept |
| PENDING → REJECTED | − days | — | deleted |
| PENDING → CANCELLED | − days | — | deleted |
| APPROVED → CANCELLED | — | − days (refund) | deleted |

This logic lives in the `balanceDelta()` function in [src/controllers/leaveRequestController.ts](src/controllers/leaveRequestController.ts).

---

## Data models

| Model | Key fields | Indexes |
|---|---|---|
| **Company** | `name`, `slug` | `slug` unique |
| **User** | `companyId`, `name`, `email`, `phone`, `password` (bcrypt hash), `loginCode`, `role`, `designation`, `department`, `joinDate` | `email` unique (sparse) · `loginCode` unique (sparse) · `{companyId, phone}` unique (sparse) |
| **Attendance** | `userId`, `companyId`, `date`, `status` (`present`/`absent`/`leave`), `checkInTime`, `checkOutTime`, `totalHours` | `{userId, date}` unique |
| **LeavePolicy** | see [Leave types](#leave-types-policies) | `{companyId, name}` unique |
| **LeaveBalance** | `companyId`, `userId`, `leaveTypeId`, `leaveYear`, `allocated`, `carryForward`, `manualAdjustment`, `used`, `pending`, virtual `available` | `{userId, leaveTypeId, leaveYear}` unique |
| **LeaveRequest** | `companyId`, `userId`, `leaveTypeId`, `startDate`, `endDate`, `totalDays`, `reason`, `status`, `attachments`, and approve/reject/cancel audit fields (`…At`, `…By`, `…Reason`) | `{userId, status}` |
| **LeaveDay** | `leaveRequestId`, `date`, `dayType` (`FULL_DAY`/`FIRST_HALF`/`SECOND_HALF`), `days` (1 or 0.5) | `{leaveRequestId, date}` unique |
| **Payroll** | `companyId`, `userId`, `month`, `year`, day counts, `monthlySalary`, `calculatedAmount`, `adjustmentAmount`, `netAmount`, status, `finalizedAt/By`, `paidAt`, `paymentReference` | `{companyId, userId, month, year}` unique |

All models have `createdAt` and `updatedAt` (`timestamps: true`).

---

## Payroll (in progress)

This is not exposed through any route yet. So far it has:

- **`Payroll` model** ([src/models/Payroll.ts](src/models/Payroll.ts)): one payslip per employee per month. See [Known issues](#known-issues) before using it.
- **`getAttendanceSummary(userId, month, year)`** ([src/services/payrollService.ts](src/services/payrollService.ts)): counts `present`, `leave` and `absent` attendance days for a month. Paid and unpaid leave are combined for now, and splitting them is the planned next step.

Still to do: split paid and unpaid leave using `LeavePolicy.isPaid`, calculate the salary, add the payroll controller and routes, and add the finalize and approve flow.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the API with auto-reload |
| `npm run seed:superadmin` | Creates `superadmin@gmail.com` / `Super@123` if it does not exist |
| `npx ts-node src/scripts/checkBalanceDelta.ts` | Assert test for leave balance maths. Prints `balanceDelta ok`. |

---

## Changelog: what has been built

> This project is not a git repository yet, so this list was rebuilt from the code in build order, not from commit history. Run `git init` and commit regularly so future changes are tracked automatically.

### Phase 1: Foundation
- Express 5 + TypeScript project, MongoDB connection, `/api/health` check
- `.env` config (`PORT`, `MONGO_URI`, `JWT_SECRET`) and `.gitignore`

### Phase 2: Auth and multi-tenancy
- `Company` and `User` models with a shared-database `companyId` design
- Superadmin seed script
- Email + password login (superadmin/admin) and login-code login (employees)
- JWT signing (7-day expiry), `protect` and `requireRole` middleware

### Phase 3: Companies and employees
- Superadmin creates a company plus its first admin in one call, and lists all admins
- Admin CRUD for employees, with an automatically generated 6-digit login code
- Changed `email` and `loginCode` to globally unique indexes so login works without a company slug

### Phase 4: Attendance
- Check-in and check-out with automatic `totalHours`
- One record per employee per day (unique index)
- Employees view their own attendance by date; admins view the whole company with `userId`, `from` and `to` filters

### Phase 5: Leave management
- **Leave types:** admin CRUD for policies (quota, accrual, half day, notice, max days, document rule)
- **Leave balances:** automatically created per employee, type and year; annual or monthly accrual; joining-date proration; `available` virtual field
- **Leave requests:** apply with 8 validation checks, `LeaveDay` rows for each day, overlap protection
- Approve, reject and cancel flow with matching balance updates (`balanceDelta`)
- `checkBalanceDelta.ts` assert script
- `TESTING.md` end-to-end testing runbook

### Phase 6: Payroll (started)
- `Payroll` model
- `getAttendanceSummary()` service

---

## Known issues

Found while reviewing the code for this README. None of these stop `npm run dev` today, but they should be fixed.

| # | File | Problem | Fix |
|---|---|---|---|
| 1 | [src/models/Payroll.ts](src/models/Payroll.ts) | There is a stray `d` after the last line (`...payrollSchema);d`). It will crash with `ReferenceError` as soon as anything imports this file. | Delete the `d` |
| 2 | [src/models/Payroll.ts](src/models/Payroll.ts) | `satus: { trype: String, ... }` contains two typos. | `status: { type: String, ... }` |
| 3 | [src/controllers/authController.ts](src/controllers/authController.ts) | There is a stray `2` after the last `};`. It is harmless but leftover. | Delete it |
| 4 | [src/controllers/userController.ts](src/controllers/userController.ts) | `.select(... "joiningDate" ...)`, but the schema field is called `joinDate`, so the join date is never returned. | Change to `joinDate` |
| 5 | [src/controllers/userController.ts](src/controllers/userController.ts) | `createUser` never sets `joinDate`, so monthly leave proration treats every employee as having joined before this year. | Accept `joinDate` in the create and update bodies |
| 6 | Attendance and leave controllers | "Today" uses `toISOString()`, which is **UTC**. In India (UTC+5:30), a check-in before 5:30 AM is saved under yesterday's date. | Calculate the date in the company's local timezone |
| 7 | [src/routes/leaveBalanceRoutes.ts](src/routes/leaveBalanceRoutes.ts) | Only `protect` is used. A superadmin (`companyId: null`) calling it would cause an error. | Add `requireRole("user", "admin")` |
| 8 | [src/controllers/leavePolicyController.ts](src/controllers/leavePolicyController.ts) | Deleting a leave type is a hard delete. Approving or cancelling an existing request of that type then fails with "Leave policy not found". | Soft delete with `isActive: false` instead |
| 9 | Leave request controller | No database transaction is used, so the request, day rows and balance are separate writes. This is acceptable for local single-node use. | Use a Mongo session if concurrency grows |
| 10 | Project root | `package-lock 2.json` is a duplicate lockfile. | Delete it |

---

## Not yet built

- Payroll API (calculation, routes, finalize and paid flow)
- Enforcing `requireApproval` (automatic approval) and applying `carryForward` at year end
- Admin view of employee leave balances and manual adjustments
- Marking `absent` automatically, and writing `leave` attendance when leave is approved
- Soft delete for users
- Notifications, reporting and dashboard
- Request validation library and a central error handler
- Automated tests
- Deployment and CI/CD (deferred until the app works end to end locally)
