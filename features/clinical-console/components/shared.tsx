import type { ReactNode } from "react";

export function SectionHeading({ id, title, note, actions }: { id: string; title: string; note: string; actions?: ReactNode }) {
  return (
    <div className="section-heading">
      <div>
        <h1 id={id}>{title}</h1>
        <p className="section-note">{note}</p>
      </div>
      {actions ? <div className="section-actions">{actions}</div> : null}
    </div>
  );
}

export function PanelHeader({ title, badge, warning = false }: { title: string; badge?: string; warning?: boolean }) {
  return (
    <div className="panel-header">
      <h2>{title}</h2>
      {badge ? <span className={warning ? "badge warning" : "badge"}>{badge}</span> : null}
    </div>
  );
}

/** Headline numbers in one ruled strip: label, value, what it means. */
export function SummaryStrip({ label, items }: { label: string; items: { label: string; value: string; note: string }[] }) {
  return (
    <dl className="summary-strip" aria-label={label}>
      {items.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd><dd className="note">{item.note}</dd></div>)}
    </dl>
  );
}

export function FactList({ rows }: { rows: readonly (readonly [label: string, value: ReactNode])[] }) {
  return <dl className="fact-list">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

/** Wide tables scroll inside their own box, which keyboard users can reach. */
export function DataTable({ caption, head, children }: { caption: string; head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="table-scroll" role="region" aria-label={caption} tabIndex={0}>
      <table className="data-table">
        <caption className="visually-hidden">{caption}</caption>
        <thead><tr>{head.map((cell, i) => <th scope="col" key={i}>{cell}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
