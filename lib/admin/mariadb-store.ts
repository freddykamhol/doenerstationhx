import { createHash } from 'node:crypto';
import { connect } from 'node:net';
import { createPool, type Pool, type PoolConnection, type RowDataPacket } from 'mysql2/promise';
import { resolveTarget, validHost, validPort } from './integrations';

export function mariaRequested(): boolean {
  const mode = process.env.ADMIN_STORE;
  if (mode && mode !== 'json' && mode !== 'mariadb') throw new Error('Ungültiger ADMIN_STORE');
  const configured = Object.keys(process.env).some((key) => key.startsWith('DS_MARIADB_') && !!process.env[key]);
  if (mode === 'json' && configured) throw new Error('Widersprüchliche Datenstore-Konfiguration');
  return mode === 'mariadb' || configured;
}

export function mariaKeyProof(): string {
  const key = process.env.ADMIN_SECRET_KEY?.trim();
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) throw new Error('MariaDB benötigt ADMIN_SECRET_KEY');
  return createHash('sha256').update('doenerstation-store-key-v1:').update(Buffer.from(key, 'hex')).digest('hex');
}

export function mariaConfig() {
  const host = process.env.DS_MARIADB_HOST;
  const port = Number(process.env.DS_MARIADB_PORT || 3306);
  const database = process.env.DS_MARIADB_DATABASE;
  const user = process.env.DS_MARIADB_USER;
  const password = process.env.DS_MARIADB_PASSWORD;
  if (!validHost(host) || !validPort(port) || !database || !/^[a-zA-Z0-9_-]{1,64}$/.test(database) ||
      !user || user.length > 120 || !password || password.length > 1024) throw new Error('MariaDB-Laufzeitkonfiguration ist unvollständig');
  return { host, port, database, user, password };
}

interface StateRow extends RowDataPacket {
  payload: Buffer;
  source_hash: string | null;
  key_proof: string;
  verified: number;
}

interface AssetRow extends RowDataPacket {
  content: Buffer;
}

let preparing: Promise<Pool> | undefined;

export function mariaPool(prepare: (connection: PoolConnection) => Promise<void>): Promise<Pool> {
  preparing ??= connectAndPrepare(prepare).catch((error: unknown) => {
    preparing = undefined;
    throw error;
  });
  return preparing;
}

async function connectAndPrepare(prepare: (connection: PoolConnection) => Promise<void>): Promise<Pool> {
  const { host, port, database, user, password } = mariaConfig();
  const address = await resolveTarget('mariadb', host, port, true);
  const pool = createPool({
    host, port, database, user, password, connectionLimit: 8, queueLimit: 32, connectTimeout: 8000,
    ssl: { rejectUnauthorized: true, verifyIdentity: true, minVersion: 'TLSv1.2' },
    stream: () => connect({ host: address, port }),
  });
  try {
    const connection = await pool.getConnection();
    try {
      const lock = 'doenerstation:' + createHash('sha256').update(database).digest('hex').slice(0, 40);
      const [rows] = await connection.execute<(RowDataPacket & { acquired: number })[]>('SELECT GET_LOCK(?, 15) AS acquired', [lock]);
      if (rows[0]?.acquired !== 1) throw new Error('MariaDB-Migration läuft bereits');
      try {
        await connection.query(`CREATE TABLE IF NOT EXISTS ds_store (
          id TINYINT UNSIGNED PRIMARY KEY,
          payload LONGBLOB NOT NULL,
          source_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
          key_proof CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
          verified TINYINT UNSIGNED NOT NULL DEFAULT 0
        ) ENGINE=InnoDB`);
        await connection.query(`CREATE TABLE IF NOT EXISTS ds_uploads (
          name VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
          content LONGBLOB NOT NULL
        ) ENGINE=InnoDB`);
        const [engines] = await connection.query<(RowDataPacket & { ENGINE: string })[]>(
          "SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('ds_store', 'ds_uploads')");
        if (engines.length !== 2 || engines.some((table) => table.ENGINE !== 'InnoDB')) throw new Error('MariaDB benötigt InnoDB');
        await prepare(connection);
      } finally {
        await connection.execute('SELECT RELEASE_LOCK(?)', [lock]);
      }
    } catch (error) {
      connection.destroy();
      throw error;
    }
    connection.release();
    return pool;
  } catch (error) {
    await pool.end();
    throw error;
  }
}

export async function readMariaState(connection: Pool | PoolConnection, locked = false): Promise<StateRow | undefined> {
  const [rows] = await connection.query<StateRow[]>({
    sql: locked ? 'SELECT payload, source_hash, key_proof, verified FROM ds_store WHERE id = 1 FOR UPDATE' :
      'SELECT payload, source_hash, key_proof, verified FROM ds_store WHERE id = 1',
    timeout: 15_000,
  });
  return rows[0];
}

export async function readMariaAsset(connection: Pool | PoolConnection, name: string): Promise<Buffer | null> {
  const [rows] = await connection.execute<AssetRow[]>({ sql: 'SELECT content FROM ds_uploads WHERE name = ?', timeout: 15_000 }, [name]);
  return rows[0]?.content ?? null;
}

export async function insertMariaAsset(connection: PoolConnection, name: string, data: Buffer): Promise<void> {
  await connection.execute('INSERT INTO ds_uploads (name, content) VALUES (?, ?)', [name, data]);
}
