import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { api } from "../api/index.js";
import { Badge, Button, Card, ErrorBox, Field, Loading, Modal, fmtDate, fmtDateTime, human, useAsync, useToast } from "../components/ui.jsx";

// Applicant sign-in and the student dashboard share the same verified email account.
const TRACK = ["SUBMITTED", "UNDER_REVIEW", "SHORTLISTED", "DECISION"];

export default function ApplicantPortal({ applicant, onLogout }) {
  const account = useAsync(() => api.applicantLookup(applicant.email), [applicant.email]);
  const [tab, setTab] = useState(applicant.hasApplied ? "tracker" : "form");
  const [done, setDone] = useState(null);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const welcomeShown = useRef(new Set());
  const isActiveStudent = account.data?.student?.enrollment_status === "ACTIVE";
  const isAlumnus = account.data?.student?.enrollment_status === "GRADUATED" && !!account.data?.alumni;

  useEffect(() => {
    const student = account.data?.student;
    if (account.loading || !student || !["ACTIVE", "GRADUATED"].includes(student.enrollment_status)) return;
    const identity = student.maa_id || student.application_number || student.id;
    const key = student.enrollment_status === "GRADUATED"
      ? `maatram-alumni-${identity}-${student.graduation_year}`
      : `maatram-welcome-${identity}`;
    if (welcomeShown.current.has(key)) return;
    welcomeShown.current.add(key);
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1");
      setWelcomeOpen(true);
    }
  }, [account.data, account.loading]);

  useEffect(() => {
    if (!isActiveStudent) return undefined;
    const intervalId = window.setInterval(() => account.reload(), 60 * 60 * 1000);
    return () => window.clearInterval(intervalId);
  }, [account.reload, isActiveStudent]);

  return (
    <div className="applicant-shell">
      <header className="applicant-top">
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-mark">M</div>
          <div>
            <div className="brand-name" style={{ color: "var(--ink)" }}>Maatram</div>
            <div className="brand-sub">{isAlumnus ? "Alumni dashboard" : isActiveStudent ? "Student dashboard" : "Applicant portal"}</div>
          </div>
        </div>
        <div className="spacer" />
        <span className="muted">{applicant.email}</span>
        <button className="btn" onClick={onLogout}>Sign out</button>
      </header>

      <main className="applicant-main">
        {account.loading && !account.data ? <Loading /> : account.error ? <ErrorBox error={account.error} onRetry={account.reload} /> : isActiveStudent ? (
          <StudentDashboard account={account.data} onRefresh={account.reload} />
        ) : isAlumnus ? (
          <AlumniDashboard account={account.data} onRefresh={account.reload} />
        ) : (
          <>
            <div className="tabs" role="tablist">
              <button role="tab" aria-selected={tab === "form"} className={tab === "form" ? "on" : ""} onClick={() => setTab("form")}>Application form</button>
              <button role="tab" aria-selected={tab === "tracker"} className={tab === "tracker" ? "on" : ""} onClick={() => setTab("tracker")}>Application tracker</button>
            </div>
            {tab === "form" && (
              done ? (
                <Card>
                  <div className="done-box">
                    <div className="muted">Application submitted. Your unique application ID is</div>
                    <div className="app-id">{done.application_number}</div>
                    <p className="muted" style={{ marginTop: 0 }}>Keep this ID. You can check your status any time in the tracker.</p>
                    <Button variant="primary" onClick={() => { setDone(null); setTab("tracker"); }}>Open application tracker</Button>
                  </div>
                </Card>
              ) : (
                <FormTab account={account.data} onDone={(r) => { setDone(r); account.reload(); }} onTrack={() => setTab("tracker")} />
              )
            )}
            {tab === "tracker" && <TrackerTab account={account.data} onApply={() => setTab("form")} onRefresh={account.reload} />}
          </>
        )}
        {welcomeOpen && account.data?.student && (
          <Modal title={isAlumnus ? "Congratulations, Maatram alumnus!" : "Welcome to Maatram"} onClose={() => setWelcomeOpen(false)} footer={<Button variant="brand" onClick={() => setWelcomeOpen(false)}>{isAlumnus ? "Open alumni dashboard" : "Open student dashboard"}</Button>}>
            {isAlumnus ? (
              <>
                <p>Your batch has completed. You are now a <strong>Maatram alumnus</strong>.</p>
                <p className="muted">Batch of <span className="mono">{account.data.alumni.graduation_year}</span> · Application ID: <span className="mono">{account.data.student.application_number || "-"}</span> · Maa ID: <span className="mono">{account.data.student.maa_id || "-"}</span></p>
                <p>Use your alumni dashboard to update your job, higher studies or government service details.</p>
              </>
            ) : (
              <>
                <p>Your application is confirmed. You are now a <strong>Maatram student</strong>.</p>
                <p className="muted">Application ID: <span className="mono">{account.data.student.application_number || account.data.applications.find((a) => a.status === "SELECTED")?.application_number || "-"}</span></p>
                <p className="muted">Maa ID: <span className="mono">{account.data.student.maa_id || "-"}</span></p>
              </>
            )}
          </Modal>
        )}
      </main>
    </div>
  );
}

