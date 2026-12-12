// Admin only: everyone's accounts, their roles, password resets and removal.
import { useEffect, useState } from 'react';
import { api, formatDate, type User } from '../api';
import { useAuth } from '../auth';
import { Page, Section, Status } from './ui';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function UserRow({ u, self, onChanged, onError }: { u: User; self: boolean; onChanged: () => void; onError: (m: string) => void }) {
  const [resetting, setResetting] = useState(false);
  const [password, setPassword] = useState('');
  const [done, setDone] = useState('');

  const changeRole = async (role: User['role']) => {
    try {
      await api.setRole(u.id, role);
      onChanged();
    } catch (e) {
      onError(message(e));
    }
  };

  const reset = async () => {
    try {
      await api.resetPassword(u.id, password);
      setResetting(false);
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

  return (
    <tr>
      <td className="strong">
        {u.username}
        {self && <span className="tag">You</span>}
        {u.mustChangePassword && <span className="tag tag-warn">Must change password</span>}
        {done && <span className="row-note">{done}</span>}
      </td>
      <td>
        <select value={u.role} onChange={(e) => changeRole(e.target.value as User['role'])} disabled={self} aria-label={`Role for ${u.username}`} title={self ? "You can't change your own role" : undefined}>
          <option value="user">User</option>
          <option value="admin">Admin</option>
        </select>
      </td>
      <td className="muted">{formatDate(u.created_at)}</td>
      <td className="actions">
        {resetting ? (
          <span className="reset-row">
            <input className="text" type="password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label={`New password for ${u.username}`} autoFocus autoComplete="new-password" />
            <button type="button" className="btn btn-primary btn-sm" onClick={reset} disabled={password.length < 8}>
              Save
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setResetting(false); setPassword(''); }}>
              Cancel
            </button>
          </span>
        ) : (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setResetting(true); setDone(''); }}>
              Reset password
            </button>
            {!self && (
              <button type="button" className="btn btn-danger btn-sm" onClick={remove}>
                Delete
              </button>
            )}
          </>
        )}
      </td>
    </tr>
  );
}

export function Users() {
  const { user } = useAuth();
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

  return (
    <Page title="Users" description="Everyone who can log in. New sign-ups are users; make someone an admin to let them manage data files, Lav-Xuj and accounts.">
      <Section>
        <Status kind="error">{error}</Status>
        <div className="table-wrap">
          <table className="users-table">
            <thead>
              <tr>
                <th>Username</th>
                <th>Role</th>
                <th>Joined</th>
                <th>
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <UserRow key={`${u.id}-${u.role}`} u={u} self={u.id === user?.id} onChanged={load} onError={setError} />
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </Page>
  );
}
