import { useState } from "react";
import { api } from "../api/index.js";
import { Badge, Button, Card, ErrorBox, Field, Loading, Modal, PageHeader, fmtDate, useAsync, useToast } from "../components/ui.jsx";

export default function Volunteering() {
  const data = useAsync(() => api.getVolunteeringAdmin(), []);
  const [creating, setCreating] = useState(false);
  const [review, setReview] = useState(null);
  const toast = useToast();
  const refresh = () => data.reload();

  return (
    <>
      <PageHeader title="Volunteering" subtitle="Post capped volunteer requests, review student activity evidence and see participation rankings." actions={<Button variant="primary" onClick={() => setCreating(true)}>Post volunteer request</Button>} />
      {data.loading && !data.data ? <Loading /> : data.error ? <ErrorBox error={data.error} onRetry={refresh} /> : (
        <>
          <Card title="Volunteer requests">
            {!data.data.opportunities.length ? <div className="empty">No volunteer requests have been posted.</div> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Activity</th><th>Date / location</th><th>Eligible students</th><th>Places filled</th><th>Status</th></tr></thead>
                  <tbody>{data.data.opportunities.map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.title}</strong><div className="muted">{item.description}</div>{item.participants.length > 0 && <div className="muted">Registered: {item.participants.map((person) => `${person.student_name} (Application ID: ${person.application_number || "-"}, Maa ID: ${person.maa_id || "-"})`).join(", ")}</div>}</td>
                      <td>{fmtDate(item.event_date)}<div className="muted">{item.location}</div></td>
                      <td>{item.eligible_department || "All active students"}</td>
                      <td>{item.registered} / {item.participants_needed}</td>
                      <td><Badge value={item.status} /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </Card>
          <Card title="Student volunteering activity">
            {!data.data.activities.length ? <div className="empty">No student activities have been submitted.</div> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Student</th><th>Activity</th><th>Date</th><th>Evidence</th><th>Review</th><th>Actions</th></tr></thead>
                  <tbody>{data.data.activities.map((activity) => (
                    <tr key={activity.id}>
                      <td><strong>{activity.student_name}</strong><div className="muted">Application ID: {activity.application_number || "-"} · Maa ID: {activity.maa_id || "-"} · {activity.department}</div></td>
                      <td><strong>{activity.activity_name}</strong><div className="muted">{activity.details}</div></td>
                      <td>{fmtDate(activity.event_date)}</td>
                      <td>{activity.document ? <span title={`${activity.document.content_type}, ${activity.document.file_size} bytes`}>{activity.document.file_name}</span> : <span className="muted">Not provided</span>}</td>
                      <td><Badge value={activity.review_status} />{activity.review_reason && <div className="field-error">{activity.review_reason}</div>}</td>
                      <td>{activity.review_status === "PENDING_REVIEW" && <div className="row gap-sm"><Button variant="success" onClick={() => setReview({ activity, decision: "VERIFIED" })}>Verify</Button><Button variant="danger" onClick={() => setReview({ activity, decision: "REJECTED" })}>Reject</Button></div>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            <div className="demo-hint" style={{ marginTop: 12 }}>File contents are not stored. Reviews use the activity details and file metadata.</div>
          </Card>
          <Card title="Active student volunteering ranking">
            <div className="table-wrap">
              <table>
                <thead><tr><th>Rank</th><th>Student</th><th>Application ID</th><th>Maa ID</th><th>Department</th><th>Verified activities</th></tr></thead>
                <tbody>{data.data.ranking.map((student, index) => (
                  <tr key={student.student_id}><td>{index + 1}</td><td>{student.student_name}</td><td className="mono">{student.application_number || "-"}</td><td className="mono">{student.maa_id || "-"}</td><td>{student.department}</td><td>{student.verified_activities}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </Card>
        </>
      )}
      {creating && <NewVolunteerRequest onClose={() => setCreating(false)} onSaved={() => { setCreating(false); refresh(); toast("Volunteer request posted"); }} />}
      {review && <ReviewActivity review={review} onClose={() => setReview(null)} onSaved={() => { setReview(null); refresh(); toast(review.decision === "VERIFIED" ? "Activity verified" : "Activity rejected"); }} />}
    </>
  );
}

function NewVolunteerRequest({ onClose, onSaved }) {
  const meta = useAsync(() => api.meta(), []);
  const [form, setForm] = useState({ title: "", description: "", event_date: "", location: "", volunteers_needed: "1", eligible_department: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => { setForm((value) => ({ ...value, [key]: event.target.value })); setError(""); };
  const save = async () => {
    setBusy(true);
    setError("");
    try { await api.createVolunteerOpportunity({ ...form, volunteers_needed: Number(form.volunteers_needed) }); onSaved(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  return (
    <Modal title="Post volunteer request" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy} onClick={save}>{busy ? "Posting…" : "Post request"}</Button></>}>
      <Field label="Activity title"><input maxLength={100} value={form.title} onChange={set("title")} /></Field>
      <Field label="Description"><textarea maxLength={500} value={form.description} onChange={set("description")} /></Field>
      <div className="grid grid-2" style={{ gap: 12 }}>
        <Field label="Date"><input type="date" value={form.event_date} onChange={set("event_date")} /></Field>
        <Field label="Location"><input maxLength={100} value={form.location} onChange={set("location")} /></Field>
        <Field label="Volunteer places"><input type="number" min="1" max="10000" step="1" value={form.volunteers_needed} onChange={set("volunteers_needed")} /></Field>
        <Field label="Eligible department"><select value={form.eligible_department} onChange={set("eligible_department")}><option value="">All active students</option>{(meta.data?.departments || []).map((department) => <option key={department}>{department}</option>)}</select></Field>
      </div>
      {error && <div className="field-error">{error}</div>}
    </Modal>
  );
}

function ReviewActivity({ review, onClose, onSaved }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (review.decision === "REJECTED" && !reason.trim()) { setError("Enter a reason for rejecting this activity"); return; }
    setBusy(true);
    try { await api.reviewVolunteerActivity(review.activity.id, review.decision, reason); onSaved(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={`${review.decision === "VERIFIED" ? "Verify" : "Reject"} activity`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant={review.decision === "REJECTED" ? "danger" : "success"} disabled={busy} onClick={save}>{busy ? "Saving…" : "Confirm"}</Button></>}>
      <p><strong>{review.activity.activity_name}</strong> · {review.activity.student_name}</p>
      {review.decision === "REJECTED" && <Field label="Reason (required)" error={error}><textarea maxLength={300} value={reason} onChange={(event) => { setReason(event.target.value); setError(""); }} /></Field>}
      {review.decision === "VERIFIED" && <p className="muted">This activity will count toward the active student volunteering ranking.</p>}
      {error && <div className="field-error">{error}</div>}
    </Modal>
  );
}
