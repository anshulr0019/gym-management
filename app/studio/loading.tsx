export default function StudioLoading() {
  return <div className="stack" role="status" aria-label="Loading Studio">
    <div className="ops-skeleton ops-skeleton--heading"/><div className="ops-grid">
      {[1, 2, 3, 4].map(item => <div key={item} className="ops-skeleton"/>)}
    </div>
  </div>;
}
