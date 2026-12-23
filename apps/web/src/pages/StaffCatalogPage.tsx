import { zodResolver } from '@hookform/resolvers/zod';
import {
  COPY_CONDITIONS,
  CreateBookRequestSchema,
  CreateCategoryRequestSchema,
  CreateCopiesRequestSchema,
  STAFF_MANUAL_COPY_TRANSITIONS,
  UpdateBookRequestSchema,
  type BookCopySummary,
  type BookListItem,
  type CopyCondition,
  type CopyStatus,
  type CreateBookRequest,
  type CreateCategoryRequest,
  type CreateCopiesRequest,
  type UpdateBookRequest,
} from '@lms/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FolderPlus,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Badge, CopyConditionBadge, CopyStatusBadge } from '../components/Badge';
import { BookCover } from '../components/BookCover';
import { EmptyState, LoadingSpinner, Pagination, TableSkeleton } from '../components/Feedback';
import { Modal } from '../components/Modal';
import { useToast } from '../components/ToastProvider';
import { ApiClientError, booksApi, categoriesApi } from '../lib/api';
import { formatDate } from '../lib/format';

const COVER_SWATCHES = [
  '#1B4332',
  '#2C3E50',
  '#5C2C2E',
  '#3B3154',
  '#244A52',
  '#614328',
  '#3A4A3E',
  '#1F3A5F',
];

