import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookCheck,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  Heart,
  Loader2,
  MapPin,
  Users,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Badge, CopyConditionBadge, CopyStatusBadge } from '../components/Badge';
import { BookCover } from '../components/BookCover';
import { EmptyState, LoadingSpinner } from '../components/Feedback';
import { useToast } from '../components/ToastProvider';
import { useAuth } from '../contexts/AuthContext';
import { booksApi, circulationApi, favoritesApi, reservationsApi } from '../lib/api';
import { formatDate } from '../lib/format';

export function BookDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isAuthenticated, user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const bookQuery = useQuery({
    queryKey: ['book', id],
    queryFn: () => booksApi.get(id ?? ''),
    enabled: Boolean(id),
  });

  const invalidateBookAndMy = () => {
    void queryClient.invalidateQueries({ queryKey: ['book', id] });
    void queryClient.invalidateQueries({ queryKey: ['books'] });
    void queryClient.invalidateQueries({ queryKey: ['my'] });
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const borrowMutation = useMutation({
    mutationFn: () => circulationApi.checkout({ bookId: id }),
    onSuccess: (res) => {
      toast.success(
        'Book checked out!',
        `Copy ${res.copy.barcode} is due on ${formatDate(res.loan.dueAt)}.`,
      );
      invalidateBookAndMy();
    },
    onError: (err) => toast.fromError(err, 'Checkout could not be completed'),
  });

  const reserveMutation = useMutation({
    mutationFn: () => reservationsApi.create({ bookId: id ?? '' }),
    onSuccess: (res) => {
      toast.success(
        'Added to reservation queue',
        `You are #${res.reservation.queuePosition} in line for this title.`,
      );
      invalidateBookAndMy();
    },
    onError: (err) => toast.fromError(err, 'Reservation failed'),
  });

  const favoriteMutation = useMutation({
    mutationFn: async (currentlyFavorited: boolean) => {
      if (!id) throw new Error('Missing book ID');
      return currentlyFavorited ? favoritesApi.remove(id) : favoritesApi.add(id);
    },
    onSuccess: (res) => {
      toast.info(res.isFavorited ? 'Saved to Favorites Shelf' : 'Removed from Favorites');
      invalidateBookAndMy();
    },
    onError: (err) => toast.fromError(err, 'Could not update favorite'),
  });

  if (bookQuery.isLoading) {
    return <LoadingSpinner label="Retrieving archival record..." className="min-h-[55vh]" />;
  }

  if (bookQuery.isError || !bookQuery.data) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <EmptyState
          icon={<BookOpen className="h-6 w-6" />}
          title="Book record not found"
          description="The requested catalog record may have been removed or the identifier is invalid."
          action={
            <Link to="/" className="btn-primary">
              Return to Catalog
            </Link>
          }
        />
      </div>
    );
  }

  const book = bookQuery.data;
  const ctx = book.userContext;
  const isFavorited = Boolean(ctx?.isFavorited);
  const isAvailable = book.availableCopies > 0;
  const isFrozen = user?.status === 'FROZEN';

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <Link
        to="/"
        className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
        style={{ color: 'var(--text-secondary)' }}
      >
        <ArrowLeft className="h-4 w-4" />
        Back to OPAC Catalog
      </Link>

      {/* Main Editorial Record Card */}
      <div className="archival-card grid gap-8 p-6 sm:p-8 lg:grid-cols-12">
        {/* Cover Column */}
        <div className="flex flex-col items-center lg:col-span-4">
          <BookCover
            title={book.title}
            author={book.author}
            categoryCode={book.categoryCode}
            coverColor={book.coverColor}
            coverUrl={book.coverUrl}
            size="lg"
          />

          <div
            className="mt-5 flex w-full max-w-[260px] items-center justify-between rounded-xl border px-4 py-2.5 text-xs"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-subtle)',
            }}
          >
            <span className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              <MapPin className="h-3.5 w-3.5" style={{ color: 'var(--brand-accent)' }} />
              Shelf Location
            </span>
            <span className="font-code font-semibold" style={{ color: 'var(--text-primary)' }}>
              {book.locationShelf}
            </span>
          </div>
        </div>

        {/* Metadata & Smart Action Panel */}
        <div className="flex flex-col lg:col-span-8">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="brand">{book.categoryName}</Badge>
            <span className="font-code text-xs" style={{ color: 'var(--text-muted)' }}>
              {book.callNumber}
            </span>
          </div>

          <h1
            className="font-editorial mt-3 text-3xl font-semibold leading-tight sm:text-4xl"
            style={{ color: 'var(--text-primary)' }}
          >
            {book.title}
          </h1>
          <p className="mt-1.5 text-base font-medium" style={{ color: 'var(--text-secondary)' }}>
            by {book.author}
          </p>

          {/* Metadata Strip */}
          <dl
            className="mt-6 grid grid-cols-2 gap-4 rounded-xl border p-4 sm:grid-cols-4"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-subtle)',
            }}
          >
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                ISBN
              </dt>
              <dd className="font-code mt-0.5 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                {book.isbn}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Publisher
              </dt>
              <dd className="mt-0.5 truncate text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                {book.publisher}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Published
              </dt>
              <dd className="font-code mt-0.5 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                {book.publishYear}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Language
              </dt>
              <dd className="mt-0.5 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                {book.language}
              </dd>
            </div>
          </dl>

          {/* Editorial Summary */}
          <div className="mt-6">
            <h2
              className="text-xs font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              Archival Synopsis
            </h2>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {book.summary}
            </p>
          </div>

          {/* Smart Circulation Action Panel */}
          <div
            className="mt-7 rounded-xl border p-5"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-subtle)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                {isAvailable ? (
                  <Badge tone="success">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span className="font-code">
                      {book.availableCopies} of {book.totalCopies}
                    </span>{' '}
                    copies on shelf
                  </Badge>
                ) : (
                  <Badge tone="warning">
                    <Clock className="h-3.5 w-3.5" />
                    All {book.totalCopies} copies checked out / held
                  </Badge>
                )}
                {book.activeReservationCount > 0 && (
                  <span
                    className="inline-flex items-center gap-1 text-xs"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span className="font-code font-semibold">{book.activeReservationCount}</span>{' '}
                    waiting in queue
                  </span>
                )}
              </div>

              {isAuthenticated && (
                <button
                  type="button"
                  disabled={favoriteMutation.isPending}
                  onClick={() => favoriteMutation.mutate(isFavorited)}
                  className="btn-secondary !px-3.5 !py-2 text-xs"
                  aria-pressed={isFavorited}
                >
                  <Heart
                    className="h-4 w-4"
                    style={{
                      color: isFavorited ? 'var(--status-danger-text)' : 'var(--text-secondary)',
                      fill: isFavorited ? 'var(--status-danger-text)' : 'none',
                    }}
                  />
                  {isFavorited ? 'Favorited' : 'Save to Favorites'}
                </button>
              )}
            </div>

            <div className="mt-4">
              {!isAuthenticated ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    Sign in with your library card to borrow, join the hold queue, or bookmark this
                    title.
                  </p>
                  <Link
                    to="/login"
                    state={{ from: `/books/${book.id}` }}
                    className="btn-primary"
                  >
                    Sign In to Borrow
                  </Link>
                </div>
              ) : ctx?.activeLoanId ? (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3"
                  style={{
                    backgroundColor: 'var(--status-success-bg)',
                    borderColor: 'var(--status-success-border)',
                    color: 'var(--status-success-text)',
                  }}
                >
                  <span className="inline-flex items-center gap-2 text-sm font-medium">
                    <BookCheck className="h-4 w-4" />
                    You currently have a copy of this book checked out.
                  </span>
                  <Link to="/my?tab=loans" className="text-xs font-semibold underline">
                    Manage in My Library
                  </Link>
                </div>
              ) : ctx?.activeReservationId ? (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3"
                  style={{
                    backgroundColor: 'var(--status-warning-bg)',
                    borderColor: 'var(--status-warning-border)',
                    color: 'var(--status-warning-text)',
                  }}
                >
                  <span className="inline-flex items-center gap-2 text-sm font-medium">
                    <CalendarClock className="h-4 w-4" />
                    {ctx.reservationStatus === 'READY_FOR_PICKUP'
                      ? 'Your reserved copy is waiting on the Hold Shelf!'
                      : `You are #${ctx.queuePosition ?? 1} in the reservation queue.`}
                  </span>
                  <Link to="/my?tab=reservations" className="text-xs font-semibold underline">
                    View Reservation
                  </Link>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  {isAvailable ? (
                    <button
                      type="button"
                      disabled={borrowMutation.isPending || isFrozen}
                      onClick={() => borrowMutation.mutate()}
                      className="btn-primary !px-5 !py-2.5"
                    >
                      {borrowMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <BookOpen className="h-4 w-4" />
                      )}
                      Borrow Book Now
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={reserveMutation.isPending || isFrozen}
                      onClick={() => reserveMutation.mutate()}
                      className="btn-accent !px-5 !py-2.5"
                    >
                      {reserveMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Clock className="h-4 w-4" />
                      )}
                      Join Reservation Queue
                      {book.activeReservationCount > 0
                        ? ` (${book.activeReservationCount} ahead)`
                        : ''}
                    </button>
                  )}

                  {isFrozen && (
                    <span className="text-xs" style={{ color: 'var(--status-warning-text)' }}>
                      Your account is frozen — settle any fines or contact staff to borrow or
                      reserve.
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Physical Copies Table */}
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-editorial text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>
            Physical Holdings ({book.copies.length})
          </h2>
          <span className="font-code text-xs" style={{ color: 'var(--text-muted)' }}>
            Shelf {book.locationShelf}
          </span>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Physical copies of this book"
          className="table-wrapper"
        >
          <table className="archival-table">
            <thead>
              <tr>
                <th scope="col">Barcode</th>
                <th scope="col">Status</th>
                <th scope="col">Condition</th>
                <th scope="col">Shelf Location</th>
                <th scope="col">Acquired</th>
              </tr>
            </thead>
            <tbody>
              {book.copies.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                    No physical copies cataloged for this title yet.
                  </td>
                </tr>
              ) : (
                book.copies.map((copy) => (
                  <tr key={copy.id}>
                    <td className="font-code font-medium" style={{ color: 'var(--text-primary)' }}>
                      {copy.barcode}
                    </td>
                    <td>
                      <CopyStatusBadge status={copy.status} />
                    </td>
                    <td>
                      <CopyConditionBadge condition={copy.condition} />
                    </td>
                    <td className="font-code text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {book.locationShelf}
                    </td>
                    <td className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {formatDate(copy.acquiredAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
