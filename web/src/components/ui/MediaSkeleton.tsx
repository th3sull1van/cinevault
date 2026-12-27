/**
 * @module web/src/components/ui/MediaSkeleton
 * Lightweight opacity-only GPU skeletons for Home and Catalog loading states.
 */

const CATALOG_ITEMS = Array.from({ length: 12 }, (_, i) => i);
const ROW_ITEMS = Array.from({ length: 7 }, (_, i) => i);

export function CatalogSkeleton({ label }: { label: string }) {
  return (
    <div className="poster-grid" role="status" aria-busy="true" aria-label={label}>
      {CATALOG_ITEMS.map((idx) => (
        <div key={idx} className="skeleton-card" aria-hidden="true">
          <div className="skeleton-box skeleton-card__poster" />
          <div className="skeleton-box skeleton-card__line" />
          <div className="skeleton-box skeleton-card__line skeleton-card__line--short" />
        </div>
      ))}
    </div>
  );
}

export function HomeSkeleton({ label }: { label: string }) {
  return (
    <main role="status" aria-busy="true" aria-label={label}>
      <div className="skeleton-box skeleton-hero" aria-hidden="true" />
      <div className="skeleton-rows" aria-hidden="true">
        {[0, 1].map((row) => (
          <div key={row}>
            <div className="skeleton-box skeleton-row__title" />
            <div className="skeleton-row__track">
              {ROW_ITEMS.map((idx) => (
                <div key={idx} className="skeleton-box skeleton-row__card" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
