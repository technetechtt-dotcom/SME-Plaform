import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';
const scope=new AsyncLocalStorage();
export function tenantContext(fn){return scope.run({},fn);}
export function bindTenant(id){const state=scope.getStore();if(!state)throw Error('Missing tenant context');if(state.id&&state.id!==id)throw Error('Tenant context cannot change');state.id=id;}
const { Pool } = pg;
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const rawPool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
  max: 15,
  idleTimeoutMillis: 30000
});
async function restrict(client){const id=scope.getStore()?.id;if(id){await client.query('SET LOCAL ROLE edp_tenant');await client.query("SELECT set_config('edp.tenant_id',$1,true)",[id]);}}
export const pool={query(...args){if(!scope.getStore()?.id)return rawPool.query(...args);return transaction(client=>client.query(...args));},end(){return rawPool.end();}};
export async function transaction(fn) {
  const client = await rawPool.connect();
  try {
    await client.query('BEGIN');
    await restrict(client);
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
