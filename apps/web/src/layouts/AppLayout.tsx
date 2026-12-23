import {
  ArrowLeftRight,
  BarChart3,
  BookMarked,
  BookOpen,
  ClipboardList,
  Library,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { UserRoleBadge } from '../components/Badge';
import { NotificationsPopover } from '../components/NotificationsPopover';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { cn } from '../lib/format';

export function AppLayout({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, isStaff, isAdmin, logout } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const isWorkspaceRoute =
    location.pathname.startsWith('/staff') || location.pathname.startsWith('/admin');

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    navigate('/', { replace: true });
    await logout();
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
      isActive ? 'font-semibold' : 'hover:opacity-90',
    );

  const navLinkStyle = ({ isActive }: { isActive: boolean }) => ({
    backgroundColor: isActive ? 'var(--brand-primary-soft)' : 'transparent',
    color: isActive ? 'var(--brand-primary-text)' : 'var(--text-secondary)',
  });

  const workspaceItems = [
    {
      to: '/staff/circulation',
      label: 'Circulation Desk',
      icon: ArrowLeftRight,
      visible: isStaff,
    },
    {
      to: '/staff/catalog',
      label: 'Catalog & Copies',
      icon: BookMarked,
      visible: isStaff,
    },
    {
      to: '/staff/operations',
      label: 'Operations Center',
      icon: ClipboardList,
      visible: isStaff,
    },
    {
      to: '/admin',
      label: 'Admin Console',
      icon: BarChart3,
      visible: isAdmin,
    },
  ].filter((item) => item.visible);

  return (
    <div className="flex min-h-screen flex-col" style={{ backgroundColor: 'var(--bg-page)' }}>
      {/* Top Archival Navigation Header */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-surface) 92%, transparent)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          {/* Brand Crest */}
          <div className="flex items-center gap-6">
            <Link to="/" className="flex items-center gap-2.5">
              <div
                className="flex h-9 w-9 items-center justify-center rounded-xl shadow-xs"
                style={{
                  backgroundColor: 'var(--brand-primary)',
                  color: 'var(--brand-primary-fg)',
                }}
              >
                <Library className="h-5 w-5" />
              </div>
              <div className="leading-tight">
                <span
                  className="font-editorial block text-lg font-semibold tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Athenaeum
                </span>
                <span
                  className="font-code hidden text-[10px] tracking-[0.16em] uppercase sm:block"
                  style={{ color: 'var(--brand-accent-text)' }}
                >
                  Library System
                </span>
              </div>
            </Link>

            {/* Primary Nav */}
            <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
              <NavLink to="/" end className={navLinkClass} style={navLinkStyle}>
                <BookOpen className="h-4 w-4" />
                OPAC Catalog
              </NavLink>
              {isAuthenticated && (
                <NavLink to="/my" className={navLinkClass} style={navLinkStyle}>
                  <UserIcon className="h-4 w-4" />
                  My Library
                </NavLink>
              )}
              {isStaff && (
                <NavLink to="/staff/circulation" className={navLinkClass} style={navLinkStyle}>
                  <ArrowLeftRight className="h-4 w-4" />
                  Staff Workspace
                </NavLink>
              )}
              {isAdmin && (
                <NavLink to="/admin" className={navLinkClass} style={navLinkStyle}>
                  <BarChart3 className="h-4 w-4" />
                  Admin Console
                </NavLink>
              )}
            </nav>
          </div>

          {/* Right Utilities */}
          <div className="flex items-center gap-2">
            <NotificationsPopover />

            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-lg border transition-colors hover:opacity-85"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
              }}
              aria-label={
                resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
              }
              title={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            {isAuthenticated && user ? (
              <div className="hidden items-center gap-2.5 pl-1 sm:flex">
                <Link
                  to="/my"
                  className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors hover:opacity-90"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-subtle)',
                  }}
                >
                  <div className="text-right leading-tight">
                    <span
                      className="block max-w-[140px] truncate text-xs font-semibold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {user.fullName}
                    </span>
                    <span
                      className="font-code block text-[10px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {user.cardNumber}
                    </span>
                  </div>
                  <UserRoleBadge role={user.role} />
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border transition-colors hover:opacity-85"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-secondary)',
                  }}
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="hidden items-center gap-2 sm:flex">
                <Link to="/login" className="btn-secondary !px-3.5 !py-1.5 text-sm">
                  Sign In
                </Link>
                <Link to="/register" className="btn-primary !px-3.5 !py-1.5 text-sm">
                  Join Library
                </Link>
              </div>
            )}

            {/* Mobile menu toggle */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border md:hidden"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Navigation */}
        {mobileMenuOpen && (
          <div
            className="border-t px-4 py-4 md:hidden"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            <nav className="flex flex-col gap-1">
              <NavLink
                to="/"
                end
                onClick={() => setMobileMenuOpen(false)}
                className={navLinkClass}
                style={navLinkStyle}
              >
                <BookOpen className="h-4 w-4" />
                OPAC Catalog
              </NavLink>
              {isAuthenticated && (
                <NavLink
                  to="/my"
                  onClick={() => setMobileMenuOpen(false)}
                  className={navLinkClass}
                  style={navLinkStyle}
                >
                  <UserIcon className="h-4 w-4" />
                  My Library
                </NavLink>
              )}
              {workspaceItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className={navLinkClass}
                  style={navLinkStyle}
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </NavLink>
              ))}
            </nav>

            <div className="mt-4 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
              {isAuthenticated && user ? (
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {user.fullName}
                    </p>
                    <p className="font-code text-xs" style={{ color: 'var(--text-muted)' }}>
                      {user.cardNumber} · {user.role}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="btn-secondary !px-3 !py-1.5 text-xs"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Link
                    to="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="btn-secondary flex-1"
                  >
                    Sign In
                  </Link>
                  <Link
                    to="/register"
                    onClick={() => setMobileMenuOpen(false)}
                    className="btn-primary flex-1"
                  >
                    Join Library
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Content (with optional collapsible Staff/Admin sidebar) */}
      <div className="flex flex-1">
        {isWorkspaceRoute && workspaceItems.length > 0 && (
          <aside
            aria-label="Workspace navigation"
            className={cn(
              'hidden shrink-0 border-r transition-all duration-200 lg:flex lg:flex-col',
              sidebarCollapsed ? 'w-16' : 'w-60',
            )}
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-3 py-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {!sidebarCollapsed && (
                <span
                  className="font-code px-1.5 text-[11px] font-semibold tracking-wider uppercase"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Workspace
                </span>
              )}
              <button
                type="button"
                onClick={() => setSidebarCollapsed((c) => !c)}
                className="ml-auto rounded-lg p-1.5 transition-colors hover:opacity-80"
                style={{ color: 'var(--text-secondary)' }}
                aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            </div>

            <nav className="flex flex-col gap-1 p-2.5">
              {workspaceItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    title={item.label}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                        sidebarCollapsed && 'justify-center px-0',
                        isActive && 'font-semibold',
                      )
                    }
                    style={({ isActive }) => ({
                      backgroundColor: isActive ? 'var(--brand-primary-soft)' : 'transparent',
                      color: isActive ? 'var(--brand-primary-text)' : 'var(--text-secondary)',
                    })}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                );
              })}
            </nav>
          </aside>
        )}

        <main className="min-w-0 flex-1">
          {/* Tablet/Mobile Workspace Subnav Pills */}
          {isWorkspaceRoute && workspaceItems.length > 0 && (
            <div
              className="border-b px-4 py-2.5 lg:hidden"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-subtle)',
              }}
            >
              <div className="flex items-center gap-1.5 overflow-x-auto">
                {workspaceItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
                      style={({ isActive }) => ({
                        backgroundColor: isActive ? 'var(--brand-primary)' : 'var(--bg-surface)',
                        color: isActive ? 'var(--brand-primary-fg)' : 'var(--text-secondary)',
                        border: '1px solid var(--border-subtle)',
                      })}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {item.label}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Editorial Footer */}
      <footer
        className="mt-auto border-t py-6"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 text-xs sm:flex-row sm:px-6 lg:px-8">
          <p style={{ color: 'var(--text-secondary)' }}>
            <span className="font-editorial font-semibold" style={{ color: 'var(--text-primary)' }}>
              Athenaeum
            </span>{' '}
            · Modern Archival Library Management System
          </p>
          <div className="flex items-center gap-4" style={{ color: 'var(--text-muted)' }}>
            <Link to="/" className="hover:underline">
              OPAC Catalog
            </Link>
            <a href="/docs" target="_blank" rel="noreferrer" className="hover:underline">
              OpenAPI Reference
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
