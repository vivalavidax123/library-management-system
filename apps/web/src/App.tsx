import { USER_ROLES } from '@lms/shared';

// Wave 0 skeleton placeholder — full Design System & pages are implemented by frontend-gemini in Wave 1.
export function App() {
  return (
    <main className="min-h-screen bg-[#FAF8F5] text-[#1C1917] flex items-center justify-center p-8">
      <div className="max-w-lg text-center space-y-3">
        <h1 className="text-3xl font-serif font-semibold text-[#1B4332]">
          Athenaeum Library Management System
        </h1>
        <p className="text-sm text-stone-600">
          Wave 0 foundation ready. Roles configured: {USER_ROLES.join(', ')}.
        </p>
      </div>
    </main>
  );
}
