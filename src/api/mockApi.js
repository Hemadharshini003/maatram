// In-browser stand-in for the FastAPI backend.
// Same function names and response shapes as api/http.js, so pages don't care which one runs.
import { buildMockDb, DISTRICTS, maaIdForApplicant, normalizeCompany, uuid, iso } from "./mockData.js";
import { zoneForDistrict } from "./zones.js";

const KEY = "maatram-admin-mock-v1";
function batchStartYearForStudent(student, applications, cycles) {
  const application = applications.find((item) => item.id === student?.application_id);
  const cycle = application && cycles.find((item) => item.id === application.cycle_id);
  const year = Number(cycle?.academic_year?.slice(0, 4) || student?.admission_date?.slice(0, 4));
  if (!Number.isInteger(year) || year < 2000 || year > 2099) throw new RangeError("A valid batch start year is required to create a Maa ID");
  return year;
}
let db = load();

function load() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) {
      const data = JSON.parse(saved);
      ["volunteer_opportunities", "volunteer_participations", "volunteer_activities"].forEach((key) => {
        if (!Array.isArray(data[key])) data[key] = [];
      });
      if (!Array.isArray(data.alumni)) data.alumni = [];
      data.users.forEach((user) => {
        if (user.email === "admin@maatram.org") {
          user.name = "Admin 1";
          user.user_type = "ADMIN";
        } else if (user.email === "reviewer@maatram.org" || user.email === "admin2@maatram.org") {
          user.email = "admin2@maatram.org";
          user.name = "Admin 2";
          user.user_type = "ADMIN";
        }
      });
      data.students.forEach((student) => {
        student.maa_id = maaIdForApplicant(batchStartYearForStudent(student, data.applications, data.admission_cycles), student.person_id);
        student.volunteering_details ||= "";
        const admissionYear = Number(student.admission_date?.slice(0, 4));
        student.graduation_year ||= data.alumni.find((alumnus) => alumnus.student_id === student.id)?.graduation_year || (admissionYear ? admissionYear + 4 : null);
      });
      return data;
    }
  } catch { /* storage unavailable: fall back to fresh data */ }
  return buildMockDb();
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* ignore */ }
}
const delay = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 120));
class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => Promise.reject(new ApiError(status, msg));

let currentUser = null;
const applicantOtps = new Map();
const verifiedApplicantEmails = new Set();
const now = () => iso(new Date());
const COURSE_DEPARTMENTS = ["Arts and Science", "Engineering", "Nursing"];
function validDateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
const personName = (id) => {
  const p = db.persons.find((x) => x.id === id);
  return p ? `${p.first_name} ${p.last_name}` : "-";
};
const batchStartYear = (student) => batchStartYearForStudent(student, db.applications, db.admission_cycles);
const applicationNumberForStudent = (student) => db.applications.find((a) => a.id === student?.application_id)?.application_number || null;
const studentResponse = (student, extra = {}) => {
  if (!student) return null;
  const { student_number: _legacyNumber, ...record } = student;
  return { ...record, application_number: applicationNumberForStudent(student), ...extra };
};
function studentForEmail(email) {
  const person = db.persons.find((p) => p.email.toLowerCase() === email);
  const student = person && db.students.find((s) => s.person_id === person.id && s.enrollment_status === "ACTIVE");
  return student ? { person, student } : null;
}
function anyStudentForEmail(email) {
  const person = db.persons.find((p) => p.email.toLowerCase() === email);
  const student = person && db.students.find((s) => s.person_id === person.id);
  return student ? { person, student } : null;
}
function ensureAlumniRecord(student, graduationYear) {
  let alumnus = db.alumni.find((item) => item.student_id === student.id);
  if (!alumnus) {
    const id = db.alumni.length ? Math.max(...db.alumni.map((item) => item.id)) + 1 : 1;
    alumnus = {
      id, person_id: student.person_id, student_id: student.id, registration_id: null,
      graduation_year: graduationYear, department: student.department, alumni_status: "ACTIVE",
      career_status: "SEEKING_EMPLOYMENT", created_at: now(),
    };
    db.alumni.push(alumnus);
    emit("alumni", id, "ALUMNI_ADDED", { student_id: student.id, graduation_year: graduationYear, via: "batch_completion" });
  }
  return alumnus;
}
function graduateStudentIfDue(student) {
  const admissionYear = Number(student.admission_date?.slice(0, 4));
  const graduationYear = Number(student.graduation_year) || (admissionYear ? admissionYear + 4 : null);
  if (!graduationYear) return { graduationYear: null, newlyGraduated: false, alumnus: null };
  student.graduation_year = graduationYear;
  const hasAlumniProfile = db.alumni.some((item) => item.student_id === student.id);
  const newlyGraduated = student.enrollment_status === "ACTIVE" && new Date().getFullYear() >= graduationYear;
  if (newlyGraduated) {
    student.enrollment_status = "GRADUATED";
    emit("student", student.id, "STUDENT_GRADUATED", { graduation_year: graduationYear, via: "batch_completion" });
  }
  const alumnus = student.enrollment_status === "GRADUATED" ? ensureAlumniRecord(student, graduationYear) : null;
  if (newlyGraduated || (student.enrollment_status === "GRADUATED" && !hasAlumniProfile)) save();
  return { graduationYear, newlyGraduated, alumnus };
}
function emit(aggregate_type, aggregate_id, event_type, event_data) {
  const e = { id: db._nextEventId++, event_uuid: uuid(), aggregate_type, aggregate_id, event_type, event_data, event_version: 1, occurred_at: now(), created_at: now() };
  db.domain_events.push(e);
  return e;
}
function paginate(rows, page = 1, pageSize = 20) {
  const start = (page - 1) * pageSize;
  return { items: rows.slice(start, start + pageSize), total: rows.length, page, pageSize };
}
const match = (q, ...fields) => !q || fields.some((f) => String(f ?? "").toLowerCase().includes(q.toLowerCase()));

export const TRANSITIONS = {
  DRAFT: [],
  SUBMITTED: ["UNDER_REVIEW", "SHORTLISTED", "REJECTED"],
  UNDER_REVIEW: ["SHORTLISTED", "REJECTED"],
  SHORTLISTED: ["SELECTED", "REJECTED"],
  SELECTED: [],
  REJECTED: [],
};

// person-related events: anything whose aggregate belongs to this person
function eventsForPerson(pid) {
  const keys = new Set([`person:${pid}`]);
  db.applications.filter((a) => a.person_id === pid).forEach((a) => keys.add(`application:${a.id}`));
  db.students.filter((s) => s.person_id === pid).forEach((s) => keys.add(`student:${s.id}`));
  db.alumni_registrations.filter((r) => r.person_id === pid).forEach((r) => keys.add(`alumni_registration:${r.id}`));
  db.alumni.filter((a) => a.person_id === pid).forEach((a) => keys.add(`alumni:${a.id}`));
  db.documents.filter((d) => d.person_id === pid).forEach((d) => keys.add(`document:${d.id}`));
  return db.domain_events.filter((e) => keys.has(`${e.aggregate_type}:${e.aggregate_id}`))
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id - b.id);
}

