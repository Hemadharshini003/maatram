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
    if (data.data) setMarks(Object.fromEntries(data.data.rows.map((r) => [r.student_id, r.attendance_status])));
  }, [data.data]);

  const rows = useMemo(() => (data.data?.rows || []).filter((r) => !search || `${r.name} ${r.student_number}`.toLowerCase().includes(search.toLowerCase())), [data.data, search]);
  const changed = (data.data?.rows || []).filter((r) => marks[r.student_id] && marks[r.student_id] !== r.attendance_status);
  const counts = OPTIONS.map((o) => [o, Object.values(marks).filter((m) => m === o).length]);

  if (data.loading && !data.data) return <Loading />;
  if (data.error) return <ErrorBox error={data.error} onRetry={data.reload} />;
  const ev = data.data.event;

  const markAll = (status) => setMarks((m) => { const n = { ...m }; rows.forEach((r) => (n[r.student_id] = status)); return n; });
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.markAttendance(ev.id, changed.map((x) => ({ student_id: x.student_id, attendance_status: marks[x.student_id] })));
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
        actions={<><Link to="/events" className="btn">All events</Link><Button onClick={() => setScannerOpen(true)}>Scan student QR</Button><Button variant="primary" disabled={!changed.length || busy} onClick={save}>{busy ? "Saving…" : `Save ${changed.length || ""} change${changed.length === 1 ? "" : "s"}`}</Button></>}
      />
      <div className="stats">
        {counts.map(([o, n]) => <div key={o} className="stat"><span className="stat-label">{o.toLowerCase()}</span><span className="stat-value">{n}</span></div>)}
        <div className="stat"><span className="stat-label">not marked</span><span className="stat-value">{data.data.rows.length - Object.values(marks).filter(Boolean).length}</span></div>
      </div>
      <Card>
        <div className="filters">
          <input type="search" placeholder="Find a student" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find student" />
          <span className="spacer" />
          <Button onClick={() => markAll("PRESENT")}>Mark all shown present</Button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Student no.</th><th>Maa ID</th><th>Name</th><th>Department</th><th>Attendance</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.student_id}>
                  <td className="mono">{r.student_number}</td>
                  <td className="mono">{r.maa_id}</td>
                  <td>{r.name}</td>
                  <td>{r.department}</td>
                  <td>
                    <div className="seg" role="radiogroup" aria-label={`Attendance for ${r.name}`}>
                      {OPTIONS.map((o) => (
                        <button key={o} type="button" role="radio" aria-checked={marks[r.student_id] === o} className={marks[r.student_id] === o ? `on-${o}` : ""} onClick={() => setMarks({ ...marks, [r.student_id]: o })}>
                          {o[0] + o.slice(1).toLowerCase()}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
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
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [student, setStudent] = useState(null);

  useEffect(() => {
    let stream;
    let interval;
    let stopped = false;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraMessage("Camera access is not available in this browser. Enter the Maa ID manually.");
        return;
      }
      if (typeof window.BarcodeDetector !== "function") {
        setCameraMessage("QR detection is not supported in this browser. Enter the Maa ID manually.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (stopped) { stream.getTracks().forEach((track) => track.stop()); return; }
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraMessage("Point the camera at the student's Maatram QR code.");
        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        interval = window.setInterval(async () => {
          if (foundRef.current || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const value = codes.find((code) => code.rawValue)?.rawValue;
            if (value) {
              foundRef.current = true;
              setMaaId(value.trim().toUpperCase());
              setCameraMessage("QR code detected. Confirm attendance below.");
            }
          } catch { setCameraMessage("Unable to read this QR code. You can enter the Maa ID manually."); }
        }, 500);
      } catch {
        setCameraMessage("Camera permission was denied or unavailable. Enter the Maa ID manually.");
      }
    };
    start();
    return () => {
      stopped = true;
      if (interval) window.clearInterval(interval);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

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
    <Modal title="Scan student ID" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy || !student} onClick={mark}>{busy ? "Checking…" : "Mark present"}</Button></>}>
      <div className="qr-scanner">
        <video ref={videoRef} autoPlay muted playsInline aria-label="Camera QR scanner" />
        <p className="muted">{cameraMessage}</p>
      </div>
      <Field label="Maa ID" error={error}><div className="row gap-sm"><input autoComplete="off" maxLength={13} value={maaId} onChange={(event) => { setMaaId(event.target.value.toUpperCase()); setStudent(null); setError(""); foundRef.current = false; }} placeholder="MAA000001" /><Button disabled={busy || !maaId.trim()} onClick={findStudent}>Find student</Button></div></Field>
      {student && <div className="student-scan-card">
        <div className="student-scan-photo">{student.profile_photo_data ? <img src={student.profile_photo_data} alt="" /> : student.name[0]}</div>
        <div><strong>{student.name}</strong><span>{student.department}</span><span className="mono">{student.student_number}</span><span className="mono">{student.maa_id}</span></div>
      </div>}
      <div className="demo-hint">Attendance is marked only when the Maa ID matches an active student. Re-scans are safe and will not create duplicate attendance.</div>
    </Modal>
  );
}
