import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
const root='/organisations/:orgId/enterprise',admin=allow('owner','admin'),member=allow('beneficiary');
const uuid=z.uuid(),name=z.string().trim().min(2).max(200),note=z.string().trim().min(1).max(4000),cents=z.number().int().min(0).max(10000000000);
const tx=(r,f)=>tenantTransaction(r.tenant.id,r.user.id,f);
async function audit(c,r,action,id){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,'enterprise',id,{}]);}
export async function enterpriseRoutes(app){
 app.get(root+'/esd',{preHandler:admin},async r=>tx(r,async c=>{
 const a=[r.tenant.id];
 const enrolments=(await c.query('SELECT e.id,p.name AS programme_name,u.email FROM enrolments e JOIN programmes p ON p.id=e.programme_id JOIN users u ON u.id=e.beneficiary_id WHERE e.organisation_id=$1 ORDER BY p.name,u.email',a)).rows;
 const cases=(await c.query('SELECT s.*,p.name AS programme_name,u.email FROM esd_cases s JOIN programmes p ON p.id=s.programme_id JOIN users u ON u.id=s.beneficiary_id WHERE s.organisation_id=$1 ORDER BY p.name,u.email',a)).rows;
 const records=(await c.query('SELECT * FROM esd_records WHERE organisation_id=$1 ORDER BY created_at DESC LIMIT 500',a)).rows;
 const documents=(await c.query("SELECT id,filename FROM private_documents WHERE organisation_id=$1 AND scan_status='clean' ORDER BY filename",a)).rows;
 return {enrolments,cases,records,documents};
 }));
 app.post(root+'/esd/cases',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({enrolmentId:uuid}).parse(r.body);
 const row=(await c.query('INSERT INTO esd_cases(organisation_id,programme_id,beneficiary_id) SELECT organisation_id,programme_id,beneficiary_id FROM enrolments WHERE organisation_id=$1 AND id=$2 ON CONFLICT DO NOTHING RETURNING *',[r.tenant.id,d.enrolmentId])).rows[0];
 if(!row)return reply.code(409).send({error:'Enrolment unavailable or ESD case exists'});await audit(c,r,'esd.case_created',row.id);return row;
 }));
 app.patch(root+'/esd/cases/:id',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({status:z.enum(['qualified','rejected']),note}).parse(r.body);
 const row=(await c.query("UPDATE esd_cases SET status=$3,qualification_note=$4,verified_by=$5,verified_at=now() WHERE organisation_id=$1 AND id=$2 AND status='pending' RETURNING *",[r.tenant.id,uuid.parse(r.params.id),d.status,d.note,r.user.id])).rows[0];
 if(!row)return reply.code(409).send({error:'Pending case not found'});await audit(c,r,'esd.qualification_reviewed',row.id);return row;
 }));
 app.post(root+'/esd/records',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({caseId:uuid,kind:z.enum(['intervention','evaluation','contract','performance','bbbee_evidence']),title:name,details:note,dueOn:z.iso.date().nullable(),amountCents:cents.nullable(),documentId:uuid.nullable()}).parse(r.body);
 if(d.kind==='bbbee_evidence'&&!d.documentId)return reply.code(400).send({error:'Clean evidence document required'});
 const row=(await c.query(`INSERT INTO esd_records(organisation_id,case_id,kind,title,details,due_on,amount_cents,document_id,created_by) SELECT $1,s.id,$3,$4,$5,$6,$7,$8,$9 FROM esd_cases s WHERE s.organisation_id=$1 AND s.id=$2 AND ($3 NOT IN ('contract','performance') OR s.status='qualified') AND ($8::uuid IS NULL OR EXISTS(SELECT 1 FROM private_documents d WHERE d.id=$8 AND d.organisation_id=$1 AND d.scan_status='clean')) RETURNING *`,[r.tenant.id,d.caseId,d.kind,d.title,d.details,d.dueOn,d.amountCents,d.documentId,r.user.id])).rows[0];
 if(!row)return reply.code(409).send({error:'Case, qualification or clean evidence unavailable'});await audit(c,r,'esd.record_created',row.id);return row;
 }));
 app.patch(root+'/esd/records/:id',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({status:z.enum(['approved','rejected','completed'])}).parse(r.body);
 const row=(await c.query(`UPDATE esd_records SET status=$3,reviewed_by=$4 WHERE organisation_id=$1 AND id=$2 AND ((status='draft' AND $3 IN ('approved','rejected') AND created_by<>$4) OR (status='approved' AND $3='completed')) AND ($3<>'approved' OR document_id IS NULL OR EXISTS(SELECT 1 FROM private_documents d WHERE d.id=esd_records.document_id AND d.organisation_id=$1 AND d.scan_status='clean')) RETURNING *`,[r.tenant.id,uuid.parse(r.params.id),d.status,r.user.id])).rows[0];
 if(!row)return reply.code(409).send({error:'Invalid transition; independent reviewer and clean evidence required'});await audit(c,r,'esd.record_reviewed',row.id);return row;
 }));
 app.get(root+'/operations',{preHandler:member},async r=>tx(r,async c=>{
 const a=[r.tenant.id,r.user.id];
 const customers=(await c.query('SELECT * FROM business_customers WHERE organisation_id=$1 AND owner_id=$2 ORDER BY name',a)).rows;
 const stock=(await c.query('SELECT * FROM business_stock WHERE organisation_id=$1 AND owner_id=$2 ORDER BY name',a)).rows;
 const transactions=(await c.query('SELECT * FROM business_transactions WHERE organisation_id=$1 AND owner_id=$2 ORDER BY created_at DESC LIMIT 500',a)).rows;
 return {customers,stock,transactions};
 }));
 app.post(root+'/customers',{preHandler:member},async r=>tx(r,async c=>{
 const d=z.object({name,email:z.email().or(z.literal('')),notes:z.string().max(4000)}).parse(r.body);
 const row=(await c.query('INSERT INTO business_customers(organisation_id,owner_id,name,email,notes) VALUES($1,$2,$3,$4,$5) RETURNING *',[r.tenant.id,r.user.id,d.name,d.email,d.notes])).rows[0];await audit(c,r,'business.customer_created',row.id);return row;
 }));
 app.post(root+'/stock',{preHandler:member},async r=>tx(r,async c=>{
 const d=z.object({sku:name,name,priceCents:cents}).parse(r.body);
 const row=(await c.query('INSERT INTO business_stock(organisation_id,owner_id,sku,name,price_cents) VALUES($1,$2,$3,$4,$5) RETURNING *',[r.tenant.id,r.user.id,d.sku,d.name,d.priceCents])).rows[0];await audit(c,r,'business.stock_created',row.id);return row;
 }));
 app.post(root+'/transactions',{preHandler:member},async(r,reply)=>tx(r,async c=>{
 const d=z.object({kind:z.enum(['quote','invoice','expense','sale','stock_receipt']),customerId:uuid.nullable(),stockId:uuid.nullable(),description:note,quantity:z.number().int().min(1).max(1000000),unitCents:cents}).parse(r.body);
 const a=[r.tenant.id,r.user.id];
 if(['quote','invoice','sale'].includes(d.kind)&&!d.customerId)return reply.code(400).send({error:'Customer required'});
 if(['stock_receipt','sale'].includes(d.kind)&&!d.stockId)return reply.code(400).send({error:'Stock item required'});
 if(d.customerId&&!(await c.query('SELECT id FROM business_customers WHERE organisation_id=$1 AND owner_id=$2 AND id=$3',[...a,d.customerId])).rowCount)return reply.code(404).send({error:'Customer not found'});
 if(d.stockId&&!(await c.query('SELECT id FROM business_stock WHERE organisation_id=$1 AND owner_id=$2 AND id=$3',[...a,d.stockId])).rowCount)return reply.code(404).send({error:'Stock item not found'});
 if(['sale','stock_receipt'].includes(d.kind)){
 const q=await c.query('UPDATE business_stock SET quantity=quantity+$4 WHERE organisation_id=$1 AND owner_id=$2 AND id=$3 AND quantity::bigint+$4 BETWEEN 0 AND 2147483647 RETURNING id',[...a,d.stockId,d.kind==='sale'?-d.quantity:d.quantity]);
 if(!q.rowCount)return reply.code(409).send({error:'Insufficient stock or quantity limit'});
 }
 const row=(await c.query('INSERT INTO business_transactions(organisation_id,owner_id,kind,customer_id,stock_id,description,quantity,unit_cents,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[...a,d.kind,d.customerId,d.stockId,d.description,d.quantity,d.unitCents,['quote','invoice'].includes(d.kind)?'draft':'recorded'])).rows[0];await audit(c,r,'business.transaction_recorded',row.id);return row;
 }));
 app.patch(root+'/transactions/:id',{preHandler:member},async(r,reply)=>tx(r,async c=>{
 const d=z.object({status:z.enum(['issued','paid','void'])}).parse(r.body);
 const row=(await c.query(`UPDATE business_transactions SET status=$4 WHERE organisation_id=$1 AND owner_id=$2 AND id=$3 AND ((kind IN ('quote','invoice') AND status='draft' AND $4 IN ('issued','void')) OR (kind='invoice' AND status='issued' AND $4='paid')) RETURNING *`,[r.tenant.id,r.user.id,uuid.parse(r.params.id),d.status])).rows[0];
 if(!row)return reply.code(409).send({error:'Invalid transaction transition'});await audit(c,r,'business.transaction_status',row.id);return row;
 }));
}
