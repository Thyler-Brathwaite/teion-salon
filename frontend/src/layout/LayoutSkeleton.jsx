import '../css/layout/LayoutSkeleton.css'

export default function LayoutSkeleton() {
  return (
    <div className="layout-skeleton" role="status" aria-label="Loading" data-field="bone">
      <span className="layout-skeleton-bar" />
      <span className="layout-skeleton-bar layout-skeleton-bar-short" />
    </div>
  )
}
