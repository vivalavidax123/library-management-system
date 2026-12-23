import { QueryClientProvider } from '@tanstack/react-query';
import { BookOpen } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { EmptyState, LoadingSpinner } from './components/Feedback';
import { ProtectedRoute } from './components/ProtectedRoute';
import { ToastProvider } from './components/ToastProvider';
import { AuthProvider } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { AppLayout } from './layouts/AppLayout';
import { queryClient } from './lib/queryClient';
import { BookDetailPage } from './pages/BookDetailPage';
import { CatalogPage } from './pages/CatalogPage';
import { LoginPage } from './pages/LoginPage';
import { MyLibraryPage } from './pages/MyLibraryPage';
import { RegisterPage } from './pages/RegisterPage';
import { StaffCatalogPage } from './pages/StaffCatalogPage';
import { StaffCirculationPage } from './pages/StaffCirculationPage';
import { StaffOperationsPage } from './pages/StaffOperationsPage';

const AdminConsolePage = lazy(() =>
  import('./pages/AdminConsolePage').then((mod) => ({ default: mod.AdminConsolePage })),
);

function NotFoundPage() {
  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <EmptyState
        icon={<BookOpen className="h-6 w-6" />}
        title="Page Not Found"
        description="The shelf or reading room you are looking for does not exist in Athenaeum."
        action={
          <Link to="/" className="btn-primary">
            Return to OPAC Catalog
          </Link>
        }
      />
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter>
              <AppLayout>
                <Routes>
                  {/* Public OPAC & Auth */}
                  <Route path="/" element={<CatalogPage />} />
                  <Route path="/books/:id" element={<BookDetailPage />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />

                  {/* Authenticated Reader Center */}
                  <Route
                    path="/my"
                    element={
                      <ProtectedRoute allowedRoles={['MEMBER', 'LIBRARIAN', 'ADMIN']}>
                        <MyLibraryPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Staff Workspace */}
                  <Route
                    path="/staff/circulation"
                    element={
                      <ProtectedRoute allowedRoles={['LIBRARIAN', 'ADMIN']}>
                        <StaffCirculationPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/staff/catalog"
                    element={
                      <ProtectedRoute allowedRoles={['LIBRARIAN', 'ADMIN']}>
                        <StaffCatalogPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/staff/operations"
                    element={
                      <ProtectedRoute allowedRoles={['LIBRARIAN', 'ADMIN']}>
                        <StaffOperationsPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Admin Console */}
                  <Route
                    path="/admin"
                    element={
                      <ProtectedRoute allowedRoles={['ADMIN']}>
                        <Suspense
                          fallback={
                            <LoadingSpinner
                              label="Loading Admin Console..."
                              className="min-h-[55vh]"
                            />
                          }
                        >
                          <AdminConsolePage />
                        </Suspense>
                      </ProtectedRoute>
                    }
                  />

                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </AppLayout>
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
