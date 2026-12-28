'use client';
import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { api, useSession } from './_lib';
import { AdminIcon } from './_icons';
import './admin.css';

const NAV = [
  { href: '/admin/dashboard', label: 'Übersicht', icon: 'dashboard' as const },
  { href: '/admin/orders', label: 'Bestellungen', icon: 'orders' as const },
  { href: '/admin/stats', label: 'Statistiken', icon: 'chart' as const, managers: true },
  { href: '/admin/products', label: 'Produkte & Kategorien', icon: 'products' as const, managers: true },
  { href: '/admin/zones', label: 'Lieferzonen', icon: 'zones' as const, managers: true },
  { href: '/admin/users', label: 'Nutzer', icon: 'users' as const, managers: true },
  { href: '/admin/settings', label: 'Einstellungen', icon: 'settings' as const, webmaster: true },
  { href: '/admin/mail', label: 'E-Mail-Versand', icon: 'log' as const, managers: true },
  { href: '/admin/log', label: 'Protokoll', icon: 'log' as const, managers: true },
];
const ROLE_LABELS: Record<string, string> = { staff: 'Mitarbeiter', admin: 'Administrator', webmaster: 'Webmaster' };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, csrf, loading, reload } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const isLogin = pathname === '/admin';

  // Session bei jeder Routenänderung neu prüfen (z. B. nach Login-Redirect).
  useEffect(() => { reload(); }, [pathname, reload]);

  useEffect(() => {
    if (!loading && !user && !isLogin) router.replace('/admin');
    if (!loading && user && isLogin) router.replace('/admin/dashboard');
  }, [loading, user, isLogin, router]);

  if (isLogin) return <>{children}</>;
  if (loading || !user) {
    return (
      <>
        <div className="adm-loading" role="status">Verwaltung lädt …</div>
      </>
    );
  }

  const visible = NAV.filter((n) => (!n.webmaster || user.role === 'webmaster') && (!n.managers || (!user.demo && user.role !== 'staff')));
  const current = visible.find((n) => pathname === n.href || pathname.startsWith(n.href + '/'));
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  return (
    <div className="adm">
      <aside className={'adm-side' + (menuOpen ? ' is-open' : '')}>
        <Link className="adm-brand" href="/admin/dashboard" onClick={() => setMenuOpen(false)}>
          <Image src="/img/logo.webp" alt="Döner Station" width={76} height={53} />
          <span>Verwaltung</span>
        </Link>
        <button className="adm-menu" type="button" aria-expanded={menuOpen} aria-controls="adm-navigation" onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? 'Menü schließen' : 'Menü'} <span aria-hidden="true"><AdminIcon name={menuOpen ? 'close' : 'menu'} size={18} /></span>
        </button>
        <nav id="adm-navigation" aria-label="Admin-Navigation">
          {visible.map((n) => (
            <Link key={n.href} href={n.href} className={current === n ? 'on' : ''} aria-current={current === n ? 'page' : undefined} onClick={() => setMenuOpen(false)}>
              <span className="adm-nav-icon" aria-hidden="true"><AdminIcon name={n.icon} /></span>{n.label}
            </Link>
          ))}
        </nav>
        <div className="adm-user">
          <div className="adm-user-card"><span className="adm-avatar" aria-hidden="true">{initials}</span><div><b>{user.name}</b><small>{ROLE_LABELS[user.role] || user.role}</small></div></div>
          <button type="button" onClick={async () => { try { await api('/api/auth/logout', { method: 'POST', csrf }); window.location.replace('/admin'); } catch { setLogoutError('Abmeldung fehlgeschlagen. Bitte erneut versuchen.'); reload(); } }}>Abmelden <span aria-hidden="true"><AdminIcon name="arrow" size={16} /></span></button>
          {logoutError && <p role="alert">{logoutError}</p>}
        </div>
      </aside>
      <div className="adm-workspace">
        <header className="adm-toolbar">
          <span>Verwaltung <span aria-hidden="true">/</span> <b>{current?.label || 'Arbeitsbereich'}</b></span>
          <Link href="/">Zur Website <span aria-hidden="true"><AdminIcon name="arrow" size={16} /></span></Link>
        </header>
        <main className="adm-main">{children}</main>
      </div>
    </div>
  );
}
