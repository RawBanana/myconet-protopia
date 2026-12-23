import './page-loading.css'

/** The page's outline, shown the moment a link is clicked while its content loads (each section's loading.tsx) */
export default function PageLoading() {
  return (
    <div className="v4-page pl" role="status" aria-label="Loading">
      <i className="pl-title" /><i className="pl-line" />
      <div className="pl-rows" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <i key={i} />)}</div>
    </div>
  )
}
