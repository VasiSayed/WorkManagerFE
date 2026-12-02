import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, authFetch, getErrorMessage, normalizeList } from '../../api/client';
import { Icon } from '../../components/Icons';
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

/** Fetch a PDF (needs the login token) and save it with the server's file name. */
async function downloadPdf(path, options, fallbackName) {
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
  const a = document.createElement('a');
  a.href = url;
  a.download = match ? match[1] : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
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

/* ── Main timesheet page ── */

export function TimesheetPage() {
  const now = new Date();
  const [period, setPeriod] = useState({ period: 'month', month: now.getMonth() + 1, year: now.getFullYear(), quick: 'this' });
  const [project, setProject] = useState('');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [next, setNext] = useState(null);
  const [summary, setSummary] = useState(null);
  const [projects, setProjects] = useState([]);
  const [showAdd, setShowAdd] = useState(() => store('ts_show_add') !== 'no');
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => { const t = setTimeout(() => setTerm(search.trim()), 300); return () => clearTimeout(t); }, [search]);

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
      const [list, sum, names] = await Promise.all([ts.list({ ...params, page_size: 100 }), ts.summary(params), ts.projects()]);
      setRows(normalizeList(list)); setCount(list.count ?? 0); setNext(list.next); setSummary(sum); setProjects(names);
    } catch (err) { setError(getErrorMessage(err)); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMore = async () => {
    const url = new URL(next);
    const page = await apiRequest(`${url.pathname.replace(/^.*?\/api/, '')}${url.search}`);
    setRows((r) => [...r, ...normalizeList(page)]); setNext(page.next);
  };

  const exportPdf = async () => {
    setExporting(true); setError('');
    try {
      const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
      await downloadPdf(`${TS}/entries/export/?${q}`, {}, 'Timesheet.pdf');
    } catch (err) { setError(err.message); }
    finally { setExporting(false); }
  };

  const remove = async (row) => {
    if (!window.confirm(`Delete this entry (${row.date_display}, ${row.duration_display})?`)) return;
    try { await ts.remove(row.id); setMsg('Entry deleted'); await load(); } catch (err) { setError(getErrorMessage(err)); }
  };

  const byDay = useMemo(() => {
    const groups = [];
    rows.forEach((r) => {
      const last = groups[groups.length - 1];
      if (last && last.date === r.date) last.rows.push(r); else groups.push({ date: r.date, rows: [r] });
    });
    return groups;
  }, [rows]);

  const toggleAdd = () => { setShowAdd((v) => { store('ts_show_add', v ? 'no' : 'yes'); return !v; }); };
  const activeFilters = Boolean(project || term);

  return (
    <div className="fi ts fi-stack">
      <div className="fi-head" style={{ marginBottom: 0 }}>
        <div><h1 className="fi-title">Timesheet</h1><p className="fi-sub">Log your hours by project. Export exactly what you filter.</p></div>
        <div className="fi-row">
          <Link to="/timesheet/paste" className="fi-btn fi-btn-sm"><Icon name="clipboard" size={15} /> Paste & PDF</Link>
          <button type="button" className="fi-btn fi-btn-sm fi-btn-primary" onClick={exportPdf} disabled={exporting || !count}>
            <Icon name="download" size={15} /> {exporting ? 'Making PDF…' : 'Export PDF'}
          </button>
        </div>
      </div>
      {error && <div className="fi-error">{error}</div>}
      {msg && <div className="fi-ok-msg">{msg}</div>}

      <div className="fi-card">
        <button type="button" className="fi-row" onClick={toggleAdd} style={{ width: '100%', justifyContent: 'space-between', border: 0, background: 'none', padding: 0, cursor: 'pointer', font: 'inherit' }} aria-expanded={showAdd}>
          <strong style={{ color: '#1B2A4A', fontSize: 15 }}><Icon name="plus" size={15} /> Add time</strong>
          <span className="fi-muted">{showAdd ? 'Hide' : 'Show'}</span>
        </button>
        {showAdd && <div style={{ marginTop: 12 }}><EntryForm projects={projects} onSaved={(e) => { setMsg(`Added ${e.duration_display} on ${e.date_display}`); load(); }} /></div>}
      </div>

      <div className="fi-card fi-stack" style={{ gap: 10 }}>
        <PeriodPicker value={period} onChange={setPeriod} />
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
        <>
          <div className="ts-totals">
            <div className="ts-total"><small>Total · {periodLabel(period)}</small><b>{summary.grand_total}</b></div>
            <div className="ts-total"><small>Entries</small><b>{summary.entries}</b></div>
            <div className="ts-total"><small>Projects</small><b>{summary.projects.length}</b></div>
            <div className="ts-total"><small>Days logged</small><b>{byDay.length}{next ? '+' : ''}</b></div>
          </div>
          {summary.projects.length > 1 && (
            <div className="fi-chips" role="group" aria-label="Project totals">
              {summary.projects.map((p) => (
                <button key={p.project} type="button" className="fi-chip" aria-pressed={project === p.project} onClick={() => setProject(project === p.project ? '' : p.project)}>
                  {p.project} · {p.duration}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {loading && !rows.length ? <div className="fi-empty">Loading…</div> : rows.length === 0 ? (
        <div className="fi-card fi-empty">No time logged {activeFilters ? 'for these filters' : 'in this period'}. Add an entry above, or paste a timesheet.</div>
      ) : (
        <div>
          {byDay.map((day) => (
            <div key={day.date}>
              <div className="ts-day">
                <strong>{weekday(day.date)}, {day.rows[0].date_display}</strong>
                <span className="fi-muted">{fmt(day.rows.reduce((s, r) => s + r.minutes, 0))}</span>
              </div>
              {day.rows.map((r) => (editing === r.id ? (
                <div key={r.id} className="fi-card" style={{ marginTop: 8 }}>
                  <EntryForm entry={r} projects={projects} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); setMsg('Saved'); load(); }} />
                </div>
              ) : (
                <div key={r.id} className="ts-entry">
                  <span style={{ minWidth: 0 }}>
                    <span className="ts-proj">{r.project}</span>
                    {r.employee && <span className="fi-muted" style={{ marginLeft: 8 }}>{r.employee}</span>}
                  </span>
                  <span className="ts-entry-time">{r.duration_display}</span>
                  <span className="ts-entry-desc">{r.description}</span>
                  <span className="fi-row" style={{ gridColumn: '1 / -1', justifyContent: 'flex-end' }}>
                    <button type="button" className="fi-btn fi-btn-sm" onClick={() => setEditing(r.id)}><Icon name="edit" size={14} /> Edit</button>
                    <button type="button" className="fi-btn fi-btn-sm fi-btn-danger" onClick={() => remove(r)}><Icon name="trash" size={14} /></button>
                  </span>
                </div>
              )))}
            </div>
          ))}
          {next && <button type="button" className="fi-btn fi-btn-block" style={{ marginTop: 12 }} onClick={loadMore}>Show more ({count - rows.length} more)</button>}
        </div>
      )}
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
