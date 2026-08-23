import { useState, useEffect, useRef } from "react";

/* =========================================================
   ATTENDLY - College Attendance Tracker
   Generic version: works for anyone. Users set up their own
   subjects, batch/group, and weekly timetable by hand (an
   uploaded timetable image/PDF is only shown on-screen as a
   reference while filling the form - it is never read/parsed
   automatically, and it is not saved anywhere).
   All data lives only in this browser's localStorage.
   ========================================================= */

const STORAGE_KEY = "attendly_data";
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const CLASS_TYPES = ["Lecture", "Lab / Practical", "Tutorial", "Seminar", "Other"];

function generateId() {
  return "id_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

function emptyTimetable() {
  const t = {};
  DAYS.forEach((d) => {
    t[d] = [];
  });
  return t;
}

function defaultData() {
  return {
    meta: { className: "", batch: "" },
    subjects: [],
    timetable: emptyTimetable(),
    log: {},
    baseline: {},
    setupComplete: false,
  };
}

function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultData();
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.meta) return defaultData();
    const t = parsed.timetable || emptyTimetable();
    DAYS.forEach((d) => {
      if (!Array.isArray(t[d])) t[d] = [];
    });
    return {
      meta: parsed.meta || { className: "", batch: "" },
      subjects: parsed.subjects || [],
      timetable: t,
      log: parsed.log || {},
      baseline: parsed.baseline || {},
      setupComplete: !!parsed.setupComplete,
    };
  } catch (err) {
    return defaultData();
  }
}

function saveData(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    /* ignore storage errors (e.g. quota exceeded / private browsing) */
  }
}

function flattenSlots(timetable) {
  const all = [];
  DAYS.forEach((day) => {
    (timetable[day] || []).forEach((slot) => {
      all.push({ ...slot, day: day });
    });
  });
  return all;
}

function findSlotById(timetable, slotId) {
  const all = flattenSlots(timetable);
  for (let i = 0; i < all.length; i++) {
    if (all[i].id === slotId) return all[i];
  }
  return null;
}

function subjectNameById(subjects, id) {
  for (let i = 0; i < subjects.length; i++) {
    if (subjects[i].id === id) return subjects[i].name;
  }
  return "Unknown Subject";
}

function getSubjectStats(subjectId, data) {
  const base = data.baseline[subjectId] || { attended: 0, conducted: 0 };
  let attended = base.attended;
  let conducted = base.conducted;

  Object.keys(data.log).forEach((logKey) => {
    const parts = logKey.split("__");
    const slotId = parts[1];
    const slot = findSlotById(data.timetable, slotId);
    if (slot && slot.subjectId === subjectId) {
      const status = data.log[logKey];
      if (status === "attended") {
        attended += 1;
        conducted += 1;
      } else if (status === "bunked") {
        conducted += 1;
      }
      /* cancelled adds nothing to either counter */
    }
  });

  return { attended: attended, conducted: conducted };
}

function getOverallStats(data) {
  let attended = 0;
  let conducted = 0;
  data.subjects.forEach((s) => {
    const stats = getSubjectStats(s.id, data);
    attended += stats.attended;
    conducted += stats.conducted;
  });
  return { attended: attended, conducted: conducted };
}

function percentOf(attended, conducted) {
  if (conducted === 0) return 0;
  return Math.round((attended / conducted) * 100);
}

function computeSafeToBunk(attended, conducted) {
  if (conducted === 0) return 0;
  const currentPct = attended / conducted;
  if (currentPct < 0.75) return 0;
  return Math.max(0, Math.floor(attended / 0.75 - conducted));
}

function computeNeededToAttend(attended, conducted) {
  const needed = (0.75 * conducted - attended) / 0.25;
  return Math.max(0, Math.ceil(needed));
}

function percentColor(pct) {
  if (pct >= 75) return "#16a34a";
  if (pct >= 60) return "#f59e0b";
  return "#dc2626";
}

function todayDateString() {
  return new Date().toISOString().slice(0, 10);
}

function todayWeekdayName() {
  return new Date().toLocaleDateString("en-US", { weekday: "long" });
}