function FormTab({ account, onDone, onTrack }) {
  if (account.canApply) return <ApplyForm account={account} onDone={onDone} />;
  const current = account.openCycle && account.applications.find((a) => a.cycle_id === account.openCycle.id);
  return (
    <Card title="Application form">
      <div className="empty">
        {current
          ? <>You have already applied for {account.openCycle.cycle_name} (Application ID <span className="mono">{current.application_number}</span>).</>
          : "Applications are closed right now. Please check back when the next cycle opens."}
      </div>
      {current && <div style={{ textAlign: "center" }}><Button variant="primary" onClick={onTrack}>See my status</Button></div>}
    </Card>
  );
}

function TrackerTab({ account, onApply, onRefresh }) {
  const name = account.person ? `${account.person.first_name} ${account.person.last_name}` : account.email;
  const st = account.student;
  return (
    <Card title={`Hello, ${name}`}>
      <div className="row gap-sm" style={{ justifyContent: "flex-end", marginBottom: 8 }}>
        <Button onClick={onRefresh}>Refresh updates</Button>
      </div>
      {st && (
        <div className="result-box" style={{ marginTop: 0, marginBottom: 12 }}>
          {st.enrollment_status === "ACTIVE"
            ? <>You are an <strong>active Maatram student</strong> · {st.department}<br />Application ID: <span className="mono">{st.application_number || "-"}</span> · Maa ID: <span className="mono">{st.maa_id || "-"}</span></>
            : <>You are part of the <strong>Maatram alumni</strong> network<br />Application ID: <span className="mono">{st.application_number || "-"}</span> · Maa ID: <span className="mono">{st.maa_id || "-"}</span></>}
        </div>
      )}
      {account.applications.length === 0 ? (
        <div className="empty">
          You have not applied yet.
          {account.canApply && <div style={{ marginTop: 10 }}><Button variant="brand" onClick={onApply}>Fill the application form</Button></div>}
        </div>
      ) : account.applications.map((a) => <AppStatus key={a.id} app={a} />)}
    </Card>
  );
}

function AppStatus({ app }) {
  const final = ["SELECTED", "REJECTED"].includes(app.status);
  const reached = (s) => {
    if (s === "DECISION") return final;
    const order = ["SUBMITTED", "UNDER_REVIEW", "SHORTLISTED"];
    const cur = final ? (app.steps.some((x) => x.status === "SHORTLISTED") ? 2 : app.steps.some((x) => x.status === "UNDER_REVIEW") ? 1 : 0) : order.indexOf(app.status);
    return order.indexOf(s) <= cur;
  };
  const rejection = app.steps.find((s) => s.status === "REJECTED");
  const label = (s) => (s === "DECISION" ? (final ? human(app.status) : "Decision") : human(s));
  const updates = {
    SUBMITTED: "Your application has been received.",
    UNDER_REVIEW: "Your application is being reviewed by the Maatram team.",
    SHORTLISTED: "You have been shortlisted. The team will share the next steps.",
    SELECTED: "You are now a Maatram student. Your student dashboard is ready.",
    REJECTED: rejection?.reason ? `Your application was not selected. Note: ${rejection.reason}` : "Your application was not selected.",
  };
  return (
    <div className="app-status">
      <div className="row gap wrap">
        <div>
          <div className="muted" style={{ fontSize: 12 }}>Application ID</div>
          <div className="app-id small">{app.application_number}</div>
        </div>
        <div className="spacer" />
        <div style={{ textAlign: "right" }}>
          <div className="muted" style={{ fontSize: 12 }}>{app.cycle_name} · submitted {fmtDate(app.submitted_at)}</div>
          <Badge value={app.status} />
        </div>
      </div>
      <div className="result-box" style={{ marginBottom: 8 }}><strong>Maatram update:</strong> {updates[app.status] || `Your application status is ${human(app.status)}.`} <span className="muted">Email notifications are not enabled.</span></div>
      <ol className="tracker" aria-label="Application progress">
        {TRACK.map((s) => (
          <li key={s} className={`${reached(s) ? "on" : ""} ${s === "DECISION" && app.status === "REJECTED" ? "bad" : ""}`}>
            <span className="dot" />{label(s)}
          </li>
        ))}
      </ol>
      <ul className="timeline" style={{ marginTop: 12 }}>
        {app.steps.map((s, i) => (
          <li key={i} className="t-application">
            <div className="t-title">{human(s.status)}</div>
            <div className="t-meta">{fmtDateTime(s.at)}</div>
          </li>
        ))}
      </ul>
      {rejection?.reason && <div className="t-reason">Note from Maatram: {rejection.reason}</div>}
      {app.documents?.length > 0 && (
        <div className="applicant-document-status">
          <h3>Document review status</h3>
          <ul>{app.documents.map((doc) => (
            <li key={doc.id}>
              <span>{doc.label || doc.file_name}</span>
              <Badge value={doc.review_status} />
              <span className="muted">{doc.review_status === "VERIFIED" ? "Verified by admin" : doc.review_status === "REJECTED" ? "Rejected by admin" : "Waiting for admin review"}</span>
              {doc.review_reason && <span className="field-error">{doc.review_reason}</span>}
            </li>
          ))}</ul>
        </div>
      )}
    </div>
  );
}

