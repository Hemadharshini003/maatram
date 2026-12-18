import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/index.js";
import { Link } from "../router.jsx";
import { Button, Card, ErrorBox, Field, Loading, Modal, PageHeader, fmtDate, useAsync, useToast } from "../components/ui.jsx";

const OPTIONS = ["PRESENT", "ABSENT", "EXCUSED"];

export default function Attendance({ params }) {
  const data = useAsync(() => api.getAttendance(params.id), [params.id]);
  const [marks, setMarks] = useState({});
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (data.data) setMarks(Object.fromEntries(data.data.rows.map((r) => [r.maa_id, r.attendance_status])));
  }, [data.data]);

  const rows = useMemo(() => (data.data?.rows || []).filter((r) => !search || `${r.name} ${r.application_number} ${r.maa_id}`.toLowerCase().includes(search.toLowerCase())), [data.data, search]);
  const changed = (data.data?.rows || []).filter((r) => marks[r.maa_id] && marks[r.maa_id] !== r.attendance_status);
  const counts = OPTIONS.map((o) => [o, Object.values(marks).filter((m) => m === o).length]);

  if (data.loading && !data.data) return <Loading />;
  if (data.error) return <ErrorBox error={data.error} onRetry={data.reload} />;
  const ev = data.data.event;

  const markAll = (status) => setMarks((m) => { const n = { ...m }; rows.forEach((r) => (n[r.maa_id] = status)); return n; });
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.markAttendance(ev.id, changed.map((x) => ({ maa_id: x.maa_id, attendance_status: marks[x.maa_id] })));
      toast(`Saved ${r.changed} attendance change${r.changed === 1 ? "" : "s"}`);
      data.reload();
    } catch (e) { toast(e.message, "error"); }
    finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader
        title={ev.event_name}
        subtitle={`${fmtDate(ev.event_date)} · ${ev.location || "No location"}`}
        actions={<><Link to="/events" className="btn">All events</Link><Button onClick={() => setScannerOpen(true)}>Scan Maa ID QR</Button><Button variant="primary" disabled={!changed.length || busy} onClick={save}>{busy ? "Saving…" : `Save ${changed.length || ""} change${changed.length === 1 ? "" : "s"}`}</Button></>}
      />
      <div className="stats">
        {counts.map(([o, n]) => <div key={o} className="stat"><span className="stat-label">{o.toLowerCase()}</span><span className="stat-value">{n}</span></div>)}
        <div className="stat"><span className="stat-label">not marked</span><span className="stat-value">{data.data.rows.length - Object.values(marks).filter(Boolean).length}</span></div>
      </div>
      <Card>
        <div className="filters">
          <input type="search" placeholder="Search by name, Application ID or Maa ID" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search students" />
          <span className="spacer" />
          <Button onClick={() => markAll("PRESENT")}>Mark all shown present</Button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Application ID</th><th>Maa ID</th><th>Name</th><th>Department</th><th>Attendance</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.maa_id}>
                  <td className="mono">{r.application_number || "-"}</td>
                  <td className="mono">{r.maa_id}</td>
                  <td>{r.name}</td>
                  <td>{r.department}</td>
                  <td>
                    <div className="seg" role="radiogroup" aria-label={`Attendance for ${r.name}`}>
                      {OPTIONS.map((o) => (
                        <button key={o} type="button" role="radio" aria-checked={marks[r.maa_id] === o} className={marks[r.maa_id] === o ? `on-${o}` : ""} onClick={() => setMarks({ ...marks, [r.maa_id]: o })}>
                          {o[0] + o.slice(1).toLowerCase()}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan="5" className="empty">No active students are available for this event.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
      {scannerOpen && <QRScanner eventId={ev.id} onClose={() => setScannerOpen(false)} onMarked={(result) => {
        setScannerOpen(false);
        data.reload();
        toast(result.already_present ? `${result.student.name} is already marked present` : `${result.student.name} marked present by QR`);
      }} />}
    </>
  );
}

function QRScanner({ eventId, onClose, onMarked }) {
  const videoRef = useRef(null);
  const foundRef = useRef(false);
  const [maaId, setMaaId] = useState("");
  const [cameraMessage, setCameraMessage] = useState("Starting camera…");
  const [cameraUnavailable, setCameraUnavailable] = useState(false);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [student, setStudent] = useState(null);

  useEffect(() => {
    let controls;
    let stopped = false;
    setCameraUnavailable(false);
    setCameraMessage("Starting camera…");
    const start = async () => {
      if (!window.isSecureContext) {
        setCameraUnavailable(true);
        setCameraMessage("Camera access requires HTTPS or localhost. Enter the Maa ID manually.");
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraUnavailable(true);
        setCameraMessage("Camera access is not available in this browser. Enter the Maa ID manually.");
        return;
      }
      try {
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        const reader = new BrowserQRCodeReader();
        const handleResult = (result, _error, scannerControls) => {
          if (!result || foundRef.current) return;
          const value = result.getText().trim().toUpperCase();
          if (!value) return;
          foundRef.current = true;
          setMaaId(value);
          setCameraMessage("QR code detected. Review the student and confirm attendance.");
          scannerControls.stop();
          setBusy(true);
          api.lookupStudentByMaaId(value)
            .then(setStudent)
            .catch((e) => setError(e.message))
            .finally(() => setBusy(false));
        };
        try {
          controls = await reader.decodeFromVideoDevice(undefined, videoRef.current, handleResult);
        } catch (e) {
          if (!["OverconstrainedError", "ConstraintNotSatisfiedError"].includes(e?.name)) throw e;
          controls = await reader.decodeFromConstraints({ video: true, audio: false }, videoRef.current, handleResult);
        }
        if (stopped) controls.stop();
        else if (!foundRef.current) setCameraMessage("Point the camera at the student's Maatram QR code.");
      } catch (e) {
        setCameraUnavailable(true);
        const name = e?.name || e?.cause?.name;
        if (["NotAllowedError", "PermissionDeniedError", "SecurityError"].includes(name)) {
          setCameraMessage("Allow camera access in your browser's site settings, then try again. You can also enter the Maa ID manually.");
        } else if (["NotFoundError", "DevicesNotFoundError"].includes(name)) {
          setCameraMessage("No camera was found. Connect a camera or enter the Maa ID manually.");
        } else if (["NotReadableError", "TrackStartError", "AbortError"].includes(name)) {
          setCameraMessage("The camera may be in use by another app. Close it there and try again, or enter the Maa ID manually.");
        } else if (["OverconstrainedError", "ConstraintNotSatisfiedError"].includes(name)) {
          setCameraMessage("The camera could not use the requested settings. Try again or enter the Maa ID manually.");
        } else {
          setCameraMessage("Could not start the camera. Check its permission and whether another app is using it, then try again or enter the Maa ID manually.");
        }
      }
    };
    start();
    return () => {
      stopped = true;
      controls?.stop();
    };
  }, [cameraAttempt]);

  const mark = async () => {
    setBusy(true);
    setError("");
    try { onMarked(await api.markAttendanceByMaaId(eventId, maaId)); }
    catch (e) { setError(e.message); foundRef.current = false; }
    finally { setBusy(false); }
  };
  const findStudent = async () => {
    setBusy(true);
    setError("");
    setStudent(null);
    try { setStudent(await api.lookupStudentByMaaId(maaId)); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  return (
    <Modal title="Scan Maa ID" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy || !student} onClick={mark}>{busy ? "Checking…" : "Mark present"}</Button></>}>
      <div className="qr-scanner">
        <video ref={videoRef} autoPlay muted playsInline aria-label="Maa ID QR scanner" style={cameraUnavailable ? { display: "none" } : undefined} />
        <p className="muted">{cameraMessage}</p>
        {cameraUnavailable && <Button onClick={() => setCameraAttempt((attempt) => attempt + 1)}>Try camera again</Button>}
      </div>
      <Field label="Maa ID" error={error}><div className="row gap-sm"><input autoComplete="off" maxLength={15} value={maaId} onChange={(event) => { setMaaId(event.target.value.toUpperCase()); setStudent(null); setError(""); foundRef.current = false; }} placeholder="MAA2410066" /><Button disabled={busy || !maaId.trim()} onClick={findStudent}>Find student</Button></div></Field>
      {student && <div className="student-scan-card">
        <div className="student-scan-photo">{student.profile_photo_data ? <img src={student.profile_photo_data} alt="" /> : student.name[0]}</div>
        <div><strong>{student.name}</strong><span>{student.department}</span><span>Application ID: <span className="mono">{student.application_number || "-"}</span></span><span>Maa ID: <span className="mono">{student.maa_id}</span></span></div>
      </div>}
      <div className="demo-hint">Attendance is marked only when the Maa ID matches an active student. Re-scans do not create duplicate attendance.</div>
    </Modal>
  );
}
