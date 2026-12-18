import { useState } from "react";
import { api } from "../api/index.js";
import { Link } from "../router.jsx";
import { Badge, Button, Card, ErrorBox, Field, Loading, Modal, PageHeader, fmtDate, fmtDateTime, fmtSize, human, useAsync, useToast } from "../components/ui.jsx";

export default function ApplicationDetail({ params }) {
  const app = useAsync(() => api.getApplication(params.id), [params.id]);
  const [to, setTo] = useState(null);
  const [documentReview, setDocumentReview] = useState(null);
  if (app.loading && !app.data) return <Loading />;
  if (app.error) return <ErrorBox error={app.error} onRetry={app.reload} />;
  const a = app.data;
  const d = a.application_data;
  const requiredDocTypes = ["aadhaar", "income_certificate", "marksheet_10", "marksheet_12", "student_photo"];
  const documentsRequired = Array.isArray(d.documents) && d.documents.length > 0;
  const documentsVerified = !documentsRequired || requiredDocTypes.every((type) =>
    a.documents.some((doc) => doc.doc_type === type && doc.review_status === "VERIFIED"));

  return (
    <>
      <PageHeader
        title={`${a.person.first_name} ${a.person.last_name}`}
        subtitle={<><span className="mono">{a.application_number}</span> · {a.cycle.cycle_name} · <Badge value={a.status} /></>}
        actions={
          <>
            <Link to="/applications" className="btn">Back to list</Link>
            {a.allowed.map((s) => (
              <Button key={s} disabled={s === "SELECTED" && !documentsVerified} title={s === "SELECTED" && !documentsVerified ? "Verify all required documents before selecting" : undefined} variant={s === "SELECTED" ? "brand" : s === "REJECTED" ? "danger" : "default"} onClick={() => setTo(s)}>
                {s === "REJECTED" ? "Reject" : s === "SELECTED" ? "Select" : human(s)}
              </Button>
            ))}
          </>
        }
      />
      <div className="grid grid-3">
        <div>
          <Card title="Applicant">
            <dl className="kv">
              <dt>Email</dt><dd>{a.person.email}</dd>
              <dt>Phone</dt><dd>{a.person.phone}</dd>
              <dt>Date of birth</dt><dd>{fmtDate(a.person.date_of_birth)}</dd>
              <dt>Gender</dt><dd>{a.person.gender}</dd>
              <dt>Full record</dt><dd><Link to={`/persons/${a.person.id}`}>Open person timeline →</Link></dd>
            </dl>
          </Card>
          <Card title="Application form">
            <dl className="kv">
              <dt>School</dt><dd>{d.school}</dd>
              <dt>District</dt><dd>{d.district}</dd>
              <dt>HSC marks</dt><dd>{d.hsc_marks}%</dd>
              <dt>Family income</dt><dd>₹{d.family_income.toLocaleString("en-IN")} / year</dd>
              <dt>Preferred course</dt><dd>{d.preferred_course}</dd>
              <dt>10th school / marks</dt><dd>{d.school_10 || "-"} / {d.marks_10 ?? "-" }%</dd>
              <dt>12th school / marks</dt><dd>{d.school_12 || d.school || "-"} / {d.marks_12 ?? d.hsc_marks ?? "-"}%</dd>
              <dt>Submitted</dt><dd>{fmtDateTime(a.submitted_at)}</dd>
              <dt>Reviewed by</dt><dd>{a.reviewer || "-"}</dd>
            </dl>
          </Card>
          <Card title="Family and referral details">
            <dl className="kv">
              <dt>Father</dt><dd>{d.father_name ? `${d.father_name} · ${d.father_job}` : "-"}</dd>
              <dt>Mother</dt><dd>{d.mother_name ? `${d.mother_name} · ${d.mother_job}` : "-"}</dd>
              <dt>Siblings ({d.siblings?.length ?? d.siblings_count ?? 0})</dt><dd>{d.siblings?.length ? d.siblings.map((sibling) => `${sibling.name} — ${sibling.education} — ${sibling.career}`).join("; ") : d.siblings_details || "None listed"}</dd>
              <dt>Referral</dt><dd>{d.referral_source ? `${d.referral_source === "Other" ? d.referral_other : d.referral_source} · ${d.referral_name} · ${d.referral_phone}` : "-"}</dd>
            </dl>
          </Card>
          {d.risk_flags?.length > 0 && (
            <Card title="Needs manual review">
              <div className="demo-hint">Potential duplicate details need manual review. These signals do not determine whether an application is fraudulent.</div>
              <ul>{d.risk_flags.map((flag) => <li key={flag}>{flag}</li>)}</ul>
            </Card>
          )}
          <Card title="Documents">
            {documentsRequired && <div className="demo-hint">Only file details are available here. File contents are not uploaded or available for inspection.</div>}
            {a.documents.length === 0 ? <div className="empty">No documents uploaded</div> : (
              <table>
                <tbody>
                  {a.documents.map((doc) => (
                    <tr key={doc.id}>
                      <td><strong>{doc.label || doc.doc_type || "Legacy document"}</strong><div className="muted">{doc.file_name}</div></td>
                      <td className="muted">{fmtSize(doc.file_size)}</td>
                      <td><Badge value={doc.upload_status} /><div className="muted">{doc.upload_status === "UPLOADED" ? "File metadata received" : "Upload was rejected"}</div></td>
                      <td><Badge value={doc.review_status || "PENDING_REVIEW"} /><div className="muted">{doc.review_status === "VERIFIED" ? "Admin verified" : doc.review_status === "REJECTED" ? "Admin rejected" : "Waiting for admin review"}</div>{doc.review_reason && <div className="field-error">{doc.review_reason}</div>}</td>
                      <td>{doc.doc_type && doc.review_status !== "VERIFIED" && <div className="row gap-sm"><Button variant="success" onClick={() => setDocumentReview({ doc, decision: "VERIFIED" })}>Verify</Button><Button variant="danger" onClick={() => setDocumentReview({ doc, decision: "REJECTED" })}>Reject</Button></div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {documentsRequired && !documentsVerified && <div className="field-error" style={{ marginTop: 10 }}>All five required documents must be verified before selecting this applicant.</div>}
          </Card>
          {a.student && (
            <Card title="Linked student record">
              <dl className="kv">
                <dt>Application ID</dt><dd className="mono">{a.student.application_number || a.application_number}</dd>
                <dt>Maa ID</dt><dd className="mono">{a.student.maa_id || "-"}</dd>
                <dt>Department</dt><dd>{a.student.department}</dd>
                <dt>Status</dt><dd><Badge value={a.student.enrollment_status} /></dd>
              </dl>
            </Card>
          )}
        </div>
        <Card title="Audit trail">
          <ul className="timeline">
            {a.history.map((e) => (
              <li key={e.id} className="t-application">
                <div className="t-title">
                  {e.event_type === "APPLICATION_STATUS_CHANGED" ? <>{human(e.event_data.from)} → <Badge value={e.event_data.to} />{e.event_data.changed_by_name ? ` · by ${e.event_data.changed_by_name}` : ""}</> : human(e.event_type)}
                </div>
                <div className="t-meta">{fmtDateTime(e.occurred_at)}{["APPLICATION_DRAFTED", "APPLICATION_SUBMITTED"].includes(e.event_type) ? " · Applicant" : ""}</div>
                {e.event_data.reason && <div className="t-reason">Reason: {e.event_data.reason}</div>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {to && <SingleStatusModal app={a} to={to} onClose={() => setTo(null)} onDone={() => { setTo(null); app.reload(); }} />}
      {documentReview && <DocumentReviewModal application={a} review={documentReview} onClose={() => setDocumentReview(null)} onDone={() => { setDocumentReview(null); app.reload(); }} />}
    </>
  );
}

function DocumentReviewModal({ application, review, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const run = async () => {
    if (review.decision === "REJECTED" && !reason.trim()) { setError("Enter why this document is invalid"); return; }
    setBusy(true);
    try {
      await api.reviewApplicationDocument(application.id, review.doc.id, review.decision, reason.trim());
      toast(review.decision === "VERIFIED" ? "Document marked verified" : "Document marked invalid");
      onDone();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={`${review.decision === "VERIFIED" ? "Verify" : "Reject"} ${review.doc.label || review.doc.doc_type}`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant={review.decision === "REJECTED" ? "danger" : "primary"} disabled={busy} onClick={run}>{busy ? "Saving…" : "Confirm"}</Button></>}>
      <p className="muted">{review.doc.file_name} · {fmtSize(review.doc.file_size)}</p>
      {review.decision === "REJECTED" && <Field label="Reason (required)" error={error}><textarea maxLength={300} value={reason} onChange={(e) => { setReason(e.target.value); setError(""); }} /></Field>}
      {review.decision === "VERIFIED" && <div className="demo-hint">This records the admin's review decision; it does not inspect file contents.</div>}
      {review.decision === "REJECTED" && error && <div className="field-error">{error}</div>}
    </Modal>
  );
}

function SingleStatusModal({ app, to, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const toast = useToast();
  const run = async () => {
    if (to === "REJECTED" && !reason.trim()) { setErr("Enter a reason for the rejection"); return; }
    try {
      const r = await api.bulkUpdateStatus({ ids: [app.id], to_status: to, reason: reason.trim() || null });
      if (r.errors.length) { setErr(r.errors[0].error); return; }
      toast(`Moved to ${human(to).toLowerCase()}`);
      onDone();
    } catch (e) { setErr(e.message); }
  };
  return (
    <Modal title={`${human(to)}: ${app.application_number}`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant={to === "REJECTED" ? "danger" : "primary"} onClick={run}>Confirm</Button></>}>
      <Field label={to === "REJECTED" ? "Reason (required)" : "Reason (optional)"} error={err}>
        <textarea value={reason} onChange={(e) => { setReason(e.target.value); setErr(""); }} />
      </Field>
    </Modal>
  );
}
