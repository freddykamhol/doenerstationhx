import { loadDB, mutate, newId, nowISO, type UserRec } from './store';
import { appendLog } from './log';
import { hashPassword, isDemo, validNewPassword } from './auth';

let initialization: Promise<void> | undefined;

export function ensureInit(): Promise<void> {
  initialization ??= initialize().catch((error) => {
    initialization = undefined;
    throw error;
  });
  return initialization;
}

async function initialize() {
  const db = await loadDB();
  const username = (process.env.ADMIN_USER || 'admin').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const masterPassword = process.env.ADMIN_MASTER_PASSWORD;
  const createAdmin = !db.users.some((u) => !isDemo(u));
  const demo = process.env.DEMO_USER === '1' && !db.users.some((u) => u.username.toLowerCase() === 'demo');
  const makeUser = (username: string, name: string, role: UserRec['role'], passwordHash: string): UserRec => ({
    id: newId('u_'), username, name, role, active: true, passwordHash, createdAt: nowISO(), updatedAt: nowISO(),
  });
  const adminUser = createAdmin && /^[a-z0-9_.-]{1,64}$/.test(username) && username !== 'demo' && validNewPassword(password)
    ? makeUser(username, 'Webmaster', 'webmaster', await hashPassword(password)) : null;
  const masterHash = !db.settings.masterHash && validNewPassword(masterPassword) &&
    masterPassword !== password
    ? await hashPassword(masterPassword) : null;
  const demoUser = demo ? { ...makeUser('demo', 'Demo', 'staff', await hashPassword('demo123')), demo: true } : null;
  if (!adminUser && !masterHash && !demoUser) return;
  await mutate((current) => {
    if (adminUser && !current.users.some((u) => !isDemo(u))) {
      current.users.push(adminUser);
      appendLog(current, 'system', 'user.bootstrap', 'user:' + adminUser.id, 'Webmaster eingerichtet');
    }
    if (masterHash && !current.settings.masterHash) {
      current.settings.masterHash = masterHash;
      appendLog(current, 'system', 'master.bootstrap', 'settings', 'Masterpasswort eingerichtet');
    }
    if (demoUser && !current.users.some((u) => u.username.toLowerCase() === 'demo')) {
      current.users.push(demoUser);
      current.settings.demoEnabled = true;
    }
  });
}