const STEPS = ["Student details", "Family details", "Documentation", "Confirmation"];
const COURSES = ["Arts and Science", "Engineering", "Nursing"];
const REFERRALS = ["School", "Maatram student", "Maatram alumni", "Core team member", "Instagram", "Facebook", "WhatsApp/online platform", "Other"];
const REQUIRED_DOCUMENTS = [
  { type: "aadhaar", label: "Aadhaar card", accept: ".pdf,.jpg,.jpeg,.png" },
  { type: "income_certificate", label: "Income certificate", accept: ".pdf,.jpg,.jpeg,.png" },
  { type: "marksheet_10", label: "10th mark sheet", accept: ".pdf,.jpg,.jpeg,.png" },
  { type: "marksheet_12", label: "12th mark sheet", accept: ".pdf,.jpg,.jpeg,.png" },
  { type: "student_photo", label: "Student photo", accept: ".jpg,.jpeg,.png" },
];
const EMPTY = {
  first_name: "", last_name: "", phone: "", date_of_birth: "", gender: "", district: "",
  school_10: "", school_12: "", marks_10: "", marks_12: "", preferred_course: "",
  father_name: "", father_job: "", mother_name: "", mother_job: "", siblings_count: "0", siblings: [], family_income: "",
  referral_source: "", referral_name: "", referral_phone: "", referral_other: "", documents: {},
};

function validateStep(f, step, districts = []) {
  const errors = {};
  const text = (key, label, min, max) => {
    const value = f[key];
    if (typeof value !== "string" || value.trim().length < min || value.trim().length > max || /[<>\u0000-\u001f]/.test(value)) errors[key] = `Enter ${label} (${min}–${max} characters)`;
  };
  const percentage = (key, label) => {
    const value = Number(f[key]);
    if (f[key] === "" || !Number.isFinite(value) || value < 0 || value > 100) errors[key] = `${label} must be between 0 and 100`;
  };
  if (step === 0) {
    text("first_name", "a valid first name", 1, 80);
    text("last_name", "a valid last name", 1, 80);
    if (!/^[6-9]\d{9}$/.test(f.phone)) errors.phone = "Enter a 10-digit mobile number";
    const birthDate = new Date(`${f.date_of_birth}T00:00:00`);
    if (!f.date_of_birth || Number.isNaN(birthDate.getTime()) || birthDate > new Date()) errors.date_of_birth = "Enter a valid date of birth";
    if (!["Female", "Male", "Other"].includes(f.gender)) errors.gender = "Choose a gender";
    if (!districts.includes(f.district)) errors.district = "Choose a district from the list";
    text("school_10", "the 10th school name", 2, 150);
    text("school_12", "the 12th school name", 2, 150);
    percentage("marks_10", "10th marks");
    percentage("marks_12", "12th marks");
    if (!COURSES.includes(f.preferred_course)) errors.preferred_course = "Choose a preferred course";
  } else if (step === 1) {
    text("father_name", "your father's name", 2, 80);
    text("father_job", "your father's occupation", 2, 100);
    text("mother_name", "your mother's name", 2, 80);
    text("mother_job", "your mother's occupation", 2, 100);
    const siblingCount = Number(f.siblings_count);
    if (f.siblings_count === "" || !Number.isInteger(siblingCount) || siblingCount < 0 || siblingCount > 12 || siblingCount !== f.siblings.length) errors.siblings_count = "Sibling count must match the details entered (0–12)";
    f.siblings.forEach((sibling, index) => {
      ["name", "education", "career"].forEach((key) => {
        const label = key === "name" ? "name" : key === "education" ? "education" : "education/career";
        const value = sibling[key];
        if (typeof value !== "string" || value.trim().length < 2 || value.trim().length > 100 || /[<>\u0000-\u001f]/.test(value)) {
          errors[`sibling_${index}_${key}`] = `Enter sibling ${index + 1}'s ${label} (2–100 characters)`;
        }
      });
    });
    const income = Number(f.family_income);
    if (f.family_income === "" || !Number.isFinite(income) || income < 0 || income > 1000000000) errors.family_income = "Enter yearly family income from ₹0 to ₹1,000,000,000";
    if (!REFERRALS.includes(f.referral_source)) errors.referral_source = "Choose how you heard about Maatram";
    text("referral_name", "the referrer's name", 2, 100);
    if (!/^[6-9]\d{9}$/.test(f.referral_phone)) errors.referral_phone = "Enter a 10-digit referral phone number";
    if (f.referral_source === "Other") text("referral_other", "the referral source", 2, 100);
  } else if (step === 2) {
    REQUIRED_DOCUMENTS.forEach((doc) => {
      if (!f.documents[doc.type]) errors[doc.type] = "This document is required";
    });
  }
  return errors;
}

