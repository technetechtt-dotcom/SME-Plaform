import { readdir,readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool,transaction } from './db.js';
const folder=fileURLToPath(new URL('../migrations/',import.meta.url));
try {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const migrations=(await readdir(folder)).filter(x=>/^\d+_.+\.sql$/.test(x)).sort();
  for(const filename of migrations) {
    const sql=await readFile(new URL('../migrations/'+filename,import.meta.url),'utf8');
    const applied=await transaction(async client=>{
      await client.query('SELECT pg_advisory_xact_lock(72619421)');
      if((await client.query('SELECT 1 FROM schema_migrations WHERE filename=$1',[filename])).rowCount)return false;
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(filename) VALUES($1)',[filename]);
      return true;
    });
    if(applied)console.log('Applied:',filename);
  }
}finally{await pool.end();}
