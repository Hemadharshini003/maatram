import { useState } from "react";
import { api, USE_MOCK } from "../api/index.js";
import { Field, human, useAsync } from "../components/ui.jsx";

// Two separate sign-ins: staff (email + password) and applicants (email only).
export default function Login({ onLogin, onApplicantLogin, initialMode = "staff" }) {
  const [mode, setMode] = useState(initialMode);
  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="brand">
          <div className="brand-mark">M</div>
          <div>
            <div className="brand-name">Maatram</div>
            <div className="brand-sub">{mode === "staff" ? "Staff sign in" : "Applicant sign in"}</div>
          </div>
        </div>
        <div className="tabs login-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === "applicant"} className={mode === "applicant" ? "on" : ""} onClick={() => setMode("applicant")}>Applicant</button>
          <button type="button" role="tab" aria-selected={mode === "staff"} className={mode === "staff" ? "on" : ""} onClick={() => setMode("staff")}>Staff</button>
        </div>
        {mode === "staff" ? <StaffLogin onLogin={onLogin} /> : <ApplicantLogin onLogin={onApplicantLogin} />}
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
      {USE_MOCK && <div className="demo-hint">HackForge MH26-05 prototype with synthetic data, not an official Maatram service. Nothing you enter leaves this browser. Demo login: admin@maatram.org / admin123</div>}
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

function ApplicantLogin({ onLogin }) {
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
          <Field label="Email address" error={error} hint="A one-time code is required before you can apply or view your status.">
            <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(""); }} placeholder="you@example.com" autoComplete="email" autoFocus />
          </Field>
          {USE_MOCK && <div className="demo-hint">Demo only: no email is sent. A test code will be shown on the next step.</div>}
          <button type="submit" className="btn btn-primary" style={{ width: "100%" }} disabled={busy}>
            {busy ? "Preparing code…" : "Send verification code"}
          </button>
          {USE_MOCK && <DemoEmails onPick={(v) => { setEmail(v); setError(""); }} />}
        </form>
      ) : (
        <form onSubmit={submitCode} noValidate>
          <p className="muted">Enter the 6-digit code for <strong>{sentEmail}</strong>.</p>
          {USE_MOCK && demoCode && <div className="result-box">Demo verification code: <strong className="mono">{demoCode}</strong> · valid for 5 minutes</div>}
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
function DemoEmails({ onPick }) {
  const list = useAsync(() => api.listApplications({ page: 1, pageSize: 400 }), []);
  if (!list.data) return null;
  const pick = (s) => list.data.items.find((a) => a.status === s);
  const samples = ["SUBMITTED", "SHORTLISTED", "SELECTED", "REJECTED"].map(pick).filter(Boolean);
  return (
    <div className="result-box">
      <strong>Try a demo applicant:</strong>
      <div className="row gap-sm wrap" style={{ marginTop: 6 }}>
        {samples.map((a) => <button key={a.id} type="button" className="btn" onClick={() => onPick(a.email)}>{human(a.status)}</button>)}
        <button type="button" className="btn" onClick={() => onPick(`new.applicant${Date.now() % 10000}@example.org`)}>New applicant</button>
      </div>
    </div>
  );
}
