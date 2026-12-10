export function BookSkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="books-grid" aria-busy="true" aria-label="Loading books">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="book-card skeleton-card">
          <div className="book-card-top">
            <div className="skeleton-box skeleton-cover" />
            <div className="skeleton-meta-col">
              <div className="skeleton-box skeleton-pill" />
              <div className="skeleton-box skeleton-title" />
              <div className="skeleton-box skeleton-author" />
              <div className="skeleton-box skeleton-avail" />
            </div>
          </div>
          <div className="skeleton-box skeleton-desc-1" />
          <div className="skeleton-box skeleton-desc-2" />
          <div className="skeleton-box skeleton-footer" />
        </div>
      ))}
    </div>
  );
}