function StudentDetailsStep({ f, errors, set, districts }) {
  return (
    <>
      <div className="form-grid">
        <Field label="First name" error={errors.first_name}><input maxLength={80} value={f.first_name} onChange={set("first_name")} /></Field>
        <Field label="Last name" error={errors.last_name}><input maxLength={80} value={f.last_name} onChange={set("last_name")} /></Field>
        <Field label="Mobile number" error={errors.phone}><input inputMode="numeric" maxLength={10} value={f.phone} onChange={set("phone")} placeholder="9876543210" /></Field>
        <Field label="Date of birth" error={errors.date_of_birth}><input type="date" value={f.date_of_birth} onChange={set("date_of_birth")} /></Field>
        <Field label="Gender" error={errors.gender}>
          <select value={f.gender} onChange={set("gender")}><option value="">Choose…</option><option>Female</option><option>Male</option><option>Other</option></select>
        </Field>
        <Field label="District" error={errors.district}>
          <input list="tamil-nadu-districts" maxLength={40} value={f.district} onChange={set("district")} placeholder="Search and choose district" />
          <datalist id="tamil-nadu-districts">{districts.map((d) => <option key={d} value={d} />)}</datalist>
        </Field>
        <Field label="10th school" error={errors.school_10}><input maxLength={150} value={f.school_10} onChange={set("school_10")} /></Field>
        <Field label="10th marks (%)" error={errors.marks_10}><input type="number" min="0" max="100" step="0.01" value={f.marks_10} onChange={set("marks_10")} /></Field>
        <Field label="12th school" error={errors.school_12}><input maxLength={150} value={f.school_12} onChange={set("school_12")} /></Field>
        <Field label="12th marks (%)" error={errors.marks_12}><input type="number" min="0" max="100" step="0.01" value={f.marks_12} onChange={set("marks_12")} /></Field>
        <Field label="Preferred course" error={errors.preferred_course}>
          <select value={f.preferred_course} onChange={set("preferred_course")}><option value="">Choose…</option>{COURSES.map((course) => <option key={course}>{course}</option>)}</select>
        </Field>
      </div>
    </>
  );
}

function FamilyDetailsStep({ f, errors, set, setSiblingCount, addSibling, removeSibling, updateSibling }) {
  return (
    <div className="form-grid">
      <Field label="Father's name" error={errors.father_name}><input maxLength={80} value={f.father_name} onChange={set("father_name")} /></Field>
      <Field label="Father's occupation" error={errors.father_job}><input maxLength={100} value={f.father_job} onChange={set("father_job")} /></Field>
      <Field label="Mother's name" error={errors.mother_name}><input maxLength={80} value={f.mother_name} onChange={set("mother_name")} /></Field>
      <Field label="Mother's occupation" error={errors.mother_job}><input maxLength={100} value={f.mother_job} onChange={set("mother_job")} /></Field>
      <div className="sibling-editor">
        <div className="row gap-sm sibling-count-row">
          <Field label="Number of siblings" error={errors.siblings_count}><input type="number" min="0" max="12" step="1" value={f.siblings_count} onChange={setSiblingCount} /></Field>
          <Button type="button" onClick={addSibling} disabled={f.siblings.length >= 12}>Add sibling</Button>
        </div>
        {f.siblings.map((sibling, index) => (
          <section className="sibling-item" key={index}>
            <div className="row gap-sm"><strong>Sibling {index + 1}</strong><span className="spacer" /><Button type="button" onClick={() => removeSibling(index)}>Remove</Button></div>
            <div className="form-grid">
              <Field label="Name" error={errors[`sibling_${index}_name`]}><input maxLength={100} value={sibling.name} onChange={(event) => updateSibling(index, "name", event.target.value)} /></Field>
              <Field label="Education" error={errors[`sibling_${index}_education`]}><input maxLength={100} value={sibling.education} onChange={(event) => updateSibling(index, "education", event.target.value)} /></Field>
              <Field label="Career / occupation" error={errors[`sibling_${index}_career`]}><input maxLength={100} value={sibling.career} onChange={(event) => updateSibling(index, "career", event.target.value)} /></Field>
            </div>
          </section>
        ))}
      </div>
      <Field label="Yearly family income (₹)" error={errors.family_income}><input type="number" min="0" max="1000000000" step="1" value={f.family_income} onChange={set("family_income")} /></Field>
      <Field label="How did you hear about Maatram?" error={errors.referral_source}>
        <select value={f.referral_source} onChange={set("referral_source")}><option value="">Choose…</option>{REFERRALS.map((source) => <option key={source}>{source}</option>)}</select>
      </Field>
      {f.referral_source === "Other" && <Field label="Other referral source" error={errors.referral_other}><input maxLength={100} value={f.referral_other} onChange={set("referral_other")} /></Field>}
      <Field label="Referrer's name" error={errors.referral_name}><input maxLength={100} value={f.referral_name} onChange={set("referral_name")} /></Field>
      <Field label="Referrer's phone number" error={errors.referral_phone}><input inputMode="numeric" maxLength={10} value={f.referral_phone} onChange={set("referral_phone")} placeholder="9876543210" /></Field>
    </div>
  );
}

