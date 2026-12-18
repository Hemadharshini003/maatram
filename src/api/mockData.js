// Synthetic data that follows the Maatram ER diagram table-for-table.
// Everything here is fake: no real student details.

let seed = 20261112;
function rnd() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pad = (n, w = 4) => String(n).padStart(w, "0");
export const maaIdForApplicant = (batchStartYear, applicantId) => {
  const year = Number(batchStartYear);
  const id = Number(applicantId);
  if (!Number.isInteger(year) || year < 2000 || year > 2099) throw new RangeError("A valid batch start year is required to create a Maa ID");
  if (!Number.isSafeInteger(id) || id < 1) throw new RangeError("A valid applicant ID is required to create a Maa ID");
  return `MAA${String(year).slice(-2)}${pad(id, 5)}`;
};
const iso = (d) => new Date(d).toISOString();
const dateOnly = (d) => iso(d).slice(0, 10);
const uuid = () =>
  "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(rnd() * 16);
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });

const FIRST = ["Aarav", "Divya", "Karthik", "Meena", "Priya", "Rahul", "Sneha", "Vignesh", "Anitha", "Arun",
  "Deepa", "Gokul", "Harini", "Janani", "Kavya", "Lokesh", "Madhu", "Naveen", "Pooja", "Ramya",
  "Sanjay", "Swetha", "Tamil", "Uma", "Varun", "Yamini", "Bala", "Charan", "Dharani", "Esakki"];
const LAST = ["Kumar", "Raj", "Devi", "Murugan", "Selvam", "Krishnan", "Lakshmi", "Pandian", "Subramani", "Rani",
  "Natarajan", "Ganesh", "Prakash", "Sundar", "Velu"];
export const DISTRICTS = [
  "Ariyalur", "Chengalpattu", "Chennai", "Coimbatore", "Cuddalore", "Dharmapuri", "Dindigul", "Erode",
  "Kallakurichi", "Kancheepuram", "Kanniyakumari", "Karur", "Krishnagiri", "Madurai", "Mayiladuthurai",
  "Nagapattinam", "Namakkal", "Nilgiris", "Perambalur", "Pudukkottai", "Ramanathapuram", "Ranipet",
  "Salem", "Sivagangai", "Tenkasi", "Thanjavur", "Theni", "Thoothukudi", "Tiruchirappalli",
  "Tirunelveli", "Tirupathur", "Tiruppur", "Tiruvallur", "Tiruvannamalai", "Tiruvarur", "Vellore",
  "Viluppuram", "Virudhunagar",
];
const DEPTS = ["CSE", "ECE", "EEE", "Mechanical", "Civil", "B.Com", "B.Sc Physics", "BBA"];
const EVENT_NAMES = ["Orientation Day", "Resume Workshop", "Alumni Meet", "Coding Bootcamp", "Mock Interview Drive",
  "Career Guidance Talk", "Soft Skills Session", "Leadership Camp", "Mentor Connect", "Annual Day"];
// Messy spellings on purpose, so the company merge rules have work to do.
const RAW_COMPANIES = [
  ["Tata Consultancy Services", "IT Services", "tcs.com"], ["TCS", "IT Services", "tcs.com"],
  ["Infosys Ltd", "IT Services", "infosys.com"], ["Infosys Limited", "IT Services", "infosys.com"],
  ["Zoho Corporation Pvt. Ltd.", "Software", "zoho.com"], ["ZOHO Corp", "Software", "zoho.com"],
  ["Wipro", "IT Services", "wipro.com"], ["HCL Technologies", "IT Services", "hcltech.com"],
  ["Freshworks Inc.", "Software", "freshworks.com"], ["Accenture", "Consulting", "accenture.com"],
  ["Cognizant", "IT Services", "cognizant.com"], ["L&T", "Engineering", "larsentoubro.com"],
];

export const COMPANY_ALIASES = { tcs: "tata consultancy services", "zoho corp": "zoho corporation", "l&t": "larsen and toubro" };

export function normalizeCompany(name) {
  let n = (name || "").toLowerCase().trim();
  n = n.replace(/[.,]/g, " ");
  n = n.replace(/\b(pvt|private|ltd|limited|inc|llp)\b/g, " ");
  n = n.replace(/\s+/g, " ").trim();
  if (COMPANY_ALIASES[n]) n = COMPANY_ALIASES[n];
  return n;
}

