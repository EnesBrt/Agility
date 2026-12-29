export function Labels({ labels, limit }: { labels: string[]; limit?: number }) {
  if (!labels.length) return null;
  return (
    <span className="task-labels" title={labels.join(", ")}>
      {labels.slice(0, limit).map((name) => (
        <span key={name}>{name}</span>
      ))}
      {limit && labels.length > limit && (
        <span>
          +{labels.length - limit}
          <span className="sr-only"> {labels.slice(limit).join(", ")}</span>
        </span>
      )}
    </span>
  );
}
