# Maatram Admin – Student Lifecycle Platform (MH26-05)

Admin-side frontend for the Maatram HackForge problem statement **MH26-05: Student Lifecycle Platform**.
Built with **React + Vite**. No dependencies besides React: no router or UI library to install.

It runs **without a backend** using built-in synthetic data (no real student details), and switches to the
FastAPI backend with one setting.

## Run it

```bash
npm install
cp .env.example .env      # VITE_USE_MOCK=true by default
npm run dev               # http://localhost:5173
```

Demo login: `admin@maatram.org` / `admin123`

To use the real backend, set in `.env`:

```
VITE_USE_MOCK=false
VITE_API_URL=http://localhost:8000
```

Demo data is kept in the browser's localStorage. To start fresh, clear site data
(or call `api.resetDemoData()` from the console).

## Screens → ER tables

| Screen (route) | Tables used | What the admin does |
|---|---|---|
| Dashboard `#/` | all | Counts, open-cycle pipeline, year-over-year bars, latest events |
| People search `#/persons` | persons | Find anyone by name / email / phone |
| Person timeline `#/persons/:id` | persons + everything linked + domain_events | One person's whole journey: applicant → student → alumnus |
| Admission cycles `#/cycles` | admission_cycles, applications | Create / open / close a yearly cycle, compare years |
| Applications `#/applications` | applications, persons | Filter, paginate, **bulk** review / shortlist / select / reject with reason; **Import file** (top right) applies one status to every application number in a CSV |
| **Applicant portal** (separate sign-in, `#/apply`) | persons, applications, students | Applicant signs in with email only → tab **Application form** (fill & submit, get a unique ID) and tab **Application tracker** (status, and student/alumni status once selected). Not in the admin sidebar |
| Rejected applications `#/rejected` | applications, domain_events | Every rejected applicant with stage, reason and date; filter by cycle or reason |
| Application detail `#/applications/:id` | applications, documents, students, domain_events | Form data, documents, audit trail, single status change |
| Active students `#/students` | students, event_attendance, alumni | Selected applicants appear here as ACTIVE automatically; select rows → **Mark as passed out** moves them to Alumni with the same person, student no. and department |
| Events `#/events` | college_events | Create events |
| Attendance `#/events/:id/attendance` | event_attendance | Mark Present / Absent / Excused, save only the changes |
| Alumni & careers `#/alumni` | alumni, students, career_history, companies | "Who works at TCS?" — matches all spellings; **Add alumni** by picking the student record they came from |
| Alumni detail `#/alumni/:id` | career_history | Job history with source; add a job |
| Companies `#/companies` | companies | See duplicate spellings, merge them, test the merge rule |
| Documents `#/documents` | documents | Browse uploads, test the type/size rule |
| Event log `#/event-log` | domain_events, event_checkpoints, processed_events | Browse events, **add a new event** (name, date & time, description), replay a worker from start / time / bookmark, simulate an out-of-order commit |

## Folder layout

```
src/
  api/
    index.js      picks mock or real API from VITE_USE_MOCK
    http.js       real FastAPI client  ← the endpoint list the backend team must build
    mockApi.js    in-browser backend with the same functions + business rules
    mockData.js   synthetic data generator (follows the ER table-for-table) + company normaliser
  components/ui.jsx   Table, Modal, Badge, Field, Pagination, toasts, useAsync
  pages/              one file per screen
  router.jsx          tiny hash router
  App.jsx             sidebar layout + routes
  styles.css
```

## API contract for the backend team

Every function in `src/api/http.js` maps to one endpoint, e.g.

| Method | Path | Body / query |
|---|---|---|
| POST | `/auth/login` | `{ email, password }` → `{ token, user }` |
| GET | `/admin/applications` | `cycle_id, status, district, search, page, pageSize` → `{ items, total, page, pageSize }` |
| POST | `/admin/applications/bulk-status` | `{ ids, to_status, reason }` → `{ updated, skipped, errors[] }` |
| POST | `/admin/applications/import-status` | `{ rows: [{ application_number, reason, line }], to_status, default_reason }` → `{ total, updated, skipped, not_found[], errors[] }` |
| GET | `/admin/applications/rejected` | `cycle_id, search, page` → `{ items, total, reasons }` |
| POST | `/public/applicant/lookup` | `{ email }` → `{ person, openCycle, applications[], canApply }` |
| POST | `/public/applications` | `{ email, first_name, last_name, phone, date_of_birth, gender, district, school, hsc_marks, family_income, preferred_course }` → `{ application_number, status }` |
| GET | `/admin/alumni` | `search, company, graduation_year` |
| POST | `/admin/alumni` | `{ student_id, graduation_year, company_name?, job_title?, source }` (must reference an existing student) |
| POST | `/admin/events` | `{ event_name, occurred_at, description }` (append-only; saved as `aggregate_type = "manual"`) |
| POST | `/admin/students/graduate` | `{ ids, graduation_year }` → `{ moved, skipped, errors[] }` (ACTIVE → GRADUATED + one `alumni` row each) |
| POST | `/admin/events/replay` | `{ consumer_name, mode: "start" \| "bookmark" \| "time", from_time }` |

The response shapes are exactly what `mockApi.js` returns, so it doubles as the spec.

## Business rules (implemented in the mock, must match the backend)

- **Status flow:** `SUBMITTED → UNDER_REVIEW → SHORTLISTED → SELECTED`; reject is allowed from any of those.
  `DRAFT`, `SELECTED`, `REJECTED` can't be changed by staff. A reason is required to reject.
- **Bulk actions** process each row on its own: invalid rows are reported, valid rows still go through.
  Moving a row to the status it already has counts as "skipped" (idempotent).
- **Selecting** creates exactly one `students` row per person and an event, in the same transaction.
- **Company merge rule:** lowercase → strip `.` `,` → drop `pvt / private / ltd / limited / inc / llp`
  → collapse spaces → alias list (`tcs → tata consultancy services`).
- **Replay:** a worker skips any event already in `processed_events` for that worker, so nothing is sent twice.
  "From bookmark" re-scans 200 ids behind the bookmark to catch transactions that committed late.
- **CSV import:** column `application_number` (header optional; first column is used if there's no header), optional `reason`.
  Unknown numbers and not-allowed moves are listed with their line number; duplicates in the file are skipped. Max 1 MB.
- **Applicant portal:** one submitted application per email per cycle; submission blocked after the cycle's end date.
  The real version must verify the email with a one-time code before showing status.
- **Alumni** are added only by referencing an existing student who isn't already an alumnus.
- **Uploads:** PDF / JPG / PNG only, max 5 MB, checked before a signed URL is given out.

## Notes on the ER diagram

1. **Rejection reasons.** `applications` has no reason column and there's no status-history table.
   This build keeps the reason in `domain_events.event_data` (`APPLICATION_STATUS_CHANGED`), which also
   serves as the audit trail. If you'd rather have it in a column, add `applications.status_reason`.
2. **Company aliases** are a hard-coded list right now. A `company_aliases(alias, normalized_name)` table
   would let admins add new ones.
3. `processed_events` needs `UNIQUE(consumer_name, event_uuid)` — that constraint is what blocks duplicate emails.
4. The public application form needs a way to resume a draft (e.g. `applications.resume_token`).
