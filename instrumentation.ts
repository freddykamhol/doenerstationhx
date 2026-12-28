export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NEXT_PHASE !== 'phase-production-build') {
    const { mariaRequested } = await import('./lib/admin/mariadb-store');
    if (mariaRequested()) {
      const { loadDB } = await import('./lib/admin/store');
      try { await loadDB(); }
      catch (error) {
        console.error('MariaDB-Inbetriebnahme fehlgeschlagen:', error instanceof Error ? error.message : 'Datenstore nicht verfügbar');
      }
    }
    const { startMailWorker } = await import('./lib/admin/mail-queue');
    startMailWorker();
  }
}
