import { useState } from 'react';
import { apiRequest, getErrorMessage } from '../api/client';
import { Icon } from '../components/Icons';
import { T } from '../theme';

const field = {
  width: '100%', padding: '12px 14px', borderRadius: 12, border: `1px solid ${T.border}`, fontSize: 15,
  fontFamily: 'inherit', minWidth: 0, boxSizing: 'border-box',
};
const labelStyle = { display: 'grid', gap: 6, fontSize: 13, fontWeight: 700, color: T.navy };

/** Admin: add a new person with a starting password and the modules they can use. */
export default function AddPersonForm({ modules, onCreated, onCancel }) {
  const [form, setForm] = useState({ full_name: '', email: '', password: '', modules: [], is_admin: false });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggle = (key) => set('modules', form.modules.includes(key) ? form.modules.filter((m) => m !== key) : [...form.modules, key]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const user = await apiRequest('/auth/users/', { method: 'POST', body: form });
      onCreated(user);
    } catch (err) { setError(getErrorMessage(err)); }
    finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} style={{ background: T.white, border: `1.5px solid ${T.gold}`, borderRadius: 16, padding: 16, display: 'grid', gap: 12, marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong style={{ color: T.navy, fontSize: 16 }}>Add a person</strong>
        <button type="button" onClick={onCancel} aria-label="Close" style={{ border: 0, background: 'transparent', cursor: 'pointer', color: T.slateLight, padding: 6 }}>
          <Icon name="x" size={18} />
        </button>
      </div>

      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <label style={labelStyle}>Full name
          <input style={field} value={form.full_name} onChange={(e) => set('full_name', e.target.value)} placeholder="e.g. Sara Khan" autoComplete="off" />
        </label>
        <label style={labelStyle}>Email (used to sign in)
          <input style={field} type="email" required value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="name@example.com" autoComplete="off" />
        </label>
      </div>

      <label style={labelStyle}>Starting password
        <div style={{ display: 'flex', gap: 8 }}>
          <input style={field} type={show ? 'text' : 'password'} required minLength={8} value={form.password}
            onChange={(e) => set('password', e.target.value)} placeholder="At least 8 characters, not too common" autoComplete="new-password" />
          <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}
            style={{ minWidth: 48, borderRadius: 12, border: `1px solid ${T.border}`, background: show ? T.goldLight : T.white, cursor: 'pointer', color: T.navy }}>
            <Icon name="eye" size={18} />
          </button>
        </div>
        <span style={{ fontSize: 12, fontWeight: 400, color: T.slateLight }}>Share it with them privately. They can change it after signing in.</span>
      </label>

      <div style={{ display: 'grid', gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: T.navy }}>Modules they can use</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {modules.map((m) => {
            const on = form.is_admin || form.modules.includes(m.key);
            return (
              <button key={m.key} type="button" disabled={form.is_admin} onClick={() => toggle(m.key)} aria-pressed={on}
                style={{ minHeight: 40, padding: '8px 14px', borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: form.is_admin ? 'default' : 'pointer',
                  border: `1.5px solid ${on ? T.success : T.border}`, background: on ? T.successBg : T.white, color: on ? T.success : T.slateLight,
                  display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'inherit' }}>
                {on && <Icon name="check" size={14} />}{m.label}
              </button>
            );
          })}
        </div>
      </div>

      <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 14, color: T.navy, cursor: 'pointer' }}>
        <input type="checkbox" checked={form.is_admin} onChange={(e) => set('is_admin', e.target.checked)} style={{ width: 20, height: 20 }} />
        Make admin (all modules, can add people) — superadmin only
      </label>

      {error && <div style={{ padding: '10px 12px', borderRadius: 10, background: T.errorBg, color: T.error, fontSize: 13 }}>{error}</div>}

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button type="button" onClick={onCancel}
          style={{ minHeight: 44, padding: '0 18px', borderRadius: 12, border: `1px solid ${T.border}`, background: T.white, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
          Cancel
        </button>
        <button type="submit" disabled={busy}
          style={{ minHeight: 44, padding: '0 18px', borderRadius: 12, border: 0, background: T.navy, color: '#fff', fontWeight: 800, cursor: 'pointer',
            fontFamily: 'inherit', opacity: busy ? 0.6 : 1, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Icon name="plus" size={16} />{busy ? 'Adding…' : 'Add person'}
        </button>
      </div>
    </form>
  );
}
