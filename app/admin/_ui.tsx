import type { ReactNode } from 'react';

export function AdminHeading({ title, description, children }: {
  title: string; description: string; children?: ReactNode;
}) {
  return (
    <header className="adm-section-heading">
      <div><h1>{title}</h1><p>{description}</p></div>
      {children && <div className="adm-section-actions">{children}</div>}
    </header>
  );
}

export function Availability({ active }: { active: boolean }) {
  return <span className={'adm-badge ' + (active ? 'abgeschlossen' : '')}>{active ? 'Aktiv' : 'Deaktiviert'}</span>;
}
