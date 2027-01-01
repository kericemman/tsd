import type { ReactNode } from "react";

export function DeskHeader({
  label,
  title,
  description,
  actions,
}: {
  label: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header className="newsroom-top desk-header">
      <div>
        <p className="eyebrow">{label}</p>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions && <div className="desk-header-actions">{actions}</div>}
    </header>
  );
}

export function DeskEmpty({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <div className="desk-empty">
      <strong>{title}</strong>
      <p>{detail}</p>
      {action}
    </div>
  );
}