function DocumentationStep({ f, errors, setDocument }) {
  const validateFile = (file, doc) => {
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (!file.name || file.name.length > 150 || /[<>\u0000-\u001f]/.test(file.name)) return "File name must be 1–150 valid characters";
    const validMime = (file.type === "application/pdf" && extension === "pdf")
      || (file.type === "image/jpeg" && ["jpg", "jpeg"].includes(extension))
      || (file.type === "image/png" && extension === "png");
    if (!file.size || file.size > 5 * 1024 * 1024) return "Choose a file up to 5 MB";
    if (!validMime) return "The file extension and format must match (PDF, JPG or PNG)";
    if (doc.type === "student_photo" && !file.type.startsWith("image/")) return "Student photo must be JPG or PNG";
    return "";
  };
  return (
    <>
      <div className="demo-hint">Files are not uploaded or verified here. Only file names and metadata are saved; admin review records a decision but does not verify file contents.</div>
      {REQUIRED_DOCUMENTS.map((doc) => (
        <Field key={doc.type} label={doc.label} error={errors[doc.type]} hint="PDF, JPG or PNG · maximum 5 MB">
          <input type="file" accept={doc.accept} onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setDocument(doc.type, file, validateFile(file, doc));
            e.target.value = "";
          }} />
          {f.documents[doc.type] && <span className="field-hint">Selected: {f.documents[doc.type].name} ({(f.documents[doc.type].size / 1024 / 1024).toFixed(2)} MB)</span>}
        </Field>
      ))}
    </>
  );
}

function ConfirmationStep({ f, email, confirmed, setConfirmed }) {
  const documents = REQUIRED_DOCUMENTS.map((doc) => `${doc.label}: ${f.documents[doc.type]?.name || "Missing"}`);
  return (
    <>
      <div className="demo-hint">Review the details before submitting. Admins must review and verify all five documents before an application can be selected.</div>
      <div className="review-summary">
        <section><h3>Student details</h3><p>{f.first_name} {f.last_name} · {email} · {f.phone}</p><p>{f.school_10} ({f.marks_10}%) → {f.school_12} ({f.marks_12}%)</p><p>{f.preferred_course} · {f.district}</p></section>
        <section><h3>Family and referral</h3><p>Father: {f.father_name} · {f.father_job}</p><p>Mother: {f.mother_name} · {f.mother_job}</p><p>Siblings ({f.siblings.length}): {f.siblings.length ? f.siblings.map((sibling) => `${sibling.name} — ${sibling.education} — ${sibling.career}`).join("; ") : "None"}</p><p>Yearly income: ₹{Number(f.family_income || 0).toLocaleString("en-IN")}</p><p>Referral: {f.referral_source === "Other" ? f.referral_other : f.referral_source} · {f.referral_name} ({f.referral_phone})</p></section>
        <section><h3>Documents</h3><ul>{documents.map((doc) => <li key={doc}>{doc}</li>)}</ul></section>
      </div>
      <label className="confirm-check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I confirm these details are accurate and the documents belong to me.</label>
    </>
  );
}