function formatTime(t) {
  if (!t) return "";
  const parts = t.split(":");
  let h = parseInt(parts[0], 10);
  const m = parts[1];
  const suffix = h >= 12 ? "PM" : "AM";
  h = h % 12;
  if (h === 0) h = 12;
  return h + ":" + m + " " + suffix;
}

function formatDuration(start, end) {
  if (!start || !end) return "";
  const sp = start.split(":");
  const ep = end.split(":");
  const startMin = parseInt(sp[0], 10) * 60 + parseInt(sp[1], 10);
  const endMin = parseInt(ep[0], 10) * 60 + parseInt(ep[1], 10);
  let diff = endMin - startMin;
  if (diff <= 0) return "";
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  if (h > 0 && m > 0) return h + "h " + m + "m";
  if (h > 0) return h + "h";
  return m + "m";
}

function slotAppliesToBatch(slot, userBatch) {
  const label = (slot.batchLabel || "").trim();
  if (label === "") return true;
  if ((userBatch || "").trim() === "") return true;
  return label.toLowerCase() === userBatch.trim().toLowerCase();
}

/* ---------------------- SHARED UI ---------------------- */

function Header({ onEditSetup, onReset, showAppActions }) {
  return (
    <header className="al-header">
      <div className="al-header-inner">
        <div>
          <h1 className="al-title">Attendly</h1>
          <p className="al-subtitle">Attendance Tracker for Any Class, Anywhere</p>
        </div>
        {showAppActions ? (
          <div className="al-header-actions">
            <button className="al-header-btn" onClick={onEditSetup}>
              Edit Timetable
            </button>
            <button className="al-reset-btn" onClick={onReset}>
              Reset Attendance
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}

function Navbar({ page, setPage }) {
  const tabs = [
    { key: "dashboard", label: "Dashboard" },
    { key: "attendance", label: "Attendance" },
    { key: "timetable", label: "Timetable" },
  ];
  return (
    <nav className="al-navbar">
      {tabs.map((t) => (
        <button
          key={t.key}
          className={page === t.key ? "al-nav-btn al-nav-btn-active" : "al-nav-btn"}
          onClick={() => setPage(t.key)}
        >
          {t.label}
        </button>
      ))}
    </nav>
  );
}

/* ---------------------- SETUP WIZARD ---------------------- */

function SetupPage({ initialData, onSave, onCancel, canCancel }) {
  const [className, setClassName] = useState(initialData.meta.className || "");
  const [batch, setBatch] = useState(initialData.meta.batch || "");
  const [subjects, setSubjects] = useState(initialData.subjects || []);
  const [timetable, setTimetable] = useState(initialData.timetable || emptyTimetable());
  const [newSubjectName, setNewSubjectName] = useState("");
  const [setupDay, setSetupDay] = useState("Monday");
  const [formSubjectId, setFormSubjectId] = useState("");
  const [formStart, setFormStart] = useState("");
  const [formEnd, setFormEnd] = useState("");
  const [formType, setFormType] = useState(CLASS_TYPES[0]);
  const [formBatch, setFormBatch] = useState("");
  const [formRoom, setFormRoom] = useState("");
  const [error, setError] = useState("");
  const [refFile, setRefFile] = useState(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    return () => {
      if (refFile && refFile.url) {
        URL.revokeObjectURL(refFile.url);
      }
    };
  }, [refFile]);

  function handleFileChange(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (refFile && refFile.url) {
      URL.revokeObjectURL(refFile.url);
    }
    const url = URL.createObjectURL(file);
    const kind = file.type.indexOf("pdf") !== -1 ? "pdf" : "image";
    setRefFile({ url: url, name: file.name, kind: kind });
  }

  function clearRefFile() {
    if (refFile && refFile.url) {
      URL.revokeObjectURL(refFile.url);
    }
    setRefFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function addSubject() {
    const trimmed = newSubjectName.trim();
    if (trimmed === "") return;
    const exists = subjects.some((s) => s.name.toLowerCase() === trimmed.toLowerCase());
    if (exists) {
      setError("You already added a subject called \"" + trimmed + "\".");
      return;
    }
    setError("");
    setSubjects([...subjects, { id: generateId(), name: trimmed }]);
    setNewSubjectName("");
  }

  function removeSubject(id) {
    setSubjects(subjects.filter((s) => s.id !== id));
    const newTimetable = {};
    DAYS.forEach((day) => {
      newTimetable[day] = timetable[day].filter((slot) => slot.subjectId !== id);
    });
    setTimetable(newTimetable);
    if (formSubjectId === id) setFormSubjectId("");
  }

  function addClassSlot() {
    if (subjects.length === 0) {
      setError("Add at least one subject before building the timetable.");
      return;
    }
    if (formSubjectId === "") {
      setError("Pick a subject for this class.");
      return;
    }
    if (formStart === "" || formEnd === "") {
      setError("Set a start and end time for this class.");
      return;
    }
    if (formEnd <= formStart) {
      setError("End time must be after start time.");
      return;
    }
    setError("");
    const newSlot = {
      id: generateId(),
      subjectId: formSubjectId,
      start: formStart,
      end: formEnd,
      type: formType,
      batchLabel: formBatch.trim(),
      room: formRoom.trim(),
    };
    const daySlots = [...timetable[setupDay], newSlot];
    daySlots.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    setTimetable({ ...timetable, [setupDay]: daySlots });
    setFormStart("");
    setFormEnd("");
    setFormBatch("");
    setFormRoom("");
  }

  function removeClassSlot(day, slotId) {
    setTimetable({ ...timetable, [day]: timetable[day].filter((s) => s.id !== slotId) });
  }

  function totalSlotCount() {
    let total = 0;
    DAYS.forEach((d) => {
      total += timetable[d].length;
    });
    return total;
  }

  function handleSave() {
    if (subjects.length === 0) {
      setError("Add at least one subject before saving.");
      return;
    }
    if (totalSlotCount() === 0) {
      setError("Add at least one class to your timetable before saving.");
      return;
    }
    setError("");
    const newBaseline = {};
    subjects.forEach((s) => {
      newBaseline[s.id] = initialData.baseline[s.id] || { attended: 0, conducted: 0 };
    });
    onSave({
      meta: { className: className.trim(), batch: batch.trim() },
      subjects: subjects,
      timetable: timetable,
      log: initialData.log || {},
      baseline: newBaseline,
      setupComplete: true,
    });
  }

  return (
    <div className="al-page">
      <div className="al-card">
        <h2 className="al-section-title">1. Your class</h2>
        <div className="al-form-row">
          <label className="al-label">
            Class / course name (optional)
            <input
              className="al-input"
              type="text"
              placeholder="e.g. SE EXTC, Grade 10-B, CS 101"
              value={className}
              onChange={(e) => setClassName(e.target.value)}
            />
          </label>
          <label className="al-label">
            Your batch / group / division (optional)
            <input
              className="al-input"
              type="text"
              placeholder="e.g. B2 - only needed if labs split by batch"
              value={batch}
              onChange={(e) => setBatch(e.target.value)}
            />
          </label>
        </div>
        <p className="al-hint-text">
          If your timetable has some classes split by batch (e.g. different labs for B1 / B2 / B3
          at the same time), enter your batch label here and tag those specific classes below.
          Everything else is shown to everyone regardless of batch.
        </p>
      </div>

      <div className="al-card">
        <h2 className="al-section-title">2. Reference timetable (optional)</h2>
        <p className="al-hint-text">
          Upload a photo or PDF of your timetable to keep it on screen while you fill in the form
          below. It's shown only in your browser for this session — it is never uploaded anywhere,
          never read automatically, and never saved.
        </p>
        <input
          ref={fileInputRef}
          className="al-file-input"
          type="file"
          accept="image/*,application/pdf"
          onChange={handleFileChange}
        />
        {refFile ? (
          <div className="al-ref-preview">
            {refFile.kind === "image" ? (
              <img className="al-ref-image" src={refFile.url} alt="Uploaded timetable reference" />
            ) : (
              <a className="al-ref-pdf-link" href={refFile.url} target="_blank" rel="noreferrer">
                Open "{refFile.name}" in a new tab
              </a>
            )}
            <button className="al-small-btn" onClick={clearRefFile}>
              Remove reference file
            </button>
          </div>
        ) : null}
      </div>

      <div className="al-card">
        <h2 className="al-section-title">3. Subjects</h2>
        <div className="al-add-row">
          <input
            className="al-input"
            type="text"
            placeholder="Subject name, e.g. Mathematics"
            value={newSubjectName}
            onChange={(e) => setNewSubjectName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") addSubject();
            }}
          />
          <button className="al-primary-btn" onClick={addSubject}>
            Add Subject
          </button>
        </div>
        {subjects.length === 0 ? (
          <p className="al-empty-text">No subjects added yet.</p>
        ) : (
          <div className="al-chip-list">
            {subjects.map((s) => (
              <span key={s.id} className="al-chip">
                {s.name}
                <button className="al-chip-remove" onClick={() => removeSubject(s.id)}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="al-card">
        <h2 className="al-section-title">4. Weekly timetable</h2>
        <div className="al-day-selector">
          {DAYS.map((day) => (
            <button
              key={day}
              className={setupDay === day ? "al-day-btn al-day-btn-active" : "al-day-btn"}
              onClick={() => setSetupDay(day)}
            >
              {day}
              {timetable[day].length > 0 ? " (" + timetable[day].length + ")" : ""}
            </button>
          ))}
        </div>

        <div className="al-slot-form">
          <div className="al-form-row">
            <label className="al-label">
              Subject
              <select
                className="al-input"
                value={formSubjectId}
                onChange={(e) => setFormSubjectId(e.target.value)}
              >
                <option value="">Select a subject</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="al-label">
              Type
              <select className="al-input" value={formType} onChange={(e) => setFormType(e.target.value)}>
                {CLASS_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="al-form-row">
            <label className="al-label">
              Start time
              <input
                className="al-input"
                type="time"
                value={formStart}
                onChange={(e) => setFormStart(e.target.value)}
              />
            </label>
            <label className="al-label">
              End time
              <input className="al-input" type="time" value={formEnd} onChange={(e) => setFormEnd(e.target.value)} />
            </label>
          </div>
          <div className="al-form-row">
            <label className="al-label">
              Batch / group label (optional)
              <input
                className="al-input"
                type="text"
                placeholder="Leave blank if it applies to everyone"
                value={formBatch}
                onChange={(e) => setFormBatch(e.target.value)}
              />
            </label>
            <label className="al-label">
              Room (optional)
              <input
                className="al-input"
                type="text"
                placeholder="e.g. Room 204"
                value={formRoom}
                onChange={(e) => setFormRoom(e.target.value)}
              />
            </label>
          </div>
          <button className="al-primary-btn" onClick={addClassSlot}>
            Add Class to {setupDay}
          </button>
        </div>

        <div className="al-slot-list">
          {timetable[setupDay].length === 0 ? (
            <p className="al-empty-text">No classes added for {setupDay} yet.</p>
          ) : (
            timetable[setupDay].map((slot) => (
              <div key={slot.id} className="al-setup-slot-row">
                <div>
                  <p className="al-setup-slot-title">
                    {formatTime(slot.start)} - {formatTime(slot.end)} · {subjectNameById(subjects, slot.subjectId)}
                  </p>
                  <p className="al-setup-slot-meta">
                    {slot.type}
                    {slot.batchLabel ? " · Batch " + slot.batchLabel : ""}
                    {slot.room ? " · Room " + slot.room : ""}
                  </p>
                </div>
                <button className="al-small-btn al-small-btn-danger" onClick={() => removeClassSlot(setupDay, slot.id)}>
                  Remove
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {error ? <p className="al-error-text">{error}</p> : null}

      <div className="al-setup-actions">
        {canCancel ? (
          <button className="al-header-btn" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
        <button className="al-primary-btn al-save-btn" onClick={handleSave}>
          Save & {canCancel ? "Update" : "Start Using Attendly"}
        </button>
      </div>
    </div>
  );
}

/* ---------------------- MAIN APP PAGES ---------------------- */

function StatCard({ label, value, accent }) {
  return (
    <div className="al-stat-card">
      <p className="al-stat-label">{label}</p>
      <p className="al-stat-value" style={{ color: accent || "#0f172a" }}>
        {value}
      </p>
    </div>
  );
}

function DashboardPage({ data }) {
  const overall = getOverallStats(data);
  const overallPct = percentOf(overall.attended, overall.conducted);
  const safeToBunk = computeSafeToBunk(overall.attended, overall.conducted);
  const needToAttend = computeNeededToAttend(overall.attended, overall.conducted);
  const weekday = todayWeekdayName();
  const allToday = DAYS.indexOf(weekday) !== -1 ? data.timetable[weekday] : [];
  const todaysClasses = allToday.filter((slot) => slotAppliesToBatch(slot, data.meta.batch));

  return (
    <div className="al-page">
      <div className="al-stat-grid">
        <StatCard label="Overall Attendance" value={overallPct + "%"} accent={percentColor(overallPct)} />
        <StatCard label="Classes Attended" value={overall.attended} accent="#16a34a" />
        <StatCard label="Classes Conducted" value={overall.conducted} accent="#2563eb" />
        <StatCard
          label={overallPct >= 75 ? "Safe to Bunk" : "Classes Needed for 75%"}
          value={overallPct >= 75 ? safeToBunk : needToAttend}
          accent={overallPct >= 75 ? "#16a34a" : "#dc2626"}
        />
      </div>

      <div className="al-card">
        <h2 className="al-section-title">Today's Classes ({weekday})</h2>
        {todaysClasses.length === 0 ? (
          <p className="al-empty-text">No classes scheduled for today.</p>
        ) : (
          <ul className="al-today-list">
            {todaysClasses.map((slot) => (
              <li key={slot.id} className="al-today-item">
                <span className="al-today-time">
                  {formatTime(slot.start)} - {formatTime(slot.end)}
                </span>
                <span className="al-today-subject">{subjectNameById(data.subjects, slot.subjectId)}</span>
                <span className="al-today-type">{slot.type}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ProgressBar({ pct }) {
  return (
    <div className="al-progress-track">
      <div className="al-progress-fill" style={{ width: pct + "%", backgroundColor: percentColor(pct) }}></div>
    </div>
  );
}

function SubjectCard({ subject, data }) {
  const stats = getSubjectStats(subject.id, data);
  const pct = percentOf(stats.attended, stats.conducted);
  return (
    <div className="al-card al-subject-card">
      <div className="al-subject-top">
        <h3 className="al-subject-name">{subject.name}</h3>
        <span className="al-subject-pct" style={{ color: percentColor(pct) }}>
          {pct}%
        </span>
      </div>
      <p className="al-subject-fraction">
        {stats.attended} / {stats.conducted}
      </p>
      <ProgressBar pct={pct} />
    </div>
  );
}

function AttendancePage({ data }) {
  if (data.subjects.length === 0) {
    return (
      <div className="al-page">
        <p className="al-empty-text">No subjects yet. Add some from "Edit Timetable".</p>
      </div>
    );
  }
  return (
    <div className="al-page">
      <h2 className="al-section-title">Subject-wise Attendance</h2>
      <div className="al-subject-grid">
        {data.subjects.map((s) => (
          <SubjectCard key={s.id} subject={s} data={data} />
        ))}
      </div>
    </div>
  );
}

function ClassSlotCard({ slot, subjectName, status, onMark }) {
  const duration = formatDuration(slot.start, slot.end);
  return (
    <div className="al-card al-slot-card">
      <div className="al-slot-top">
        <span className="al-slot-time">
          {formatTime(slot.start)} - {formatTime(slot.end)}
        </span>
        <span className="al-slot-type">{slot.type}</span>
      </div>
      <p className="al-slot-subject">{subjectName}</p>
      <p className="al-slot-room">
        {duration ? duration : ""}
        {slot.room ? (duration ? " · Room " + slot.room : "Room " + slot.room) : ""}
        {slot.batchLabel ? " · Batch " + slot.batchLabel : ""}
      </p>

      <div className="al-slot-buttons">
        <button
          className={
            status === "attended" ? "al-mark-btn al-mark-attended al-mark-active" : "al-mark-btn al-mark-attended"
          }
          onClick={() => onMark(slot, "attended")}
        >
          ✓ Attended
        </button>
        <button
          className={status === "bunked" ? "al-mark-btn al-mark-bunked al-mark-active" : "al-mark-btn al-mark-bunked"}
          onClick={() => onMark(slot, "bunked")}
        >
          ✕ Bunked
        </button>
        <button
          className={
            status === "cancelled" ? "al-mark-btn al-mark-cancelled al-mark-active" : "al-mark-btn al-mark-cancelled"
          }
          onClick={() => onMark(slot, "cancelled")}
        >
          ⊘ Cancelled
        </button>
      </div>
    </div>
  );
}

function TimetablePage({ selectedDay, setSelectedDay, data, onMark }) {
  const daySlots = (data.timetable[selectedDay] || []).filter((slot) => slotAppliesToBatch(slot, data.meta.batch));
  const dateStr = todayDateString();

  return (
    <div className="al-page">
      <div className="al-day-selector">
        {DAYS.map((day) => (
          <button
            key={day}
            className={selectedDay === day ? "al-day-btn al-day-btn-active" : "al-day-btn"}
            onClick={() => setSelectedDay(day)}
          >
            {day}
          </button>
        ))}
      </div>

      <div className="al-slot-list">
        {daySlots.length === 0 ? (
          <p className="al-empty-text">No classes scheduled.</p>
        ) : (
          daySlots.map((slot) => {
            const logKey = dateStr + "__" + slot.id;
            const status = data.log[logKey] || null;
            return (
              <ClassSlotCard
                key={slot.id}
                slot={slot}
                subjectName={subjectNameById(data.subjects, slot.subjectId)}
                status={status}
                onMark={onMark}
              />
            );
          })
        )}
      </div>
    </div>
  );
}

/* ---------------------- APP ---------------------- */

function App() {
  const [data, setData] = useState(loadData);
  const [page, setPage] = useState("dashboard");
  const [editingSetup, setEditingSetup] = useState(false);

  const initialWeekday = todayWeekdayName();
  const initialDay = DAYS.indexOf(initialWeekday) !== -1 ? initialWeekday : "Monday";
  const [selectedDay, setSelectedDay] = useState(initialDay);

  useEffect(() => {
    saveData(data);
  }, [data]);

  function handleMark(slot, status) {
    const dateStr = todayDateString();
    const logKey = dateStr + "__" + slot.id;
    setData((prev) => {
      const newLog = { ...prev.log };
      newLog[logKey] = status;
      return { ...prev, log: newLog };
    });
  }

  function handleReset() {
    const confirmed = window.confirm(
      "Are you sure you want to reset all attendance data? Your subjects and timetable stay the same. This cannot be undone."
    );
    if (confirmed) {
      setData((prev) => {
        const zeroBaseline = {};
        prev.subjects.forEach((s) => {
          zeroBaseline[s.id] = { attended: 0, conducted: 0 };
        });
        return { ...prev, baseline: zeroBaseline, log: {} };
      });
    }
  }

  function handleSetupSave(newData) {
    setData(newData);
    setEditingSetup(false);
    setPage("dashboard");
  }

  const showSetupPage = !data.setupComplete || editingSetup;

  return (
    <div className="al-app">
      <style>{`
        * { box-sizing: border-box; }
        body { margin: 0; }
        .al-app {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          background: #eef1f6;
          min-height: 100vh;
          color: #0f172a;
        }
        .al-header {
          background: #0f172a;
          color: #ffffff;
          padding: 20px 16px;
        }
        .al-header-inner {
          max-width: 960px;
          margin: 0 auto;
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          flex-wrap: wrap;
          gap: 12px;
        }
        .al-title {
          margin: 0;
          font-size: 28px;
          font-weight: 700;
          letter-spacing: 0.5px;
        }
        .al-subtitle {
          margin: 4px 0 0 0;
          font-size: 14px;
          color: #cbd5e1;
        }
        .al-header-actions {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
        }
        .al-header-btn {
          background: transparent;
          border: 1px solid #475569;
          color: #e2e8f0;
          padding: 10px 16px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }
        .al-header-btn:hover {
          background: #1e293b;
        }
        .al-reset-btn {
          background: #dc2626;
          color: #fff;
          border: none;
          padding: 10px 16px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }
        .al-reset-btn:hover {
          background: #b91c1c;
        }
        .al-navbar {
          max-width: 960px;
          margin: 0 auto;
          display: flex;
          gap: 8px;
          padding: 16px 16px 0 16px;
        }
        .al-nav-btn {
          background: #ffffff;
          border: 1px solid #dbe1ea;
          color: #334155;
          padding: 10px 18px;
          border-radius: 10px 10px 0 0;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
        }
        .al-nav-btn-active {
          background: #2563eb;
          color: #ffffff;
          border-color: #2563eb;
        }
        .al-page {
          max-width: 960px;
          margin: 0 auto;
          padding: 16px;
        }
        .al-stat-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 12px;
          margin-bottom: 16px;
        }
        .al-stat-card {
          background: #ffffff;
          border-radius: 14px;
          padding: 16px;
          box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
        }
        .al-stat-label {
          margin: 0 0 6px 0;
          font-size: 12px;
          color: #64748b;
          font-weight: 600;
        }
        .al-stat-value {
          margin: 0;
          font-size: 26px;
          font-weight: 800;
        }
        .al-card {
          background: #ffffff;
          border-radius: 14px;
          padding: 18px;
          margin-bottom: 14px;
          box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
        }
        .al-section-title {
          margin: 0 0 12px 0;
          font-size: 16px;
          font-weight: 700;
          color: #0f172a;
        }
        .al-empty-text {
          color: #64748b;
          font-size: 14px;
          margin: 0;
        }
        .al-hint-text {
          color: #64748b;
          font-size: 12px;
          margin: -4px 0 12px 0;
        }
        .al-error-text {
          color: #dc2626;
          font-size: 13px;
          font-weight: 600;
          margin: 0 0 12px 0;
        }
        .al-today-list {
          list-style: none;
          margin: 0;
          padding: 0;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .al-today-item {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          padding: 10px 12px;
          background: #f5f7fb;
          border-radius: 10px;
          font-size: 13px;
          flex-wrap: wrap;
        }
        .al-today-time {
          font-weight: 700;
          color: #2563eb;
          min-width: 140px;
        }
        .al-today-subject {
          flex: 1;
          font-weight: 600;
          color: #0f172a;
        }
        .al-today-type {
          color: #64748b;
          font-size: 12px;
        }
        .al-subject-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 12px;
        }
        .al-subject-card {
          margin-bottom: 0;
        }
        .al-subject-top {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .al-subject-name {
          margin: 0;
          font-size: 15px;
          font-weight: 700;
          color: #0f172a;
        }
        .al-subject-pct {
          font-size: 18px;
          font-weight: 800;
        }
        .al-subject-fraction {
          margin: 4px 0 10px 0;
          color: #64748b;
          font-size: 13px;
        }
        .al-progress-track {
          background: #e5e9f0;
          border-radius: 999px;
          height: 8px;
          overflow: hidden;
        }
        .al-progress-fill {
          height: 100%;
          border-radius: 999px;
          transition: width 0.2s ease;
        }
        .al-day-selector {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-bottom: 16px;
        }
        .al-day-btn {
          background: #ffffff;
          border: 1px solid #dbe1ea;
          color: #334155;
          padding: 8px 14px;
          border-radius: 999px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }
        .al-day-btn-active {
          background: #0f172a;
          color: #ffffff;
          border-color: #0f172a;
        }
        .al-slot-list {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .al-slot-card {
          margin-bottom: 0;
        }
        .al-slot-top {
          display: flex;
          justify-content: space-between;
          margin-bottom: 4px;
        }
        .al-slot-time {
          font-weight: 700;
          color: #2563eb;
          font-size: 14px;
        }
        .al-slot-type {
          font-size: 12px;
          color: #64748b;
          background: #f1f5f9;
          padding: 2px 8px;
          border-radius: 999px;
          height: fit-content;
        }
        .al-slot-subject {
          margin: 2px 0 4px 0;
          font-size: 17px;
          font-weight: 700;
          color: #0f172a;
        }
        .al-slot-room {
          margin: 0 0 10px 0;
          font-size: 12px;
          color: #94a3b8;
        }
        .al-slot-buttons {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          margin-top: 10px;
        }
        .al-mark-btn {
          flex: 1;
          min-width: 100px;
          border: 2px solid transparent;
          padding: 9px 10px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          background: #f1f5f9;
          color: #334155;
        }
        .al-mark-attended.al-mark-active {
          background: #16a34a;
          color: #ffffff;
        }
        .al-mark-bunked.al-mark-active {
          background: #dc2626;
          color: #ffffff;
        }
        .al-mark-cancelled.al-mark-active {
          background: #f59e0b;
          color: #ffffff;
        }
        .al-form-row {
          display: flex;
          gap: 12px;
          flex-wrap: wrap;
          margin-bottom: 12px;
        }
        .al-label {
          flex: 1;
          min-width: 200px;
          display: flex;
          flex-direction: column;
          gap: 6px;
          font-size: 12px;
          font-weight: 600;
          color: #475569;
        }
        .al-input {
          border: 1px solid #d7dee7;
          border-radius: 10px;
          padding: 10px 12px;
          font-size: 14px;
          font-family: inherit;
          color: #0f172a;
          background: #fff;
        }
        .al-file-input {
          font-size: 13px;
          margin-bottom: 10px;
        }
        .al-ref-preview {
          margin-top: 10px;
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 10px;
        }
        .al-ref-image {
          max-width: 100%;
          max-height: 420px;
          border-radius: 12px;
          border: 1px solid #dbe1ea;
        }
        .al-ref-pdf-link {
          color: #2563eb;
          font-weight: 600;
          font-size: 14px;
        }
        .al-add-row {
          display: flex;
          gap: 10px;
          margin-bottom: 12px;
          flex-wrap: wrap;
        }
        .al-add-row .al-input {
          flex: 1;
          min-width: 200px;
        }
        .al-primary-btn {
          background: #2563eb;
          color: #fff;
          border: none;
          padding: 10px 18px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }
        .al-primary-btn:hover {
          background: #1d4ed8;
        }
        .al-chip-list {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .al-chip {
          background: #eef2ff;
          color: #3730a3;
          padding: 6px 8px 6px 14px;
          border-radius: 999px;
          font-size: 13px;
          font-weight: 600;
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .al-chip-remove {
          background: transparent;
          border: none;
          color: #3730a3;
          font-size: 16px;
          line-height: 1;
          cursor: pointer;
          padding: 2px 4px;
        }
        .al-slot-form {
          background: #f8fafc;
          border-radius: 12px;
          padding: 14px;
          margin-bottom: 14px;
        }
        .al-setup-slot-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          padding: 10px 12px;
          background: #f5f7fb;
          border-radius: 10px;
          flex-wrap: wrap;
        }
        .al-setup-slot-title {
          margin: 0;
          font-size: 13px;
          font-weight: 700;
          color: #0f172a;
        }
        .al-setup-slot-meta {
          margin: 2px 0 0 0;
          font-size: 12px;
          color: #64748b;
        }
        .al-small-btn {
          background: #ffffff;
          border: 1px solid #d7dee7;
          color: #334155;
          padding: 6px 12px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }
        .al-small-btn-danger {
          border-color: #fecaca;
          color: #dc2626;
        }
        .al-setup-actions {
          display: flex;
          justify-content: flex-end;
          gap: 10px;
          padding: 8px 0 24px 0;
        }
        .al-save-btn {
          padding: 12px 22px;
          font-size: 14px;
        }
        @media (max-width: 640px) {
          .al-stat-grid {
            grid-template-columns: repeat(2, 1fr);
          }
          .al-subject-grid {
            grid-template-columns: 1fr;
          }
          .al-header-inner {
            flex-direction: column;
          }
        }
      `}</style>

      <Header
        onEditSetup={() => setEditingSetup(true)}
        onReset={handleReset}
        showAppActions={data.setupComplete && !showSetupPage}
      />
      {!showSetupPage ? <Navbar page={page} setPage={setPage} /> : null}

      {showSetupPage ? (
        <SetupPage
          initialData={data}
          onSave={handleSetupSave}
          onCancel={() => setEditingSetup(false)}
          canCancel={data.setupComplete}
        />
      ) : (
        <>
          {page === "dashboard" ? <DashboardPage data={data} /> : null}
          {page === "attendance" ? <AttendancePage data={data} /> : null}
          {page === "timetable" ? (
            <TimetablePage
              selectedDay={selectedDay}
              setSelectedDay={setSelectedDay}
              data={data}
              onMark={handleMark}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

export default App;
