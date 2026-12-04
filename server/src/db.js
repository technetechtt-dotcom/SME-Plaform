import pg from 'pg';
import {readdir} from 'node:fs/promises';
import { AsyncLocalStorage } from 'node:async_hooks';

const { Pool } = pg;

// Tenant request context. Handlers run inside tenantContext(); resolveTenant
// binds the organisation so pooled queries can switch to the restricted
// edp_tenant role (see migrations 007+) for database-enforced isolation.
const scope = new AsyncLocalStorage();
export function tenantContext(fn) { return scope.run({}, fn); }
export function bindTenant(id,userId,role) {
  const state = scope.getStore();
  if (!state) throw Error('Missing tenant context');
  if (state.id && state.id !== id) throw Error('Tenant context cannot change');
  state.id = id;
  state.userId=userId;
  state.role=role;
}

function createPool(connectionString, label) {
  if (!connectionString) throw new Error(`${label} connection string is required`);
  return new Pool({
    connectionString,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
    max: Number(process.env.DATABASE_POOL_MAX || 15),
    idleTimeoutMillis: 30000,
    application_name: label
  });
}

const runtimeUrl = process.env.DATABASE_RUNTIME_URL || process.env.DATABASE_URL;
if (!runtimeUrl) throw new Error('DATABASE_RUNTIME_URL or DATABASE_URL is required');

// Runtime traffic should use the least-privilege sme_runtime login in deployed
// environments. DATABASE_URL remains the migration/owner connection.
const rawPool = createPool(runtimeUrl, 'sme-platform-runtime');

// Platform administration, privacy completion and public share resolution use
// a separate operator login; reporting uses a read-only login. Both fall back
// locally so development does not require three database users.
export const privilegedPool = createPool(
  process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL || runtimeUrl,
  'sme-platform-operator'
);
export const reportingPool = createPool(
  process.env.DATABASE_READONLY_URL || process.env.DATABASE_URL || runtimeUrl,
  'sme-platform-reporting'
);

async function restrict(client) {
  const id = scope.getStore()?.id;
  if (id) {
    await client.query('SET LOCAL ROLE edp_tenant');
    await client.query("SELECT set_config('edp.tenant_id', $1, true),set_config('app.organisation_id',$1,true),set_config('app.user_id',$2,true),set_config('app.actor_role',$3,true)", [id,scope.getStore()?.userId||'',scope.getStore()?.role||'']);
  }
}

// Facade: inside a bound tenant request, queries join a transaction so the
// restricted role applies; outside a tenant context they hit the raw pool.
export const pool = {
  query(...args) {
    if (!scope.getStore()?.id) return rawPool.query(...args);
    return transaction(client => client.query(...args));
  },
  end() { return rawPool.end(); }
};

export async function transaction(fn, activePool) {
  // An explicit pool (operator/reporting) never switches tenant role.
  const client = await (activePool || rawPool).connect();
  try {
    await client.query('BEGIN');
    if (!activePool) await restrict(client);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Tenant transaction for the production-platform modules: additionally sets
// the app.* GUCs used by the row-level policies in migration 004.
export async function tenantTransaction(orgId, userId, fn) {
  return transaction(async client => {
    await client.query(
      `SELECT set_config('app.organisation_id', $1, true), set_config('app.user_id', $2, true)`,
      [orgId, userId || '']
    );
    return fn(client);
  });
}

export async function databaseReady() {
  await rawPool.query('SELECT 1');
  const expected=(await readdir(new URL('../migrations/',import.meta.url))).filter(x=>/^\d+_.+\.sql$/.test(x));
  const {rows}=await rawPool.query('SELECT filename FROM schema_migrations');
  const applied=new Set(rows.map(r=>r.filename));
  if(expected.some(x=>!applied.has(x)))throw Error('Required database migration missing');
  return {status:'ready',migrations:expected.length};
}

export async function closePools() {
  await Promise.allSettled([rawPool.end(), privilegedPool.end(), reportingPool.end()]);
}