function ApplyForm({ account, onDone }) {
  const meta = useAsync(() => api.meta(), []);
  const [f, setF] = useState(EMPTY);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState({});
  const [confirmed, setConfirmed] = useState(false);
  const [serverErr, setServerErr] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const set = (key) => (e) => {
    setF((current) => ({ ...current, [key]: e.target.value }));
    setErrors((current) => ({ ...current, [key]: "" }));
    setServerErr("");
  };
  const setSiblingCount = (event) => {
    const raw = event.target.value;
    setF((current) => {
      if (raw === "") return { ...current, siblings_count: "" };
      const count = Math.max(0, Math.min(12, Number(raw)));
      const siblings = current.siblings.slice(0, count);
      while (siblings.length < count) siblings.push({ name: "", education: "", career: "" });
      return { ...current, siblings_count: String(count), siblings };
    });
    setErrors((current) => ({ ...current, siblings_count: "" }));
  };
  const addSibling = () => setF((current) => {
    if (current.siblings.length >= 12) return current;
    const siblings = [...current.siblings, { name: "", education: "", career: "" }];
    return { ...current, siblings, siblings_count: String(siblings.length) };
  });
  const removeSibling = (index) => setF((current) => {
    const siblings = current.siblings.filter((_, itemIndex) => itemIndex !== index);
    return { ...current, siblings, siblings_count: String(siblings.length) };
  });
  const updateSibling = (index, key, value) => {
    setF((current) => ({ ...current, siblings: current.siblings.map((sibling, itemIndex) => itemIndex === index ? { ...sibling, [key]: value } : sibling) }));
    setErrors((current) => ({ ...current, [`sibling_${index}_${key}`]: "" }));
  };
  const setDocument = (type, file, error) => {
    setF((current) => ({ ...current, documents: { ...current.documents, [type]: error ? null : file } }));
    setErrors((current) => ({ ...current, [type]: error || "" }));
    setServerErr("");
  };
  const next = () => {
    const found = validateStep(f, step, meta.data?.districts || []);
    setErrors(found);
    if (!Object.keys(found).length) setStep((current) => Math.min(current + 1, STEPS.length - 1));
  };
  const back = () => { setErrors({}); setStep((current) => Math.max(current - 1, 0)); };

  const submit = async (e) => {
    e.preventDefault();
    const districts = meta.data?.districts || [];
    const found = Object.assign({}, ...[0, 1, 2].map((index) => validateStep(f, index, districts)));
    if (!confirmed) found.confirmed = "Confirm that your details and documents are accurate";
    setErrors(found);
    if (Object.keys(found).length) {
      const stepWithError = [0, 1, 2].find((index) => Object.keys(validateStep(f, index, districts)).length);
      if (stepWithError !== undefined) setStep(stepWithError);
      return;
    }
    setBusy(true);
    setServerErr("");
    try {
      const documents = REQUIRED_DOCUMENTS.map((doc) => {
        const file = f.documents[doc.type];
        return { doc_type: doc.type, label: doc.label, file_name: file.name, content_type: file.type, file_size: file.size };
      });
      const payload = { ...f, school: f.school_12, hsc_marks: f.marks_12, documents };
      const r = await api.applicantSubmit(account.email, payload);
      toast(`Submitted: ${r.application_number}`);
      onDone(r);
    } catch (x) { setServerErr(x.message); }
    finally { setBusy(false); }
  };

  return (
    <Card title={`Application form · ${account.openCycle?.cycle_name || ""}`}>
      <ol className="form-steps" aria-label="Application sections">
        {STEPS.map((name, index) => <li key={name} className={index === step ? "current" : index < step ? "complete" : ""}><span>{index + 1}</span>{name}</li>)}
      </ol>
      <form onSubmit={submit} noValidate>
        <h2 className="form-step-title">{STEPS[step]}</h2>
        {step === 0 && <StudentDetailsStep f={f} errors={errors} set={set} districts={meta.data?.districts || []} />}
        {step === 1 && <FamilyDetailsStep f={f} errors={errors} set={set} setSiblingCount={setSiblingCount} addSibling={addSibling} removeSibling={removeSibling} updateSibling={updateSibling} />}
        {step === 2 && <DocumentationStep f={f} errors={errors} setDocument={setDocument} />}
        {step === 3 && <ConfirmationStep f={f} email={account.email} confirmed={confirmed} setConfirmed={setConfirmed} />}
        {errors.confirmed && <div className="field-error">{errors.confirmed}</div>}
        {serverErr && <div className="field-error" style={{ marginBottom: 10 }}>{serverErr}</div>}
        <div className="row gap-sm form-nav">
          {step > 0 && <Button onClick={back} disabled={busy}>Back</Button>}
          <span className="spacer" />
          {step < STEPS.length - 1
            ? <Button variant="primary" onClick={next}>Continue</Button>
            : <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Submitting…" : "Submit application"}</button>}
        </div>
      </form>
    </Card>
  );
}

function StudentDashboard({ account, onRefresh }) {
  const { email, person, student } = account;
  const opportunities = useAsync(() => api.listStudentVolunteerOpportunities(email), [email]);
  const activities = useAsync(() => api.listStudentVolunteerActivities(email), [email]);
  const [joinBusy, setJoinBusy] = useState(null);
  const toast = useToast();

  const join = async (opportunity) => {
    setJoinBusy(opportunity.id);
    try {
      await api.joinVolunteerOpportunity(email, opportunity.id);
      await opportunities.reload();
      toast("You are registered for this volunteer activity");
    } catch (error) { toast(error.message, "error"); }
    finally { setJoinBusy(null); }
  };

  return (
    <>
      <div className="student-dashboard-heading">
        <div>
          <div className="eyebrow">Maatram student</div>
          <h1>Welcome, {person.first_name}</h1>
          <p className="muted">Your student profile, volunteer opportunities and activity history.</p>
        </div>
        <Button onClick={() => { onRefresh(); opportunities.reload(); activities.reload(); }}>Refresh</Button>
      </div>
      <div className="student-dashboard-grid">
        <Card title="Maatram student card">
          <div className="student-id-card">
            <div className="student-avatar">{person.profile_photo_data ? <img src={person.profile_photo_data} alt="Your profile" /> : <span>{person.first_name?.[0] || "M"}</span>}</div>
            <div className="student-id-details"><strong>{person.first_name} {person.last_name}</strong><span>{student.department}</span><span>Application ID: <span className="mono">{student.application_number || "-"}</span></span><span>Maa ID: <span className="mono">{student.maa_id || "-"}</span></span><span>Batch {student.admission_date?.slice(0, 4)}–{student.graduation_year}</span></div>
            {student.maa_id && <div className="student-qr"><QRCodeSVG value={student.maa_id} size={112} includeMargin title="Maa ID attendance QR code" /></div>}
          </div>
        </Card>
        <StudentProfileCard email={email} person={person} onRefresh={onRefresh} />
      </div>
      <Card title="Volunteer opportunities">
        {opportunities.loading && !opportunities.data ? <Loading /> : opportunities.error ? <ErrorBox error={opportunities.error} onRetry={opportunities.reload} /> : !opportunities.data.length ? <div className="empty">There are no volunteer requests available for your department right now.</div> : (
          <div className="opportunity-grid">
            {opportunities.data.map((item) => (
              <article className="opportunity-card" key={item.id}>
                <div className="row gap-sm"><h3>{item.title}</h3><span className="spacer" /><Badge value={item.status} /></div>
                <p>{item.description}</p>
                <div className="muted">{fmtDate(item.event_date)} · {item.location}</div>
                <div className="muted">{item.slots_remaining} of {item.volunteers_needed} places remaining</div>
                <div className="row" style={{ justifyContent: "flex-end", marginTop: 12 }}><Button variant="primary" disabled={item.joined || item.status !== "OPEN" || joinBusy === item.id} onClick={() => join(item)}>{item.joined ? "Registered" : joinBusy === item.id ? "Registering…" : item.status === "OPEN" ? "Join activity" : "Response closed"}</Button></div>
              </article>
            ))}
          </div>
        )}
      </Card>
      <VolunteerActivityForm email={email} onSaved={() => activities.reload()} />
      <Card title="My volunteering history">
        {activities.loading && !activities.data ? <Loading /> : activities.error ? <ErrorBox error={activities.error} onRetry={activities.reload} /> : !activities.data.length ? <div className="empty">You have not submitted any volunteering activities yet.</div> : (
          <div className="table-wrap">
            <table><thead><tr><th>Activity</th><th>Date</th><th>Supporting document</th><th>Review status</th></tr></thead>
              <tbody>{activities.data.map((activity) => <tr key={activity.id}><td><strong>{activity.activity_name}</strong><div className="muted">{activity.details}</div>{activity.review_reason && <div className="field-error">Admin note: {activity.review_reason}</div>}</td><td>{fmtDate(activity.event_date)}</td><td>{activity.document?.file_name || <span className="muted">Optional · not provided</span>}</td><td><Badge value={activity.review_status} /></td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function StudentProfileCard({ email, person, onRefresh }) {
  const [profile, setProfile] = useState({ first_name: person.first_name, last_name: person.last_name, phone: person.phone, profile_photo_data: person.profile_photo_data });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setProfile({ first_name: person.first_name, last_name: person.last_name, phone: person.phone, profile_photo_data: person.profile_photo_data });
  }, [person.first_name, person.last_name, person.phone, person.profile_photo_data]);

  const save = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const updated = await api.updateStudentProfile(email, profile);
      setProfile(updated);
      setMessage("Your profile was saved.");
      onRefresh();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const selectPhoto = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || !file.size || file.size > 1024 * 1024) {
      setError("Choose a JPG or PNG profile photo up to 1 MB");
      return;
    }
    setError("");
    const reader = new FileReader();
    reader.onload = () => setProfile((value) => ({ ...value, profile_photo_data: reader.result }));
    reader.onerror = () => setError("Could not read the selected photo");
    reader.readAsDataURL(file);
  };
  return (
    <Card title="Edit profile">
      <div className="form-grid">
        <Field label="First name"><input maxLength={80} value={profile.first_name || ""} onChange={(event) => setProfile({ ...profile, first_name: event.target.value })} /></Field>
        <Field label="Last name"><input maxLength={80} value={profile.last_name || ""} onChange={(event) => setProfile({ ...profile, last_name: event.target.value })} /></Field>
        <Field label="Mobile number"><input inputMode="numeric" maxLength={10} value={profile.phone || ""} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} /></Field>
        <Field label="Profile photo" hint="JPG or PNG · up to 1 MB"><input type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" onChange={selectPhoto} /></Field>
      </div>
      {profile.profile_photo_data && <Button onClick={() => setProfile({ ...profile, profile_photo_data: null })}>Remove photo</Button>}
      {error && <div className="field-error">{error}</div>}
      {message && <div className="result-box">{message}</div>}
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 12 }}><Button variant="primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save profile"}</Button></div>
    </Card>
  );
}

