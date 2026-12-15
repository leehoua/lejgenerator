// Admin only: everyone's accounts. Each row opens an Edit window for the username, role,
// status (active or disabled) and password; Delete removes the account.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, formatDate, type User } from '../api';
import { useAuth } from '../auth';
import { Page, Section, Status } from './ui';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const USERNAME_RULE = /^[A-Za-z0-9_.-]{3,32}$/;

/** The Edit window for one account. */
function EditUserDialog({ user, self, onClose, onSaved }: { user: User | null; self: boolean; onClose: () => void; onSaved: (updated: User, note: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<User['role']>('user');
  const [disabled, setDisabled] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Open with the account's current values; the native dialog handles focus and Escape.
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (user && !d.open) {
      setUsername(user.username);
      setRole(user.role);
      setDisabled(user.disabled);
      setPassword('');
      setError('');
      d.showModal();
    } else if (!user && d.open) d.close();
  }, [user]);

  // An error from the last Save goes away as soon as you change something.
  useEffect(() => setError(''), [username, role, disabled, password]);

  if (!user) return <dialog ref={ref} className="modal modal-narrow" onClose={onClose} />;

  const name = username.trim();
  const changes: Parameters<typeof api.updateUser>[1] = {};
  if (name !== user.username) changes.username = name;
  if (role !== user.role) changes.role = role;
  if (disabled !== user.disabled) changes.disabled = disabled;
  const changed = Object.keys(changes).length > 0 || password !== '';
  const nameError = name && !USERNAME_RULE.test(name) ? '3–32 letters, numbers, dots, dashes or underscores.' : !name ? 'Enter a username.' : '';
  const passwordError = password && password.length < 8 ? 'Passwords need at least 8 characters.' : '';

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!changed || nameError || passwordError) return;
    setBusy(true);
    setError('');
    try {
      let updated = user;
      if (Object.keys(changes).length) updated = await api.updateUser(user.id, changes);
      if (password) {
        try {
          await api.resetPassword(user.id, password);
        } catch (err) {
          // The other changes are already saved: show them, and keep the window open for the password.
          if (updated !== user) onSaved(updated, '');
          throw err;
        }
        if (!self) updated = { ...updated, mustChangePassword: true };
      }
      const notes = [
        changes.username && `renamed to “${updated.username}”`,
        changes.role && `now ${changes.role === 'admin' ? 'an admin' : 'a user'}`,
        changes.disabled === true && 'disabled and logged out',
        changes.disabled === false && 'active again',
        password && (self ? 'password changed' : 'password reset (they choose a new one at their next log in)'),
      ].filter(Boolean);
      onSaved(updated, `${user.username}: ${notes.join(', ')}.`);
      onClose();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} className="modal modal-narrow" aria-labelledby="edit-user-title" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <form onSubmit={save} className="edit-user">
        <div className="modal-head">
          <h2 id="edit-user-title">Edit “{user.username}”</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="modal-form">
          <label className="field">
            <span className="label">Username</span>
            <input className="text" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" spellCheck={false} aria-invalid={!!nameError} autoFocus />
            {nameError ? <span className="field-error">{nameError}</span> : changes.username && <span className="hint">They'll log in with this name from now on.</span>}
          </label>

          <div className="two-col">
            <label className="field">
              <span className="label">Role</span>
              <select value={role} onChange={(e) => setRole(e.target.value as User['role'])} disabled={self}>
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <label className="field">
              <span className="label">Status</span>
              <select className={disabled ? 'status-disabled' : undefined} value={disabled ? 'disabled' : 'active'} onChange={(e) => setDisabled(e.target.value === 'disabled')} disabled={self}>
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
              </select>
            </label>
          </div>
          {self ? (
            <p className="hint">You can't change your own role or disable your own account.</p>
          ) : (
            changes.disabled === true && <Status kind="error">Saving logs them out, and they can't log in until you make the account active again.</Status>
          )}

          <label className="field">
            <span className="label">New password</span>
            <input className="text" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="Leave blank to keep the current one" aria-invalid={!!passwordError} />
            {passwordError ? (
              <span className="field-error">{passwordError}</span>
            ) : (
              !self && <span className="hint">If you set one, they'll have to choose their own at their next log in.</span>
            )}
          </label>

          <Status kind="error">{error}</Status>
        </div>

        <div className="modal-foot modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!changed || !!nameError || !!passwordError || busy}>
            {busy ? 'Saving …' : 'Save changes'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function Users() {
  const { user, setUser } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<User | null>(null);

  const load = async () => {
    try {
      setUsers(await api.users());
      setError('');
    } catch (e) {
      setError(message(e));
    }
  };
  useEffect(() => {
    load();
  }, []);

  const saved = (updated: User, text: string) => {
    // Editing yourself updates the name shown in the sidebar too.
    if (updated.id === user?.id) setUser(updated);
    if (text) setNote(text);
    load();
  };

  const remove = async (u: User) => {
    if (!confirm(`Delete the account “${u.username}”? They won't be able to log in. Saved data stays.`)) return;
    try {
      await api.deleteUser(u.id);
      setNote(`Deleted “${u.username}”.`);
      load();
    } catch (e) {
      setError(message(e));
    }
  };

  const disabledCount = users.filter((u) => u.disabled).length;

  return (
    <Page
      title="Users"
      description="Everyone who can log in. New sign-ups are users; make someone an admin to let them manage data files, Lav-Xuj and accounts. A disabled account can't log in until you make it active again."
    >
      <Section>
        <Status kind="error">{error}</Status>
        <Status kind="success">{note}</Status>
        {disabledCount > 0 && (
          <p className="hint">
            {users.length} accounts, {disabledCount} disabled.
          </p>
        )}
        <div className="table-wrap">
          <table className="users-table">
            <thead>
              <tr>
                <th>Username</th>
                <th>Role</th>
                <th>Status</th>
                <th>Joined</th>
                <th>
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const self = u.id === user?.id;
                return (
                  <tr key={u.id} className={u.disabled ? 'is-disabled' : undefined} onDoubleClick={() => setEditing(u)} title="Double-click to edit">
                    <td className="strong">
                      <span className="user-name">{u.username}</span>
                      {self && <span className="tag">You</span>}
                      {u.mustChangePassword && <span className="tag tag-warn">Must change password</span>}
                    </td>
                    <td>{u.role === 'admin' ? 'Admin' : 'User'}</td>
                    <td>
                      <span className={`status-badge ${u.disabled ? 'off' : 'on'}`}>{u.disabled ? 'Disabled' : 'Active'}</span>
                    </td>
                    <td className="muted">{formatDate(u.created_at)}</td>
                    <td className="actions">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(u)} aria-label={`Edit ${u.username}`}>
                        Edit
                      </button>
                      {!self && (
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(u)} aria-label={`Delete ${u.username}`}>
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
      <EditUserDialog user={editing} self={editing?.id === user?.id} onClose={() => setEditing(null)} onSaved={saved} />
    </Page>
  );
}
