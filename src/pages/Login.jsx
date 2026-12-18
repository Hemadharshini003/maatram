import { useState } from "react";
import { api, USE_MOCK } from "../api/index.js";
import { Field, human, useAsync } from "../components/ui.jsx";

// Staff use a password; applicants and students verify their email with a one-time code.
export default function Login({ onLogin, onApplicantLogin, initialMode = "staff" }) {
  const [mode, setMode] = useState(initialMode);
  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="brand">
          <div className="brand-mark">M</div>
          <div>
            <div className="brand-name">Maatram</div>
            <div className="brand-sub">{mode === "staff" ? "Staff sign in" : mode === "student" ? "Student sign in" : "Applicant sign in"}</div>
          </div>
        </div>
        <div className="tabs login-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === "applicant"} className={mode === "applicant" ? "on" : ""} onClick={() => setMode("applicant")}>Applicant</button>
          <button type="button" role="tab" aria-selected={mode === "staff"} className={mode === "staff" ? "on" : ""} onClick={() => setMode("staff")}>Staff</button>
          <button type="button" role="tab" aria-selected={mode === "student"} className={mode === "student" ? "on" : ""} onClick={() => setMode("student")}>Student</button>
        </div>
        {mode === "staff" ? <StaffLogin onLogin={onLogin} /> : <ApplicantLogin onLogin={onApplicantLogin} isStudent={mode === "student"} />}
      </div>
    </div>
  );
}

function StaffLogin({ onLogin }) {
  const [email, setEmail] = useState(USE_MOCK ? "admin@maatram.org" : "");
  const [password, setPassword] = useState(USE_MOCK ? "admin123" : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!email.trim() || !password) { setError("Enter your email and password"); return; }
    setBusy(true);
    try {
      const r = await api.login(email, password);
      onLogin(r.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <Field label="Email">
        <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(""); }} autoComplete="username" />
      </Field>
      <Field label="Password" error={error}>
        <input type="password" value={password} onChange={(e) => { setPassword(e.target.value); setError(""); }} autoComplete="current-password" />
      </Field>
      <button type="submit" className="btn btn-primary" style={{ width: "100%" }} disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

function ApplicantLogin({ onLogin, isStudent = false }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentEmail, setSentEmail] = useState("");
  const [demoCode, setDemoCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const sendCode = async (address) => {
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.trim())) { setError("Enter a valid email address"); return; }
    setBusy(true);
    try {
      const r = await api.requestApplicantOtp(address.trim().toLowerCase());
      setSentEmail(r.email || address.trim().toLowerCase());
      setDemoCode(r.demo_code || "");
      setCode("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const submitEmail = (e) => {
    e.preventDefault();
    sendCode(email);
  };

  const submitCode = async (e) => {
    e.preventDefault();
    setError("");
    if (!/^\d{6}$/.test(code)) { setError("Enter the 6-digit code"); return; }
    setBusy(true);
    try {
      await api.verifyApplicantOtp(sentEmail, code);
      const r = await api.applicantLookup(sentEmail);
      if (isStudent && r.student?.enrollment_status !== "ACTIVE") {
        setError("No active student record was found for this email. Use Applicant sign in instead.");
        return;
      }
      onLogin({ role: "APPLICANT", email: r.email, hasApplied: r.applications.length > 0 });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {!sentEmail ? (
        <form onSubmit={submitEmail} noValidate>
          <Field label="Email address" error={error} hint={isStudent ? "Use the email address linked to your Maatram student record." : "A one-time code is required before you can apply or view your status."}>
            <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(""); }} placeholder="you@example.com" autoComplete="email" autoFocus />
          </Field>
          <button type="submit" className="btn btn-primary" style={{ width: "100%" }} disabled={busy}>
            {busy ? "Preparing code…" : "Send verification code"}
          </button>
          {USE_MOCK && <SampleEmails onPick={(v) => { setEmail(v); setError(""); }} isStudent={isStudent} />}
        </form>
      ) : (
        <form onSubmit={submitCode} noValidate>
          <p className="muted">Enter the 6-digit code for <strong>{sentEmail}</strong>.</p>
          {USE_MOCK && demoCode && <div className="result-box">Verification code: <strong className="mono">{demoCode}</strong> · valid for 5 minutes</div>}
          {!USE_MOCK && <div className="result-box">A verification code has been sent to your email address.</div>}
          <Field label="Verification code" error={error}>
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 6)); setError(""); }} autoFocus />
          </Field>
          <button type="submit" className="btn btn-primary" style={{ width: "100%" }} disabled={busy}>
            {busy ? "Verifying…" : "Verify and continue"}
          </button>
          <div className="row gap-sm" style={{ justifyContent: "space-between", marginTop: 10 }}>
            <button type="button" className="btn" disabled={busy} onClick={() => { setSentEmail(""); setDemoCode(""); setCode(""); setError(""); }}>Change email</button>
            <button type="button" className="btn" disabled={busy} onClick={() => sendCode(sentEmail)}>Send a new code</button>
          </div>
        </form>
      )}
    </>
  );
}

// Mock mode only: quick-fill sample applicants in different states.
function SampleEmails({ onPick, isStudent }) {
  const list = useAsync(() => api.listApplications({ page: 1, pageSize: 400 }), []);
  if (!list.data) return null;
  const pick = (s) => list.data.items.find((a) => a.status === s);
  const samples = (isStudent ? ["SELECTED"] : ["SUBMITTED", "SHORTLISTED", "SELECTED", "REJECTED"]).map(pick).filter(Boolean);
  return (
    <div className="result-box">
      <strong>{isStudent ? "Sample student account:" : "Sample applicant account:"}</strong>
      <div className="row gap-sm wrap" style={{ marginTop: 6 }}>
        {samples.map((a) => <button key={a.id} type="button" className="btn" onClick={() => onPick(a.email)}>{human(a.status)}</button>)}
        {!isStudent && <button type="button" className="btn" onClick={() => onPick(`new.applicant${Date.now() % 10000}@example.org`)}>Use a new applicant email</button>}
      </div>
    </div>
  );
}
