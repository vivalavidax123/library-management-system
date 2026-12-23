import type { BookSort } from '@lms/shared';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Clock, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../components/Badge';
import { BookCover } from '../components/BookCover';
import { BookGridSkeleton, EmptyState, Pagination } from '../components/Feedback';
import { booksApi, categoriesApi } from '../lib/api';

const SORT_OPTIONS: Array<{ value: BookSort; label: string }> = [
  { value: 'newest', label: 'Newest Arrivals' },
  { value: 'popular', label: 'Most Popular' },
  { value: 'title_asc', label: 'Title (A–Z)' },
  { value: 'title_desc', label: 'Title (Z–A)' },
  { value: 'year_desc', label: 'Publication Year' },
];

export function CatalogPage() {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [sort, setSort] = useState<BookSort>('newest');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => categoriesApi.list(),
    staleTime: 60_000,
  });

  const booksQuery = useQuery({
    queryKey: [
      'books',
      {
        q: debouncedQuery,
        categoryId: selectedCategoryId,
        availableOnly,
        sort,
        page,
      },
    ],
    queryFn: () =>
      booksApi.list({
        q: debouncedQuery || undefined,
        categoryId: selectedCategoryId || undefined,
        availableOnly: availableOnly ? true : undefined,
        sort,
        page,
        pageSize: 12,
      }),
  });

  const categories = categoriesQuery.data?.items ?? [];
  const books = booksQuery.data?.items ?? [];
  const meta = booksQuery.data?.meta;

  const hasActiveFilters = Boolean(debouncedQuery || selectedCategoryId || availableOnly);

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setSelectedCategoryId('');
    setAvailableOnly(false);
    setSort('newest');
    setPage(1);
  };

  return (
    <div>
      {/* Editorial Hero Banner */}
      <section
        className="border-b"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
          <div className="mx-auto max-w-3xl text-center">
            <p
              className="font-code text-xs font-semibold tracking-[0.2em] uppercase"
              style={{ color: 'var(--brand-accent-text)' }}
            >
              Online Public Access Catalog
            </p>
            <h1
              className="font-editorial mt-2 text-3xl font-semibold tracking-tight sm:text-4xl lg:text-[2.75rem]"
              style={{ color: 'var(--text-primary)' }}
            >
              Explore the Athenaeum Collection
            </h1>
            <p
              className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed sm:text-base"
              style={{ color: 'var(--text-secondary)' }}
            >
              Search curated holdings across computing, literature, history, sciences, philosophy,
              and design—with live shelf availability and instant hold-queue tracking.
            </p>

            {/* Live Debounced Search Input */}
            <div className="relative mx-auto mt-7 max-w-2xl">
              <Search
                className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by title, author, ISBN, or call number..."
                aria-label="Search library catalog"
                className="archival-input !rounded-2xl !py-3.5 !pr-11 !pl-12 !text-base shadow-sm"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  className="absolute top-1/2 right-3.5 -translate-y-1/2 rounded-lg p-1 hover:opacity-75"
                  style={{ color: 'var(--text-muted)' }}
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Category Filter Pills */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedCategoryId('');
                setPage(1);
              }}
              className="rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors"
              style={{
                backgroundColor:
                  selectedCategoryId === '' ? 'var(--brand-primary)' : 'var(--bg-subtle)',
                color:
                  selectedCategoryId === '' ? 'var(--brand-primary-fg)' : 'var(--text-secondary)',
                borderColor:
                  selectedCategoryId === '' ? 'var(--brand-primary)' : 'var(--border-subtle)',
              }}
            >
              All Collections
            </button>
            {categories.map((cat) => {
              const active = selectedCategoryId === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId(active ? '' : cat.id);
                    setPage(1);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--brand-primary)' : 'var(--bg-surface)',
                    color: active ? 'var(--brand-primary-fg)' : 'var(--text-secondary)',
                    borderColor: active ? 'var(--brand-primary)' : 'var(--border-subtle)',
                  }}
                >
                  <span>{cat.name}</span>
                  {cat.bookCount !== undefined && (
                    <span className="font-code text-[10px] opacity-75">{cat.bookCount}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Catalog Controls & Grid */}
      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              {meta ? (
                <>
                  <span className="font-code font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {meta.total}
                  </span>{' '}
                  {meta.total === 1 ? 'volume' : 'volumes'} found
                </>
              ) : (
                'Browsing catalog...'
              )}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-medium underline underline-offset-2"
                style={{ color: 'var(--brand-primary-text)' }}
              >
                Reset filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium select-none"
              style={{
                borderColor: availableOnly ? 'var(--brand-primary-text)' : 'var(--border-subtle)',
                backgroundColor: availableOnly ? 'var(--brand-primary-soft)' : 'var(--bg-surface)',
                color: availableOnly ? 'var(--brand-primary-text)' : 'var(--text-secondary)',
              }}
            >
              <input
                type="checkbox"
                checked={availableOnly}
                onChange={(e) => {
                  setAvailableOnly(e.target.checked);
                  setPage(1);
                }}
                className="h-3.5 w-3.5 accent-emerald-700"
              />
              Available Now
            </label>

            <div className="flex items-center gap-2">
              <SlidersHorizontal
                className="h-4 w-4"
                style={{ color: 'var(--text-muted)' }}
                aria-hidden="true"
              />
              <label htmlFor="catalog-sort" className="sr-only">
                Sort books by
              </label>
              <select
                id="catalog-sort"
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as BookSort);
                  setPage(1);
                }}
                className="archival-input !w-auto !py-1.5 text-xs"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Grid Results */}
        {booksQuery.isLoading ? (
          <BookGridSkeleton count={8} />
        ) : booksQuery.isError ? (
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title="Could not load catalog"
            description="We had trouble reaching the catalog service. Please refresh or try again shortly."
            action={
              <button
                type="button"
                onClick={() => void booksQuery.refetch()}
                className="btn-primary"
              >
                Retry
              </button>
            }
          />
        ) : books.length === 0 ? (
          <EmptyState
            icon={<Search className="h-6 w-6" />}
            title="No matching titles found"
            description="Try adjusting your search keywords, category selection, or availability filter."
            action={
              <button type="button" onClick={resetFilters} className="btn-secondary">
                Clear All Filters
              </button>
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {books.map((book) => {
                const isAvailable = book.availableCopies > 0;
                return (
                  <Link
                    key={book.id}
                    to={`/books/${book.id}`}
                    className="archival-card group flex flex-col overflow-hidden p-4 transition-all duration-200 hover:-translate-y-0.5"
                  >
                    <BookCover
                      title={book.title}
                      author={book.author}
                      categoryCode={book.categoryCode}
                      coverColor={book.coverColor}
                      coverUrl={book.coverUrl}
                      size="md"
                      className="transition-transform duration-300 group-hover:scale-[1.015]"
                    />

                    <div className="mt-4 flex flex-1 flex-col">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="truncate text-[11px] font-medium"
                          style={{ color: 'var(--brand-accent-text)' }}
                        >
                          {book.categoryName}
                        </span>
                        <span className="font-code text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {book.publishYear}
                        </span>
                      </div>

                      <h2
                        className="font-editorial mt-1 line-clamp-2 text-base font-semibold leading-snug group-hover:underline"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {book.title}
                      </h2>
                      <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {book.author}
                      </p>

                      <p
                        className="font-code mt-2 truncate text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {book.callNumber} · {book.locationShelf}
                      </p>

                      <div
                        className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-3.5"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        {isAvailable ? (
                          <Badge tone="success">
                            <span className="font-code">
                              {book.availableCopies}/{book.totalCopies}
                            </span>{' '}
                            Available
                          </Badge>
                        ) : (
                          <Badge tone="warning">
                            <Clock className="h-3 w-3" />
                            0/{book.totalCopies} ·{' '}
                            {book.activeReservationCount > 0
                              ? `${book.activeReservationCount} in queue`
                              : 'Reservable'}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>

            {meta && (
              <Pagination
                page={meta.page}
                totalPages={meta.totalPages}
                total={meta.total}
                onPageChange={(next) => {
                  setPage(next);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            )}
          </>
        )}
      </section>
    </div>
  );
}