export const mockApi = {
  resetDemoData() {
    db = buildMockDb();
    applicantOtps.clear();
    verifiedApplicantEmails.clear();
    save();
    return delay({ ok: true });
  },

  // ---- auth (users table) ----
  login(email, password) {
    const u = db.users.find((x) => x.email === email.trim().toLowerCase() && x.is_active);
    if (!u || password !== "admin123") return fail(401, "Wrong email or password");
    currentUser = { id: u.id, email: u.email, user_type: u.user_type, name: u.name || personName(u.person_id) };
    return delay({ token: "mock-token", user: currentUser });
  },
  restoreUser(user) {
    const email = user?.email === "reviewer@maatram.org" ? "admin2@maatram.org" : user?.email;
    const account = db.users.find((item) => item.email === email && item.is_active);
    currentUser = account
      ? { id: account.id, email: account.email, user_type: account.user_type, name: account.name || personName(account.person_id) }
      : null;
    return currentUser;
  },

  // ---- dashboard ----
  getDashboard() {
    const open = db.admission_cycles.find((c) => c.status === "OPEN");
    const openApps = db.applications.filter((a) => open && a.cycle_id === open.id);
    const byStatus = {};
    openApps.forEach((a) => (byStatus[a.status] = (byStatus[a.status] || 0) + 1));
    return delay({
      openCycle: open,
      counts: {
        persons: db.persons.length,
        applicationsOpenCycle: openApps.length,
        activeStudents: db.students.filter((s) => s.enrollment_status === "ACTIVE").length,
        alumni: db.alumni.length,
        rejectedOpenCycle: openApps.filter((a) => a.status === "REJECTED").length,
        events: db.domain_events.length,
      },
      byStatus,
      recentEvents: db.domain_events.slice(-8).reverse(),
    });
  },

  // ---- admission_cycles ----
  listCycles() { return delay([...db.admission_cycles].sort((a, b) => b.id - a.id)); },
  createCycle(data) {
    if (!data.cycle_name || !data.academic_year || !data.start_date || !data.end_date) return fail(422, "All fields are required");
    if (data.end_date <= data.start_date) return fail(422, "End date must be after start date");
    if (db.admission_cycles.some((c) => c.academic_year === data.academic_year)) return fail(409, "A cycle for this academic year already exists");
    const c = { id: db.admission_cycles.length + 1, ...data, status: data.status || "UPCOMING", created_at: now() };
    db.admission_cycles.push(c);
    emit("admission_cycle", c.id, "CYCLE_CREATED", { cycle_name: c.cycle_name });
    save();
    return delay(c);
  },
  updateCycleStatus(id, status) {
    const c = db.admission_cycles.find((x) => x.id === id);
    if (!c) return fail(404, "Cycle not found");
    if (status === "OPEN" && db.admission_cycles.some((x) => x.status === "OPEN" && x.id !== id)) return fail(409, "Close the current open cycle first");
    const from = c.status;
    c.status = status;
    emit("admission_cycle", id, "CYCLE_STATUS_CHANGED", { from, to: status });
    save();
    return delay(c);
  },
  compareCycles() {
    return delay(db.admission_cycles.map((c) => {
      const apps = db.applications.filter((a) => a.cycle_id === c.id);
      const count = (s) => apps.filter((a) => a.status === s).length;
      const submitted = apps.filter((a) => a.status !== "DRAFT").length;
      return {
        cycle_id: c.id, cycle_name: c.cycle_name, academic_year: c.academic_year, total: apps.length, submitted,
        shortlisted: count("SHORTLISTED"), selected: count("SELECTED"), rejected: count("REJECTED"),
        selection_rate: submitted ? Math.round((count("SELECTED") / submitted) * 1000) / 10 : 0,
      };
    }));
  },

  // ---- applications ----
  listApplications({ cycle_id, status, district, search, page = 1, pageSize = 20 } = {}) {
    let rows = db.applications.map((a) => {
      const p = db.persons.find((x) => x.id === a.person_id);
      return { ...a, applicant_name: `${p.first_name} ${p.last_name}`, email: p.email, phone: p.phone };
    });
    if (cycle_id) rows = rows.filter((a) => a.cycle_id === Number(cycle_id));
    if (status) rows = rows.filter((a) => a.status === status);
    if (district) rows = rows.filter((a) => a.application_data.district === district);
    if (search) rows = rows.filter((a) => match(search, a.applicant_name, a.application_number, a.email, a.phone));
    rows.sort((a, b) => b.id - a.id);
    return delay(paginate(rows, page, pageSize));
  },
  listApplicationIds({ cycle_id, status, district, search } = {}) {
    return mockApi.listApplications({ cycle_id, status, district, search, page: 1, pageSize: 100000 }).then((r) => r.items.map((a) => a.id));
  },
  getApplication(id) {
    const a = db.applications.find((x) => x.id === Number(id));
    if (!a) return fail(404, "Application not found");
    const history = db.domain_events.filter((e) => e.aggregate_type === "application" && e.aggregate_id === a.id)
      .map((event) => {
        const staffId = event.event_data.changed_by;
        const staff = staffId && db.users.find((user) => user.id === staffId);
        return staff
          ? { ...event, event_data: { ...event.event_data, changed_by_name: event.event_data.changed_by_name || staff.name || personName(staff.person_id) } }
          : event;
      });
    return delay({
      ...a,
      person: db.persons.find((p) => p.id === a.person_id),
      cycle: db.admission_cycles.find((c) => c.id === a.cycle_id),
      documents: db.documents.filter((d) => d.application_id === a.id),
      student: studentResponse(db.students.find((s) => s.application_id === a.id)),
      reviewer: a.reviewed_by ? (db.users.find((u) => u.id === a.reviewed_by)?.name || personName(db.users.find((u) => u.id === a.reviewed_by)?.person_id)) : null,
      history,
      allowed: TRANSITIONS[a.status],
    });
  },
  bulkUpdateStatus({ ids, to_status, reason }) {
    if (!ids?.length) return fail(422, "Select at least one application");
    if (to_status === "REJECTED" && !reason?.trim()) return fail(422, "A reason is required when rejecting");
    const result = { updated: 0, skipped: 0, errors: [] };
    ids.forEach((id) => {
      const a = db.applications.find((x) => x.id === id);
      if (!a) { result.errors.push({ id, error: "Not found" }); return; }
      if (a.status === to_status) { result.skipped++; return; } // idempotent
      if (!TRANSITIONS[a.status].includes(to_status)) {
        result.errors.push({ id, application_number: a.application_number, error: `Cannot move ${a.status} to ${to_status}` });
        return;
      }
      if (to_status === "SELECTED" && Array.isArray(a.application_data.documents)) {
        const requiredTypes = ["aadhaar", "income_certificate", "marksheet_10", "marksheet_12", "student_photo"];
        const reviewedDocs = db.documents.filter((doc) => doc.application_id === a.id);
        if (requiredTypes.some((type) => !reviewedDocs.some((doc) => doc.doc_type === type && doc.review_status === "VERIFIED"))) {
          result.errors.push({ id, application_number: a.application_number, error: "Verify all required documents before selecting" });
          return;
        }
      }
      // one "transaction": status + event (+ student) together
      const from = a.status;
      a.status = to_status;
      a.reviewed_by = currentUser?.id || 1;
      a.updated_at = now();
      emit("application", a.id, "APPLICATION_STATUS_CHANGED", { from, to: to_status, reason: reason || null, changed_by: a.reviewed_by, changed_by_name: currentUser?.name || db.users.find((u) => u.id === a.reviewed_by)?.name || personName(db.users.find((u) => u.id === a.reviewed_by)?.person_id) });
      if (to_status === "SELECTED" && !db.students.some((s) => s.person_id === a.person_id)) {
        const sid = db.students.length + 1;
        const year = batchStartYear({ person_id: a.person_id, application_id: a.id });
        db.students.push({
          id: sid, person_id: a.person_id, application_id: a.id,
          maa_id: maaIdForApplicant(year, a.person_id), admission_date: `${year}-07-15`, department: a.application_data.preferred_course, enrollment_status: "ACTIVE",
          graduation_year: year + 4, volunteering_details: a.application_data.volunteering_details || "", created_at: now(),
        });
        emit("student", sid, "STUDENT_ENROLLED", { person_id: a.person_id, application_id: a.id });
      }
      result.updated++;
    });
    save();
    return delay(result);
  },

  // ---- students ----
  listStudents({ search, enrollment_status, department, zone, page = 1, pageSize = 20 } = {}) {
    let rows = db.students.map((s) => {
      const application = db.applications.find((a) => a.id === s.application_id);
      const district = application?.application_data.district || "";
      const studentZone = zoneForDistrict(district);
      return {
        ...studentResponse(s), name: personName(s.person_id), district, zone: studentZone?.id || null, zone_label: studentZone?.label || null,
        profile_photo_data: db.persons.find((p) => p.id === s.person_id)?.profile_photo_data,
        attended: db.event_attendance.filter((x) => x.student_id === s.id && x.attendance_status === "PRESENT").length,
      };
    });
    if (enrollment_status) rows = rows.filter((s) => s.enrollment_status === enrollment_status);
    if (department) rows = rows.filter((s) => s.department === department);
    if (zone) rows = rows.filter((s) => s.zone === zone);
    if (search) rows = rows.filter((s) => match(search, s.name, s.application_number, s.maa_id));
    rows.sort((a, b) => b.id - a.id);
    return delay(paginate(rows, page, pageSize));
  },

  // ---- persons + timeline ----
  searchPersons(q) {
    const rows = db.persons.filter((p) => match(q, `${p.first_name} ${p.last_name}`, p.email, p.phone)).slice(0, 25)
      .map((p) => ({ ...p, stage: stageOf(p.id) }));
    return delay(rows);
  },
  getPersonTimeline(id) {
    const pid = Number(id);
    const p = db.persons.find((x) => x.id === pid);
    if (!p) return fail(404, "Person not found");
    const student = db.students.find((s) => s.person_id === pid);
    const alum = db.alumni.find((a) => a.person_id === pid);
    return delay({
      person: p, stage: stageOf(pid),
      applications: db.applications.filter((a) => a.person_id === pid).map((a) => ({ ...a, cycle_name: db.admission_cycles.find((c) => c.id === a.cycle_id)?.cycle_name })),
      student: studentResponse(student),
      attendance: student ? db.event_attendance.filter((x) => x.student_id === student.id).map((x) => ({ ...x, event_name: db.college_events.find((e) => e.id === x.event_id)?.event_name })) : [],
      alumni: alum || null,
      careers: alum ? careerRows(alum.id) : [],
      documents: db.documents.filter((d) => d.person_id === pid),
      events: eventsForPerson(pid),
    });
  },

  // ---- college_events + event_attendance ----
  listCollegeEvents() {
    return delay(db.college_events.map((e) => {
      const rows = db.event_attendance.filter((a) => a.event_id === e.id);
      return { ...e, marked: rows.length, present: rows.filter((r) => r.attendance_status === "PRESENT").length };
    }).sort((a, b) => b.event_date.localeCompare(a.event_date)));
  },
  createCollegeEvent(data) {
    if (!data.event_name || !data.event_date) return fail(422, "Event name and date are required");
    const e = { id: db.college_events.length + 1, ...data, created_at: now() };
    db.college_events.push(e);
    emit("college_event", e.id, "EVENT_CREATED", { event_name: e.event_name });
    save();
    return delay(e);
  },
  getAttendance(eventId) {
    const ev = db.college_events.find((e) => e.id === Number(eventId));
    if (!ev) return fail(404, "Event not found");
    const rows = db.students.filter((s) => s.enrollment_status === "ACTIVE").map((s) => {
      const a = db.event_attendance.find((x) => x.event_id === ev.id && x.student_id === s.id);
      return { student_id: s.id, application_number: applicationNumberForStudent(s), maa_id: s.maa_id, name: personName(s.person_id), department: s.department, attendance_status: a?.attendance_status || null };
    });
    return delay({ event: ev, rows });
  },
  markAttendance(eventId, marks) {
    const eid = Number(eventId);
    if (!db.college_events.some((event) => event.id === eid)) return fail(404, "Event not found");
    if (!Array.isArray(marks)) return fail(422, "Attendance marks must be a list");
    const resolved = marks.map((mark) => ({
      student: db.students.find((s) => s.maa_id === mark?.maa_id && s.enrollment_status === "ACTIVE"),
      attendance_status: mark?.attendance_status,
    }));
    if (resolved.some(({ student, attendance_status }) => !student || !["PRESENT", "ABSENT", "EXCUSED"].includes(attendance_status))) {
      return fail(422, "Each attendance mark must include an active student's Maa ID and a valid status");
    }
    let changed = 0;
    resolved.forEach(({ student, attendance_status }) => {
      let row = db.event_attendance.find((x) => x.event_id === eid && x.student_id === student.id);
      if (row && row.attendance_status === attendance_status) return;
      if (!row) {
        row = { id: db.event_attendance.length + 1, event_id: eid, student_id: student.id };
        db.event_attendance.push(row);
      }
      row.attendance_status = attendance_status;
      row.marked_by = currentUser?.id || 1;
      row.marked_at = now();
      row.mark_method = "MANUAL";
      changed++;
    });
    if (changed) emit("college_event", eid, "ATTENDANCE_MARKED", { count: changed });
    save();
    return delay({ changed });
  },
  lookupStudentByMaaId(maaId) {
    const id = typeof maaId === "string" ? maaId.trim().toUpperCase() : "";
    if (!/^MAA\d{7,12}$/.test(id)) return fail(422, "Enter a Maa ID in the format MAA + batch year + applicant ID");
    const student = db.students.find((item) => item.maa_id === id && item.enrollment_status === "ACTIVE");
    if (!student) return fail(404, "No active Maatram student matches this Maa ID");
    const person = db.persons.find((item) => item.id === student.person_id);
    return delay(studentResponse(student, { name: person ? `${person.first_name} ${person.last_name}` : "-", profile_photo_data: person?.profile_photo_data || null }));
  },
  markAttendanceByMaaId(eventId, maaId) {
    const event = db.college_events.find((item) => item.id === Number(eventId));
    if (!event) return fail(404, "Event not found");
    const id = typeof maaId === "string" ? maaId.trim().toUpperCase() : "";
    if (!/^MAA\d{7,12}$/.test(id)) return fail(422, "Enter a Maa ID in the format MAA + batch year + applicant ID");
    const student = db.students.find((item) => item.maa_id === id && item.enrollment_status === "ACTIVE");
    if (!student) return fail(404, "No active Maatram student matches this Maa ID");
    let attendance = db.event_attendance.find((item) => item.event_id === event.id && item.student_id === student.id);
    if (attendance?.attendance_status === "PRESENT") {
      return delay({ already_present: true, student: studentResponse(student, { name: personName(student.person_id) }) });
    }
    if (!attendance) {
      attendance = { id: db.event_attendance.length + 1, event_id: event.id, student_id: student.id };
      db.event_attendance.push(attendance);
    }
    attendance.attendance_status = "PRESENT";
    attendance.mark_method = "QR";
    attendance.marked_by = currentUser?.id || 1;
    attendance.marked_at = now();
    emit("college_event", event.id, "ATTENDANCE_MARKED_BY_QR", { student_id: student.id, maa_id: student.maa_id });
    save();
    return delay({ already_present: false, student: studentResponse(student, { name: personName(student.person_id) }) });
  },

  // ---- alumni_registrations -> alumni ----
  listAlumniRegistrations({ registration_status } = {}) {
    let rows = db.alumni_registrations.map((r) => {
      const student = db.students.find((s) => s.id === r.student_id);
      return { ...r, name: personName(r.person_id), application_number: applicationNumberForStudent(student), maa_id: student?.maa_id || null };
    });
    if (registration_status) rows = rows.filter((r) => r.registration_status === registration_status);
    return delay(rows.sort((a, b) => b.registered_at.localeCompare(a.registered_at)));
  },
  reviewAlumniRegistration(id, decision, reason) {
    const r = db.alumni_registrations.find((x) => x.id === id);
    if (!r) return fail(404, "Registration not found");
    if (r.registration_status !== "PENDING") return fail(409, "Already reviewed");
    if (decision === "REJECTED" && !reason?.trim()) return fail(422, "A reason is required when rejecting");
    r.registration_status = decision;
    r.verified_by = currentUser?.id || 1;
    r.verified_at = now();
    if (decision === "APPROVED") {
      let alumnus = db.alumni.find((item) => item.student_id === r.student_id);
      if (!alumnus) {
        const aid = db.alumni.length ? Math.max(...db.alumni.map((item) => item.id)) + 1 : 1;
        alumnus = { id: aid, person_id: r.person_id, student_id: r.student_id, registration_id: r.id, graduation_year: r.graduation_year, department: r.department, alumni_status: "ACTIVE", career_status: r.current_company ? "EMPLOYED" : "SEEKING_EMPLOYMENT", created_at: now() };
        db.alumni.push(alumnus);
      } else {
        alumnus.registration_id = r.id;
      }
      const s = db.students.find((x) => x.id === r.student_id);
      if (s) { s.enrollment_status = "GRADUATED"; s.graduation_year = r.graduation_year; }
      emit("alumni", alumnus.id, "ALUMNI_APPROVED", { registration_id: r.id });
      if (r.current_company) {
        const company = findOrCreateCompany(r.current_company);
        db.career_history.push({ id: db.career_history.length + 1, alumni_id: alumnus.id, company_id: company.id, job_title: r.current_job_title, employment_type: "FULL_TIME", start_date: now().slice(0, 10), end_date: null, is_current: true, source: "SELF_REPORTED", created_at: now() });
        emit("alumni", alumnus.id, "CAREER_ENTRY_ADDED", { company_id: company.id, job_title: r.current_job_title, source: "SELF_REPORTED" });
      }
    } else {
      emit("alumni_registration", r.id, "ALUMNI_REGISTRATION_REJECTED", { reason });
    }
    save();
    return delay(r);
  },

  // ---- alumni + career_history + companies ----
  listAlumni({ search, company, graduation_year } = {}) {
    let rows = db.alumni.map((a) => {
      const cur = careerRows(a.id).find((c) => c.is_current);
      const student = db.students.find((s) => s.id === a.student_id);
      return { ...a, name: personName(a.person_id), application_number: applicationNumberForStudent(student), maa_id: student?.maa_id || null, current_company: a.company_name || cur?.company_name || "-", canonical_company: cur?.canonical_name || "", current_title: a.job_title || cur?.job_title || "-", current_status: a.career_status || (cur ? "EMPLOYED" : "NOT_REPORTED") };
    });
    if (search) rows = rows.filter((a) => match(search, a.name, a.department, a.application_number, a.maa_id));
    if (graduation_year) rows = rows.filter((a) => a.graduation_year === Number(graduation_year));
    if (company) {
      const want = normalizeCompany(company);
      rows = rows.filter((a) => a.canonical_company === want);
    }
    return delay(rows.sort((a, b) => b.graduation_year - a.graduation_year));
  },
  getAlumni(id) {
    const a = db.alumni.find((x) => x.id === Number(id));
    if (!a) return fail(404, "Alumnus not found");
    const student = db.students.find((s) => s.id === a.student_id);
    return delay({ ...a, application_number: applicationNumberForStudent(student), maa_id: student?.maa_id || null, person: db.persons.find((p) => p.id === a.person_id), careers: careerRows(a.id), companies: db.companies });
  },
  updateAlumniCareerStatus(email, career) {
    const e = (email || "").trim().toLowerCase();
    if (!verifiedApplicantEmails.has(e)) return fail(403, "Verify your email before updating your alumni profile");
    const record = anyStudentForEmail(e);
    if (!record || record.student.enrollment_status !== "GRADUATED") return fail(403, "This career profile is available after graduation");
    const alumnus = db.alumni.find((item) => item.student_id === record.student.id);
    if (!alumnus) return fail(404, "Alumni profile not found");
    const validText = (value, min, max) => typeof value === "string" && value.trim().length >= min && value.trim().length <= max && !/[<>\u0000-\u001f]/.test(value);
    const status = career?.career_status;
    const statuses = ["EMPLOYED", "HIGHER_STUDIES", "GOVERNMENT_JOB", "SEEKING_EMPLOYMENT", "OTHER"];
    if (!career || !statuses.includes(status)) return fail(422, "Choose a career or education status");
    if (status === "EMPLOYED" && (!validText(career.company_name, 2, 120) || !validText(career.job_title, 2, 120))) {
      return fail(422, "Enter your company name and job title");
    }
    if (status === "HIGHER_STUDIES" && (!validText(career.institution_name, 2, 150) || !validText(career.study_program, 2, 150))) {
      return fail(422, "Enter your institution and course/program");
    }
    if (status === "GOVERNMENT_JOB" && (!validText(career.government_department, 2, 150) || !validText(career.job_title, 2, 120))) {
      return fail(422, "Enter your government department and job title");
    }
    if (status === "OTHER" && !validText(career.other_details, 2, 300)) return fail(422, "Describe your current status (2–300 characters)");
    const currentEntries = db.career_history.filter((entry) => entry.alumni_id === alumnus.id && entry.is_current);
    if (status === "EMPLOYED") {
      const company = findOrCreateCompany(career.company_name.trim());
      const matchingEntry = currentEntries.find((entry) => entry.company_id === company.id && entry.job_title === career.job_title.trim());
      currentEntries.filter((entry) => entry !== matchingEntry).forEach((entry) => { entry.is_current = false; entry.end_date = entry.end_date || now().slice(0, 10); });
      if (matchingEntry) {
        matchingEntry.job_title = career.job_title.trim();
      } else {
        db.career_history.push({
          id: db.career_history.length + 1, alumni_id: alumnus.id, company_id: company.id,
          job_title: career.job_title.trim(), employment_type: "FULL_TIME", start_date: now().slice(0, 10),
          end_date: null, is_current: true, source: "SELF_REPORTED", created_at: now(),
        });
      }
    } else {
      currentEntries.forEach((entry) => { entry.is_current = false; entry.end_date = entry.end_date || now().slice(0, 10); });
    }
    alumnus.career_status = status;
    alumnus.company_name = status === "EMPLOYED" ? career.company_name.trim() : null;
    alumnus.job_title = ["EMPLOYED", "GOVERNMENT_JOB"].includes(status) ? career.job_title.trim() : null;
    alumnus.institution_name = status === "HIGHER_STUDIES" ? career.institution_name.trim() : null;
    alumnus.study_program = status === "HIGHER_STUDIES" ? career.study_program.trim() : null;
    alumnus.government_department = status === "GOVERNMENT_JOB" ? career.government_department.trim() : null;
    alumnus.other_details = status === "OTHER" ? career.other_details.trim() : null;
    alumnus.career_updated_at = now();
    emit("alumni", alumnus.id, "ALUMNI_CAREER_STATUS_UPDATED", { student_id: record.student.id, career_status: status });
    save();
    return delay(alumnus);
  },
  addCareerEntry(alumniId, data) {
    const aid = Number(alumniId);
    if (!data.company_name || !data.job_title || !data.start_date) return fail(422, "Company, job title and start date are required");
    const company = findOrCreateCompany(data.company_name);
    if (data.is_current) db.career_history.filter((c) => c.alumni_id === aid && c.is_current).forEach((c) => { c.is_current = false; c.end_date = c.end_date || data.start_date; });
    const row = { id: db.career_history.length + 1, alumni_id: aid, company_id: company.id, job_title: data.job_title, employment_type: data.employment_type || "FULL_TIME", start_date: data.start_date, end_date: data.end_date || null, is_current: !!data.is_current, source: data.source || "SELF_REPORTED", created_at: now() };
    db.career_history.push(row);
    if (data.is_current) {
      const alumnus = db.alumni.find((item) => item.id === aid);
      if (alumnus) alumnus.career_status = "EMPLOYED";
    }
    emit("alumni", aid, "CAREER_ENTRY_ADDED", { company_id: company.id, job_title: row.job_title, source: row.source });
    save();
    return delay(row);
  },
  listCompanies() {
    const groups = {};
    db.companies.forEach((c) => {
      const key = c.normalized_name;
      groups[key] ||= { normalized_name: key, variants: [], alumni_count: 0 };
      groups[key].variants.push(c);
    });
    Object.values(groups).forEach((g) => {
      const ids = new Set(g.variants.map((v) => v.id));
      g.alumni_count = new Set(db.career_history.filter((c) => ids.has(c.company_id) && c.is_current).map((c) => c.alumni_id)).size;
    });
    return delay(Object.values(groups).sort((a, b) => b.alumni_count - a.alumni_count));
  },
  mergeCompanies(normalized_name) {
    const variants = db.companies.filter((c) => c.normalized_name === normalized_name);
    if (variants.length < 2) return fail(409, "Nothing to merge");
    const keep = variants[0];
    const drop = variants.slice(1).map((v) => v.id);
    db.career_history.forEach((c) => { if (drop.includes(c.company_id)) c.company_id = keep.id; });
    db.companies = db.companies.filter((c) => !drop.includes(c.id));
    emit("company", keep.id, "COMPANIES_MERGED", { kept: keep.company_name, merged_ids: drop });
    save();
    return delay({ kept: keep, merged: drop.length });
  },
  normalizePreview(name) { return Promise.resolve(normalizeCompany(name)); },

  // ---- documents ----
  listDocuments({ upload_status, search, page = 1, pageSize = 20 } = {}) {
    let rows = db.documents.map((d) => ({ ...d, owner: personName(d.person_id), application_number: db.applications.find((a) => a.id === d.application_id)?.application_number }));
    if (upload_status) rows = rows.filter((d) => d.upload_status === upload_status);
    if (search) rows = rows.filter((d) => match(search, d.owner, d.file_name, d.application_number));
    return delay(paginate(rows.sort((a, b) => b.id - a.id), page, pageSize));
  },
  checkUpload(file) {
    // mirrors the server rule that runs before a signed URL is handed out
    const allowed = ["application/pdf", "image/jpeg", "image/png"];
    if (!allowed.includes(file.type)) return fail(415, `File type ${file.type || "unknown"} is not allowed (PDF, JPG, PNG only)`);
    if (file.size > 5 * 1024 * 1024) return fail(413, "File is larger than 5 MB");
    return delay({ upload_url: "http://localhost:9000/maatram-docs/…?X-Amz-Expires=300", expires_in: 300 });
  },
  reviewApplicationDocument(applicationId, documentId, decision, reason = "") {
    const app = db.applications.find((a) => a.id === Number(applicationId));
    const doc = db.documents.find((d) => d.id === Number(documentId) && d.application_id === Number(applicationId));
    if (!app || !doc) return fail(404, "Application document not found");
    if (!["VERIFIED", "REJECTED"].includes(decision)) return fail(422, "Choose a valid document review decision");
    if (decision === "REJECTED" && (!reason.trim() || reason.trim().length > 300 || /[<>\u0000-\u001f]/.test(reason))) return fail(422, "Enter a valid reason of up to 300 characters");
    doc.review_status = decision;
    doc.review_reason = decision === "REJECTED" ? reason.trim() : null;
    doc.reviewed_at = now();
    doc.reviewed_by = currentUser?.id || 1;
    emit("document", doc.id, decision === "VERIFIED" ? "DOCUMENT_VERIFIED" : "DOCUMENT_REJECTED", {
      application_id: app.id, document_type: doc.doc_type, reason: doc.review_reason, changed_by: doc.reviewed_by,
    });
    save();
    return delay(doc);
  },

  // ---- domain_events, checkpoints, replay ----
  listDomainEvents({ aggregate_type, event_type, page = 1, pageSize = 25 } = {}) {
    let rows = [...db.domain_events].sort((a, b) => b.id - a.id);
    if (aggregate_type) rows = rows.filter((e) => e.aggregate_type === aggregate_type);
    if (event_type) rows = rows.filter((e) => e.event_type === event_type);
    return delay(paginate(rows, page, pageSize));
  },
  listConsumers() {
    const maxId = Math.max(...db.domain_events.map((e) => e.id));
    return delay(db.event_checkpoints.map((c) => {
      const done = new Set(db.processed_events.filter((p) => p.consumer_name === c.consumer_name).map((p) => p.event_uuid));
      return { ...c, max_event_id: maxId, pending: db.domain_events.filter((e) => !done.has(e.event_uuid)).length };
    }));
  },
  simulateLateCommit() {
    // An event whose id was reserved earlier but committed only now (lands *behind* the bookmarks).
    const used = new Set(db.domain_events.map((e) => e.id));
    const minCp = Math.min(...db.event_checkpoints.map((c) => c.last_processed_event_id));
    let gap = minCp - 1;
    while (gap > 0 && used.has(gap)) gap--;
    if (gap <= 0) return fail(409, "No free id gap to simulate with");
    const e = { id: gap, event_uuid: uuid(), aggregate_type: "application", aggregate_id: 1, event_type: "APPLICATION_NOTE_ADDED", event_data: { note: "Committed late (out of order)" }, event_version: 1, occurred_at: now(), created_at: now() };
    db.domain_events.push(e);
    db.domain_events.sort((a, b) => a.id - b.id);
    save();
    return delay(e);
  },
  replay(consumer_name, mode, fromTime) {
    const cp = db.event_checkpoints.find((c) => c.consumer_name === consumer_name);
    if (!cp) return fail(404, "Unknown consumer");
    const LOOKBACK = 200; // re-scan this many ids behind the bookmark to catch late commits
    let candidates = [...db.domain_events].sort((a, b) => a.id - b.id);
    if (mode === "bookmark") candidates = candidates.filter((e) => e.id > cp.last_processed_event_id - LOOKBACK);
    if (mode === "time") {
      if (!fromTime) return fail(422, "Pick a start time");
      candidates = candidates.filter((e) => e.occurred_at >= new Date(fromTime).toISOString());
    }
    const done = new Set(db.processed_events.filter((p) => p.consumer_name === consumer_name).map((p) => p.event_uuid));
    const res = { scanned: candidates.length, processed: 0, skipped_duplicates: 0, processed_ids: [] };
    candidates.forEach((e) => {
      if (done.has(e.event_uuid)) { res.skipped_duplicates++; return; } // UNIQUE(consumer_name, event_uuid)
      db.processed_events.push({ id: db.processed_events.length + 1, consumer_name, event_uuid: e.event_uuid, processed_at: now() });
      done.add(e.event_uuid);
      res.processed++;
      if (res.processed_ids.length < 20) res.processed_ids.push(e.id);
    });
    cp.last_processed_event_id = Math.max(cp.last_processed_event_id, ...candidates.map((e) => e.id), 0);
    cp.updated_at = now();
    save();
    return delay(res);
  },

  // Manual event added by staff: name + date/time + description.
  appendEvent({ event_name, occurred_at, description }) {
    if (!event_name?.trim()) return fail(422, "Event name is required");
    if (!occurred_at || Number.isNaN(new Date(occurred_at).getTime())) return fail(422, "Pick the date and time");
    if (!description?.trim()) return fail(422, "Description is required");
    const type = event_name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "MANUAL_EVENT";
    const by = currentUser?.id || 1;
    const e = emit("manual", by, type, { event_name: event_name.trim(), description: description.trim(), added_by: by });
    e.occurred_at = iso(new Date(occurred_at));
    save();
    return delay(e);
  },

  // ---- active student passes out -> becomes alumni (same person, department, student record) ----
  graduateStudents({ ids, graduation_year }) {
    if (!ids?.length) return fail(422, "Select at least one student");
    const year = Number(graduation_year);
    if (!year || year < 2000 || year > new Date().getFullYear() + 1) return fail(422, "Enter a valid pass-out year");
    const result = { moved: 0, skipped: 0, errors: [] };
    ids.forEach((id) => {
      const s = db.students.find((x) => x.id === Number(id));
      if (!s) { result.errors.push({ id, error: "Student not found" }); return; }
      if (db.alumni.some((a) => a.student_id === s.id)) { result.skipped++; return; } // already an alumnus
      if (s.enrollment_status !== "ACTIVE") { result.errors.push({ id, application_number: applicationNumberForStudent(s), maa_id: s.maa_id, error: `Student is ${s.enrollment_status.toLowerCase()}` }); return; }
      // one "transaction": student status + alumni row + events
      s.enrollment_status = "GRADUATED";
      s.graduation_year = year;
      emit("student", s.id, "STUDENT_GRADUATED", { graduation_year: year, changed_by: currentUser?.id || 1 });
      const aid = db.alumni.length ? Math.max(...db.alumni.map((a) => a.id)) + 1 : 1;
      db.alumni.push({ id: aid, person_id: s.person_id, student_id: s.id, registration_id: null, graduation_year: year, department: s.department, alumni_status: "ACTIVE", career_status: "SEEKING_EMPLOYMENT", created_at: now() });
      emit("alumni", aid, "ALUMNI_ADDED", { student_id: s.id, graduation_year: year, via: "pass_out" });
      result.moved++;
    });
    save();
    return delay(result);
  },

  // ---- add alumni by referencing an existing student ----
  listStudentsForAlumni(q) {
    const taken = new Set(db.alumni.map((a) => a.student_id));
    const rows = db.students.filter((s) => !taken.has(s.id))
      .map((s) => studentResponse(s, { name: personName(s.person_id) }))
      .filter((s) => match(q, s.name, s.application_number, s.maa_id))
      .slice(0, 20);
    return delay(rows);
  },
  addAlumniFromStudent({ student_id, graduation_year, company_name, job_title, source }) {
    const s = db.students.find((x) => x.id === Number(student_id));
    if (!s) return fail(404, "Pick a student from the list");
    if (db.alumni.some((a) => a.student_id === s.id)) return fail(409, "This student is already an alumnus");
    const year = Number(graduation_year);
    if (!year || year < 2000 || year > new Date().getFullYear() + 1) return fail(422, "Enter a valid graduation year");
    const aid = db.alumni.length ? Math.max(...db.alumni.map((a) => a.id)) + 1 : 1;
    const al = { id: aid, person_id: s.person_id, student_id: s.id, registration_id: null, graduation_year: year, department: s.department, alumni_status: "ACTIVE", career_status: company_name?.trim() && job_title?.trim() ? "EMPLOYED" : "SEEKING_EMPLOYMENT", created_at: now() };
    db.alumni.push(al);
    s.enrollment_status = "GRADUATED";
    s.graduation_year = year;
    emit("alumni", aid, "ALUMNI_ADDED", { student_id: s.id, added_by: currentUser?.id || 1 });
    if (company_name?.trim() && job_title?.trim()) {
      const company = findOrCreateCompany(company_name);
      db.career_history.push({ id: db.career_history.length + 1, alumni_id: aid, company_id: company.id, job_title: job_title.trim(), employment_type: "FULL_TIME", start_date: now().slice(0, 10), end_date: null, is_current: true, source: source || "SELF_REPORTED", created_at: now() });
      emit("alumni", aid, "CAREER_ENTRY_ADDED", { company_id: company.id, job_title: job_title.trim(), source: source || "SELF_REPORTED" });
    }
    save();
    return delay(al);
  },

  // ---- applicant tracker (public side: mock OTP, application and student portal) ----
  requestApplicantOtp(email) {
    const e = (email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return fail(422, "Enter a valid email address");
    const code = String(Math.floor(Math.random() * 1000000)).padStart(6, "0");
    applicantOtps.set(e, { code, expiresAt: Date.now() + 5 * 60 * 1000, attempts: 0 });
    verifiedApplicantEmails.delete(e);
    return delay({ email: e, demo_code: code, expires_in: 300 });
  },
  verifyApplicantOtp(email, code) {
    const e = (email || "").trim().toLowerCase();
    const record = applicantOtps.get(e);
    if (!record || record.expiresAt < Date.now()) {
      applicantOtps.delete(e);
      return fail(400, "The code has expired. Request a new one.");
    }
    if (record.attempts >= 5) {
      applicantOtps.delete(e);
      return fail(429, "Too many incorrect attempts. Request a new code.");
    }
    record.attempts++;
    if (record.code !== String(code || "").trim()) return fail(400, "That code is incorrect");
    applicantOtps.delete(e);
    verifiedApplicantEmails.add(e);
    return delay({ email: e, verified: true });
  },
  applicantLookup(email) {
    const e = (email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return fail(422, "Enter a valid email address");
    if (!verifiedApplicantEmails.has(e)) return fail(403, "Verify your email before opening the student portal");
    const open = db.admission_cycles.find((c) => c.status === "OPEN") || null;
    const p = db.persons.find((x) => x.email.toLowerCase() === e);
    const apps = p ? db.applications.filter((a) => a.person_id === p.id && a.status !== "DRAFT") : [];
    const withHistory = apps.sort((a, b) => b.id - a.id).map((a) => ({
      id: a.id, application_number: a.application_number, status: a.status, submitted_at: a.submitted_at,
      cycle_name: db.admission_cycles.find((c) => c.id === a.cycle_id)?.cycle_name, cycle_id: a.cycle_id,
      documents: db.documents.filter((doc) => doc.application_id === a.id).map((doc) => ({
        id: doc.id, label: doc.label || doc.doc_type, file_name: doc.file_name,
        upload_status: doc.upload_status, review_status: doc.review_status || "PENDING_REVIEW", review_reason: doc.review_reason || null,
      })),
      steps: db.domain_events.filter((ev) => ev.aggregate_type === "application" && ev.aggregate_id === a.id && ["APPLICATION_SUBMITTED", "APPLICATION_STATUS_CHANGED"].includes(ev.event_type))
        .map((ev) => ({ at: ev.occurred_at, status: ev.event_type === "APPLICATION_SUBMITTED" ? "SUBMITTED" : ev.event_data.to, reason: ev.event_data.reason || null })),
    }));
    const st = p ? db.students.find((s) => s.person_id === p.id) : null;
    const lifecycle = st ? graduateStudentIfDue(st) : { graduationYear: null, newlyGraduated: false, alumnus: null };
    const career = lifecycle.alumnus ? careerRows(lifecycle.alumnus.id).find((row) => row.is_current) : null;
    const alumni = lifecycle.alumnus ? {
      ...lifecycle.alumnus,
      career_status: lifecycle.alumnus.career_status || (career ? "EMPLOYED" : "SEEKING_EMPLOYMENT"),
      company_name: lifecycle.alumnus.company_name || career?.company_name || "",
      job_title: lifecycle.alumnus.job_title || career?.job_title || "",
      careers: careerRows(lifecycle.alumnus.id),
    } : null;
    return delay({
      email: e, person: p ? { first_name: p.first_name, last_name: p.last_name, phone: p.phone, profile_photo_data: p.profile_photo_data || null } : null, openCycle: open,
      student: st ? { id: st.id, application_number: applicationNumberForStudent(st), maa_id: st.maa_id, department: st.department, enrollment_status: st.enrollment_status, admission_date: st.admission_date, graduation_year: lifecycle.graduationYear, graduated_this_session: lifecycle.newlyGraduated, volunteering_details: st.volunteering_details || "" } : null,
      alumni,
      applications: withHistory,
      canApply: !!open && !withHistory.some((a) => a.cycle_id === open.id),
    });
  },
  applicantSubmit(email, f) {
    const e = (email || "").trim().toLowerCase();
    if (!verifiedApplicantEmails.has(e)) return fail(403, "Verify your email before submitting an application");
    const open = db.admission_cycles.find((c) => c.status === "OPEN");
    if (!open) return fail(409, "Applications are closed right now");
    const today = now().slice(0, 10);
    if (today > open.end_date) return fail(409, `The ${open.cycle_name} cycle closed on ${open.end_date}`);
    const requiredText = (value, min, max) => typeof value === "string" && value.trim().length >= min && value.trim().length <= max && !/[<>\u0000-\u001f]/.test(value);
    const textFields = [
      ["first name", f.first_name, 1, 80], ["last name", f.last_name, 1, 80],
      ["10th school", f.school_10, 2, 150], ["12th school", f.school_12, 2, 150],
      ["father name", f.father_name, 2, 80], ["father occupation", f.father_job, 2, 100],
      ["mother name", f.mother_name, 2, 80], ["mother occupation", f.mother_job, 2, 100],
      ["referral name", f.referral_name, 2, 100],
    ];
    const errs = textFields.filter(([, value, min, max]) => !requiredText(value, min, max)).map(([label]) => label);
    const siblings = Array.isArray(f.siblings) ? f.siblings : [];
    if (f.siblings_count === "" || !Number.isInteger(Number(f.siblings_count)) || Number(f.siblings_count) < 0 || Number(f.siblings_count) > 12 || Number(f.siblings_count) !== siblings.length) errs.push("sibling count");
    siblings.forEach((sibling, index) => {
      if (!sibling || typeof sibling !== "object" || !requiredText(sibling.name, 2, 100) || !requiredText(sibling.education, 2, 100) || !requiredText(sibling.career, 2, 100)) errs.push(`sibling ${index + 1} details`);
    });
    if (!/^[6-9]\d{9}$/.test(f.phone || "")) errs.push("10-digit phone");
    if (!/^[6-9]\d{9}$/.test(f.referral_phone || "")) errs.push("10-digit referral phone");
    if (!validDateOnly(f.date_of_birth) || f.date_of_birth > now().slice(0, 10)) errs.push("valid date of birth");
    if (!["Female", "Male", "Other"].includes(f.gender)) errs.push("gender");
    if (!DISTRICTS.includes(f.district)) errs.push("district");
    const marks10 = Number(f.marks_10), marks12 = Number(f.marks_12), inc = Number(f.family_income);
    if (f.marks_10 === "" || !(Number.isFinite(marks10) && marks10 >= 0 && marks10 <= 100)) errs.push("10th marks between 0 and 100");
    if (f.marks_12 === "" || !(Number.isFinite(marks12) && marks12 >= 0 && marks12 <= 100)) errs.push("12th marks between 0 and 100");
    if (!(Number.isFinite(inc) && inc >= 0 && inc <= 1000000000)) errs.push("family income");
    if (!["Arts and Science", "Engineering", "Nursing"].includes(f.preferred_course)) errs.push("preferred course");
    const referralOptions = ["School", "Maatram student", "Maatram alumni", "Core team member", "Instagram", "Facebook", "WhatsApp/online platform", "Other"];
    if (!referralOptions.includes(f.referral_source)) errs.push("referral source");
    if (f.referral_source === "Other" && !requiredText(f.referral_other, 2, 100)) errs.push("other referral source");
    const requiredDocs = ["aadhaar", "income_certificate", "marksheet_10", "marksheet_12", "student_photo"];
    const docs = Array.isArray(f.documents) ? f.documents : [];
    if (docs.length !== requiredDocs.length || new Set(docs.map((doc) => doc.doc_type)).size !== requiredDocs.length || requiredDocs.some((type) => !docs.some((d) => d.doc_type === type))) errs.push("all required documents");
    const allowedMime = new Set(["application/pdf", "image/jpeg", "image/png"]);
    for (const doc of docs) {
      const extension = doc.file_name?.split(".").pop()?.toLowerCase();
      const matchesMime = (doc.content_type === "application/pdf" && extension === "pdf")
        || (doc.content_type === "image/jpeg" && ["jpg", "jpeg"].includes(extension))
        || (doc.content_type === "image/png" && extension === "png");
      if (!requiredText(doc.file_name, 1, 150) || !allowedMime.has(doc.content_type) || !matchesMime || !Number.isFinite(doc.file_size) || doc.file_size <= 0 || doc.file_size > 5 * 1024 * 1024) errs.push(`${doc.doc_type || "document"} file name, type or size`);
      if (doc.doc_type === "student_photo" && !["image/jpeg", "image/png"].includes(doc.content_type)) errs.push("student photo must be JPG or PNG");
    }
    if (errs.length) return fail(422, `Please check: ${[...new Set(errs)].join(", ")}`);
    let p = db.persons.find((x) => x.email.toLowerCase() === e);
    if (p && db.applications.some((a) => a.person_id === p.id && a.cycle_id === open.id && a.status !== "DRAFT")) return fail(409, "You have already applied in this cycle");
    const identity = `${f.first_name.trim().toLowerCase()} ${f.last_name.trim().toLowerCase()}`;
    const riskFlags = [];
    if (db.persons.some((person) => person.email.toLowerCase() !== e && person.phone === f.phone)) {
      riskFlags.push("Mobile number is already linked to another account");
    }
    if (db.applications.some((application) => {
      const person = db.persons.find((candidate) => candidate.id === application.person_id);
      return person && person.email.toLowerCase() !== e
        && `${person.first_name} ${person.last_name}`.trim().toLowerCase() === identity
        && person.date_of_birth === f.date_of_birth;
    })) {
      riskFlags.push("Name and date of birth match another applicant");
    }
    if (!p) {
      p = { id: Math.max(...db.persons.map((x) => x.id)) + 1, first_name: f.first_name.trim(), last_name: f.last_name.trim(), email: e, phone: f.phone, date_of_birth: f.date_of_birth, gender: f.gender, created_at: now(), updated_at: now() };
      db.persons.push(p);
      emit("person", p.id, "PERSON_CREATED", { name: `${p.first_name} ${p.last_name}` });
    } else {
      p.first_name = f.first_name.trim();
      p.last_name = f.last_name.trim();
      p.phone = f.phone;
      p.date_of_birth = f.date_of_birth;
      p.gender = f.gender;
      p.updated_at = now();
    }
    const aid = Math.max(...db.applications.map((a) => a.id)) + 1;
    const documentMetadata = docs.map(({ doc_type, label, file_name, content_type, file_size }) => ({ doc_type, label, file_name, content_type, file_size }));
    const app = {
      id: aid, person_id: p.id, cycle_id: open.id,
      application_number: `MH${open.academic_year.slice(2, 4)}${String(aid).padStart(5, "0")}`, status: "SUBMITTED",
      application_data: {
        district: f.district, school: f.school_12.trim(), school_10: f.school_10.trim(), school_12: f.school_12.trim(),
        marks_10: marks10, marks_12: marks12, hsc_marks: marks12, family_income: inc, preferred_course: f.preferred_course,
        father_name: f.father_name.trim(), father_job: f.father_job.trim(), mother_name: f.mother_name.trim(), mother_job: f.mother_job.trim(),
        siblings_count: siblings.length, siblings: siblings.map((sibling) => ({ name: sibling.name.trim(), education: sibling.education.trim(), career: sibling.career.trim() })),
        referral_source: f.referral_source, referral_name: f.referral_name.trim(), referral_phone: f.referral_phone,
        referral_other: f.referral_source === "Other" ? f.referral_other.trim() : null, documents: documentMetadata, risk_flags: riskFlags,
      },
      submitted_at: now(), reviewed_by: null, created_at: now(), updated_at: now(),
    };
    db.applications.push(app);
    documentMetadata.forEach((doc) => {
      db.documents.push({
        id: db.documents.length + 1, person_id: p.id, application_id: aid, ...doc,
        storage_key: `demo/applications/${aid}/${doc.doc_type}/${doc.file_name}`,
        upload_status: "UPLOADED", review_status: "PENDING_REVIEW", uploaded_at: now(),
      });
    });
    emit("application", aid, "APPLICATION_SUBMITTED", { application_number: app.application_number });
    if (riskFlags.length) emit("application", aid, "APPLICATION_FLAGGED_FOR_REVIEW", { flags: riskFlags });
    save();
    return delay({ application_number: app.application_number, status: app.status });
  },
  updateStudentProfile(email, profile) {
    const e = (email || "").trim().toLowerCase();
    if (!verifiedApplicantEmails.has(e)) return fail(403, "Verify your email before editing your profile");
    const record = anyStudentForEmail(e);
    if (!record) return fail(404, "Student record not found");
    if (!profile || typeof profile !== "object") return fail(422, "Enter valid profile details");
    const validText = (value, max) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= max && !/[<>\u0000-\u001f]/.test(value);
    if (!validText(profile.first_name, 80) || !validText(profile.last_name, 80)) return fail(422, "First and last names are required (up to 80 characters)");
    if (!/^[6-9]\d{9}$/.test(profile.phone || "")) return fail(422, "Enter a 10-digit mobile number");
    if (profile.profile_photo_data !== undefined && profile.profile_photo_data !== null
      && (!/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+=*$/.test(profile.profile_photo_data) || profile.profile_photo_data.length > 1500000)) {
      return fail(422, "Profile photo must be a JPG or PNG smaller than 1 MB");
    }
    record.person.first_name = profile.first_name.trim();
    record.person.last_name = profile.last_name.trim();
    record.person.phone = profile.phone;
    if (profile.profile_photo_data !== undefined) record.person.profile_photo_data = profile.profile_photo_data;
    record.person.updated_at = now();
    emit("student", record.student.id, "STUDENT_PROFILE_UPDATED", { person_id: record.person.id });
    save();
    return delay({
      first_name: record.person.first_name, last_name: record.person.last_name,
      phone: record.person.phone, profile_photo_data: record.person.profile_photo_data || null,
    });
  },
  updateStudentVolunteering(email, details) {
    const e = (email || "").trim().toLowerCase();
    if (!verifiedApplicantEmails.has(e)) return fail(403, "Verify your email before updating student details");
    if (typeof details !== "string" || details.trim().length < 2 || details.trim().length > 500 || /[<>\u0000-\u001f]/.test(details)) {
      return fail(422, "Volunteering details must be 2–500 characters");
    }
    const person = db.persons.find((p) => p.email.toLowerCase() === e);
    const student = person && db.students.find((s) => s.person_id === person.id && s.enrollment_status === "ACTIVE");
    if (!student) return fail(404, "Active student record not found");
    student.volunteering_details = details.trim();
    const app = db.applications.find((a) => a.id === student.application_id);
    if (app) app.application_data.volunteering_details = details.trim();
    emit("student", student.id, "STUDENT_VOLUNTEERING_UPDATED", { application_id: student.application_id });
    save();
    return delay({ volunteering_details: student.volunteering_details });
  },
  listStudentVolunteerOpportunities(email) {
    const e = (email || "").trim().toLowerCase();
    if (!verifiedApplicantEmails.has(e)) return fail(403, "Verify your email before viewing volunteer opportunities");
    const record = studentForEmail(e);
    if (!record) return fail(404, "Active student record not found");
    const joined = new Set(db.volunteer_participations.filter((item) => item.student_id === record.student.id).map((item) => item.opportunity_id));
    const opportunities = db.volunteer_opportunities
      .filter((item) => !item.eligible_department || item.eligible_department === record.student.department)
      .map((item) => {
        const registered = db.volunteer_participations.filter((participant) => participant.opportunity_id === item.id).length;
        const status = registered >= item.volunteers_needed || item.event_date < now().slice(0, 10) ? "CLOSED" : item.status;
        if (item.status !== status) item.status = status;
        return { ...item, registered, slots_remaining: Math.max(0, item.volunteers_needed - registered), joined: joined.has(item.id) };
      })
      .sort((a, b) => a.event_date.localeCompare(b.event_date));
    save();
    return delay(opportunities);
  },
  joinVolunteerOpportunity(email, opportunityId) {
    const e = (email || "").trim().toLowerCase();
    if (!verifiedApplicantEmails.has(e)) return fail(403, "Verify your email before registering");
    const record = studentForEmail(e);
    if (!record) return fail(404, "Active student record not found");
    const opportunity = db.volunteer_opportunities.find((item) => item.id === Number(opportunityId));
    if (!opportunity) return fail(404, "Volunteer request not found");
    if (opportunity.eligible_department && opportunity.eligible_department !== record.student.department) return fail(403, "You are not eligible for this volunteer request");
    if (db.volunteer_participations.some((item) => item.opportunity_id === opportunity.id && item.student_id === record.student.id)) {
      return fail(409, "You are already registered for this activity");
    }
    const registered = db.volunteer_participations.filter((item) => item.opportunity_id === opportunity.id).length;
    if (opportunity.status !== "OPEN" || opportunity.event_date < now().slice(0, 10) || registered >= opportunity.volunteers_needed) {
      opportunity.status = "CLOSED";
      save();
      return fail(409, "This volunteer request is closed because all places are filled");
    }
    const participation = {
      id: db.volunteer_participations.length + 1, opportunity_id: opportunity.id,
      student_id: record.student.id, status: "REGISTERED", joined_at: now(),
    };
    db.volunteer_participations.push(participation);
    if (registered + 1 >= opportunity.volunteers_needed) opportunity.status = "CLOSED";
    emit("volunteer_opportunity", opportunity.id, "VOLUNTEER_REGISTERED", { student_id: record.student.id, maa_id: record.student.maa_id });
    save();
    return delay({ ...participation, opportunity_status: opportunity.status, registered: registered + 1 });
  },
  listStudentVolunteerActivities(email) {
    const e = (email || "").trim().toLowerCase();
    if (!verifiedApplicantEmails.has(e)) return fail(403, "Verify your email before viewing volunteering details");
    const record = studentForEmail(e);
    if (!record) return fail(404, "Active student record not found");
    return delay(db.volunteer_activities.filter((item) => item.student_id === record.student.id).sort((a, b) => b.event_date.localeCompare(a.event_date)));
  },
  addStudentVolunteerActivity(email, activity) {
    const e = (email || "").trim().toLowerCase();
    if (!verifiedApplicantEmails.has(e)) return fail(403, "Verify your email before adding volunteering details");
    const record = studentForEmail(e);
    if (!record) return fail(404, "Active student record not found");
    if (!activity || typeof activity !== "object") return fail(422, "Enter valid volunteering activity details");
    const validText = (value, min, max) => typeof value === "string" && value.trim().length >= min && value.trim().length <= max && !/[<>\u0000-\u001f]/.test(value);
    if (!validText(activity.activity_name, 2, 150)) return fail(422, "Enter an activity name (2–150 characters)");
    if (!validText(activity.details, 2, 500)) return fail(422, "Enter activity details (2–500 characters)");
    if (!validDateOnly(activity.event_date) || activity.event_date > now().slice(0, 10)) return fail(422, "Choose a valid activity date that is not in the future");
    let document = null;
    if (activity.document) {
      const { file_name, content_type, file_size } = activity.document;
      const extension = file_name?.split(".").pop()?.toLowerCase();
      const validFile = (content_type === "application/pdf" && extension === "pdf")
        || (content_type === "image/jpeg" && ["jpg", "jpeg"].includes(extension))
        || (content_type === "image/png" && extension === "png");
      if (!validFile || !file_name || file_name.length > 150 || !Number.isFinite(file_size) || file_size <= 0 || file_size > 5 * 1024 * 1024) {
        return fail(422, "Supporting document must be a PDF, JPG or PNG up to 5 MB");
      }
      document = { file_name, content_type, file_size };
    }
    const row = {
      id: db.volunteer_activities.length + 1, student_id: record.student.id,
      activity_name: activity.activity_name.trim(), event_date: activity.event_date,
      details: activity.details.trim(), document, review_status: "PENDING_REVIEW",
      created_at: now(), reviewed_at: null, reviewed_by: null, review_reason: null,
    };
    db.volunteer_activities.push(row);
    emit("student", record.student.id, "VOLUNTEER_ACTIVITY_SUBMITTED", { activity_id: row.id, activity_name: row.activity_name });
    save();
    return delay(row);
  },
  createVolunteerOpportunity(opportunity) {
    if (!opportunity || typeof opportunity !== "object") return fail(422, "Enter valid volunteer request details");
    const validText = (value, min, max) => typeof value === "string" && value.trim().length >= min && value.trim().length <= max && !/[<>\u0000-\u001f]/.test(value);
    const needed = Number(opportunity.volunteers_needed);
    if (!validText(opportunity.title, 3, 100) || !validText(opportunity.description, 2, 500)
      || !validText(opportunity.location, 2, 100) || !validDateOnly(opportunity.event_date) || opportunity.event_date < now().slice(0, 10)
      || !Number.isInteger(needed) || needed < 1 || needed > 10000) {
      return fail(422, "Enter a valid title, description, date, location and volunteer limit");
    }
    const eligibleDepartment = opportunity.eligible_department || "";
    if (eligibleDepartment && !new Set([...db.students.map((student) => student.department), ...COURSE_DEPARTMENTS]).has(eligibleDepartment)) {
      return fail(422, "Choose a valid eligible department");
    }
    const row = {
      id: db.volunteer_opportunities.length ? Math.max(...db.volunteer_opportunities.map((item) => item.id)) + 1 : 1,
      title: opportunity.title.trim(), description: opportunity.description.trim(), event_date: opportunity.event_date,
      location: opportunity.location.trim(), volunteers_needed: needed, eligible_department: eligibleDepartment,
      status: "OPEN", created_at: now(),
    };
    db.volunteer_opportunities.push(row);
    emit("volunteer_opportunity", row.id, "VOLUNTEER_REQUEST_POSTED", { title: row.title, volunteers_needed: needed });
    save();
    return delay(row);
  },
  getVolunteeringAdmin() {
    const opportunities = db.volunteer_opportunities.map((item) => {
      const participants = db.volunteer_participations.filter((participant) => participant.opportunity_id === item.id);
      const status = participants.length >= item.volunteers_needed || item.event_date < now().slice(0, 10) ? "CLOSED" : item.status;
      item.status = status;
      return { ...item, registered: participants.length, participants_needed: item.volunteers_needed, participants: participants.map((participant) => {
        const student = db.students.find((candidate) => candidate.id === participant.student_id);
        return { ...participant, student_name: personName(student?.person_id), application_number: applicationNumberForStudent(student), maa_id: student?.maa_id, department: student?.department };
      }) };
    }).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const activities = db.volunteer_activities.map((activity) => {
      const student = db.students.find((candidate) => candidate.id === activity.student_id);
      return { ...activity, student_name: personName(student?.person_id), application_number: applicationNumberForStudent(student), maa_id: student?.maa_id, department: student?.department, enrollment_status: student?.enrollment_status };
    }).sort((a, b) => b.event_date.localeCompare(a.event_date));
    const ranking = db.students.filter((student) => student.enrollment_status === "ACTIVE").map((student) => ({
      student_id: student.id, student_name: personName(student.person_id), application_number: applicationNumberForStudent(student),
      maa_id: student.maa_id, department: student.department,
      verified_activities: db.volunteer_activities.filter((activity) => activity.student_id === student.id && activity.review_status === "VERIFIED").length,
    })).sort((a, b) => b.verified_activities - a.verified_activities || a.student_name.localeCompare(b.student_name));
    save();
    return delay({ opportunities, activities, ranking });
  },
  reviewVolunteerActivity(activityId, decision, reason = "") {
    const activity = db.volunteer_activities.find((item) => item.id === Number(activityId));
    if (!activity) return fail(404, "Volunteering activity not found");
    if (!["VERIFIED", "REJECTED"].includes(decision)) return fail(422, "Choose a valid review decision");
    if (decision === "REJECTED" && (typeof reason !== "string" || !reason.trim() || reason.trim().length > 300 || /[<>\u0000-\u001f]/.test(reason))) {
      return fail(422, "Enter a valid reason of up to 300 characters");
    }
    activity.review_status = decision;
    activity.review_reason = decision === "REJECTED" ? reason.trim() : null;
    activity.reviewed_at = now();
    activity.reviewed_by = currentUser?.id || 1;
    emit("student", activity.student_id, "VOLUNTEER_ACTIVITY_REVIEWED", { activity_id: activity.id, decision, reason: activity.review_reason });
    save();
    return delay(activity);
  },

  // ---- rejected applications ----
  listRejected({ cycle_id, search, page = 1, pageSize = 20 } = {}) {
    let rows = db.applications.filter((a) => a.status === "REJECTED").map((a) => {
      const p = db.persons.find((x) => x.id === a.person_id);
      const ev = [...db.domain_events].reverse().find((e) => e.aggregate_type === "application" && e.aggregate_id === a.id && e.event_type === "APPLICATION_STATUS_CHANGED" && e.event_data.to === "REJECTED");
      return { ...a, applicant_name: `${p.first_name} ${p.last_name}`, email: p.email, phone: p.phone, reason: ev?.event_data.reason || "-", rejected_at: ev?.occurred_at || a.updated_at, rejected_from: ev?.event_data.from || "-", cycle_name: db.admission_cycles.find((c) => c.id === a.cycle_id)?.cycle_name };
    });
    if (cycle_id) rows = rows.filter((a) => a.cycle_id === Number(cycle_id));
    if (search) rows = rows.filter((a) => match(search, a.applicant_name, a.application_number, a.email, a.reason));
    rows.sort((a, b) => b.rejected_at.localeCompare(a.rejected_at));
    const reasons = {};
    rows.forEach((r) => (reasons[r.reason] = (reasons[r.reason] || 0) + 1));
    return delay({ ...paginate(rows, page, pageSize), reasons });
  },

  // ---- CSV import: set one status for every application number in the file ----
  importStatus({ rows, to_status, default_reason }) {
    if (!["UNDER_REVIEW", "SHORTLISTED", "SELECTED", "REJECTED"].includes(to_status)) return fail(422, "Choose a status");
    if (!rows?.length) return fail(422, "The file has no application rows");
    const result = { total: rows.length, updated: 0, skipped: 0, not_found: [], errors: [] };
    const seen = new Set();
    rows.forEach(({ application_number, reason, line }) => {
      const no = String(application_number || "").trim().toUpperCase();
      if (!no) { result.errors.push({ line, application_number: "(blank)", error: "Missing application number" }); return; }
      if (seen.has(no)) { result.skipped++; return; } // duplicate line in the file
      seen.add(no);
      const a = db.applications.find((x) => x.application_number === no);
      if (!a) { result.not_found.push({ line, application_number: no }); return; }
      const why = (reason || "").trim() || (default_reason || "").trim();
      if (to_status === "REJECTED" && !why) { result.errors.push({ line, application_number: no, error: "No reason (add a reason column or a default reason)" }); return; }
      if (a.status === to_status) { result.skipped++; return; }
      if (!TRANSITIONS[a.status].includes(to_status)) { result.errors.push({ line, application_number: no, error: `Cannot move ${a.status} to ${to_status}` }); return; }
      if (to_status === "SELECTED" && Array.isArray(a.application_data.documents)) {
        const requiredTypes = ["aadhaar", "income_certificate", "marksheet_10", "marksheet_12", "student_photo"];
        const reviewedDocs = db.documents.filter((doc) => doc.application_id === a.id);
        if (requiredTypes.some((type) => !reviewedDocs.some((doc) => doc.doc_type === type && doc.review_status === "VERIFIED"))) {
          result.errors.push({ line, application_number: no, error: "Verify all required documents before selecting" });
          return;
        }
      }
      const from = a.status;
      a.status = to_status; a.reviewed_by = currentUser?.id || 1; a.updated_at = now();
      emit("application", a.id, "APPLICATION_STATUS_CHANGED", { from, to: to_status, reason: why || null, changed_by: a.reviewed_by, changed_by_name: currentUser?.name || db.users.find((u) => u.id === a.reviewed_by)?.name || personName(db.users.find((u) => u.id === a.reviewed_by)?.person_id), via: "csv_import" });
      if (to_status === "SELECTED" && !db.students.some((s) => s.person_id === a.person_id)) {
        const sid = Math.max(...db.students.map((s) => s.id)) + 1;
        const year = batchStartYear({ person_id: a.person_id, application_id: a.id });
        db.students.push({ id: sid, person_id: a.person_id, application_id: a.id, maa_id: maaIdForApplicant(year, a.person_id), admission_date: `${year}-07-15`, department: a.application_data.preferred_course, enrollment_status: "ACTIVE", graduation_year: year + 4, volunteering_details: "", created_at: now() });
        emit("student", sid, "STUDENT_ENROLLED", { person_id: a.person_id, application_id: a.id });
      }
      result.updated++;
    });
    save();
    return delay(result);
  },

  meta() {
    return delay({
      districts: [...DISTRICTS],
      departments: [...new Set([...db.students.map((s) => s.department), ...COURSE_DEPARTMENTS])].sort(),
      aggregate_types: [...new Set(db.domain_events.map((e) => e.aggregate_type))].sort(),
      event_types: [...new Set(db.domain_events.map((e) => e.event_type))].sort(),
    });
  },
};

function stageOf(pid) {
  if (db.alumni.some((a) => a.person_id === pid)) return "ALUMNUS";
  if (db.students.some((s) => s.person_id === pid)) return "STUDENT";
  if (db.applications.some((a) => a.person_id === pid)) return "APPLICANT";
  if (db.users.some((u) => u.person_id === pid)) return "STAFF";
  return "PERSON";
}
function careerRows(aid) {
  return db.career_history.filter((c) => c.alumni_id === aid).map((c) => {
    const co = db.companies.find((x) => x.id === c.company_id);
    return { ...c, company_name: co?.company_name, canonical_name: co?.normalized_name };
  }).sort((a, b) => b.start_date.localeCompare(a.start_date));
}
function findOrCreateCompany(name) {
  const norm = normalizeCompany(name);
  let c = db.companies.find((x) => x.normalized_name === norm);
  if (!c) {
    c = { id: Math.max(0, ...db.companies.map((x) => x.id)) + 1, company_name: name.trim(), normalized_name: norm, industry: null, website: null, created_at: now() };
    db.companies.push(c);
  }
  return c;
}
