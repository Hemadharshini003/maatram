# Maatram Admin – Student Lifecycle Platform (MH26-05)

<<<<<<< HEAD
Admin-side frontend and student dashboard for the Maatram HackForge problem statement **MH26-05: Student Lifecycle Platform**.
=======
Admin frontend for the Maatram Student Lifecycle Platform.
>>>>>>> da5472b (new updated changes)
Built with **React + Vite**.

It runs **without a backend** using built-in mock data (no real student details), and switches to the
FastAPI backend with one setting.

## Run it
```bash
npm install
cp .env.example .env      # VITE_USE_MOCK=true by default
npm run dev               # http://localhost:5173
```

Sample admin accounts in mock mode: `admin@maatram.org` / `admin123` (Admin 1) and `admin2@maatram.org` / `admin123` (Admin 2).

To use the real backend, set in `.env`:

```
VITE_USE_MOCK=false
VITE_API_URL=http://localhost:8000
```

Mock data is kept in the browser's localStorage. To start fresh, clear site data
(or call `api.resetDemoData()` from the console).

## Screens → ER tables

| Screen (route) | Tables used | What the admin does |
|---|---|---|
| Dashboard `#/` | all | Counts, open-cycle pipeline, year-over-year bars, latest events |
| People search `#/persons` | persons | Find anyone by name / email / phone |
| Person timeline `#/persons/:id` | persons + everything linked + domain_events | One person's whole journey: applicant → student → alumnus |
| Admission cycles `#/cycles` | admission_cycles, applications | Create / open / close a yearly cycle, compare years |
| Applications `#/applications` | applications, persons | Filter, paginate, **bulk** review / shortlist / select / reject with reason; **Import file** (top right) applies one status to every application number in a CSV |
| **Applicant / student portal** (separate sign-in, `#/apply`) | persons, applications, students, documents, volunteering, alumni | Applicants verify email with a one-time code; mock mode displays the code on screen. The Student login tab requires an active student record. After selection, the same account opens a student dashboard with editable profile/photo, Maa ID, capped volunteer requests and activity history. Four years after admission, the account transitions to an alumni dashboard |
| Rejected applications `#/rejected` | applications, domain_events | Every rejected applicant with stage, reason and date; filter by cycle or reason |
| Application detail `#/applications/:id` | applications, documents, students, domain_events | Form and family details, document review status/reason, audit trail with the admin name for each handled status stage, single status change |
| Active students `#/students` | students, applications, event_attendance, alumni | Selected applicants appear here as ACTIVE with a persistent Maa ID; filter active students by Zone 1–4 (district mapping configured in `src/api/zones.js`); select rows → **Mark as passed out** moves them to Alumni |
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
| POST | `/auth/login` | `{ email, password }` → `{ token, user: { id, name, email, user_type } }`; `name` is shown in the admin header and used for status attribution |
| GET | `/admin/applications` | `cycle_id, status, district, search, page, pageSize` → `{ items, total, page, pageSize }` |
| GET | `/admin/applications/{id}` | application detail with linked student `application_number` and `maa_id`, `reviewer` as the admin name and audit `history[].event_data.changed_by_name` for staff-driven stage changes |
| POST | `/admin/applications/bulk-status` | `{ ids, to_status, reason }` → `{ updated, skipped, errors[] }`; audit history records the authenticated admin's ID and name |
| POST | `/admin/applications/{id}/documents/{document_id}/review` | `{ decision: "VERIFIED" \| "REJECTED", reason? }` |
| POST | `/admin/applications/import-status` | `{ rows: [{ application_number, reason, line }], to_status, default_reason }` → `{ total, updated, skipped, not_found[], errors[] }`; audit history records the authenticated admin's ID and name |
| GET | `/admin/applications/rejected` | `cycle_id, search, page` → `{ items, total, reasons }` |
| POST | `/public/applicant/request-otp` | `{ email }` → delivery result (never return the code outside mock mode) |
| POST | `/public/applicant/verify-otp` | `{ email, code }` → verified session |
| POST | `/public/applicant/lookup` | verified applicant `{ email }` → `{ person, openCycle, applications[], student: { application_number, maa_id, ... } \| null, canApply }` |
| POST | `/public/applications` | verified email plus student, family, referral and required document metadata → `{ application_number, status }` |
| POST | `/public/student/profile` | verified student `{ email, first_name, last_name, phone, profile_photo_data? }` |
| POST | `/public/alumni/career-status` | verified alumnus `{ email, career_status, company_name?, job_title?, institution_name?, study_program?, government_department?, other_details? }` |
| POST | `/public/student/volunteering/opportunities` | verified student `{ email }` → eligible opportunities with capacity and registration state |
| POST | `/public/student/volunteering/opportunities/join` | verified student `{ email, opportunity_id }` → registration; enforce capacity atomically |
| POST | `/public/student/volunteering/activities` | verified student activity details and optional document metadata |
| POST | `/public/student/volunteering/activities/list` | verified student `{ email }` → own activities and review statuses |
| GET | `/admin/volunteering` | requests, participant lists, activity reviews and active-student ranking; student rows include `application_number` and `maa_id` |
| POST | `/admin/volunteering/opportunities` | `{ title, description, event_date, location, volunteers_needed, eligible_department? }` |
| POST | `/admin/volunteering/activities/{id}/review` | `{ decision: "VERIFIED" \| "REJECTED", reason? }` |
| GET | `/admin/alumni-registrations` | registration records include linked `application_number` and `maa_id` |
| GET | `/admin/students/by-maa-id` | `maa_id` (`MAA` + two-digit batch year + applicant ID) → active student's Application ID, Maa ID and details for attendance confirmation |
| GET | `/admin/students` | `enrollment_status, department, zone, search, page, pageSize` → `{ items, total, page, pageSize }`; items include `application_number`, `maa_id`, and source application `district`, `zone`, and `zone_label` |
| GET | `/admin/college-events/{id}/attendance` | `{ event, rows[] }`; return every ACTIVE student for the event, even when attendance is unmarked; each row includes `application_number`, `maa_id`, name, department and nullable `attendance_status` |
| POST | `/admin/college-events/{id}/attendance` | `{ marks: [{ maa_id, attendance_status: "PRESENT" \| "ABSENT" \| "EXCUSED" }] }` → save manual marks by Maa ID |
| POST | `/admin/college-events/{id}/attendance/qr` | `{ maa_id }` → validate active student and mark present idempotently |
| GET | `/admin/alumni` | `search, company, graduation_year`; each result includes the linked `application_number` and `maa_id` |
| GET | `/admin/alumni/{id}` | alumnus details include linked `application_number` and `maa_id` |
| POST | `/admin/alumni` | `{ student_id, graduation_year, company_name?, job_title?, source }` (must reference an existing student) |
| POST | `/admin/events` | `{ event_name, occurred_at, description }` (append-only; saved as `aggregate_type = "manual"`) |
| POST | `/admin/students/graduate` | `{ ids, graduation_year }` → `{ moved, skipped, errors[] }` (ACTIVE → GRADUATED + one `alumni` row each) |
| POST | `/admin/events/replay` | `{ consumer_name, mode: "start" \| "bookmark" \| "time", from_time }` |

