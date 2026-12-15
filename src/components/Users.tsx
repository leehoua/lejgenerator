// Admin only: everyone's accounts, their usernames, roles and status, password resets and removal.
import { useEffect, useState } from 'react';
import { api, formatDate, type User } from '../api';
import { useAuth } from '../auth';
import { Page, Section, Status } from './ui';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const USERNAME_RULE = /^[A-Za-z0-9_.-]{3,32}$/;

function UserRow({ u, self, onChanged, onError }: { u: User; self: boolean; onChanged: (updated?: User) => void; onError: (m: string) => void }) {
  /** Which inline form is open in the actions cell. */
  const [mode, setMode] = useState<'reset' | 'rename' | null>(null);
  const [password, setPassword] = useState('');
  const [newName, setNewName] = useState(u.username);
  const [done, setDone] = useState('');

  const update = async (changes: Parameters<typeof api.updateUser>[1]) => {
    try {
      onChanged(await api.updateUser(u.id, changes));
      return true;
    } catch (e) {
      onError(message(e));
      return false;
    }
  };

  const changeStatus = async (disabled: boolean) => {
    if (disabled && !confirm(`Disable “${u.username}”? They'll be logged out and can't log in until you enable the account again.`)) return;
    await update({ disabled });
  };

  const rename = async () => {
    if (await update({ username: newName.trim() })) setMode(null);
  };

  const reset = async () => {
    try {
      await api.resetPassword(u.id, password);
      setMode(null);
      setPassword('');
      setDone(self ? 'Password changed.' : 'Password reset. They must choose a new one at their next log in.');
    } catch (e) {
      onError(message(e));
    }
  };

  const remove = async () => {
    if (!confirm(`Delete the account “${u.username}”? They won't be able to log in. Saved data stays.`)) return;
    try {
      await api.deleteUser(u.id);
      onChanged();
    } catch (e) {
      onError(message(e));
    }
  };

  const nameOk = USERNAME_RULE.test(newName.trim()) && newName.trim() !== u.username;

  return (
    <tr className={u.disabled ? 'is-disabled' : undefined}>
      <td className="strong">
        <span className="user-name">{u.username}</span>
        {self && <span className="tag">You</span>}
        {u.mustChangePassword && <span className="tag tag-warn">Must change password</span>}
        {done && <span className="row-note">{done}</span>}
      </td>
      <td>
        <select value={u.role} onChange={(e) => update({ role: e.target.value as User['role'] })} disabled={self} aria-label={`Role for ${u.username}`} title={self ? "You can't change your own role" : undefined}>
          <option value="user">User</option>
          <option value="admin">Admin</option>
        </select>
      </td>
      <td>
        <select
          className={u.disabled ? 'status-disabled' : undefined}
          value={u.disabled ? 'disabled' : 'active'}
          onChange={(e) => changeStatus(e.target.value === 'disabled')}
          disabled={self}
          aria-label={`Status for ${u.username}`}
          title={self ? "You can't disable your own account" : undefined}
        >
          <option value="active">Active</option>
          <option value="disabled">Disabled</option>
        </select>
      </td>
      <td className="muted">{formatDate(u.created_at)}</td>
      <td className="actions">
        {mode === 'reset' ? (
          <span className="reset-row">
            <input className="text" type="password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label={`New password for ${u.username}`} autoFocus autoComplete="new-password" />
            <button type="button" className="btn btn-primary btn-sm" onClick={reset} disabled={password.length < 8}>
              Save
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setMode(null); setPassword(''); }}>
              Cancel
            </button>
          </span>
        ) : mode === 'rename' ? (
          <span className="reset-row">
            <input
              className="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && nameOk) rename();
                if (e.key === 'Escape') setMode(null);
              }}
              aria-label={`New username for ${u.username}`}
              autoFocus
              autoComplete="off"
              spellCheck={false}
            />
            <button type="button" className="btn btn-primary btn-sm" onClick={rename} disabled={!nameOk}>
              Save
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMode(null)}>
              Cancel
            </button>
          </span>
        ) : (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setMode('rename'); setNewName(u.username); setDone(''); }}>
              Rename
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setMode('reset'); setDone(''); }}>
              Reset password
            </button>
            {!self && (
              <button type="button" className="btn btn-danger btn-sm" onClick={remove}>
                Delete
              </button>
            )}
          </>
        )}
        {mode === 'rename' && <span className="row-note">3–32 letters, numbers, dots, dashes or underscores. They log in with the new name from now on.</span>}
      </td>
    </tr>
  );
}

export function Users() {
  const { user, setUser } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState('');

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

  const changed = (updated?: User) => {
    // Renaming yourself updates the name shown in the sidebar too.
    if (updated && updated.id === user?.id) setUser(updated);
    load();
  };

  const disabledCount = users.filter((u) => u.disabled).length;

  return (
    <Page
      title="Users"
      description="Everyone who can log in. New sign-ups are users; make someone an admin to let them manage data files, Lav-Xuj and accounts. A disabled account can't log in until you make it active again."
    >
      <Section>
        <Status kind="error">{error}</Status>
        {disabledCount > 0 && <p className="hint">{users.length} accounts, {disabledCount} disabled.</p>}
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
              {users.map((u) => (
                <UserRow key={`${u.id}-${u.role}-${u.disabled}-${u.username}`} u={u} self={u.id === user?.id} onChanged={changed} onError={setError} />
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </Page>
  );
}
