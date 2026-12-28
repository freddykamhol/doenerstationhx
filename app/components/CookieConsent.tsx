'use client';

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import Link from 'next/link';
import styles from './CookieConsent.module.css';

type Choice = 'necessary' | 'maps' | 'declined';
type Preference = Choice | 'pending' | 'loading';
const storageKey = 'ds3-cookie-choice-v1';
const preferenceChanged = 'doener-cookie-choice';
const lifetime = 180 * 24 * 60 * 60 * 1000;
let memoryChoice: { choice: Choice; expiresAt: number } | undefined;
const choiceLabels: Record<Choice, string> = {
  necessary: 'Nur nötige',
  maps: 'Alle erlauben',
  declined: 'Ablehnen',
};

function subscribe(notify: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) notify();
  }
  window.addEventListener('storage', onStorage);
  window.addEventListener(preferenceChanged, notify);
  window.addEventListener('focus', notify);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(preferenceChanged, notify);
    window.removeEventListener('focus', notify);
  };
}

function getPreference(): Preference {
  if (memoryChoice && memoryChoice.expiresAt > Date.now()) return memoryChoice.choice;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (typeof saved?.choice === 'string' && Object.hasOwn(choiceLabels, saved.choice) &&
        Number.isFinite(saved.expiresAt) && saved.expiresAt > Date.now()) return saved.choice;
  } catch {}
  return 'pending';
}

const serverPreference = (): Preference => 'loading';

const ConsentContext = createContext<{
  preference: Preference;
  settingsOpen: boolean;
  openSettings: (trigger: HTMLElement) => void;
  saveChoice: (choice: Choice) => void;
} | null>(null);

export function CookieConsentProvider({ children }: { children: ReactNode }) {
  const preference = useSyncExternalStore(subscribe, getPreference, serverPreference);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);

  function openSettings(element: HTMLElement) {
    trigger.current = element;
    setSettingsOpen(true);
  }

  function saveChoice(choice: Choice) {
    const saved = { choice, expiresAt: Date.now() + lifetime };
    try {
      localStorage.setItem(storageKey, JSON.stringify(saved));
      memoryChoice = undefined;
    } catch { memoryChoice = saved; }
    window.dispatchEvent(new Event(preferenceChanged));
    setSettingsOpen(false);
    if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
    trigger.current = null;
  }

  return <ConsentContext.Provider value={{ preference, settingsOpen, openSettings, saveChoice }}>
    {children}
  </ConsentContext.Provider>;
}

function useConsent() {
  const context = useContext(ConsentContext);
  if (!context) throw new Error('CookieConsentProvider fehlt');
  return context;
}

export function CookieSettingsButton({ className, children = 'Cookie-Einstellungen' }: { className?: string; children?: ReactNode }) {
  const { openSettings } = useConsent();
  return <button type="button" className={className} onClick={(event) => openSettings(event.currentTarget)}>
    {children}
  </button>;
}

export function CookieBanner() {
  const { preference, settingsOpen, saveChoice } = useConsent();
  const banner = useRef<HTMLElement>(null);

  useEffect(() => {
    if (settingsOpen) banner.current?.focus({ preventScroll: true });
  }, [settingsOpen]);

  if (!settingsOpen && preference !== 'pending') return null;
  return <section className={styles.banner} ref={banner} tabIndex={-1} aria-labelledby="cookie-banner-heading">
    <div>
      <h2 id="cookie-banner-heading">Cookie-Einstellungen</h2>
      <p>Der Shop speichert notwendige Daten für den Warenkorb und die Bestellung. Wenn du Google Maps erlaubst, laden wir die Karte von Google. Dabei erhält Google unter anderem deine IP-Adresse und kann Cookies setzen.</p>
      {settingsOpen && preference !== 'pending' && preference !== 'loading' &&
        <p>Aktuelle Auswahl: {choiceLabels[preference]}</p>}
      <Link href="/cookies">Cookie-Richtlinie</Link>
    </div>
    <div className={styles.actions}>
      <button type="button" onClick={() => saveChoice('necessary')}>{choiceLabels.necessary}</button>
      <button type="button" onClick={() => saveChoice('maps')}>{choiceLabels.maps}</button>
      <button type="button" onClick={() => saveChoice('declined')}>{choiceLabels.declined}</button>
    </div>
  </section>;
}

export function GoogleMapEmbed() {
  const { preference } = useConsent();
  if (preference === 'maps') {
    return <iframe
      title="Karte: Döner Station, Brenkhäuser Straße 14, 37671 Höxter"
      src="https://www.google.com/maps?q=Brenkh%C3%A4user%20Stra%C3%9Fe%2014%2C%2037671%20H%C3%B6xter&output=embed"
      loading="lazy"
      referrerPolicy="strict-origin-when-cross-origin"
      allowFullScreen
    />;
  }

  return <div className={styles.mapPlaceholder}>
    <strong>Standort auf der Karte ansehen</strong>
    <p>Die Karte lässt sich in den Cookie-Einstellungen freigeben.</p>
    <CookieSettingsButton className="btn btn-line" />
  </div>;
}