export function StaffCatalogPage() {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [page, setPage] = useState(1);

  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<BookListItem | null>(null);
  const [deletingBook, setDeletingBook] = useState<BookListItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [copiesBookId, setCopiesBookId] = useState<string | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => categoriesApi.list(),
  });

  const booksQuery = useQuery({
    queryKey: ['staff', 'catalog', { q: search.trim(), categoryId: categoryFilter, page }],
    queryFn: () =>
      booksApi.list({
        q: search.trim() || undefined,
        categoryId: categoryFilter || undefined,
        page,
        pageSize: 15,
        sort: 'newest',
      }),
  });

  const refreshCatalog = () => {
    void queryClient.invalidateQueries({ queryKey: ['staff', 'catalog'] });
    void queryClient.invalidateQueries({ queryKey: ['books'] });
    void queryClient.invalidateQueries({ queryKey: ['categories'] });
    if (copiesBookId) {
      void queryClient.invalidateQueries({ queryKey: ['book', copiesBookId] });
    }
  };

  const deleteBookMutation = useMutation({
    mutationFn: (id: string) => booksApi.delete(id),
    onSuccess: () => {
      toast.success('Book removed from catalog');
      setDeletingBook(null);
      setDeleteError(null);
      refreshCatalog();
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        setDeleteError(err.friendlyMessage);
      } else {
        setDeleteError('Unable to delete book.');
      }
    },
  });

  const categories = categoriesQuery.data?.items ?? [];
  const books = booksQuery.data?.items ?? [];
  const meta = booksQuery.data?.meta;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p
            className="font-code text-xs font-semibold tracking-widest uppercase"
            style={{ color: 'var(--brand-accent-text)' }}
          >
            Staff Workspace
          </p>
          <h1
            className="font-editorial mt-1 text-3xl font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            Catalog &amp; Physical Copies
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Manage bibliographic records, organize archival collections, and barcode physical
            holdings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setCategoryModalOpen(true)}
            className="btn-secondary"
          >
            <FolderPlus className="h-4 w-4" />
            New Category
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingBook(null);
              setBookModalOpen(true);
            }}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" />
            Add New Book
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search title, author, ISBN, call number..."
            aria-label="Search catalog books"
            className="archival-input !pl-9"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by category"
          className="archival-input !w-auto"
        >
          <option value="">All Categories</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name} ({cat.code})
            </option>
          ))}
        </select>
      </div>

      {/* Books Table */}
      {booksQuery.isLoading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : books.length === 0 ? (
        <EmptyState
          title="No catalog records found"
          description="Add a new book or clear your search filter."
        />
      ) : (
        <>
          <div tabIndex={0} role="region" aria-label="Catalog books table" className="table-wrapper">
            <table className="archival-table">
              <thead>
                <tr>
                  <th scope="col">Title &amp; Author</th>
                  <th scope="col">Category</th>
                  <th scope="col">ISBN / Call No.</th>
                  <th scope="col">Shelf</th>
                  <th scope="col">Holdings</th>
                  <th scope="col" className="text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {books.map((book) => (
                  <tr key={book.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <BookCover
                          title={book.title}
                          author={book.author}
                          coverColor={book.coverColor}
                          coverUrl={book.coverUrl}
                          size="xs"
                          className="shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
                            {book.title}
                          </p>
                          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {book.author} · <span className="font-code">{book.publishYear}</span>
                          </p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <Badge tone="brand">{book.categoryName}</Badge>
                    </td>
                    <td className="font-code text-xs">
                      <p style={{ color: 'var(--text-primary)' }}>{book.isbn}</p>
                      <p style={{ color: 'var(--text-muted)' }}>{book.callNumber}</p>
                    </td>
                    <td className="font-code text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {book.locationShelf}
                    </td>
                    <td>
                      <Badge tone={book.availableCopies > 0 ? 'success' : 'warning'}>
                        <span className="font-code">
                          {book.availableCopies}/{book.totalCopies}
                        </span>{' '}
                        avail
                      </Badge>
                    </td>
                    <td className="text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCopiesBookId(book.id)}
                          className="btn-secondary !px-2.5 !py-1 text-xs"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          Copies
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBook(book);
                            setBookModalOpen(true);
                          }}
                          className="btn-secondary !px-2.5 !py-1 text-xs"
                          aria-label={`Edit ${book.title}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setDeletingBook(book);
                          }}
                          className="btn-danger !px-2.5 !py-1 text-xs"
                          aria-label={`Delete ${book.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {meta && (
            <Pagination
              page={meta.page}
              totalPages={meta.totalPages}
              total={meta.total}
              onPageChange={setPage}
            />
          )}
        </>
      )}

      {/* Add / Edit Book Modal */}
      <BookFormModal
        open={bookModalOpen}
        editingBook={editingBook}
        categories={categories}
        onClose={() => {
          setBookModalOpen(false);
          setEditingBook(null);
        }}
        onSaved={refreshCatalog}
      />

      {/* Manage Copies Modal */}
      <ManageCopiesModal
        bookId={copiesBookId}
        onClose={() => setCopiesBookId(null)}
        onChanged={refreshCatalog}
      />

      {/* Create Category Modal */}
      <CategoryFormModal
        open={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        onCreated={refreshCatalog}
      />

      {/* Delete Book Confirmation Modal */}
      <Modal
        open={Boolean(deletingBook)}
        onClose={() => {
          setDeletingBook(null);
          setDeleteError(null);
        }}
        title="Delete Catalog Record"
        subtitle={deletingBook ? `${deletingBook.title} (${deletingBook.isbn})` : undefined}
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setDeletingBook(null);
                setDeleteError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleteBookMutation.isPending}
              onClick={() => deletingBook && deleteBookMutation.mutate(deletingBook.id)}
              className="btn-danger"
            >
              {deleteBookMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Delete Book
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Are you sure you want to permanently remove this title from the catalog? Books with
            active checkouts, hold-shelf items, or historical loan records are protected against
            deletion.
          </p>
          {deleteError && (
            <div
              role="alert"
              className="rounded-xl border p-3 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                borderColor: 'var(--status-danger-border)',
                color: 'var(--status-danger-text)',
              }}
            >
              {deleteError}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}

/* ============================================================================
 * Add / Edit Book Modal (strict valueAsNumber on numeric inputs)
 * ========================================================================== */
function BookFormModal({
  open,
  editingBook,
  categories,
  onClose,
  onSaved,
}: {
  open: boolean;
  editingBook: BookListItem | null;
  categories: Array<{ id: string; name: string; code: string }>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const isEdit = Boolean(editingBook);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateBookRequest>({
    resolver: zodResolver(CreateBookRequestSchema),
    defaultValues: {
      isbn: '',
      title: '',
      author: '',
      publisher: '',
      publishYear: new Date().getFullYear(),
      language: 'English',
      callNumber: '',
      categoryId: categories[0]?.id ?? '',
      coverUrl: null,
      coverColor: '#1B4332',
      summary: '',
      locationShelf: '',
      initialCopyCount: 2,
    },
  });

  useEffect(() => {
    if (!open) return;
    if (editingBook) {
      reset({
        isbn: editingBook.isbn,
        title: editingBook.title,
        author: editingBook.author,
        publisher: editingBook.publisher,
        publishYear: editingBook.publishYear,
        language: editingBook.language,
        callNumber: editingBook.callNumber,
        categoryId: editingBook.categoryId,
        coverUrl: editingBook.coverUrl,
        coverColor: editingBook.coverColor || '#1B4332',
        summary: editingBook.summary,
        locationShelf: editingBook.locationShelf,
        initialCopyCount: 0,
      });
    } else {
      reset({
        isbn: '',
        title: '',
        author: '',
        publisher: '',
        publishYear: 2024,
        language: 'English',
        callNumber: '',
        categoryId: categories[0]?.id ?? '',
        coverUrl: null,
        coverColor: '#1B4332',
        summary: '',
        locationShelf: 'A-101',
        initialCopyCount: 2,
      });
    }
  }, [open, editingBook, categories, reset]);

  const selectedColor = watch('coverColor');

  const onSubmit = async (values: CreateBookRequest) => {
    try {
      const normalizedCoverUrl =
        typeof values.coverUrl === 'string' && values.coverUrl.trim() === ''
          ? null
          : (values.coverUrl ?? null);

      if (isEdit && editingBook) {
        const updatePayload: UpdateBookRequest = UpdateBookRequestSchema.parse({
          isbn: values.isbn,
          title: values.title,
          author: values.author,
          publisher: values.publisher,
          publishYear: values.publishYear,
          language: values.language,
          callNumber: values.callNumber,
          categoryId: values.categoryId,
          coverUrl: normalizedCoverUrl,
          coverColor: values.coverColor,
          summary: values.summary,
          locationShelf: values.locationShelf,
        });
        await booksApi.update(editingBook.id, updatePayload);
        toast.success('Book updated', values.title);
      } else {
        await booksApi.create({
          ...values,
          coverUrl: normalizedCoverUrl,
        });
        toast.success(
          'Book cataloged',
          `${values.title} added${values.initialCopyCount > 0 ? ` with ${values.initialCopyCount} initial copies` : ''}.`,
        );
      }
      onSaved();
      onClose();
    } catch (err) {
      toast.fromError(err, isEdit ? 'Update failed' : 'Could not create book');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit Catalog Record' : 'Add New Book'}
      subtitle={
        isEdit
          ? `Updating bibliographic record for ${editingBook?.title}`
          : 'Create a bibliographic record and optionally mint initial barcoded copies.'
      }
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form="book-editor-form"
            disabled={isSubmitting}
            className="btn-primary"
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {isEdit ? 'Save Changes' : 'Create Book'}
          </button>
        </>
      }
    >
      <form
        id="book-editor-form"
        onSubmit={handleSubmit(onSubmit)}
        className="grid gap-4 sm:grid-cols-2"
        noValidate
      >
        <div className="sm:col-span-2">
          <label htmlFor="book-title" className="mb-1 block text-xs font-semibold uppercase">
            Title
          </label>
          <input
            id="book-title"
            className="archival-input"
            aria-invalid={Boolean(errors.title)}
            {...register('title')}
          />
          {errors.title && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.title.message}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="book-author" className="mb-1 block text-xs font-semibold uppercase">
            Author
          </label>
          <input
            id="book-author"
            className="archival-input"
            aria-invalid={Boolean(errors.author)}
            {...register('author')}
          />
          {errors.author && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.author.message}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="book-isbn" className="mb-1 block text-xs font-semibold uppercase">
            ISBN (10–20 digits/hyphens)
          </label>
          <input
            id="book-isbn"
            placeholder="978-0-13-468599-1"
            className="archival-input font-code"
            aria-invalid={Boolean(errors.isbn)}
            {...register('isbn')}
          />
          {errors.isbn && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.isbn.message}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="book-publisher" className="mb-1 block text-xs font-semibold uppercase">
            Publisher
          </label>
          <input
            id="book-publisher"
            className="archival-input"
            aria-invalid={Boolean(errors.publisher)}
            {...register('publisher')}
          />
          {errors.publisher && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.publisher.message}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="book-year" className="mb-1 block text-xs font-semibold uppercase">
            Publish Year
          </label>
          <input
            id="book-year"
            type="number"
            min={1400}
            max={2100}
            className="archival-input font-code"
            aria-invalid={Boolean(errors.publishYear)}
            {...register('publishYear', { valueAsNumber: true })}
          />
          {errors.publishYear && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.publishYear.message}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="book-category" className="mb-1 block text-xs font-semibold uppercase">
            Category
          </label>
          <select
            id="book-category"
            className="archival-input"
            aria-invalid={Boolean(errors.categoryId)}
            {...register('categoryId')}
          >
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name} ({cat.code})
              </option>
            ))}
          </select>
          {errors.categoryId && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.categoryId.message}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="book-language" className="mb-1 block text-xs font-semibold uppercase">
            Language
          </label>
          <input id="book-language" className="archival-input" {...register('language')} />
        </div>

        <div>
          <label htmlFor="book-callnumber" className="mb-1 block text-xs font-semibold uppercase">
            Call Number
          </label>
          <input
            id="book-callnumber"
            placeholder="QA76.76.D47"
            className="archival-input font-code"
            aria-invalid={Boolean(errors.callNumber)}
            {...register('callNumber')}
          />
          {errors.callNumber && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.callNumber.message}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="book-shelf" className="mb-1 block text-xs font-semibold uppercase">
            Shelf Location
          </label>
          <input
            id="book-shelf"
            placeholder="Floor 2 · Aisle B"
            className="archival-input font-code"
            aria-invalid={Boolean(errors.locationShelf)}
            {...register('locationShelf')}
          />
          {errors.locationShelf && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.locationShelf.message}
            </p>
          )}
        </div>

        {!isEdit && (
          <div>
            <label
              htmlFor="book-initial-copies"
              className="mb-1 block text-xs font-semibold uppercase"
            >
              Initial Copies to Mint (0–50)
            </label>
            <input
              id="book-initial-copies"
              type="number"
              min={0}
              max={50}
              className="archival-input font-code"
              aria-invalid={Boolean(errors.initialCopyCount)}
              {...register('initialCopyCount', { valueAsNumber: true })}
            />
            {errors.initialCopyCount && (
              <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                {errors.initialCopyCount.message}
              </p>
            )}
          </div>
        )}

        <div>
          <label htmlFor="book-cover-color" className="mb-1 block text-xs font-semibold uppercase">
            Archival Cover Color
          </label>
          <div className="flex items-center gap-2">
            <input
              id="book-cover-color"
              className="archival-input font-code !w-28"
              {...register('coverColor')}
            />
            <div className="flex flex-wrap gap-1.5">
              {COVER_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setValue('coverColor', hex, { shouldValidate: true })}
                  className="h-6 w-6 rounded-md border"
                  style={{
                    backgroundColor: hex,
                    borderColor: selectedColor === hex ? 'var(--brand-accent)' : 'transparent',
                    outline: selectedColor === hex ? '2px solid var(--brand-accent)' : 'none',
                  }}
                  aria-label={`Choose color ${hex}`}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="book-cover-url" className="mb-1 block text-xs font-semibold uppercase">
            Cover Image URL (Optional — leave blank for archival typographic cover)
          </label>
          <input
            id="book-cover-url"
            type="url"
            placeholder="https://..."
            className="archival-input"
            aria-invalid={Boolean(errors.coverUrl)}
            {...register('coverUrl', {
              setValueAs: (v: string) => (typeof v === 'string' && v.trim() === '' ? null : v),
            })}
          />
          {errors.coverUrl && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.coverUrl.message}
            </p>
          )}
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="book-summary" className="mb-1 block text-xs font-semibold uppercase">
            Summary
          </label>
          <textarea
            id="book-summary"
            rows={3}
            className="archival-input"
            aria-invalid={Boolean(errors.summary)}
            {...register('summary')}
          />
          {errors.summary && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.summary.message}
            </p>
          )}
        </div>
      </form>
    </Modal>
  );
}

