import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useAccess } from '../../context/AccessContext.js';

/**
 * Renders children only when the principal holds the permission(s).
 *   <Can permission="farmers.delete">…</Can>
 *   <Can anyOf={['procurement.approve', 'agri_bazaar.approve']}>…</Can>
 * UX only — the API gateway enforces the same permissions server-side.
 */
export const Can: React.FC<{
  permission?: string;
  anyOf?: string[];
  allOf?: string[];
  fallback?: React.ReactNode;
  children: React.ReactNode;
}> = ({ permission, anyOf, allOf, fallback = null, children }) => {
  const { can, canAny, canAll } = useAccess();
  const ok =
    (permission ? can(permission) : true) &&
    (anyOf && anyOf.length ? canAny(...anyOf) : true) &&
    (allOf && allOf.length ? canAll(...allOf) : true);
  return <>{ok ? children : fallback}</>;
};

export const AccessDenied: React.FC<{ title?: string; message?: string; onGoHome?: () => void }> = ({
  title = 'Access denied',
  message = 'Your role does not include access to this workspace. If you need it, ask the Founder / Super Admin to review your permissions.',
  onGoHome,
}) => (
  <div
    role="alert"
    style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      textAlign: 'center',
      gap: '0.75rem',
      padding: '4rem 1.5rem',
      minHeight: '60vh',
      color: 'var(--text-secondary, #475569)',
    }}
  >
    <div
      style={{
        width: 56,
        height: 56,
        borderRadius: 16,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#fef2f2',
        color: '#b91c1c',
      }}
    >
      <ShieldAlert size={28} />
    </div>
    <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#0f172a' }}>{title}</h2>
    <p style={{ margin: 0, maxWidth: 440, fontSize: '0.9rem', lineHeight: 1.5 }}>{message}</p>
    {onGoHome && (
      <button
        type="button"
        onClick={onGoHome}
        style={{
          marginTop: '0.5rem',
          padding: '0.55rem 1.1rem',
          borderRadius: 8,
          border: 'none',
          backgroundColor: '#15803d',
          color: '#fff',
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        Go to my workspace
      </button>
    )}
  </div>
);

export const AccessLoading: React.FC = () => (
  <div
    aria-busy="true"
    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', color: '#64748b', fontSize: '0.9rem' }}
  >
    Verifying your access…
  </div>
);

/** Contains a crash inside one workspace so the rest of the portal keeps working. */
export class PaneErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error('[PaneErrorBoundary] workspace crashed:', error);
  }
  render() {
    if (this.state.failed) {
      return (
        <AccessDenied
          title="This workspace failed to load"
          message="An unexpected error occurred while rendering this page. Other workspaces are unaffected."
        />
      );
    }
    return this.props.children;
  }
}
