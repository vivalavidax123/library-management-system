import type { UserRole } from '@lms/shared';
import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { LoadingSpinner } from './Feedback';

interface ProtectedRouteProps {
  allowedRoles?: readonly UserRole[];
  children: ReactNode;
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { user, isLoading, isAuthenticated } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <LoadingSpinner label="Verifying your library session..." className="min-h-[50vh]" />;
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="archival-card p-8 text-center">
          <div
            className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              color: 'var(--status-danger-text)',
            }}
          >
            <ShieldAlert className="h-7 w-7" />
          </div>
          <p
            className="font-code text-xs font-semibold tracking-widest uppercase"
            style={{ color: 'var(--status-danger-text)' }}
          >
            403 · Access Restricted
          </p>
          <h1
            className="font-editorial mt-2 text-2xl font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            Insufficient Permissions
          </h1>
          <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Your current role (<span className="font-code font-medium">{user.role}</span>) does not
            have access to this workspace section.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link to="/" className="btn-primary">
              Return to Catalog
            </Link>
            <Link to="/my" className="btn-secondary">
              Go to My Library
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
