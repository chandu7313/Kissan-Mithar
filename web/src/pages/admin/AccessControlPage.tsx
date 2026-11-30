import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyRound, Users, ScrollText, RotateCcw, Save, Lock, ShieldAlert, RefreshCw } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { RBAC_MODULES, RBAC_PERMISSIONS, RBAC_ROLES } from '../../rbac/catalog.js';
import { RbacAdminApi, RoleSummary, StaffMember, AccessAuditItem, apiErrorMessage } from '../../api/access.api.js';
import { useAccess } from '../../context/AccessContext.js';
import { Can } from '../../components/rbac/Can.js';

type Tab = 'users' | 'matrix' | 'audit';

const MATRIX_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'assign', 'publish', 'export'] as const;

const card: React.CSSProperties = {
  backgroundColor: 'var(--bg-card, #fff)',
  border: '1px solid var(--border-color, #e2e8f0)',
  borderRadius: 12,
  padding: '1rem',
};

const pill = (bg: string, fg: string): React.CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '2px 8px',
  borderRadius: 999,
  fontSize: '0.6875rem',
  fontWeight: 700,
  backgroundColor: bg,
  color: fg,
  whiteSpace: 'nowrap',
});

const btn = (variant: 'primary' | 'ghost' | 'danger' = 'primary'): React.CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '0.45rem 0.85rem',
  borderRadius: 8,
  fontSize: '0.8125rem',
  fontWeight: 600,
  cursor: 'pointer',
  border: variant === 'ghost' ? '1px solid #cbd5e1' : 'none',
  backgroundColor: variant === 'primary' ? '#15803d' : variant === 'danger' ? '#b91c1c' : 'transparent',
  color: variant === 'ghost' ? '#334155' : '#fff',
});

export const AccessControlPage: React.FC = () => {
  const { can, access, refresh: refreshAccess } = useAccess();
  const [tab, setTab] = useState<Tab>(can('users.view') ? 'users' : 'matrix');
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [users, setUsers] = useState<StaffMember[]>([]);
  const [audit, setAudit] = useState<AccessAuditItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [r, u, a] = await Promise.all([
        can('roles.view') ? RbacAdminApi.roles() : Promise.resolve([]),
        can('users.view') ? RbacAdminApi.users() : Promise.resolve([]),
        can('audit_logs.view') ? RbacAdminApi.audit({ limit: 150 }) : Promise.resolve([]),
      ]);
      setRoles(r);
      setUsers(u);
      setAudit(a);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load access control data'));
    } finally {
      setLoading(false);
    }
  }, [can]);

  useEffect(() => {
    void load();
  }, [load]);

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 4000);
  };

  const tabs: Array<{ id: Tab; label: string; icon: LucideIcon; show: boolean }> = [
    { id: 'users', label: 'Users & Roles', icon: Users, show: can('users.view') },
    { id: 'matrix', label: 'Permission Matrix', icon: KeyRound, show: can('roles.view') },
    { id: 'audit', label: 'Access Audit', icon: ScrollText, show: can('audit_logs.view') },
  ];

  return (
    <div style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a', margin: '0 0 0.25rem 0' }}>Users, Roles & Access</h1>
          <p style={{ margin: 0, color: '#64748b', fontSize: '0.875rem' }}>
            Signed in as <strong>{access?.roleName}</strong>. Changes are enforced by the API gateway and recorded in the access audit trail.
          </p>
        </div>
        <button type="button" style={btn('ghost')} onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', borderBottom: '1px solid #e2e8f0' }}>
        {tabs
          .filter((t) => t.show)
          .map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '0.6rem 0.9rem',
                  border: 'none',
                  borderBottom: active ? '2px solid #15803d' : '2px solid transparent',
                  background: 'transparent',
                  color: active ? '#15803d' : '#475569',
                  fontWeight: active ? 700 : 500,
                  cursor: 'pointer',
                  fontSize: '0.875rem',
                }}
              >
                <Icon size={15} /> {t.label}
              </button>
            );
          })}
      </div>

      {error && <div style={{ ...card, borderColor: '#fecaca', backgroundColor: '#fef2f2', color: '#991b1b' }}>{error}</div>}
      {notice && <div style={{ ...card, borderColor: '#bbf7d0', backgroundColor: '#f0fdf4', color: '#166534' }}>{notice}</div>}

      {tab === 'users' && can('users.view') && (
        <UsersPanel
          users={users}
          onChanged={async (msg) => {
            flash(msg);
            await load();
            await refreshAccess();
          }}
          onError={setError}
        />
      )}
      {tab === 'matrix' && can('roles.view') && (
        <MatrixPanel
          roles={roles}
          onSaved={async (msg) => {
            flash(msg);
            await load();
            await refreshAccess();
          }}
          onError={setError}
        />
      )}
      {tab === 'audit' && can('audit_logs.view') && <AuditPanel items={audit} />}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Users & roles