The response shapes are exactly what `mockApi.js` returns, so it doubles as the spec.

## Business rules (implemented in the mock, must match the backend)

- **Status flow:** `SUBMITTED → UNDER_REVIEW → SHORTLISTED → SELECTED`; reject is allowed from any of those.
  `DRAFT`, `SELECTED`, `REJECTED` can't be changed by staff. A reason is required to reject.
- **Application audit attribution:** every staff-driven application status transition records the authenticated admin ID and name; the audit trail displays that name for each handled stage.
- **Bulk actions** process each row on its own: invalid rows are reported, valid rows still go through.
  Moving a row to the status it already has counts as "skipped" (idempotent).
- **Selecting** creates exactly one `students` row per person and an event, in the same transaction.
- **Student identity:** show Application ID and Maa ID in student, alumni, event-attendance and volunteering views; do not display a separate student number. Maa IDs use `MAA` + the two-digit batch start year + the applicant's numeric ID padded to at least five digits (for example, applicant `10066` in the 2024 batch is `MAA2410066`). Since this model has no separate applicant ID field, the mock uses the linked person's ID. The student card QR contains the Maa ID, which manual and QR attendance both use to identify an active student.
- **Batch completion:** students are assigned a graduation year four years after admission. On the first verified portal lookup at or after that year, the mock transitions the same student record to GRADUATED, creates the linked alumni profile once and shows the alumni welcome; an active student dashboard rechecks hourly. Production should run this transition in a scheduled backend job rather than rely on portal login.
- **Alumni career profile:** alumni can report employed, higher studies, government job, seeking employment or other, with the corresponding company/role, institution/program or department fields.
- **Company merge rule:** lowercase → strip `.` `,` → drop `pvt / private / ltd / limited / inc / llp`
  → collapse spaces → alias list (`tcs → tata consultancy services`).
- **Replay:** a worker skips any event already in `processed_events` for that worker, so nothing is sent twice.
  "From bookmark" re-scans 200 ids behind the bookmark to catch transactions that committed late.
- **CSV import:** column `application_number` (header optional; first column is used if there's no header), optional `reason`.
  Unknown numbers and not-allowed moves are listed with their line number; duplicates in the file are skipped. Max 1 MB.
- **Applicant portal:** one submitted application per email per cycle; submission blocked after the cycle's end date.
  Mock mode simulates a five-minute email code and displays it in the UI; production must deliver and verify codes server-side, rate-limit requests, and protect applicant lookup behind the verified session.
- **Application details:** all four sections (student, family, documents, confirmation) are required. Mock mode validates phone numbers, string lengths, marks, file extensions/MIME metadata and a 5 MB limit. Duplicate phone numbers and matching name/date-of-birth pairs are flagged for manual review; these are triage signals, not a fraud verdict. All five required documents must be marked verified by an admin before selection.
- **Admissions form:** the district picker covers all 38 Tamil Nadu districts. Volunteering interests are collected after admission, not in the application. Sibling count is followed by separate name, education and career fields for each sibling.
- **Volunteering:** active students can register for matching requests until their volunteer limit is filled; the last available registration closes the request. Student-submitted activities stay pending until admin review; only verified activities count in rankings.
- **Attendance:** QR scanning uses the browser camera with a cross-browser decoder. Manual Maa ID entry is the fallback; unknown IDs and non-active students are rejected, and repeat scans do not create duplicate attendance.
- **Document review and notifications:** mock mode stores document metadata only, not file contents; admin review buttons record decisions but do not determine document authenticity. Status messages appear in the applicant tracker; email notifications are not enabled. Production must integrate secure upload/storage, document/content verification and a transactional email provider.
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
