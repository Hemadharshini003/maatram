// In-browser stand-in for the FastAPI backend.
// Same function names and response shapes as api/http.js, so pages don't care which one runs.
import { buildMockDb, normalizeCompany, uuid, iso } from "./mockData.js";

const KEY = "maatram-admin-mock-v1";
let db = load();

function load() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return JSON.parse(saved);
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
const now = () => iso(new Date());
const personName = (id) => {
  const p = db.persons.find((x) => x.id === id);
  return p ? `${p.first_name} ${p.last_name}` : "-";
};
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
  resetDemoData() { db = buildMockDb(); save(); return delay({ ok: true }); },

  // ---- auth (users table) ----
  login(email, password) {
    const u = db.users.find((x) => x.email === email.trim().toLowerCase() && x.is_active);
    if (!u || password !== "admin123") return fail(401, "Wrong email or password");
    currentUser = { id: u.id, email: u.email, user_type: u.user_type, name: personName(u.person_id) };
    return delay({ token: "mock-token", user: currentUser });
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
    return delay({
      ...a,
      person: db.persons.find((p) => p.id === a.person_id),
      cycle: db.admission_cycles.find((c) => c.id === a.cycle_id),
      documents: db.documents.filter((d) => d.application_id === a.id),
      student: db.students.find((s) => s.application_id === a.id) || null,
      reviewer: a.reviewed_by ? db.users.find((u) => u.id === a.reviewed_by)?.email : null,
      history: db.domain_events.filter((e) => e.aggregate_type === "application" && e.aggregate_id === a.id),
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
      // one "transaction": status + event (+ student) together
      const from = a.status;
      a.status = to_status;
      a.reviewed_by = currentUser?.id || 1;
      a.updated_at = now();
      emit("application", a.id, "APPLICATION_STATUS_CHANGED", { from, to: to_status, reason: reason || null, changed_by: a.reviewed_by });
      if (to_status === "SELECTED" && !db.students.some((s) => s.person_id === a.person_id)) {
        const sid = db.students.length + 1;
        const year = new Date().getFullYear();
        db.students.push({
          id: sid, person_id: a.person_id, application_id: a.id, student_number: `MT${year}${String(sid).padStart(4, "0")}`,
          admission_date: now().slice(0, 10), department: a.application_data.preferred_course, enrollment_status: "ACTIVE", created_at: now(),
        });
        emit("student", sid, "STUDENT_ENROLLED", { person_id: a.person_id, application_id: a.id });
      }
      result.updated++;
    });
    save();
    return delay(result);
  },

  // ---- students ----
  listStudents({ search, enrollment_status, department, page = 1, pageSize = 20 } = {}) {
    let rows = db.students.map((s) => ({ ...s, name: personName(s.person_id), attended: db.event_attendance.filter((x) => x.student_id === s.id && x.attendance_status === "PRESENT").length }));
    if (enrollment_status) rows = rows.filter((s) => s.enrollment_status === enrollment_status);
    if (department) rows = rows.filter((s) => s.department === department);
    if (search) rows = rows.filter((s) => match(search, s.name, s.student_number));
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
      student,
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
      return { student_id: s.id, student_number: s.student_number, name: personName(s.person_id), department: s.department, attendance_status: a?.attendance_status || null };
    });
    return delay({ event: ev, rows });
  },
  markAttendance(eventId, marks) {
    const eid = Number(eventId);
    let changed = 0;
    marks.forEach(({ student_id, attendance_status }) => {
      let row = db.event_attendance.find((x) => x.event_id === eid && x.student_id === student_id);
      if (row && row.attendance_status === attendance_status) return;
      if (!row) {
        row = { id: db.event_attendance.length + 1, event_id: eid, student_id };
        db.event_attendance.push(row);
      }
      row.attendance_status = attendance_status;
      row.marked_by = currentUser?.id || 1;
      row.marked_at = now();
      changed++;
    });
    if (changed) emit("college_event", eid, "ATTENDANCE_MARKED", { count: changed });
    save();
    return delay({ changed });
  },

  // ---- alumni_registrations -> alumni ----
  listAlumniRegistrations({ registration_status } = {}) {
    let rows = db.alumni_registrations.map((r) => ({ ...r, name: personName(r.person_id), student_number: db.students.find((s) => s.id === r.student_id)?.student_number }));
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
      const aid = db.alumni.length + 1;
      db.alumni.push({ id: aid, person_id: r.person_id, student_id: r.student_id, registration_id: r.id, graduation_year: r.graduation_year, department: r.department, alumni_status: "ACTIVE", created_at: now() });
      const s = db.students.find((x) => x.id === r.student_id);
      if (s) s.enrollment_status = "GRADUATED";
      emit("alumni", aid, "ALUMNI_APPROVED", { registration_id: r.id });
      if (r.current_company) {
        const company = findOrCreateCompany(r.current_company);
        db.career_history.push({ id: db.career_history.length + 1, alumni_id: aid, company_id: company.id, job_title: r.current_job_title, employment_type: "FULL_TIME", start_date: now().slice(0, 10), end_date: null, is_current: true, source: "SELF_REPORTED", created_at: now() });
        emit("alumni", aid, "CAREER_ENTRY_ADDED", { company_id: company.id, job_title: r.current_job_title, source: "SELF_REPORTED" });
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
      return { ...a, name: personName(a.person_id), student_number: db.students.find((s) => s.id === a.student_id)?.student_number || "-", current_company: cur?.company_name || "-", canonical_company: cur?.canonical_name || "", current_title: cur?.job_title || "-" };
    });
    if (search) rows = rows.filter((a) => match(search, a.name, a.department));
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
    return delay({ ...a, person: db.persons.find((p) => p.id === a.person_id), careers: careerRows(a.id), companies: db.companies });
  },
  addCareerEntry(alumniId, data) {
    const aid = Number(alumniId);
    if (!data.company_name || !data.job_title || !data.start_date) return fail(422, "Company, job title and start date are required");
    const company = findOrCreateCompany(data.company_name);
    if (data.is_current) db.career_history.filter((c) => c.alumni_id === aid && c.is_current).forEach((c) => { c.is_current = false; c.end_date = c.end_date || data.start_date; });
    const row = { id: db.career_history.length + 1, alumni_id: aid, company_id: company.id, job_title: data.job_title, employment_type: data.employment_type || "FULL_TIME", start_date: data.start_date, end_date: data.end_date || null, is_current: !!data.is_current, source: data.source || "SELF_REPORTED", created_at: now() };
    db.career_history.push(row);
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
      if (s.enrollment_status !== "ACTIVE") { result.errors.push({ id, student_number: s.student_number, error: `Student is ${s.enrollment_status.toLowerCase()}` }); return; }
      // one "transaction": student status + alumni row + events
      s.enrollment_status = "GRADUATED";
      emit("student", s.id, "STUDENT_GRADUATED", { graduation_year: year, changed_by: currentUser?.id || 1 });
      const aid = db.alumni.length ? Math.max(...db.alumni.map((a) => a.id)) + 1 : 1;
      db.alumni.push({ id: aid, person_id: s.person_id, student_id: s.id, registration_id: null, graduation_year: year, department: s.department, alumni_status: "ACTIVE", created_at: now() });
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
      .map((s) => ({ ...s, name: personName(s.person_id) }))
      .filter((s) => match(q, s.name, s.student_number))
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
    const al = { id: aid, person_id: s.person_id, student_id: s.id, registration_id: null, graduation_year: year, department: s.department, alumni_status: "ACTIVE", created_at: now() };
    db.alumni.push(al);
    s.enrollment_status = "GRADUATED";
    emit("alumni", aid, "ALUMNI_ADDED", { student_id: s.id, added_by: currentUser?.id || 1 });
    if (company_name?.trim() && job_title?.trim()) {
      const company = findOrCreateCompany(company_name);
      db.career_history.push({ id: db.career_history.length + 1, alumni_id: aid, company_id: company.id, job_title: job_title.trim(), employment_type: "FULL_TIME", start_date: now().slice(0, 10), end_date: null, is_current: true, source: source || "SELF_REPORTED", created_at: now() });
      emit("alumni", aid, "CAREER_ENTRY_ADDED", { company_id: company.id, job_title: job_title.trim(), source: source || "SELF_REPORTED" });
    }
    save();
    return delay(al);
  },

  // ---- applicant tracker (public side: applicant logs in with email) ----
  applicantLookup(email) {
    const e = (email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return fail(422, "Enter a valid email address");
    const open = db.admission_cycles.find((c) => c.status === "OPEN") || null;
    const p = db.persons.find((x) => x.email.toLowerCase() === e);
    const apps = p ? db.applications.filter((a) => a.person_id === p.id && a.status !== "DRAFT") : [];
    const withHistory = apps.sort((a, b) => b.id - a.id).map((a) => ({
      id: a.id, application_number: a.application_number, status: a.status, submitted_at: a.submitted_at,
      cycle_name: db.admission_cycles.find((c) => c.id === a.cycle_id)?.cycle_name, cycle_id: a.cycle_id,
      steps: db.domain_events.filter((ev) => ev.aggregate_type === "application" && ev.aggregate_id === a.id && ["APPLICATION_SUBMITTED", "APPLICATION_STATUS_CHANGED"].includes(ev.event_type))
        .map((ev) => ({ at: ev.occurred_at, status: ev.event_type === "APPLICATION_SUBMITTED" ? "SUBMITTED" : ev.event_data.to, reason: ev.event_data.reason || null })),
    }));
    const st = p ? db.students.find((s) => s.person_id === p.id) : null;
    return delay({
      email: e, person: p ? { first_name: p.first_name, last_name: p.last_name } : null, openCycle: open,
      student: st ? { student_number: st.student_number, department: st.department, enrollment_status: st.enrollment_status, admission_date: st.admission_date } : null,
      applications: withHistory,
      canApply: !!open && !withHistory.some((a) => a.cycle_id === open.id),
    });
  },
  applicantSubmit(email, f) {
    const e = (email || "").trim().toLowerCase();
    const open = db.admission_cycles.find((c) => c.status === "OPEN");
    if (!open) return fail(409, "Applications are closed right now");
    const today = now().slice(0, 10);
    if (today > open.end_date) return fail(409, `The ${open.cycle_name} cycle closed on ${open.end_date}`);
    const errs = [];
    if (!f.first_name?.trim()) errs.push("first name");
    if (!f.last_name?.trim()) errs.push("last name");
    if (!/^[6-9]\d{9}$/.test(f.phone || "")) errs.push("10-digit phone");
    if (!f.date_of_birth) errs.push("date of birth");
    if (!f.district) errs.push("district");
    if (!f.school?.trim()) errs.push("school");
    const marks = Number(f.hsc_marks);
    if (!(marks >= 0 && marks <= 100)) errs.push("HSC marks between 0 and 100");
    const inc = Number(f.family_income);
    if (!(inc >= 0)) errs.push("family income");
    if (!f.preferred_course) errs.push("preferred course");
    if (errs.length) return fail(422, `Please check: ${errs.join(", ")}`);
    let p = db.persons.find((x) => x.email.toLowerCase() === e);
    if (p && db.applications.some((a) => a.person_id === p.id && a.cycle_id === open.id && a.status !== "DRAFT")) return fail(409, "You have already applied in this cycle");
    if (!p) {
      p = { id: Math.max(...db.persons.map((x) => x.id)) + 1, first_name: f.first_name.trim(), last_name: f.last_name.trim(), email: e, phone: f.phone, date_of_birth: f.date_of_birth, gender: f.gender || "Prefer not to say", created_at: now(), updated_at: now() };
      db.persons.push(p);
      emit("person", p.id, "PERSON_CREATED", { name: `${p.first_name} ${p.last_name}` });
    }
    const aid = Math.max(...db.applications.map((a) => a.id)) + 1;
    const app = {
      id: aid, person_id: p.id, cycle_id: open.id,
      application_number: `MH${open.academic_year.slice(2, 4)}${String(aid).padStart(5, "0")}`, status: "SUBMITTED",
      application_data: { district: f.district, school: f.school.trim(), hsc_marks: marks, family_income: inc, preferred_course: f.preferred_course },
      submitted_at: now(), reviewed_by: null, created_at: now(), updated_at: now(),
    };
    db.applications.push(app);
    emit("application", aid, "APPLICATION_SUBMITTED", { application_number: app.application_number });
    save();
    return delay({ application_number: app.application_number, status: app.status });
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
      const from = a.status;
      a.status = to_status; a.reviewed_by = currentUser?.id || 1; a.updated_at = now();
      emit("application", a.id, "APPLICATION_STATUS_CHANGED", { from, to: to_status, reason: why || null, changed_by: a.reviewed_by, via: "csv_import" });
      if (to_status === "SELECTED" && !db.students.some((s) => s.person_id === a.person_id)) {
        const sid = Math.max(...db.students.map((s) => s.id)) + 1;
        db.students.push({ id: sid, person_id: a.person_id, application_id: a.id, student_number: `MT${new Date().getFullYear()}${String(sid).padStart(4, "0")}`, admission_date: now().slice(0, 10), department: a.application_data.preferred_course, enrollment_status: "ACTIVE", created_at: now() });
        emit("student", sid, "STUDENT_ENROLLED", { person_id: a.person_id, application_id: a.id });
      }
      result.updated++;
    });
    save();
    return delay(result);
  },

  meta() {
    return delay({
      districts: [...new Set(db.applications.map((a) => a.application_data.district))].sort(),
      departments: [...new Set(db.students.map((s) => s.department))].sort(),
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
