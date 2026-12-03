import {z} from 'zod';
import {pool} from './db.js';
export async function certificateVerificationRoutes(app){
 app.get('/public/certificates/:id',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(r,reply)=>{
  const id=z.uuid().safeParse(r.params.id);
  reply.header('Cache-Control','no-store');
  if(!id.success)return reply.code(404).send({error:'Completion record not found'});
  const row=(await pool.query('SELECT * FROM public.verify_completion($1)',[id.data])).rows[0];
  if(!row)return reply.code(404).send({error:'Completion record not found'});
  return row;
 });
}
