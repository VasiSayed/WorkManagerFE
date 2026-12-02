import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest, authFetch, getErrorMessage, normalizeList } from '../../api/client';
import { Icon } from '../../components/Icons';
import { Sheet } from '../findit/common';
import '../findit/findit.css';
import './timesheet.css';

/* ── API ── */

const TS = '/timesheets';
const ts = {
  list: (params) => apiRequest(`${TS}/entries/`, { params }),
  summary: (params) => apiRequest(`${TS}/entries/summary/`, { params }),
  projects: () => apiRequest(`${TS}/entries/projects/`),
  save: (body, id) => apiRequest(id ? `${TS}/entries/${id}/` : `${TS}/entries/`, { method: id ? 'PATCH' : 'POST', body }),
  remove: (id) => apiRequest(`${TS}/entries/${id}/`, { method: 'DELETE' }),
  preview: (body) => apiRequest(`${TS}/preview/`, { method: 'POST', body }),
  importPaste: (body) => apiRequest(`${TS}/entries/import/`, { method: 'POST', body }),
};

/** Fetch a PDF (needs the login token), then save it with the server's file name or open it in a new tab. */
async function downloadPdf(path, options, fallbackName, mode = 'download') {
  // Open the tab right away (inside the click) so pop-up blockers allow it; fill it when the PDF arrives.
  const win = mode === 'open' ? window.open('', '_blank') : null;
  try {
    const res = await authFetch(path, options);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const err = new Error(body.detail || `Could not make the PDF (HTTP ${res.status})`);
      err.body = body;
      throw err;
    }
    const blob = await res.blob();
    const match = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
    const url = URL.createObjectURL(blob);
    if (win) {
      win.location.href = url;
    } else {
      const link = document.createElement('a');
      link.href = url;
      link.download = match ? match[1] : fallbackName;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (err) {
    if (win) win.close();
    throw err;
  }
}

/** Download / Open buttons used on the calendar and in the day pop-up. */
function PdfButtons({ onPdf, label, busy }) {
  return (
    <span className="fi-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      <button type="button" className="fi-btn fi-btn-sm" onClick={() => onPdf('download')} disabled={busy} title={`Download PDF · ${label}`} aria-label={`Download PDF for ${label}`}>
        <Icon name="download" size={16} />
      </button>
      <button type="button" className="fi-btn fi-btn-sm" onClick={() => onPdf('open')} disabled={busy} title={`Open PDF · ${label}`} aria-label={`Open PDF for ${label}`}>
        <Icon name="eye" size={16} />
      </button>
    </span>
  );
}

/* ── Dates & durations (same rules as the server) ── */

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayIso = () => iso(new Date());
const mdy = (isoDate) => { const [y, m, d] = isoDate.split('-').map(Number); return `${m}/${d}/${y}`; };
const fmt = (minutes) => `${Math.floor(minutes / 60)} hr ${pad(minutes % 60)} min`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const weekday = (isoDate) => new Date(`${isoDate}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' });

function store(key, value) {
  try { if (value === undefined) return localStorage.getItem(key) || ''; localStorage.setItem(key, value); } catch { /* private mode */ }
  return '';
}

function Field({ label, children, hint }) {
  return (
    <label className="fi-field">
      <span className="fi-label">{label}</span>
      {children}
      {hint && <span className="fi-hint">{hint}</span>}
    </label>
  );
}

/** Period picker shared by both pages: This month / Last month / Month / Date range / All. */
function PeriodPicker({ value, onChange, allowAll = true }) {
  const now = new Date();
  const set = (patch) => onChange({ ...value, ...patch });
  const quick = (kind) => {
    if (kind === 'this') onChange({ period: 'month', month: now.getMonth() + 1, year: now.getFullYear(), quick: 'this' });
    if (kind === 'last') { const d = new Date(now.getFullYear(), now.getMonth() - 1, 1); onChange({ period: 'month', month: d.getMonth() + 1, year: d.getFullYear(), quick: 'last' }); }
    if (kind === 'month') onChange({ ...value, period: 'month', quick: 'month', month: value.month || now.getMonth() + 1, year: value.year || now.getFullYear() });
    if (kind === 'range') onChange({ ...value, period: 'range', quick: 'range', date_from: value.date_from || iso(new Date(now.getFullYear(), now.getMonth(), 1)), date_to: value.date_to || todayIso() });
    if (kind === 'all') onChange({ period: 'all', quick: 'all' });
  };
  const years = Array.from({ length: 8 }, (_, i) => now.getFullYear() - 5 + i);
  return (
    <div className="fi-stack" style={{ gap: 8 }}>
      <div className="fi-chips" role="group" aria-label="Period">
        {[['this', 'This month'], ['last', 'Last month'], ['month', 'Monthly'], ['range', 'Date range'], ...(allowAll ? [['all', 'All']] : [])].map(([k, l]) => (
          <button key={k} type="button" className="fi-chip" aria-pressed={value.quick === k} onClick={() => quick(k)}>{l}</button>
        ))}
      </div>
      {value.quick === 'month' && (
        <div className="ts-quick-row">
          <select className="fi-select" value={value.month} onChange={(e) => set({ month: Number(e.target.value) })} aria-label="Month">
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
          <select className="fi-select" value={value.year} onChange={(e) => set({ year: Number(e.target.value) })} aria-label="Year">
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
      )}
      {value.quick === 'range' && (
        <div className="ts-quick-row">
          <Field label="From"><input className="fi-input" type="date" value={value.date_from || ''} onChange={(e) => set({ date_from: e.target.value })} /></Field>
          <Field label="To"><input className="fi-input" type="date" value={value.date_to || ''} onChange={(e) => set({ date_to: e.target.value })} /></Field>
        </div>
      )}
    </div>
  );
}

const periodParams = (p) => (p.period === 'month' ? { period: 'month', month: p.month, year: p.year }
  : p.period === 'range' ? { period: 'range', date_from: p.date_from, date_to: p.date_to } : { period: 'all' });
const periodLabel = (p) => (p.period === 'month' ? `${MONTHS[p.month - 1]} ${p.year}`
  : p.period === 'range' ? `${p.date_from ? mdy(p.date_from) : '…'} to ${p.date_to ? mdy(p.date_to) : '…'}` : 'All dates');

/* ── Quick add / edit form ── */

const TIME_CHIPS = [['30 min', 30], ['1 hr', 60], ['1.5 hr', 90], ['2 hr', 120], ['3 hr', 180], ['4 hr', 240], ['8 hr', 480]];

function EntryForm({ entry, projects, onSaved, onCancel }) {
  const [date, setDate] = useState(entry?.date || todayIso());
  const [project, setProject] = useState(entry?.project || store('ts_last_project'));
  const [hours, setHours] = useState(entry ? String(Math.floor(entry.minutes / 60)) : '');
  const [mins, setMins] = useState(entry ? String(entry.minutes % 60) : '');
  const [description, setDescription] = useState(entry?.description || '');
  const [employee, setEmployee] = useState(entry?.employee ?? store('ts_last_employee'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const descRef = useRef(null);
  const minutes = (Number(hours) || 0) * 60 + (Number(mins) || 0);
  const valid = project.trim() && description.trim() && date && minutes > 0 && minutes <= 1440 && Number(mins || 0) < 60;

  const submit = async (e) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true); setError('');
    try {
      const saved = await ts.save({ date, project: project.trim(), description, minutes, employee: employee.trim() }, entry?.id);
      store('ts_last_project', project.trim());
      store('ts_last_employee', employee.trim());
      if (!entry) { setDescription(''); setHours(''); setMins(''); descRef.current?.focus(); } // keep date + project for the next line
      onSaved(saved);
    } catch (err) { setError(getErrorMessage(err)); }
    finally { setBusy(false); }
  };

  return (
    <form className="ts-quick" onSubmit={submit}>
      {error && <div className="fi-error">{error}</div>}
      <div className="ts-quick-row ts-3">
        <Field label="Date"><input className="fi-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
        <Field label="Project">
          <input className="fi-input" list="ts-projects" value={project} onChange={(e) => setProject(e.target.value)} placeholder="Project name" required />
          <datalist id="ts-projects">{projects.map((p) => <option key={p} value={p} />)}</datalist>
        </Field>
        <Field label="Employee (optional)"><input className="fi-input" value={employee} onChange={(e) => setEmployee(e.target.value)} placeholder="Your name" /></Field>
      </div>
      <Field label="Task description">
        <textarea ref={descRef} className="fi-textarea" style={{ minHeight: 90 }} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What did you work on?" required />
      </Field>
      <div className="fi-field">
        <span className="fi-label">Time spent {minutes > 0 && <span className="fi-muted">· {fmt(minutes)}</span>}</span>
        <div className="ts-quick-row">
          <input className="fi-input" type="number" inputMode="numeric" min="0" max="24" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="Hours" aria-label="Hours" />
          <input className="fi-input" type="number" inputMode="numeric" min="0" max="59" value={mins} onChange={(e) => setMins(e.target.value)} placeholder="Minutes" aria-label="Minutes" />
        </div>
        <div className="ts-time-chips">
          {TIME_CHIPS.map(([label, m]) => (
            <button key={label} type="button" className="fi-chip" aria-pressed={minutes === m} onClick={() => { setHours(String(Math.floor(m / 60))); setMins(String(m % 60)); }}>{label}</button>
          ))}
        </div>
      </div>
      <div className="fi-row">
        <button type="submit" className="fi-btn fi-btn-dark" disabled={!valid || busy} style={{ flex: '1 1 160px' }}>{busy ? 'Saving…' : entry ? 'Save changes' : 'Add entry'}</button>
        {onCancel && <button type="button" className="fi-btn" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

/* ── Add time (many tasks for one day) ── */

const shiftIso = (isoDate, days) => { const [y, m, d] = isoDate.split('-').map(Number); return iso(new Date(y, m - 1, d + days)); };
const newRow = (project = '') => ({ key: Math.random().toString(36).slice(2), project, description: '', minutes: 0, custom: false, h: '', m: '' });

function TimeChooser({ row, onChange }) {
  return (
    <div className="fi-field">
      <span className="fi-label">Time {row.minutes > 0 && <span className="fi-muted">· {fmt(row.minutes)}</span>}</span>
      <div className="ts-time-chips">
        {TIME_CHIPS.map(([label, m]) => (
          <button key={label} type="button" className="fi-chip" aria-pressed={!row.custom && row.minutes === m}
            onClick={() => onChange({ minutes: m, custom: false, h: String(Math.floor(m / 60)), m: String(m % 60) })}>{label}</button>
        ))}
        <button type="button" className="fi-chip" aria-pressed={row.custom} onClick={() => onChange({ custom: true })}>Other</button>
      </div>
      {row.custom && (
        <div className="ts-quick-row" style={{ marginTop: 6 }}>
          <input className="fi-input" type="number" inputMode="numeric" min="0" max="24" placeholder="Hours" aria-label="Hours" value={row.h}
            onChange={(e) => onChange({ h: e.target.value, minutes: (Number(e.target.value) || 0) * 60 + (Number(row.m) || 0) })} />
          <input className="fi-input" type="number" inputMode="numeric" min="0" max="59" placeholder="Minutes" aria-label="Minutes" value={row.m}
            onChange={(e) => onChange({ m: e.target.value, minutes: (Number(row.h) || 0) * 60 + (Number(e.target.value) || 0) })} />
        </div>
      )}
    </div>
  );
}

export function TimesheetAddPage() {
  const [params] = useSearchParams();
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') ? params.get('date') : todayIso();
  const [date, setDate] = useState(startDate);
  const [employee, setEmployee] = useState(() => store('ts_last_employee'));
  const [rows, setRows] = useState(() => [newRow(store('ts_last_project'))]);
  const [projects, setProjects] = useState([]);
  const [dayTotal, setDayTotal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => { ts.projects().then(setProjects).catch(() => {}); }, []);
  const loadDay = () => ts.summary({ period: 'range', date_from: date, date_to: date }).then(setDayTotal).catch(() => setDayTotal(null));
  useEffect(() => { void loadDay(); }, [date]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (key, patch) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const rowValid = (r) => r.project.trim() && r.description.trim() && r.minutes > 0 && r.minutes <= 1440 && (!r.custom || Number(r.m || 0) < 60);
  const filled = rows.filter((r) => r.project.trim() || r.description.trim() || r.minutes);
  const ready = filled.length > 0 && filled.every(rowValid);
  const total = filled.reduce((s, r) => s + (r.minutes || 0), 0);
  const recent = projects.slice(0, 8);

  const save = async () => {
    setBusy(true); setError(''); setMsg('');
    let saved = 0;
    try {
      for (const r of filled) {
        await ts.save({ date, project: r.project.trim(), description: r.description, minutes: r.minutes, employee: employee.trim() });
        saved += 1;
      }
      store('ts_last_project', filled[filled.length - 1].project.trim());
      store('ts_last_employee', employee.trim());
      setMsg(`Saved ${saved} entr${saved === 1 ? 'y' : 'ies'} · ${fmt(total)} on ${mdy(date)}`);
      setRows([newRow(filled[filled.length - 1].project.trim())]);
      ts.projects().then(setProjects).catch(() => {});
      loadDay();
    } catch (err) {
      setError(`${saved ? `${saved} saved, then: ` : ''}${getErrorMessage(err)}`);
      setRows((rs) => rs.filter((r) => !filled.slice(0, saved).includes(r)));
    } finally { setBusy(false); }
  };

  return (
    <div className="fi ts fi-stack" style={{ maxWidth: 760 }}>
      <div className="fi-head" style={{ marginBottom: 0 }}>
        <div><h1 className="fi-title">Add time</h1><p className="fi-sub">Pick the day, then add one row per task.</p></div>
        <Link to="/timesheet" className="fi-btn fi-btn-sm"><Icon name="arrowLeft" size={15} /> Timesheet</Link>
      </div>

      <div className="fi-card fi-stack" style={{ gap: 10 }}>
        <div className="fi-chips" role="group" aria-label="Day">
          <button type="button" className="fi-chip" aria-pressed={date === todayIso()} onClick={() => setDate(todayIso())}>Today</button>
          <button type="button" className="fi-chip" aria-pressed={date === shiftIso(todayIso(), -1)} onClick={() => setDate(shiftIso(todayIso(), -1))}>Yesterday</button>
          <button type="button" className="fi-chip" onClick={() => setDate(shiftIso(date, -1))} aria-label="Previous day">‹ Prev</button>
          <button type="button" className="fi-chip" onClick={() => setDate(shiftIso(date, 1))} aria-label="Next day">Next ›</button>
        </div>
        <div className="ts-quick-row">
          <Field label="Date"><input className="fi-input" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
          <Field label="Your name (optional)"><input className="fi-input" value={employee} onChange={(e) => setEmployee(e.target.value)} placeholder="Employee" /></Field>
        </div>
        <div className="fi-muted">
          {weekday(date)}, {mdy(date)} · already logged: <strong style={{ color: '#1B2A4A' }}>{dayTotal ? dayTotal.grand_total : '…'}</strong>
          {dayTotal?.entries ? ` (${dayTotal.entries} entr${dayTotal.entries === 1 ? 'y' : 'ies'})` : ''}
        </div>
      </div>

      {error && <div className="fi-error">{error}</div>}
      {msg && <div className="fi-ok-msg">{msg} · <Link to="/timesheet" className="fi-link">View timesheet</Link></div>}

      {rows.map((r, i) => (
        <div key={r.key} className="fi-card fi-stack" style={{ gap: 10 }}>
          <div className="fi-row" style={{ justifyContent: 'space-between' }}>
            <strong style={{ color: '#1B2A4A' }}>Task {i + 1}</strong>
            {rows.length > 1 && <button type="button" className="fi-link" style={{ color: '#B91C1C' }} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>Remove</button>}
          </div>
          <Field label="Project">
            <input className="fi-input" list="ts-projects" value={r.project} onChange={(e) => update(r.key, { project: e.target.value })} placeholder="Type or tap below" />
          </Field>
          {recent.length > 0 && (
            <div className="ts-time-chips" style={{ marginTop: -4 }}>
              {recent.map((p) => <button key={p} type="button" className="fi-chip" aria-pressed={r.project === p} onClick={() => update(r.key, { project: p })}>{p}</button>)}
            </div>
          )}
          <Field label="What did you do?">
            <textarea className="fi-textarea" style={{ minHeight: 80 }} value={r.description} onChange={(e) => update(r.key, { description: e.target.value })} placeholder="Task description" />
          </Field>
          <TimeChooser row={r} onChange={(patch) => update(r.key, patch)} />
        </div>
      ))}
      <datalist id="ts-projects">{projects.map((p) => <option key={p} value={p} />)}</datalist>

      <button type="button" className="fi-btn fi-btn-block" onClick={() => setRows((rs) => [...rs, newRow(rs[rs.length - 1]?.project || '')])}>
        <Icon name="plus" size={16} /> Add another task
      </button>

      <div className="fi-bottom-bar" style={{ alignItems: 'center' }}>
        <span style={{ flex: '0 0 auto', fontSize: 13 }}><span className="fi-muted">Total</span><br /><strong style={{ color: '#1B2A4A' }}>{fmt(total)}</strong></span>
        <button type="button" className="fi-btn fi-btn-dark" disabled={!ready || busy} onClick={save}>
          {busy ? 'Saving…' : `Save ${filled.length || ''} entr${filled.length === 1 ? 'y' : 'ies'}`}
        </button>
      </div>
    </div>
  );
}

/* ── Timesheet list: table, kanban and calendar views ── */

const VIEWS = [['table', 'Table', 'tasks'], ['kanban', 'Kanban', 'grid'], ['calendar', 'Calendar', 'calendar']];

function EntryActions({ row, onEdit }) {
  return <button type="button" className="fi-btn fi-btn-sm" onClick={() => onEdit(row)}><Icon name="edit" size={14} /> Edit</button>;
}

function TableView({ rows, total, onEdit }) {
  const days = useMemo(() => {
    const groups = [];
    rows.forEach((r) => { const last = groups[groups.length - 1]; if (last && last.date === r.date) last.rows.push(r); else groups.push({ date: r.date, rows: [r] }); });
    return groups;
  }, [rows]);
  return (
    <>
      <div className="ts-table-wrap">
        <table className="ts-table">
          <thead><tr><th>Date</th><th>Project</th><th>Task Description</th><th className="ts-num">Time Spent</th><th>Employee</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={{ whiteSpace: 'nowrap' }}>{r.date_display}<div className="fi-muted" style={{ fontSize: 11 }}>{weekday(r.date)}</div></td>
                <td><span className="ts-proj">{r.project}</span></td>
                <td>{r.description}</td>
                <td className="ts-num">{r.duration_display}</td>
                <td>{r.employee || '—'}</td>
                <td style={{ whiteSpace: 'nowrap', width: 1 }}><EntryActions row={r} onEdit={onEdit} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={3}>Total</td><td className="ts-num">{total}</td><td colSpan={2} /></tr></tfoot>
        </table>
      </div>
      <div className="ts-cards">
        {days.map((day) => (
          <div key={day.date}>
            <div className="ts-day"><strong>{weekday(day.date)}, {day.rows[0].date_display}</strong><span className="fi-muted">{fmt(day.rows.reduce((s, r) => s + r.minutes, 0))}</span></div>
            {day.rows.map((r) => (
              <button key={r.id} type="button" className="ts-entry ts-entry-btn" onClick={() => onEdit(r)}>
                <span style={{ minWidth: 0 }}><span className="ts-proj">{r.project}</span>{r.employee && <span className="fi-muted" style={{ marginLeft: 8 }}>{r.employee}</span>}</span>
                <span className="ts-entry-time">{r.duration_display}</span>
                <span className="ts-entry-desc">{r.description}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

function KanbanView({ rows, onEdit }) {
  const columns = useMemo(() => {
    const map = new Map();
    rows.forEach((r) => { if (!map.has(r.project)) map.set(r.project, []); map.get(r.project).push(r); });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([project, items]) => ({ project, items, minutes: items.reduce((s, r) => s + r.minutes, 0) }));
  }, [rows]);
  return (
    <div className="ts-board">
      {columns.map((col) => (
        <section key={col.project} className="ts-col" aria-label={col.project}>
          <header className="ts-col-head">
            <strong>{col.project}</strong>
            <span>{fmt(col.minutes)} · {col.items.length}</span>
          </header>
          <div className="ts-col-body">
            {col.items.map((r) => (
              <button key={r.id} type="button" className="ts-card" onClick={() => onEdit(r)}>
                <span className="fi-row" style={{ justifyContent: 'space-between' }}>
                  <span className="fi-muted" style={{ fontSize: 12 }}>{weekday(r.date)}, {r.date_display}</span>
                  <strong style={{ color: '#1B2A4A', fontSize: 13 }}>{r.duration_display}</strong>
                </span>
                <span className="ts-card-desc">{r.description}</span>
                {r.employee && <span className="fi-muted" style={{ fontSize: 12 }}>{r.employee}</span>}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function CalendarView({ rows, month, year, onMonth, onEdit, onPdf }) {
  const [picked, setPicked] = useState(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const byDate = useMemo(() => {
    const map = {};
    rows.forEach((r) => { (map[r.date] = map[r.date] || []).push(r); });
    return map;
  }, [rows]);
  const first = new Date(year, month - 1, 1);
  const lead = (first.getDay() + 6) % 7; // weeks start on Monday
  const days = new Date(year, month, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const max = Math.max(60, ...Object.values(byDate).map((list) => list.reduce((s, r) => s + r.minutes, 0)));
  const today = todayIso();
  const pickedRows = picked ? byDate[picked] || [] : [];
  useEffect(() => { setPicked(null); setSelected([]); }, [month, year]);
  const toggle = (key) => setSelected((s) => (s.includes(key) ? s.filter((k) => k !== key) : [...s, key].sort()));
  const pdf = async (dates, mode) => {
    setBusy(true); setError('');
    try { await onPdf(dates, mode); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const loggedDays = Object.keys(byDate).sort();
  const selectionLabel = selected.length ? `${selected.length} selected day${selected.length === 1 ? '' : 's'}` : `${MONTHS[month - 1]} ${year}`;

  return (
    <div className="fi-stack">
      <div className="fi-row" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="fi-btn fi-btn-sm" onClick={() => onMonth(-1)} aria-label="Previous month"><Icon name="arrowLeft" size={15} /></button>
        <strong style={{ color: '#1B2A4A', fontSize: 16 }}>{MONTHS[month - 1]} {year}</strong>
        <button type="button" className="fi-btn fi-btn-sm" onClick={() => onMonth(1)} aria-label="Next month"><Icon name="arrowRight" size={15} /></button>
      </div>
      <div className="ts-cal-tools">
        <span className="fi-row" style={{ gap: 6 }}>
          <button type="button" className="fi-chip" aria-pressed={selecting} onClick={() => { setSelecting((v) => !v); setSelected([]); }}>
            {selecting ? 'Done selecting' : 'Select days'}
          </button>
          {selecting && <button type="button" className="fi-chip" onClick={() => setSelected(loggedDays)} disabled={!loggedDays.length}>All logged</button>}
          {selecting && selected.length > 0 && <button type="button" className="fi-chip" onClick={() => setSelected([])}>Clear</button>}
        </span>
        <span className="fi-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
          <span className="fi-muted" style={{ fontSize: 12 }}>PDF: {selectionLabel}</span>
          <PdfButtons label={selectionLabel} busy={busy} onPdf={(mode) => pdf(selected.length ? selected : null, mode)} />
        </span>
      </div>
      {selecting && <div className="fi-muted" style={{ fontSize: 12 }}>Tap days to pick them, then download or open the PDF.</div>}
      {error && <div className="fi-error">{error}</div>}
      <div className="ts-cal">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="ts-cal-dow">{d}</div>)}
        {cells.map((day, i) => {
          if (!day) return <div key={`b${i}`} />;
          const key = `${year}-${pad(month)}-${pad(day)}`;
          const list = byDate[key] || [];
          const minutes = list.reduce((s, r) => s + r.minutes, 0);
          const strength = minutes ? 0.12 + 0.55 * (minutes / max) : 0;
          return (
            <button key={key} type="button" className="ts-cal-day" aria-pressed={selecting ? selected.includes(key) : picked === key}
              data-selected={selecting && selected.includes(key) ? 'true' : undefined}
              onClick={() => (selecting ? toggle(key) : setPicked(picked === key ? null : key))}
              style={{ background: minutes ? `rgba(201,168,76,${strength})` : undefined, outline: key === today ? '2px solid #1B2A4A' : undefined }}
              aria-label={`${MONTHS[month - 1]} ${day}: ${minutes ? fmt(minutes) : 'nothing logged'}`}>
              <span className="ts-cal-num">{day}{selecting && selected.includes(key) && <span className="ts-cal-tick">✓</span>}</span>
              {minutes > 0 && <span className="ts-cal-hours">{(minutes / 60).toFixed(minutes % 60 ? 1 : 0)}h</span>}
              {list.length > 0 && <span className="ts-cal-count">{list.length}</span>}
            </button>
          );
        })}
      </div>
      {/* The tapped day's tasks open in a pop-up (bottom sheet on phones). */}
      <Sheet open={!!picked} title={picked ? `${weekday(picked)}, ${mdy(picked)}` : ''} onClose={() => setPicked(null)}>
        {picked && (
          <div className="ts fi-stack" style={{ gap: 8 }}>
            <div className="fi-row" style={{ justifyContent: 'space-between' }}>
              <span className="fi-muted">{pickedRows.length} entr{pickedRows.length === 1 ? 'y' : 'ies'} · <strong style={{ color: '#1B2A4A' }}>{fmt(pickedRows.reduce((s, r) => s + r.minutes, 0))}</strong></span>
              <span className="fi-row" style={{ gap: 6 }}>
                {pickedRows.length > 0 && <PdfButtons label={mdy(picked)} busy={busy} onPdf={(mode) => pdf([picked], mode)} />}
                <Link to={`/timesheet/add?date=${picked}`} className="fi-btn fi-btn-sm fi-btn-dark"><Icon name="plus" size={14} /> Add time</Link>
              </span>
            </div>
            {pickedRows.length === 0 ? <span className="fi-muted">Nothing logged this day.</span> : pickedRows.map((r) => (
              <button key={r.id} type="button" className="ts-entry ts-entry-btn" onClick={() => { setPicked(null); onEdit(r); }}>
                <span><span className="ts-proj">{r.project}</span>{r.employee && <span className="fi-muted" style={{ marginLeft: 8 }}>{r.employee}</span>}</span>
                <span className="ts-entry-time">{r.duration_display}</span>
                <span className="ts-entry-desc">{r.description}</span>
              </button>
            ))}
            <button type="button" className="fi-btn" onClick={() => setPicked(null)}>Close</button>
          </div>
        )}
      </Sheet>
    </div>
  );
}

export function TimesheetPage() {
  const now = new Date();
  const [view, setView] = useState(() => (['table', 'kanban', 'calendar'].includes(store('ts_view')) ? store('ts_view') : 'table'));
  const [period, setPeriod] = useState({ period: 'month', month: now.getMonth() + 1, year: now.getFullYear(), quick: 'this' });
  const [project, setProject] = useState('');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [summary, setSummary] = useState(null);
  const [projects, setProjects] = useState([]);
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => { const t = setTimeout(() => setTerm(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  const chooseView = (v) => {
    setView(v); store('ts_view', v);
    // The calendar shows one month at a time.
    if (v === 'calendar' && period.period !== 'month') setPeriod({ period: 'month', month: now.getMonth() + 1, year: now.getFullYear(), quick: 'this' });
  };
  const moveMonth = (delta) => {
    const d = new Date(period.year, period.month - 1 + delta, 1);
    const isThis = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    setPeriod({ period: 'month', month: d.getMonth() + 1, year: d.getFullYear(), quick: isThis ? 'this' : 'month' });
  };

  const params = useMemo(() => {
    const p = { ...periodParams(period), search: term };
    if (project) p.project = project;
    return p;
  }, [period, project, term]);
  const filtersReady = period.period !== 'range' || (period.date_from && period.date_to);

  const load = async () => {
    if (!filtersReady) return;
    setLoading(true); setError('');
    try {
      const [list, sum, names] = await Promise.all([ts.list({ ...params, page_size: 500 }), ts.summary(params), ts.projects()]);
      setRows(normalizeList(list)); setCount(list.count ?? 0); setSummary(sum); setProjects(names);
    } catch (err) { setError(getErrorMessage(err)); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportPdf = async () => {
    setExporting(true); setError('');
    try {
      const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
      await downloadPdf(`${TS}/entries/export/?${q}`, {}, 'Timesheet.pdf');
    } catch (err) { setError(err.message); }
    finally { setExporting(false); }
  };
  /** dates: list of YYYY-MM-DD picked on the calendar, or null for the whole shown period. */
  const pdfFor = async (dates, mode) => {
    const base = dates ? { period: 'days', dates: dates.join(',') } : periodParams(period);
    const q = new URLSearchParams(Object.entries({ ...base, search: term, project }).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    await downloadPdf(`${TS}/entries/export/?${q}`, {}, 'Timesheet.pdf', mode);
  };
  const remove = async (row) => {
    if (!window.confirm(`Delete this entry (${row.date_display}, ${row.duration_display})?`)) return;
    try { await ts.remove(row.id); setEditing(null); setMsg('Entry deleted'); await load(); } catch (err) { setError(getErrorMessage(err)); }
  };
  const activeFilters = Boolean(project || term);

  return (
    <div className="fi ts fi-stack">
      <div className="fi-head" style={{ marginBottom: 0 }}>
        <div><h1 className="fi-title">Timesheet</h1><p className="fi-sub">Your hours by project. Export gives exactly what you see.</p></div>
        <div className="fi-row">
          <Link to="/timesheet/add" className="fi-btn fi-btn-sm fi-btn-dark"><Icon name="plus" size={15} /> Add time</Link>
          <button type="button" className="fi-btn fi-btn-sm fi-btn-primary" onClick={exportPdf} disabled={exporting || !count}>
            <Icon name="download" size={15} /> {exporting ? 'Making PDF…' : 'Export PDF'}
          </button>
        </div>
      </div>
      {error && <div className="fi-error">{error}</div>}
      {msg && <div className="fi-ok-msg">{msg}</div>}

      <div className="fi-card fi-stack" style={{ gap: 10 }}>
        {view !== 'calendar' && <PeriodPicker value={period} onChange={setPeriod} />}
        <div className="ts-quick-row">
          <select className="fi-select" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
            <option value="">All projects</option>
            {projects.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <input className="fi-input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" />
        </div>
        {activeFilters && <button type="button" className="fi-link" style={{ justifySelf: 'start' }} onClick={() => { setProject(''); setSearch(''); }}>Clear project & search</button>}
      </div>

      {summary && (
        <div className="ts-totals">
          <div className="ts-total"><small>Total · {periodLabel(period)}</small><b>{summary.grand_total}</b></div>
          <div className="ts-total"><small>Entries</small><b>{summary.entries}</b></div>
          <div className="ts-total"><small>Projects</small><b>{summary.projects.length}</b></div>
          <div className="ts-total"><small>Days logged</small><b>{new Set(rows.map((r) => r.date)).size}</b></div>
        </div>
      )}

      <div className="ts-views" role="tablist" aria-label="View">
        {VIEWS.map(([key, label, icon]) => (
          <button key={key} type="button" role="tab" aria-selected={view === key} className="ts-view" onClick={() => chooseView(key)}>
            <Icon name={icon} size={16} /> {label}
          </button>
        ))}
      </div>

      {loading && !rows.length ? <div className="fi-empty">Loading…</div> : (view !== 'calendar' && rows.length === 0) ? (
        <div className="fi-card fi-empty">No time logged {activeFilters ? 'for these filters' : 'in this period'}. <Link to="/timesheet/add" className="fi-link">Add time</Link></div>
      ) : view === 'table' ? (
        <TableView rows={rows} total={summary?.grand_total || ''} onEdit={setEditing} />
      ) : view === 'kanban' ? (
        <KanbanView rows={rows} onEdit={setEditing} />
      ) : (
        <CalendarView rows={rows} month={period.month} year={period.year} onMonth={moveMonth} onEdit={setEditing} onPdf={pdfFor} />
      )}
      {count > rows.length && <div className="fi-muted">Showing the first {rows.length} of {count}. Narrow the filters to see the rest.</div>}

      <Sheet open={!!editing} title="Edit entry" onClose={() => setEditing(null)}>
        {editing && (
          <div className="ts fi-stack">
            <EntryForm entry={editing} projects={projects} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); setMsg('Saved'); load(); }} />
            <button type="button" className="fi-btn fi-btn-danger" onClick={() => remove(editing)}><Icon name="trash" size={15} /> Delete entry</button>
          </div>
        )}
      </Sheet>
    </div>
  );
}

/* ── Paste & convert ── */

const SAMPLE = `| Project | Date | Task Description | Time Spent | Employee | Column 1 | Column 2 |
|---|---|---|---|---|---|---|
| Website Revamp | 12/1/2026 | Set up the project repo and CI pipeline&#x20; | 2 hr 00 min | Vasi | | |
| Website Revamp | 12/2/2026 | Built the login page &amp; password reset flow | 3 hr 30 min | Vasi | | |
| Mobile App | 12/2/2026 | Reviewed pull requests and updated the release checklist | 1 hr 15 min | Vasi | | |
| Mobile App | 12/4/2026 | Fixed crash on Android 14 when opening the camera | 2 hr 15 min | Vasi | | |`;

export function TimesheetPastePage() {
  const now = new Date();
  const [projectName, setProjectName] = useState('');
  const [period, setPeriod] = useState({ period: 'month', month: now.getMonth() + 1, year: now.getFullYear(), quick: 'month' });
  const [text, setText] = useState('');
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const body = (extra = {}) => ({ text, project_name: projectName, ...periodParams(period), ...extra });
  const periodOk = period.period !== 'range' || (period.date_from && period.date_to && period.date_to >= period.date_from);
  const periodError = period.period === 'range' && period.date_from && period.date_to && period.date_to < period.date_from ? 'The To date is before the From date.' : '';

  // Live preview while typing/pasting.
  useEffect(() => {
    setMsg('');
    if (!text.trim() || !periodOk) { setPreview(null); return undefined; }
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true); setError('');
      try { const p = await ts.preview(body()); if (!cancelled) setPreview(p); }
      catch (err) { if (!cancelled) { setPreview(null); setError(getErrorMessage(err)); } }
      finally { if (!cancelled) setLoading(false); }
    }, 400);
    return () => { cancelled = true; clearTimeout(t); };
  }, [text, projectName, JSON.stringify(periodParams(period))]); // eslint-disable-line react-hooks/exhaustive-deps

  const errorLines = preview ? new Set(preview.errors.map((e) => e.line)).size : 0;
  const ready = preview && preview.entries.length > 0;

  const pdf = async (skip) => {
    setBusy('pdf'); setError(''); setMsg('');
    try { await downloadPdf(`${TS}/pdf/`, { method: 'POST', body: body({ skip_invalid: skip }) }, 'Timesheet.pdf'); setMsg('PDF downloaded'); }
    catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };
  const save = async (skip) => {
    setBusy('save'); setError(''); setMsg('');
    try {
      const r = await ts.importPaste(body({ skip_invalid: skip }));
      setMsg(`Saved ${r.imported} entr${r.imported === 1 ? 'y' : 'ies'} (${r.duration}) to your timesheet${r.duplicates_skipped ? ` · ${r.duplicates_skipped} already there, skipped` : ''}${r.invalid_skipped ? ` · ${r.invalid_skipped} invalid row(s) skipped` : ''}.`);
    } catch (err) { setError(getErrorMessage(err)); }
    finally { setBusy(''); }
  };
  const reset = () => { setText(''); setProjectName(''); setPreview(null); setError(''); setMsg(''); };

  const multi = preview && !preview.single_project;
  return (
    <div className="fi ts fi-stack">
      <div className="fi-head" style={{ marginBottom: 0 }}>
        <div><h1 className="fi-title">Paste timesheet → PDF</h1><p className="fi-sub">Paste a table from Excel, Google Sheets, CSV or Markdown. Check the preview, then download or save it.</p></div>
        <Link to="/timesheet" className="fi-btn fi-btn-sm"><Icon name="arrowLeft" size={15} /> Timesheet</Link>
      </div>

      <div className="fi-card fi-stack">
        <Field label="Project name" hint="Shown at the top when there is one project. Also fills rows with an empty Project.">
          <input className="fi-input" value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="Optional" />
        </Field>
        <div className="fi-field"><span className="fi-label">Report period</span><PeriodPicker value={period} onChange={setPeriod} /></div>
        {periodError && <div className="fi-error">{periodError}</div>}
        <Field label="Timesheet data" hint="Columns: Project, Date (M/D/YYYY), Task Description, Time Spent (2 hr 00 min), Employee. Extra columns are ignored.">
          <textarea className="fi-textarea" style={{ minHeight: 200, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13 }} value={text}
            onChange={(e) => setText(e.target.value)} placeholder="Paste here…" spellCheck={false} />
        </Field>
        <div className="fi-row">
          <button type="button" className="fi-btn fi-btn-primary" disabled={!ready || errorLines > 0 || !!busy} onClick={() => pdf(false)}>
            <Icon name="download" size={16} /> {busy === 'pdf' ? 'Making PDF…' : 'Download PDF'}
          </button>
          <button type="button" className="fi-btn fi-btn-dark" disabled={!ready || errorLines > 0 || !!busy} onClick={() => save(false)}>
            <Icon name="plus" size={16} /> {busy === 'save' ? 'Saving…' : 'Save to my timesheet'}
          </button>
          <button type="button" className="fi-btn" onClick={reset} disabled={!!busy}>Reset</button>
          {!text && <button type="button" className="fi-link" onClick={() => setText(SAMPLE)}>Try sample data</button>}
        </div>
      </div>

      {error && <div className="fi-error">{error}</div>}
      {msg && <div className="fi-ok-msg">{msg} {msg.startsWith('Saved') && <Link to="/timesheet" className="fi-link">Open timesheet</Link>}</div>}
      {loading && !preview && <div className="fi-empty">Reading…</div>}

      {preview && (
        <div className="fi-stack">
          {preview.errors.length > 0 && (
            <div className="ts-err" role="alert">
              <strong>{errorLines} row{errorLines === 1 ? '' : 's'} need fixing</strong>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {preview.errors.slice(0, 30).map((e, i) => <li key={i}>Line {e.line}: {e.message}</li>)}
              </ul>
              {preview.errors.length > 30 && <span>…and {preview.errors.length - 30} more.</span>}
              {ready && (
                <div className="fi-row" style={{ marginTop: 6 }}>
                  <button type="button" className="fi-btn fi-btn-sm" disabled={!!busy} onClick={() => pdf(true)}>PDF without those rows</button>
                  <button type="button" className="fi-btn fi-btn-sm" disabled={!!busy} onClick={() => save(true)}>Save only valid rows</button>
                </div>
              )}
            </div>
          )}
          {preview.outside_period > 0 && (
            <div className="fi-card fi-muted" style={{ padding: 10 }}>{preview.outside_period} row{preview.outside_period === 1 ? ' is' : 's are'} outside {preview.period.label} and not included.</div>
          )}

          <div className="ts-totals">
            <div className="ts-total"><small>Grand total</small><b>{preview.grand_total}</b></div>
            <div className="ts-total"><small>Entries</small><b>{preview.entries.length}</b></div>
            <div className="ts-total"><small>{multi ? 'Projects' : 'Project'}</small><b style={{ fontSize: 15, overflowWrap: 'anywhere' }}>{multi ? preview.projects.length : (preview.project_name || '—')}</b></div>
            <div className="ts-total"><small>Period</small><b style={{ fontSize: 15 }}>{preview.period.label}</b></div>
          </div>

          {preview.entries.length > 0 && (
            <>
              <div className="ts-table-wrap">
                <table className="ts-table">
                  <thead><tr><th>Date</th>{multi && <th>Project</th>}<th>Task Description</th><th className="ts-num">Time Spent</th>{preview.show_employee && <th>Employee</th>}</tr></thead>
                  <tbody>
                    {preview.entries.map((e, i) => (
                      <tr key={i}><td style={{ whiteSpace: 'nowrap' }}>{e.date}</td>{multi && <td>{e.project}</td>}<td>{e.description}</td><td className="ts-num">{e.duration}</td>{preview.show_employee && <td>{e.employee}</td>}</tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td colSpan={multi ? 3 : 2}>Grand total</td><td className="ts-num">{preview.grand_total}</td>{preview.show_employee && <td />}</tr></tfoot>
                </table>
              </div>
              <div className="ts-cards">
                {preview.entries.map((e, i) => (
                  <div key={i} className="ts-entry">
                    <span><strong style={{ color: '#1B2A4A' }}>{e.date}</strong>{multi && <span className="ts-proj" style={{ marginLeft: 8 }}>{e.project}</span>}</span>
                    <span className="ts-entry-time">{e.duration}</span>
                    <span className="ts-entry-desc">{e.description}</span>
                    {e.employee && <span className="fi-muted" style={{ gridColumn: '1 / -1' }}>{e.employee}</span>}
                  </div>
                ))}
              </div>
              {multi && (
                <div className="fi-card">
                  <h2 className="fi-h2">Project-wise summary</h2>
                  {preview.project_totals.map((t) => (
                    <div key={t.project} className="fi-row" style={{ justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed #E2E8F0' }}>
                      <span style={{ overflowWrap: 'anywhere' }}>{t.project} <span className="fi-muted">({t.entries})</span></span><strong>{t.duration}</strong>
                    </div>
                  ))}
                  <div className="fi-row" style={{ justifyContent: 'space-between', paddingTop: 8 }}><strong>Grand total</strong><strong>{preview.grand_total}</strong></div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