/* ============================================================================
 * Manage Physical Copies Modal
 * ========================================================================== */
function ManageCopiesModal({
  bookId,
  onClose,
  onChanged,
}: {
  bookId: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();

  const bookQuery = useQuery({
    queryKey: ['book', bookId],
    queryFn: () => booksApi.get(bookId ?? ''),
    enabled: Boolean(bookId),
  });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateCopiesRequest>({
    resolver: zodResolver(CreateCopiesRequestSchema),
    defaultValues: { count: 1, condition: 'NEW', barcode: undefined },
  });

  const countVal = watch('count');

  useEffect(() => {
    if (countVal > 1) {
      setValue('barcode', undefined, { shouldValidate: true });
    }
  }, [countVal, setValue]);

  const addCopies = async (values: CreateCopiesRequest) => {
    if (!bookId) return;
    try {
      const normalizedBarcode =
        values.count === 1 && values.barcode && values.barcode.trim() !== ''
          ? values.barcode.trim().toUpperCase()
          : undefined;
      const payload: CreateCopiesRequest = {
        count: values.count,
        condition: values.condition,
        ...(normalizedBarcode ? { barcode: normalizedBarcode } : {}),
      };
      const res = await booksApi.createCopies(bookId, payload);
      toast.success(
        `Added ${res.items.length} ${res.items.length === 1 ? 'copy' : 'copies'}`,
        res.items.map((c) => c.barcode).join(', '),
      );
      reset({ count: 1, condition: 'NEW', barcode: undefined });
      void queryClient.invalidateQueries({ queryKey: ['book', bookId] });
      onChanged();
    } catch (err) {
      toast.fromError(err, 'Could not add copies');
    }
  };

  const updateCopyMutation = useMutation({
    mutationFn: ({
      copyId,
      status,
      condition,
    }: {
      copyId: string;
      status?: CopyStatus;
      condition?: CopyCondition;
    }) => booksApi.updateCopy(copyId, { status, condition }),
    onSuccess: (updated) => {
      toast.success(
        `Copy ${updated.barcode} updated`,
        `Status: ${updated.status} · Condition: ${updated.condition}`,
      );
      void queryClient.invalidateQueries({ queryKey: ['book', bookId] });
      onChanged();
    },
    onError: (err) => toast.fromError(err, 'Copy update rejected'),
  });

  const book = bookQuery.data;

  return (
    <Modal
      open={Boolean(bookId)}
      onClose={onClose}
      title="Manage Physical Copies"
      subtitle={book ? `${book.title} · ISBN ${book.isbn}` : 'Loading holdings...'}
      size="xl"
    >
      {bookQuery.isLoading || !book ? (
        <LoadingSpinner label="Loading copies..." />
      ) : (
        <div className="space-y-6">
          {/* Add Copies Sub-Form */}
          <form
            onSubmit={handleSubmit(addCopies)}
            className="rounded-xl border p-4"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-subtle)',
            }}
          >
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              Mint New Physical Copies
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              Leave barcode empty to auto-generate sequential barcodes. Queued reservations are
              automatically allocated when copies enter circulation.
            </p>

            <div className="mt-3 grid gap-3 sm:grid-cols-4">
              <div>
                <label htmlFor="copy-count" className="mb-1 block text-xs font-semibold">
                  Quantity (1–20)
                </label>
                <input
                  id="copy-count"
                  type="number"
                  min={1}
                  max={20}
                  className="archival-input font-code"
                  {...register('count', { valueAsNumber: true })}
                />
                {errors.count && (
                  <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                    {errors.count.message}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="copy-barcode" className="mb-1 block text-xs font-semibold">
                  Custom Barcode (Opt)
                </label>
                <input
                  id="copy-barcode"
                  placeholder="Auto (BC-XXXX)"
                  disabled={countVal > 1}
                  className="archival-input font-code"
                  {...register('barcode', {
                    setValueAs: (v: string) =>
                      typeof v === 'string' && v.trim() !== '' ? v.trim().toUpperCase() : undefined,
                  })}
                />
                {errors.barcode && (
                  <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                    {errors.barcode.message}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="copy-cond" className="mb-1 block text-xs font-semibold">
                  Condition
                </label>
                <select id="copy-cond" className="archival-input" {...register('condition')}>
                  {COPY_CONDITIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="btn-primary w-full"
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  Add Copies
                </button>
              </div>
            </div>
          </form>

          {/* Copies Table with Inline Status/Condition Transitions */}
          <div tabIndex={0} role="region" aria-label="Book copies list" className="table-wrapper">
            <table className="archival-table">
              <thead>
                <tr>
                  <th scope="col">Barcode</th>
                  <th scope="col">Current Status</th>
                  <th scope="col">Condition</th>
                  <th scope="col">Acquired</th>
                  <th scope="col">Staff Status Transition</th>
                </tr>
              </thead>
              <tbody>
                {book.copies.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                      No physical copies yet. Mint copies using the form above.
                    </td>
                  </tr>
                ) : (
                  book.copies.map((copy: BookCopySummary) => {
                    const allowedNext = STAFF_MANUAL_COPY_TRANSITIONS[copy.status];
                    const canChangeStatus = allowedNext.length > 0;
                    const inCirculationOrHold =
                      copy.status === 'CHECKED_OUT' || copy.status === 'RESERVED_HOLD';
                    return (
                      <tr key={copy.id}>
                        <td className="font-code font-semibold">{copy.barcode}</td>
                        <td>
                          <CopyStatusBadge status={copy.status} />
                        </td>
                        <td>
                          <select
                            aria-label={`Condition for ${copy.barcode}`}
                            value={copy.condition}
                            disabled={updateCopyMutation.isPending || inCirculationOrHold}
                            title={
                              inCirculationOrHold
                                ? 'Condition cannot be edited while copy is checked out or on hold'
                                : undefined
                            }
                            onChange={(e) =>
                              updateCopyMutation.mutate({
                                copyId: copy.id,
                                condition: e.target.value as CopyCondition,
                              })
                            }
                            className="archival-input !w-28 !py-1 text-xs disabled:opacity-60"
                          >
                            {COPY_CONDITIONS.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {formatDate(copy.acquiredAt)}
                        </td>
                        <td>
                          {canChangeStatus ? (
                            <div className="flex flex-wrap gap-1.5">
                              {allowedNext.map((target) => (
                                <button
                                  key={target}
                                  type="button"
                                  disabled={updateCopyMutation.isPending}
                                  onClick={() =>
                                    updateCopyMutation.mutate({
                                      copyId: copy.id,
                                      status: target,
                                    })
                                  }
                                  className="btn-secondary !px-2.5 !py-1 text-xs"
                                >
                                  Set {target}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <CopyConditionBadge condition={copy.condition} />
                              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {copy.status === 'RETIRED'
                                  ? 'Terminal'
                                  : 'Managed via Circulation / Holds'}
                              </span>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ============================================================================
 * Create Category Modal
 * ========================================================================== */
function CategoryFormModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateCategoryRequest>({
    resolver: zodResolver(CreateCategoryRequestSchema),
    defaultValues: { name: '', code: '', description: '' },
  });

  const onSubmit = async (values: CreateCategoryRequest) => {
    try {
      const cat = await categoriesApi.create(values);
      toast.success('Category created', `${cat.name} (${cat.code})`);
      reset();
      onCreated();
      onClose();
    } catch (err) {
      toast.fromError(err, 'Could not create category');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New Collection Category"
      size="sm"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form="category-create-form"
            disabled={isSubmitting}
            className="btn-primary"
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Create Category
          </button>
        </>
      }
    >
      <form id="category-create-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <label htmlFor="cat-name" className="mb-1 block text-xs font-semibold uppercase">
            Category Name
          </label>
          <input
            id="cat-name"
            placeholder="Architecture & Urbanism"
            className="archival-input"
            {...register('name')}
          />
          {errors.name && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.name.message}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="cat-code" className="mb-1 block text-xs font-semibold uppercase">
            Short Code (Uppercase)
          </label>
          <input
            id="cat-code"
            placeholder="ARCH"
            className="archival-input font-code uppercase"
            {...register('code')}
          />
          {errors.code && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.code.message}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="cat-desc" className="mb-1 block text-xs font-semibold uppercase">
            Description
          </label>
          <textarea id="cat-desc" rows={3} className="archival-input" {...register('description')} />
        </div>
      </form>
    </Modal>
  );
}