function AlumniDashboard({ account, onRefresh }) {
  const { email, person, student, alumni } = account;
  const statusLabels = {
    EMPLOYED: "Employed",
    HIGHER_STUDIES: "Pursuing higher studies",
    GOVERNMENT_JOB: "Government job",
    SEEKING_EMPLOYMENT: "Seeking employment",
    OTHER: "Other",
  };
  let careerSummary = "Add your current job or education details.";
  if (alumni.career_status === "EMPLOYED") careerSummary = `${alumni.job_title} at ${alumni.company_name}`;
  if (alumni.career_status === "HIGHER_STUDIES") careerSummary = `${alumni.study_program} · ${alumni.institution_name}`;
  if (alumni.career_status === "GOVERNMENT_JOB") careerSummary = `${alumni.job_title} · ${alumni.government_department}`;
  if (alumni.career_status === "OTHER") careerSummary = alumni.other_details;
  return (
    <>
      <div className="student-dashboard-heading">
        <div>
          <div className="eyebrow">Maatram alumnus</div>
          <h1>Welcome, {person.first_name}</h1>
          <p className="muted">Batch {student.admission_date?.slice(0, 4)}–{alumni.graduation_year} · {student.department} · Application ID: {student.application_number || "-"} · Maa ID: {student.maa_id || "-"}</p>
        </div>
        <Button onClick={onRefresh}>Refresh</Button>
      </div>
      <div className="student-dashboard-grid">
        <StudentProfileCard email={email} person={person} onRefresh={onRefresh} />
        <Card title="Career and education status">
          <div className="alumni-career-summary">
            <Badge value={alumni.career_status} />
            <strong>{careerSummary}</strong>
          </div>
          {alumni.career_updated_at && <p className="muted">Last updated {fmtDateTime(alumni.career_updated_at)}</p>}
          <AlumniCareerForm email={email} alumni={alumni} onSaved={onRefresh} statusLabels={statusLabels} />
        </Card>
      </div>
      <Card title="Maatram alumni">
        <p className="muted">Your student record remains linked to your original application. You can update your profile and career or study status here whenever it changes.</p>
        <div className="row gap wrap"><span><strong>Graduation year:</strong> {alumni.graduation_year}</span><span><strong>Department:</strong> {student.department}</span><span><strong>Application ID:</strong> <span className="mono">{student.application_number || "-"}</span></span><span><strong>Maa ID:</strong> <span className="mono">{student.maa_id || "-"}</span></span></div>
      </Card>
    </>
  );
}

