# Maatram Admin – Student Lifecycle Platform (MH26-05)

Admin-side frontend and student dashboard for the Maatram HackForge problem statement **MH26-05: Student Lifecycle Platform**.
Built with **React + Vite**.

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
| **Applicant portal** (separate sign-in, `#/apply`) | persons, applications, students, documents, volunteering, alumni | Applicants verify email with a demo OTP; after selection, the same account opens a student dashboard with editable profile/photo, Maa ID, capped volunteer requests and activity history. Four years after admission, the account transitions to an alumni dashboard |
| Rejected applications `#/rejected` | applications, domain_events | Every rejected applicant with stage, reason and date; filter by cycle or reason |
| Application detail `#/applications/:id` | applications, documents, students, domain_events | Form and family details, document review status/reason, audit trail, single status change |
| Active students `#/students` | students, event_attendance, alumni | Selected applicants appear here as ACTIVE with a persistent Maa ID; select rows → **Mark as passed out** moves them to Alumni with the same person, student no. and department |
| Events `#/events` | college_events | Create events |
| Attendance `#/events/:id/attendance` | event_attendance | Mark Present / Absent / Excused or scan a student QR / enter Maa ID to mark present |
| Volunteering `#/volunteering` | volunteer_opportunities, volunteer_participations, volunteer_activities | Post capped requests, review student activity submissions and see verified active-student rankings |
| Alumni & careers `#/alumni` | alumni, students, career_history, companies | "Who works at TCS?" — matches all spellings; **Add alumni** by picking the student record they came from; view reported career status |
| Alumni detail `#/alumni/:id` | alumni, career_history | Job history with source and the latest self-reported job, higher-studies or government-job status; add a job |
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
| POST | `/admin/applications/{id}/documents/{document_id}/review` | `{ decision: "VERIFIED" \| "REJECTED", reason? }` |
| POST | `/admin/applications/import-status` | `{ rows: [{ application_number, reason, line }], to_status, default_reason }` → `{ total, updated, skipped, not_found[], errors[] }` |
| GET | `/admin/applications/rejected` | `cycle_id, search, page` → `{ items, total, reasons }` |
| POST | `/public/applicant/request-otp` | `{ email }` → delivery result (never return the code outside mock mode) |
| POST | `/public/applicant/verify-otp` | `{ email, code }` → verified session |
| POST | `/public/applicant/lookup` | verified applicant `{ email }` → `{ person, openCycle, applications[], canApply }` |
| POST | `/public/applications` | verified email plus student, family, referral and required document metadata → `{ application_number, status }` |
| POST | `/public/student/profile` | verified student `{ email, first_name, last_name, phone, profile_photo_data? }` |
| POST | `/public/alumni/career-status` | verified alumnus `{ email, career_status, company_name?, job_title?, institution_name?, study_program?, government_department?, other_details? }` |
| POST | `/public/student/volunteering/opportunities` | verified student `{ email }` → eligible opportunities with capacity and registration state |
| POST | `/public/student/volunteering/opportunities/join` | verified student `{ email, opportunity_id }` → registration; enforce capacity atomically |
| POST | `/public/student/volunteering/activities` | verified student activity details and optional document metadata |
| POST | `/public/student/volunteering/activities/list` | verified student `{ email }` → own activities and review statuses |
| GET | `/admin/volunteering` | requests, participant lists, activity reviews and active-student ranking |
| POST | `/admin/volunteering/opportunities` | `{ title, description, event_date, location, volunteers_needed, eligible_department? }` |
| POST | `/admin/volunteering/activities/{id}/review` | `{ decision: "VERIFIED" \| "REJECTED", reason? }` |
| GET | `/admin/students/by-maa-id` | `maa_id` → active student ID-card details for attendance confirmation |
| POST | `/admin/college-events/{id}/attendance/qr` | `{ maa_id }` → validate active student and mark present idempotently |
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
- **Student ID:** each student keeps a Maa ID across dashboard and attendance; QR scans resolve it against active students.
- **Batch completion:** students are assigned a graduation year four years after admission. On the first verified portal lookup at or after that year, the mock transitions the same student record to GRADUATED, creates the linked alumni profile once and shows the alumni welcome; an active student dashboard rechecks hourly. Production should run this transition in a scheduled backend job rather than rely on portal login.
- **Alumni career profile:** alumni can report employed, higher studies, government job, seeking employment or other, with the corresponding company/role, institution/program or department fields.
- **Company merge rule:** lowercase → strip `.` `,` → drop `pvt / private / ltd / limited / inc / llp`
  → collapse spaces → alias list (`tcs → tata consultancy services`).
- **Replay:** a worker skips any event already in `processed_events` for that worker, so nothing is sent twice.
  "From bookmark" re-scans 200 ids behind the bookmark to catch transactions that committed late.
- **CSV import:** column `application_number` (header optional; first column is used if there's no header), optional `reason`.
  Unknown numbers and not-allowed moves are listed with their line number; duplicates in the file are skipped. Max 1 MB.
- **Applicant portal:** one submitted application per email per cycle; submission blocked after the cycle's end date.
  The demo simulates a five-minute email OTP and exposes its code in the UI; production must deliver and verify codes server-side, rate-limit requests, and protect applicant lookup behind the verified session.
- **Application details:** all four sections (student, family, documents, confirmation) are required. The demo validates phone numbers, string lengths, marks, file extensions/MIME metadata and a 5 MB limit. Duplicate phone numbers and matching name/date-of-birth pairs are flagged for manual review; these are triage signals, not a fraud verdict. All five required documents must be marked verified by an admin before selection.
- **Admissions form:** the district picker covers all 38 Tamil Nadu districts. Volunteering interests are collected after admission, not in the application. Sibling count is followed by separate name, education and career fields for each sibling.
- **Volunteering:** active students can register for matching requests until their volunteer limit is filled; the last available registration closes the request. Student-submitted activities stay pending until admin review; only verified activities count in rankings.
- **Attendance:** QR scanning uses the browser camera and `BarcodeDetector` when available. Manual Maa ID entry is the fallback; unknown IDs and non-active students are rejected, and repeat scans do not create duplicate attendance.
- **Document review and notifications:** the demo stores document metadata only, not file contents; admin review buttons are workflow simulations and do not determine document authenticity. Status messages appear in the applicant tracker; no email is sent. Production must integrate secure upload/storage, document/content verification and a transactional email provider.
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