export function buildMockDb() {
  seed = 20261112;
  const db = {
    persons: [], users: [], admission_cycles: [], applications: [], documents: [], students: [],
    volunteer_opportunities: [], volunteer_participations: [], volunteer_activities: [],
    college_events: [], event_attendance: [], alumni_registrations: [], alumni: [], career_history: [],
    companies: [], domain_events: [], event_checkpoints: [], processed_events: [],
  };
  let eventId = 0;
  const emit = (aggregate_type, aggregate_id, event_type, event_data, when) => {
    eventId += 1;
    if (eventId % 37 === 0) eventId += 1; // leave gaps: ids reserved by transactions that commit late
    db.domain_events.push({
      id: eventId, event_uuid: uuid(), aggregate_type, aggregate_id, event_type,
      event_data, event_version: 1, occurred_at: iso(when), created_at: iso(when),
    });
  };

  const newPerson = (when) => {
    const first_name = pick(FIRST), last_name = pick(LAST);
    const id = db.persons.length + 1;
    const p = {
      id, first_name, last_name,
      email: `${first_name}.${last_name}${id}@example.org`.toLowerCase(),
      phone: `9${int(100000000, 999999999)}`,
      date_of_birth: dateOnly(new Date(int(1998, 2009), int(0, 11), int(1, 28))),
      gender: pick(["Female", "Male", "Female", "Male", "Other"]),
      created_at: iso(when), updated_at: iso(when),
    };
    db.persons.push(p);
    emit("person", id, "PERSON_CREATED", { name: `${first_name} ${last_name}` }, when);
    return p;
  };

  // Admin users
  const staffPeople = ["Admin 1", "Admin 2"].map((name, i) => {
    const when = new Date(2023, 0, 5 + i);
    const p = newPerson(when);
    db.users.push({
      id: i + 1, person_id: p.id, email: i === 0 ? "admin@maatram.org" : "admin2@maatram.org",
      name, password_hash: "<bcrypt-hash>", user_type: "ADMIN", is_active: true, created_at: iso(when),
    });
    return p;
  });

  // Companies (raw, un-merged)
  RAW_COMPANIES.forEach(([company_name, industry, site], i) => {
    db.companies.push({
      id: i + 1, company_name, normalized_name: normalizeCompany(company_name), industry,
      website: `https://${site}`, created_at: iso(new Date(2023, 1, 1)),
    });
  });

  // Older cohort that has already graduated -> students -> alumni
  for (let i = 0; i < 40; i++) {
    const admitYear = pick([2019, 2020, 2021]);
    const when = new Date(admitYear, 6, int(1, 28));
    const p = newPerson(when);
    const sid = db.students.length + 1;
    const dept = pick(DEPTS);
    db.students.push({
      id: sid, person_id: p.id, application_id: null,
      maa_id: maaIdForApplicant(admitYear, p.id), admission_date: dateOnly(when), department: dept,
      enrollment_status: "GRADUATED", graduation_year: admitYear + 4, volunteering_details: "", created_at: iso(when),
    });
    emit("student", sid, "STUDENT_ENROLLED", { person_id: p.id, department: dept }, when);
    const gradYear = admitYear + 4;
    const regWhen = new Date(gradYear, 5, int(1, 28));
    const comp = pick(db.companies);
    const title = pick(["Software Engineer", "Analyst", "Associate", "Design Engineer", "Developer", "Accountant"]);
    const status = i < 30 ? "APPROVED" : i < 36 ? "PENDING" : "REJECTED";
    const rid = db.alumni_registrations.length + 1;
    db.alumni_registrations.push({
      id: rid, person_id: p.id, student_id: sid, graduation_year: gradYear, department: dept,
      current_company: comp.company_name, current_job_title: title, registration_status: status,
      verified_by: status === "PENDING" ? null : 1, verified_at: status === "PENDING" ? null : iso(regWhen),
      registered_at: iso(regWhen),
    });
    emit("alumni_registration", rid, "ALUMNI_REGISTRATION_REQUESTED", { person_id: p.id }, regWhen);
    if (status === "APPROVED") {
      const aid = db.alumni.length + 1;
      db.alumni.push({
        id: aid, person_id: p.id, student_id: sid, registration_id: rid, graduation_year: gradYear,
        department: dept, alumni_status: "ACTIVE", created_at: iso(regWhen),
      });
      emit("alumni", aid, "ALUMNI_APPROVED", { registration_id: rid }, regWhen);
      // 1-3 jobs, last one is current
      const jobs = int(1, 3);
      let start = new Date(gradYear, 6, 1);
      for (let j = 0; j < jobs; j++) {
        const c = j === jobs - 1 ? comp : pick(db.companies);
        const end = j === jobs - 1 ? null : new Date(start.getFullYear() + 1, int(0, 11), 1);
        const ch = {
          id: db.career_history.length + 1, alumni_id: aid, company_id: c.id,
          job_title: j === jobs - 1 ? title : pick(["Intern", "Trainee", "Junior Developer", "Associate"]),
          employment_type: j === 0 && jobs > 1 ? "INTERNSHIP" : "FULL_TIME",
          start_date: dateOnly(start), end_date: end ? dateOnly(end) : null, is_current: !end,
          source: pick(["SELF_REPORTED", "REFERRAL", "PLACEMENT"]), created_at: iso(start),
        };
        db.career_history.push(ch);
        emit("alumni", aid, "CAREER_ENTRY_ADDED", { company_id: c.id, job_title: ch.job_title, source: ch.source }, start);
        if (end) start = end;
      }
    } else if (status === "REJECTED") {
      emit("alumni_registration", rid, "ALUMNI_REGISTRATION_REJECTED", { reason: "Could not verify graduation record" }, regWhen);
    }
  }

  // Admission cycles + applications
  const cycles = [
    ["2024-25 Intake", "2024-25", new Date(2024, 2, 1), new Date(2024, 4, 31), "CLOSED", 70, 16],
    ["2025-26 Intake", "2025-26", new Date(2025, 2, 1), new Date(2025, 4, 31), "CLOSED", 90, 20],
    ["2026-27 Intake", "2026-27", new Date(2026, 9, 1), new Date(2026, 11, 15), "OPEN", 110, 0],
  ];
  cycles.forEach(([cycle_name, academic_year, start, end, status, count, selectCount], ci) => {
    const cid = ci + 1;
    db.admission_cycles.push({
      id: cid, cycle_name, academic_year, start_date: dateOnly(start), end_date: dateOnly(end), status, created_at: iso(start),
    });
    emit("admission_cycle", cid, "CYCLE_CREATED", { cycle_name }, start);
    for (let i = 0; i < count; i++) {
      const when = new Date(start.getTime() + rnd() * (end.getTime() - start.getTime()) * (status === "OPEN" ? 0.4 : 1));
      const p = newPerson(when);
      const aid = db.applications.length + 1;
      const marks = int(55, 99);
      let st;
      if (status === "OPEN") st = pick(["DRAFT", "SUBMITTED", "SUBMITTED", "SUBMITTED", "UNDER_REVIEW", "SHORTLISTED"]);
      else st = i < selectCount ? "SELECTED" : pick(["REJECTED", "REJECTED", "REJECTED", "SHORTLISTED"]);
      if (status === "CLOSED" && st === "SHORTLISTED") st = "REJECTED";
      const app = {
        id: aid, person_id: p.id, cycle_id: cid,
        application_number: `MH${academic_year.slice(2, 4)}${pad(aid, 5)}`, status: st,
        application_data: {
          district: pick(DISTRICTS), school: `Govt. Hr. Sec. School, ${pick(DISTRICTS)}`,
          hsc_marks: marks, family_income: int(4, 25) * 10000, preferred_course: pick(DEPTS),
        },
        submitted_at: st === "DRAFT" ? null : iso(when), reviewed_by: ["DRAFT", "SUBMITTED"].includes(st) ? null : 2,
        created_at: iso(when), updated_at: iso(when),
      };
      db.applications.push(app);
      emit("application", aid, "APPLICATION_DRAFTED", { cycle_id: cid }, when);
      if (st !== "DRAFT") {
        emit("application", aid, "APPLICATION_SUBMITTED", { application_number: app.application_number }, when);
        ["marksheet.pdf", "income_certificate.pdf"].forEach((f, k) => {
          const big = rnd() < 0.04;
          db.documents.push({
            id: db.documents.length + 1, person_id: p.id, application_id: aid, file_name: f,
            content_type: "application/pdf", file_size: big ? int(6, 9) * 1024 * 1024 : int(120, 1800) * 1024,
            storage_key: `applications/${aid}/${f}`, upload_status: big ? "REJECTED" : "UPLOADED", uploaded_at: iso(when),
          });
          if (k === 0 && big) emit("document", db.documents.length, "UPLOAD_REJECTED", { reason: "File larger than 5 MB" }, when);
        });
      }
      const later = new Date(when.getTime() + 86400000 * int(5, 20));
      const flow = { UNDER_REVIEW: ["UNDER_REVIEW"], SHORTLISTED: ["UNDER_REVIEW", "SHORTLISTED"],
        SELECTED: ["UNDER_REVIEW", "SHORTLISTED", "SELECTED"], REJECTED: ["UNDER_REVIEW", "REJECTED"] }[st] || [];
      let prev = "SUBMITTED";
      flow.forEach((to) => {
        emit("application", aid, "APPLICATION_STATUS_CHANGED", {
          from: prev, to, changed_by: 2, reason: to === "REJECTED" ? pick(["Income above eligibility limit", "Marks below cut-off", "Incomplete documents"]) : null,
        }, later);
        prev = to;
      });
      if (st === "SELECTED") {
        const sid = db.students.length + 1;
        const ad = new Date(start.getFullYear(), 6, 15);
        db.students.push({
          id: sid, person_id: p.id, application_id: aid,
          maa_id: maaIdForApplicant(ad.getFullYear(), p.id), admission_date: dateOnly(ad),
          department: app.application_data.preferred_course, enrollment_status: "ACTIVE", graduation_year: ad.getFullYear() + 4, volunteering_details: "", created_at: iso(ad),
        });
        emit("student", sid, "STUDENT_ENROLLED", { person_id: p.id, application_id: aid }, later);
      }
    }
  });

  // College events + attendance (only ACTIVE students)
  const active = db.students.filter((s) => s.enrollment_status === "ACTIVE");
  EVENT_NAMES.forEach((event_name, i) => {
    const when = new Date(2025, 7 + Math.floor(i / 2), 3 + (i % 2) * 12);
    const eid = i + 1;
    db.college_events.push({
      id: eid, event_name, description: `${event_name} for Maatram scholars`, event_date: dateOnly(when),
      location: pick(["Chennai HQ", "Online", "Trichy Centre", "Madurai Centre"]), created_at: iso(when),
    });

    if (when < new Date(2026, 10, 12)) {
      active.forEach((s) => {
        if (rnd() < 0.15) return;
        const status = rnd() < 0.82 ? "PRESENT" : rnd() < 0.5 ? "ABSENT" : "EXCUSED";
        db.event_attendance.push({
          id: db.event_attendance.length + 1, event_id: eid, student_id: s.id, attendance_status: status, marked_by: 1, marked_at: iso(when),
        });
      });
      emit("college_event", eid, "ATTENDANCE_MARKED", { count: active.length }, when);
    }
  });

  db.volunteer_opportunities.push(
    { id: 1, title: "Community tutoring day", description: "Support school students with reading and homework.", event_date: "2026-12-20", location: "Chennai Centre", volunteers_needed: 5, eligible_department: "", status: "OPEN", created_at: iso(new Date(2026, 11, 1)) },
    { id: 2, title: "Digital literacy drive", description: "Help families learn basic digital skills.", event_date: "2026-12-22", location: "Madurai Centre", volunteers_needed: 3, eligible_department: "Engineering", status: "OPEN", created_at: iso(new Date(2026, 11, 2)) },
  );
  active.slice(0, 2).forEach((student) => {
    db.volunteer_participations.push({
      id: db.volunteer_participations.length + 1, opportunity_id: 1, student_id: student.id,
      status: "REGISTERED", joined_at: iso(new Date(2026, 11, 5)),
    });
  });
  active.slice(0, 8).forEach((student, index) => {
    const count = index < 2 ? 4 - index : index < 5 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      db.volunteer_activities.push({
        id: db.volunteer_activities.length + 1, student_id: student.id,
        activity_name: ["Community tutoring", "Digital literacy support", "Campus food collection"][i % 3],
        event_date: dateOnly(new Date(2026, 8, 10 + i)),
        details: "Participated in a Maatram community volunteering activity.",
        document: null, review_status: "VERIFIED", reviewed_by: 1,
        created_at: iso(new Date(2026, 8, 10 + i)),
      });
    }
  });

  // Keep events in commit order (by id) and set up two consumers part-way through
  db.domain_events.sort((a, b) => a.id - b.id);
  const mid = db.domain_events[Math.floor(db.domain_events.length * 0.85)].id;
  ["email_notifier", "report_builder"].forEach((consumer_name, i) => {
    const upto = i === 0 ? mid : db.domain_events[db.domain_events.length - 1].id;
    db.event_checkpoints.push({ id: i + 1, consumer_name, last_processed_event_id: upto, updated_at: iso(new Date(2026, 10, 10)) });
    db.domain_events.filter((e) => e.id <= upto).forEach((e) => {
      db.processed_events.push({ id: db.processed_events.length + 1, consumer_name, event_uuid: e.event_uuid, processed_at: iso(new Date(2026, 10, 10)) });
    });
  });
  db._nextEventId = eventId + 1;
  db._staff = staffPeople.map((p) => p.id);
  return db;
}

export { uuid, iso };