// ---------------------------------------------------------------------------

const UsersPanel: React.FC<{ users: StaffMember[]; onChanged: (msg: string) => Promise<void>; onError: (e: string) => void }> = ({
  users,
  onChanged,
  onError,
}) => {
  const { can } = useAccess();
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const visible = users.filter(
    (u) => !filter || `${u.name} ${u.email} ${u.roleName}`.toLowerCase().includes(filter.toLowerCase())
  );

  const changeRole = async (u: StaffMember, roleKey: string) => {
    const role = RBAC_ROLES.find((r) => r.key === roleKey);
    if (!role || roleKey === u.roleKey) return;
    if (!window.confirm(`Change ${u.name}'s role from ${u.roleName} to ${role.name}?`)) return;
    setBusy(u.id);
    try {
      await RbacAdminApi.changeUserRole(u.id, roleKey);
      await onChanged(`${u.name} is now ${role.name}.`);
    } catch (err) {
      onError(apiErrorMessage(err, 'Role change failed'));
    } finally {
      setBusy(null);
    }
  };

  const toggleActive = async (u: StaffMember) => {
    const verb = u.isActive ? 'Deactivate' : 'Reactivate';
    if (!window.confirm(`${verb} ${u.name}?`)) return;
    setBusy(u.id);
    try {
      await RbacAdminApi.setUserActive(u.id, !u.isActive);
      await onChanged(`${u.name} ${u.isActive ? 'deactivated' : 'reactivated'}.`);
    } catch (err) {
      onError(apiErrorMessage(err, `${verb} failed`));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
      <div style={{ padding: '0.75rem 1rem', display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', borderBottom: '1px solid #e2e8f0' }}>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Search staff by name, email or role"
          style={{ flex: '1 1 220px', padding: '0.5rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.875rem' }}
        />
        {!can('users.assign_role') && (
          <span style={pill('#fef3c7', '#92400e')}>
            <Lock size={11} /> Only the Founder / Super Admin can assign roles
          </span>
        )}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem' }}>
          <thead>
            <tr style={{ backgroundColor: '#f8fafc', color: '#475569', textAlign: 'left' }}>
              <th style={{ padding: '0.6rem 1rem' }}>Staff member</th>
              <th style={{ padding: '0.6rem 1rem' }}>Account</th>
              <th style={{ padding: '0.6rem 1rem' }}>Role</th>
              <th style={{ padding: '0.6rem 1rem' }}>Status</th>
              <th style={{ padding: '0.6rem 1rem' }} />
            </tr>
          </thead>
          <tbody>
            {visible.map((u) => {
              const roleOptions = RBAC_ROLES.filter((r) => r.accountType === u.accountType);
              const founderTarget = u.roleKey === 'SUPER_ADMIN';
              const canEditRole = can('users.assign_role') && !u.isSelf;
              const canToggle = can('users.disable') && !u.isSelf && (!founderTarget || can('users.assign_role'));
              return (
                <tr key={u.id} style={{ borderTop: '1px solid #f1f5f9', opacity: u.isActive ? 1 : 0.6 }}>
                  <td style={{ padding: '0.6rem 1rem' }}>
                    <div style={{ fontWeight: 600, color: '#0f172a' }}>
                      {u.name} {u.isSelf && <span style={pill('#e0f2fe', '#075985')}>You</span>}
                    </div>
                    <div style={{ color: '#64748b' }}>{u.email ?? '—'}</div>
                  </td>
                  <td style={{ padding: '0.6rem 1rem' }}>{u.accountType === 'EXPERT' ? 'Expert' : 'Admin'}</td>
                  <td style={{ padding: '0.6rem 1rem' }}>
                    {canEditRole ? (
                      <select
                        value={u.roleKey}
                        disabled={busy === u.id || roleOptions.length < 2}
                        onChange={(e) => void changeRole(u, e.target.value)}
                        style={{ padding: '0.35rem 0.5rem', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8125rem', maxWidth: 230 }}
                        aria-label={`Role for ${u.name}`}
                      >
                        {roleOptions.map((r) => (
                          <option key={r.key} value={r.key}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span style={pill(founderTarget ? '#fef3c7' : '#f1f5f9', founderTarget ? '#92400e' : '#334155')}>{u.roleName}</span>
                    )}
                  </td>
                  <td style={{ padding: '0.6rem 1rem' }}>
                    <span style={u.isActive ? pill('#dcfce7', '#166534') : pill('#fee2e2', '#991b1b')}>{u.isActive ? 'Active' : 'Deactivated'}</span>
                  </td>
                  <td style={{ padding: '0.6rem 1rem', textAlign: 'right' }}>
                    {canToggle && (
                      <button type="button" style={btn(u.isActive ? 'danger' : 'primary')} disabled={busy === u.id} onClick={() => void toggleActive(u)}>
                        {u.isActive ? 'Deactivate' : 'Reactivate'}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={5} style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>
                  No staff accounts found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Permission matrix
// ---------------------------------------------------------------------------

const MatrixPanel: React.FC<{ roles: RoleSummary[]; onSaved: (msg: string) => Promise<void>; onError: (e: string) => void }> = ({
  roles,
  onSaved,
  onError,
}) => {
  const { can } = useAccess();
  const [roleKey, setRoleKey] = useState<string>(roles[1]?.key ?? roles[0]?.key ?? 'SYSTEM_ADMIN');
  const role = roles.find((r) => r.key === roleKey) ?? roles[0];
  const [draft, setDraft] = useState<Set<string>>(new Set(role?.permissions ?? []));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(new Set(role?.permissions ?? []));
  }, [role?.key, role?.permissions]);

  const editable = useMemo(() => new Set(role?.editablePermissions ?? []), [role]);
  const dirty = useMemo(() => {
    const before = new Set(role?.permissions ?? []);
    if (before.size !== draft.size) return true;
    for (const p of draft) if (!before.has(p)) return true;
    return false;
  }, [draft, role]);

  if (!role) return <div style={card}>No roles available.</div>;

  const toggle = (key: string) => {
    if (!editable.has(key)) return;
    setDraft((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await RbacAdminApi.setRolePermissions(role.key, [...draft]);
      await onSaved(`${role.name}: +${res.added.length} / −${res.removed.length} permissions saved.`);
    } catch (err) {
      onError(apiErrorMessage(err, 'Saving permissions failed'));
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!window.confirm(`Reset ${role.name} to the default permission set?`)) return;
    setSaving(true);
    try {
      await RbacAdminApi.resetRole(role.key);
      await onSaved(`${role.name} restored to defaults.`);
    } catch (err) {
      onError(apiErrorMessage(err, 'Reset failed'));
    } finally {
      setSaving(false);
    }
  };

  const groups = [...new Set(RBAC_MODULES.map((m) => m.group))];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {roles.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => setRoleKey(r.key)}
            style={{
              ...pill(r.key === role.key ? '#15803d' : '#f1f5f9', r.key === role.key ? '#fff' : '#334155'),
              padding: '0.4rem 0.75rem',
              fontSize: '0.75rem',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            {r.immutable && <Lock size={11} />} {r.name} · {r.activeMemberCount}
          </button>
        ))}
      </div>

      <div style={{ ...card, display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800, color: '#0f172a' }}>{role.name}</div>
          <div style={{ color: '#64748b', fontSize: '0.8125rem' }}>{role.description}</div>
          <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span style={pill('#f1f5f9', '#334155')}>{draft.size} permissions</span>
            <span style={pill(role.permissionSource === 'database' ? '#e0e7ff' : '#f1f5f9', '#3730a3')}>
              {role.permissionSource === 'database' ? 'Customised' : 'Catalog defaults'}
            </span>
            {role.immutable && (
              <span style={pill('#fef3c7', '#92400e')}>
                <Lock size={11} /> Immutable — always full access
              </span>
            )}
          </div>
        </div>
        <Can permission="permissions.manage">
          {!role.immutable && (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" style={btn('ghost')} onClick={() => void reset()} disabled={saving}>
                <RotateCcw size={14} /> Reset to defaults
              </button>
              <button type="button" style={{ ...btn('primary'), opacity: dirty ? 1 : 0.5 }} onClick={() => void save()} disabled={!dirty || saving}>
                <Save size={14} /> {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          )}
        </Can>
      </div>

      {!can('permissions.manage') && (
        <div style={{ ...card, display: 'flex', gap: 8, alignItems: 'center', color: '#92400e', backgroundColor: '#fffbeb', borderColor: '#fde68a' }}>
          <ShieldAlert size={16} /> Read-only view. Only the Founder / Super Admin can grant or revoke permissions.
        </div>
      )}

      {groups.map((group) => (
        <div key={group} style={{ ...card, padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '0.6rem 1rem', backgroundColor: '#f8fafc', fontWeight: 700, color: '#334155', fontSize: '0.8125rem' }}>{group}</div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', minWidth: 760 }}>
              <thead>
                <tr style={{ color: '#64748b', textAlign: 'center' }}>
                  <th style={{ padding: '0.5rem 1rem', textAlign: 'left', width: 200 }}>Module</th>
                  {MATRIX_ACTIONS.map((a) => (
                    <th key={a} style={{ padding: '0.5rem 0.25rem', textTransform: 'capitalize', fontWeight: 600 }}>
                      {a}
                    </th>
                  ))}
                  <th style={{ padding: '0.5rem 1rem', textAlign: 'left' }}>Other</th>
                </tr>
              </thead>
              <tbody>
                {RBAC_MODULES.filter((m) => m.group === group).map((m) => {
                  const perms = RBAC_PERMISSIONS.filter((p) => p.module === m.key);
                  const byAction = new Map(perms.map((p) => [p.action, p]));
                  const other = perms.filter((p) => !(MATRIX_ACTIONS as readonly string[]).includes(p.action));
                  const cell = (key: string, label: string, sensitive?: boolean, founderOnly?: boolean) => {
                    const checked = draft.has(key);
                    const canEdit = editable.has(key);
                    return (
                      <label
                        title={`${key}${founderOnly ? ' — founder-only' : ''}${sensitive ? ' — sensitive data' : ''}${!canEdit ? ' — not editable by you' : ''}`}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: canEdit ? 'pointer' : 'not-allowed', opacity: canEdit ? 1 : 0.55 }}
                      >
                        <input type="checkbox" checked={checked} disabled={!canEdit} onChange={() => toggle(key)} aria-label={key} />
                        {label && <span style={{ color: sensitive ? '#b45309' : '#334155' }}>{label}</span>}
                        {founderOnly && <Lock size={10} />}
                      </label>
                    );
                  };
                  return (
                    <tr key={m.key} style={{ borderTop: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.5rem 1rem' }}>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{m.label}</div>
                        <div style={{ color: '#94a3b8', fontSize: '0.6875rem' }}>{m.description}</div>
                      </td>
                      {MATRIX_ACTIONS.map((a) => {
                        const p = byAction.get(a);
                        return (
                          <td key={a} style={{ textAlign: 'center', padding: '0.5rem 0.25rem' }}>
                            {p ? cell(p.key, '', p.sensitive, p.founderOnly) : <span style={{ color: '#cbd5e1' }}>—</span>}
                          </td>
                        );
                      })}
                      <td style={{ padding: '0.5rem 1rem' }}>
                        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                          {other.map((p) => (
                            <React.Fragment key={p.key}>{cell(p.key, p.action.replace(/_/g, ' '), p.sensitive, p.founderOnly)}</React.Fragment>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Access audit
// ---------------------------------------------------------------------------

const AuditPanel: React.FC<{ items: AccessAuditItem[] }> = ({ items }) => {
  const [module, setModule] = useState('');
  const modules = [...new Set(items.map((i) => i.module))].sort();
  const visible = items.filter((i) => !module || i.module === module);
  const fmt = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v));

  return (
    <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
      <div style={{ padding: '0.75rem 1rem', display: 'flex', gap: '0.75rem', alignItems: 'center', borderBottom: '1px solid #e2e8f0', flexWrap: 'wrap' }}>
        <select value={module} onChange={(e) => setModule(e.target.value)} style={{ padding: '0.4rem 0.6rem', borderRadius: 6, border: '1px solid #cbd5e1' }}>
          <option value="">All modules</option>
          {modules.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <span style={{ color: '#64748b', fontSize: '0.75rem' }}>Append-only record. Entries cannot be edited or deleted.</span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem', minWidth: 820 }}>
          <thead>
            <tr style={{ backgroundColor: '#f8fafc', color: '#475569', textAlign: 'left' }}>
              <th style={{ padding: '0.5rem 1rem' }}>When</th>
              <th style={{ padding: '0.5rem 1rem' }}>Actor</th>
              <th style={{ padding: '0.5rem 1rem' }}>Action</th>
              <th style={{ padding: '0.5rem 1rem' }}>Resource</th>
              <th style={{ padding: '0.5rem 1rem' }}>Change</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((i) => (
              <tr key={i.id} style={{ borderTop: '1px solid #f1f5f9', verticalAlign: 'top' }}>
                <td style={{ padding: '0.5rem 1rem', whiteSpace: 'nowrap' }}>{new Date(i.createdAt).toLocaleString()}</td>
                <td style={{ padding: '0.5rem 1rem' }}>
                  <div>{i.actorEmail ?? i.actorUserId ?? 'system'}</div>
                  <div style={{ color: '#94a3b8' }}>{i.actorRole}</div>
                </td>
                <td style={{ padding: '0.5rem 1rem' }}>
                  <span style={i.outcome === 'DENIED' ? pill('#fee2e2', '#991b1b') : pill('#f1f5f9', '#334155')}>{i.action}</span>
                  <div style={{ color: '#94a3b8', marginTop: 2 }}>{i.module}</div>
                </td>
                <td style={{ padding: '0.5rem 1rem' }}>
                  {i.resourceType} {i.resourceId && <code style={{ fontSize: '0.6875rem' }}>{i.resourceId}</code>}
                </td>
                <td style={{ padding: '0.5rem 1rem', maxWidth: 360, wordBreak: 'break-word', color: '#475569' }}>
                  {i.previousValue !== null && i.previousValue !== undefined && <div>from {fmt(i.previousValue).slice(0, 160)}</div>}
                  {i.newValue !== null && i.newValue !== undefined && <div>to {fmt(i.newValue).slice(0, 160)}</div>}
                  {!i.previousValue && !i.newValue && i.metadata ? <div>{fmt(i.metadata).slice(0, 160)}</div> : null}
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={5} style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>
                  No audit entries yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AccessControlPage;