function AlumniCareerForm({ email, alumni, onSaved, statusLabels }) {
  const [form, setForm] = useState({
    career_status: alumni.career_status || "SEEKING_EMPLOYMENT",
    company_name: alumni.company_name || "",
    job_title: alumni.job_title || "",
    institution_name: alumni.institution_name || "",
    study_program: alumni.study_program || "",
    government_department: alumni.government_department || "",
    other_details: alumni.other_details || "",
  });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => { setForm((value) => ({ ...value, [key]: event.target.value })); setError(""); setMessage(""); };
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api.updateAlumniCareerStatus(email, form);
      setMessage("Your career status was saved.");
      onSaved();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={save} noValidate>
      <Field label="Current status">
        <select value={form.career_status} onChange={set("career_status")}>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </Field>
      {form.career_status === "EMPLOYED" && (
        <div className="form-grid">
          <Field label="Company name"><input maxLength={120} value={form.company_name} onChange={set("company_name")} /></Field>
          <Field label="Job title"><input maxLength={120} value={form.job_title} onChange={set("job_title")} /></Field>
        </div>
      )}
      {form.career_status === "HIGHER_STUDIES" && (
        <div className="form-grid">
          <Field label="Institution name"><input maxLength={150} value={form.institution_name} onChange={set("institution_name")} /></Field>
          <Field label="Course / program"><input maxLength={150} value={form.study_program} onChange={set("study_program")} /></Field>
        </div>
      )}
      {form.career_status === "GOVERNMENT_JOB" && (
        <div className="form-grid">
          <Field label="Government department"><input maxLength={150} value={form.government_department} onChange={set("government_department")} /></Field>
          <Field label="Job title"><input maxLength={120} value={form.job_title} onChange={set("job_title")} /></Field>
        </div>
      )}
      {form.career_status === "OTHER" && <Field label="Current status details"><textarea maxLength={300} value={form.other_details} onChange={set("other_details")} /></Field>}
      {error && <div className="field-error">{error}</div>}
      {message && <div className="result-box">{message}</div>}
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 12 }}><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save status"}</button></div>
    </form>
  );
}

function VolunteerActivityForm({ email, onSaved }) {
  const [form, setForm] = useState({ activity_name: "", event_date: "", details: "", document: null });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => { setForm((value) => ({ ...value, [key]: event.target.value })); setError(""); setMessage(""); };
  const chooseDocument = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const extension = file.name.split(".").pop()?.toLowerCase();
    const valid = (file.type === "application/pdf" && extension === "pdf")
      || (file.type === "image/jpeg" && ["jpg", "jpeg"].includes(extension))
      || (file.type === "image/png" && extension === "png");
    if (!valid || !file.size || file.size > 5 * 1024 * 1024 || file.name.length > 150) {
      setError("Choose a PDF, JPG or PNG document up to 5 MB");
      return;
    }
    setForm((value) => ({ ...value, document: { file_name: file.name, content_type: file.type, file_size: file.size } }));
    setError("");
    setMessage("");
  };
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api.addStudentVolunteerActivity(email, form);
      setForm({ activity_name: "", event_date: "", details: "", document: null });
      setMessage("Activity submitted for admin review.");
      onSaved();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  return (
    <Card title="Add volunteering activity">
      <p className="muted" style={{ marginTop: 0 }}>Record an event you participated in. A supporting document is optional. Admins will review each submission before it appears in the verified activity ranking.</p>
      <form onSubmit={submit} noValidate>
        <div className="form-grid">
          <Field label="Activity name"><input required maxLength={150} value={form.activity_name} onChange={set("activity_name")} /></Field>
          <Field label="Event date"><input required type="date" value={form.event_date} onChange={set("event_date")} /></Field>
        </div>
        <Field label="Details"><textarea required maxLength={500} value={form.details} onChange={set("details")} /></Field>
        <Field label="Supporting document (optional)" hint="PDF, JPG or PNG · maximum 5 MB"><input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={chooseDocument} />{form.document && <span className="field-hint">Selected: {form.document.file_name}</span>}</Field>
        {error && <div className="field-error">{error}</div>}
        {message && <div className="result-box">{message}</div>}
        <div className="row" style={{ justifyContent: "flex-end" }}><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Submitting…" : "Submit activity"}</button></div>
      </form>
      <div className="demo-hint" style={{ marginTop: 12 }}>File contents are not uploaded or stored; only file metadata is recorded.</div>
    </Card>
  );
}
