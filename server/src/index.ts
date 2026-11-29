import express, { NextFunction, Request, RequestHandler, Response } from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { db, initDb, createDemoBusiness } from './db.js';
import { interpret } from './transactionParser.js';
import { askAccounts } from './queryEngine.js';

const app = express();
app.use(cors());
app.use(express.json({ limit:'1mb' }));

const error = (res: Response, status: number, message: string) => res.status(status).json({ error: message });
const businessId = (req: Request) => Number(req.query.businessId || req.body?.businessId || req.params.businessId);
const ready = initDb();

function asyncRoute(handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    void handler(req, res, next).catch(next);
  };
}

app.use('/api', asyncRoute(async (_req, _res, next) => {
  await ready;
  next();
}));

app.get('/api/health', (_req, res) => res.json({ ok:true, database:'connected' }));

app.get('/api/businesses', asyncRoute(async (_req, res) => {
  res.json(await db.prepare('SELECT * FROM businesses ORDER BY id').all());
}));
app.post('/api/businesses', asyncRoute(async (req, res) => {
  const { businessName, category, preferredLanguage, openingBalance, isDemo } = req.body;
  if (!businessName?.trim()) return error(res, 400, 'Business name is required.');
  const result = await db.prepare(`INSERT INTO businesses (business_name,category,preferred_language,opening_balance,is_demo) VALUES (?,?,?,?,?)`)
    .run(businessName.trim(), category?.trim() || 'General retail', preferredLanguage || 'en-IN', Number(openingBalance) || 0, isDemo ? 1 : 0);
  res.status(201).json(await db.prepare('SELECT * FROM businesses WHERE id=?').get(result.lastInsertRowid));
}));
app.post('/api/demo', asyncRoute(async (_req, res) => {
  res.status(201).json(await createDemoBusiness());
}));
app.get('/api/businesses/:id', asyncRoute(async (req, res) => {
  const row = await db.prepare('SELECT * FROM businesses WHERE id=?').get(req.params.id);
  row ? res.json(row) : error(res, 404, 'Business not found.');
}));
app.put('/api/businesses/:id', asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  await db.prepare(`UPDATE businesses SET business_name=COALESCE(?,business_name),category=COALESCE(?,category),preferred_language=COALESCE(?,preferred_language),opening_balance=COALESCE(?,opening_balance) WHERE id=?`)
    .run(req.body.businessName?.trim() || null, req.body.category?.trim() || null, req.body.preferredLanguage || null, req.body.openingBalance === undefined ? null : Number(req.body.openingBalance), id);
  res.json(await db.prepare('SELECT * FROM businesses WHERE id=?').get(id));
}));

app.get('/api/customers', asyncRoute(async (req, res) => {
  const id = businessId(req);
  if (!id) return error(res,400,'businessId is required.');
  const search = String(req.query.search || '').trim();
  const rows = await db.prepare(`
    SELECT c.*, COALESCE(SUM(CASE WHEN t.status='active' AND t.transaction_type='credit_sale' THEN t.amount ELSE 0 END),0)
      - COALESCE(SUM(CASE WHEN t.status='active' AND t.transaction_type='customer_repayment' THEN t.amount ELSE 0 END),0) AS outstanding
    FROM customers c LEFT JOIN transactions t ON t.customer_id=c.id
    WHERE c.business_id=? AND (CAST(? AS TEXT)='' OR c.customer_name LIKE ?)
    GROUP BY c.id ORDER BY c.customer_name`).all(id, search, `%${search}%`) as Array<any>;
  res.json(rows.map(r => ({...r, outstanding: Math.max(0, Number(r.outstanding))})));
}));
app.post('/api/customers', asyncRoute(async (req, res) => {
  const id = businessId(req);
  if (!id || !req.body.customerName?.trim()) return error(res,400,'Business and customer name are required.');
  const normalized = req.body.customerName.trim();
  const candidates = await db.prepare('SELECT * FROM customers WHERE business_id=? AND lower(customer_name)=lower(?)').all(id, normalized);
  if (candidates.length) return res.json(candidates[0]);
  const result = await db.prepare('INSERT INTO customers (business_id,customer_name,phone_number) VALUES (?,?,?)')
    .run(id, normalized, req.body.phoneNumber?.trim() || null);
  res.status(201).json(await db.prepare('SELECT * FROM customers WHERE id=?').get(result.lastInsertRowid));
}));
app.get('/api/customers/:id/transactions', asyncRoute(async (req, res) => {
  res.json(await db.prepare('SELECT * FROM transactions WHERE customer_id=? ORDER BY transaction_date DESC').all(req.params.id));
}));

async function resolveCustomer(id: number, name?: string) {
  if (!name) return null;
  const exact = await db.prepare('SELECT * FROM customers WHERE business_id=? AND lower(customer_name)=lower(?)').get(id, name.trim()) as any;
  if (exact) return exact;
  const candidates = await db.prepare('SELECT * FROM customers WHERE business_id=?').all(id) as Array<any>;
  const partial = candidates.filter(c => c.customer_name.toLowerCase().includes(name.toLowerCase()) || name.toLowerCase().includes(c.customer_name.toLowerCase()));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) return { ambiguous: partial };
  const inserted = await db.prepare('INSERT INTO customers (business_id,customer_name) VALUES (?,?)').run(id, name.trim());
  return db.prepare('SELECT * FROM customers WHERE id=?').get(inserted.lastInsertRowid);
}

app.post('/api/transactions', asyncRoute(async (req, res) => {
  const id = businessId(req);
  const allowed = ['cash_sale','upi_sale','card_sale','credit_sale','customer_repayment','business_expense','stock_purchase'];
  if (!id) return error(res,400,'businessId is required.');
  const amount = Number(req.body.amount);
  if (!allowed.includes(req.body.transactionType) || !Number.isFinite(amount) || amount <= 0) return error(res,400,'Valid transaction type and positive amount are required.');
  if (!req.body.confirmed) return error(res,400,'Explicit confirmation is required.');
  if (['credit_sale','customer_repayment'].includes(req.body.transactionType) && !req.body.customerName) return error(res,400,'Customer name is required.');

  let customerId: number|null = null;
  if (req.body.customerName) {
    const customer = await resolveCustomer(id, req.body.customerName) as any;
    if (customer?.ambiguous) return res.status(409).json({ error:'Multiple customers match this name.', candidates: customer.ambiguous });
    customerId = customer.id;
  }
  if (req.body.transactionType === 'customer_repayment' && customerId) {
    const bal = await db.prepare(`SELECT COALESCE(SUM(CASE WHEN transaction_type='credit_sale' THEN amount ELSE -amount END),0) AS balance FROM transactions WHERE customer_id=? AND status='active'`).get(customerId) as {balance:number};
    const outstanding = Number(bal.balance);
    if (outstanding <= 0) return error(res,400,'This customer has no outstanding balance.');
    if (amount > outstanding + 0.001) return error(res,400,`Repayment cannot exceed outstanding balance of ₹${outstanding.toFixed(2)}.`);
  }
  const recent = new Date(Date.now()-10000).toISOString();
  const duplicate = await db.prepare(`SELECT id FROM transactions WHERE business_id=? AND transaction_type=? AND amount=? AND COALESCE(customer_id,0)=? AND created_at>=?`)
    .get(id, req.body.transactionType, amount, customerId || 0, recent) as any;
  if (duplicate) return res.status(409).json({ error:'This transaction was just recorded. Wait before retrying.', duplicateTransactionId:duplicate.id });
  const date = req.body.transactionDate ? new Date(req.body.transactionDate).toISOString() : new Date().toISOString();
  const result = await db.prepare(`INSERT INTO transactions (business_id,customer_id,transaction_type,amount,payment_method,description,transaction_date) VALUES (?,?,?,?,?,?,?)`)
    .run(id, customerId, req.body.transactionType, Math.round(amount*100)/100, req.body.paymentMethod || null, req.body.description?.trim() || '', date);
  res.status(201).json(await db.prepare('SELECT t.*,c.customer_name FROM transactions t LEFT JOIN customers c ON c.id=t.customer_id WHERE t.id=?').get(result.lastInsertRowid));
}));

app.get('/api/transactions', asyncRoute(async (req,res) => {
  const id = businessId(req);
  if (!id) return error(res,400,'businessId is required.');
  const type = String(req.query.type || '');
  const search = String(req.query.search || '');
  const from = String(req.query.from || '');
  const to = String(req.query.to || '');
  const clauses = ['t.business_id=?'];
  const params: unknown[] = [id];
  if (type) {
    clauses.push('t.transaction_type=?');
    params.push(type);
  }
  if (search) {
    clauses.push('(t.description LIKE ? OR c.customer_name LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  if (from) {
    const fromDate = new Date(`${from}T00:00:00.000Z`);
    if (Number.isNaN(fromDate.getTime())) return error(res,400,'Invalid start date.');
    clauses.push('t.transaction_date>=?');
    params.push(fromDate.toISOString());
  }
  if (to) {
    const toDate = new Date(`${to}T00:00:00.000Z`);
    if (Number.isNaN(toDate.getTime())) return error(res,400,'Invalid end date.');
    toDate.setUTCDate(toDate.getUTCDate()+1);
    clauses.push('t.transaction_date<?');
    params.push(toDate.toISOString());
  }
  const rows = await db.prepare(`
    SELECT t.*,c.customer_name FROM transactions t LEFT JOIN customers c ON c.id=t.customer_id
    WHERE ${clauses.join(' AND ')}
    ORDER BY t.transaction_date DESC,t.id DESC`).all(...params);
  res.json(rows);
}));
app.get('/api/transactions/:id', asyncRoute(async (req,res) => {
  const row = await db.prepare('SELECT t.*,c.customer_name FROM transactions t LEFT JOIN customers c ON c.id=t.customer_id WHERE t.id=?').get(req.params.id);
  row ? res.json(row) : error(res,404,'Transaction not found.');
}));
app.put('/api/transactions/:id', asyncRoute(async (req,res) => {
  const id = Number(req.params.id);
  const before = await db.prepare('SELECT * FROM transactions WHERE id=?').get(id) as any;
  if (!before) return error(res,404,'Transaction not found.');
  if (!req.body.confirmed) return error(res,400,'Explicit confirmation is required.');
  if (before.status === 'reversed') return error(res,409,'A reversed transaction cannot be edited.');
  const amount = req.body.amount === undefined ? Number(before.amount) : Number(req.body.amount);
  if (!Number.isFinite(amount) || amount <= 0) return error(res,400,'Amount must be positive.');
  const description = req.body.description ?? before.description;
  const paymentMethod = req.body.paymentMethod ?? before.payment_method;
  await db.prepare(`UPDATE transactions SET amount=?,description=?,payment_method=? WHERE id=?`).run(Math.round(amount*100)/100,description,paymentMethod,id);
  const after = await db.prepare('SELECT * FROM transactions WHERE id=?').get(id);
  await db.prepare(`INSERT INTO transaction_audit (transaction_id,previous_values,updated_values,action_type) VALUES (?,?,?,?)`).run(id,JSON.stringify(before),JSON.stringify(after),'edit');
  res.json(after);
}));
app.post('/api/transactions/:id/reverse',asyncRoute(async (req,res) => {
  const id=Number(req.params.id);
  if (!req.body.confirmed) return error(res,400,'Explicit confirmation is required.');
  const before=await db.prepare('SELECT * FROM transactions WHERE id=?').get(id) as any;
  if(!before) return error(res,404,'Transaction not found.');
  if(before.status==='reversed') return error(res,409,'Transaction is already reversed.');
  await db.prepare(`UPDATE transactions SET status='reversed' WHERE id=?`).run(id);
  const after=await db.prepare('SELECT * FROM transactions WHERE id=?').get(id);
  await db.prepare(`INSERT INTO transaction_audit (transaction_id,previous_values,updated_values,action_type) VALUES (?,?,?,?)`).run(id,JSON.stringify(before),JSON.stringify(after),'reverse');
  res.json(after);
}));

app.post('/api/voice/interpret',asyncRoute(async (req,res) => {
  const id=businessId(req);
  if(!id) return error(res,400,'businessId is required.');
  const text=String(req.body.text||'').trim();
  if(!text) return error(res,400,'Transcript is required.');
  if(/how much|how many|which customers|what were|show my|show ramesh|કેટલું|બાકી|કયા ગ્રાહક|कितना|दिखाओ|क्या/i.test(text)) {
    return res.json({ kind:'query', answer:await askAccounts(id,text,req.body.language||'en-IN') });
  }
  res.json({ kind:'transaction', preview:interpret(text) });
}));
app.post('/api/conversations',asyncRoute(async (req,res)=>{
  const id=businessId(req);
  if(!id) return error(res,400,'businessId is required.');
  const result=await db.prepare('INSERT INTO conversations (business_id,language) VALUES (?,?)').run(id,req.body.language||'en-IN');
  res.status(201).json(await db.prepare('SELECT * FROM conversations WHERE id=?').get(result.lastInsertRowid));
}));
app.post('/api/conversations/:id/messages',asyncRoute(async (req,res)=>{
  if(!req.body.speaker || !req.body.message) return error(res,400,'Speaker and message are required.');
  const result=await db.prepare('INSERT INTO conversation_messages (conversation_id,speaker,message) VALUES (?,?,?)').run(req.params.id,req.body.speaker,req.body.message);
  res.status(201).json(await db.prepare('SELECT * FROM conversation_messages WHERE id=?').get(result.lastInsertRowid));
}));

function dateWhere(req: Request) {
  const now=new Date();
  let from=String(req.query.from||'');
  let to=String(req.query.to||'');
  if(!from&&!to) {
    const preset=String(req.query.preset||'today');
    if(preset==='today') { from=now.toISOString().slice(0,10); to=from; }
    if(preset==='yesterday') { const d=new Date(now); d.setDate(d.getDate()-1); from=d.toISOString().slice(0,10); to=from; }
    if(preset==='week') { const d=new Date(now); d.setDate(d.getDate()-((d.getDay()+6)%7)); from=d.toISOString().slice(0,10); to=now.toISOString().slice(0,10); }
    if(preset==='month') { from=new Date(now.getFullYear(),now.getMonth(),1).toISOString().slice(0,10); to=now.toISOString().slice(0,10); }
  }
  return {from,to};
}
app.get('/api/reports/summary',asyncRoute(async (req,res)=>{
  const id=businessId(req); if(!id)return error(res,400,'businessId is required.');
  const {from,to}=dateWhere(req);
  const fromDate=from?new Date(`${from}T00:00:00.000Z`).toISOString():'';
  const end=new Date(`${to}T00:00:00.000Z`);
  if(to)end.setUTCDate(end.getUTCDate()+1);
  const toExclusive=to?end.toISOString():'';
  const sum=async(types:string[])=>{
    const p=types.map(()=>'?').join(',');
    const dateClause=from&&to?' AND transaction_date>=? AND transaction_date<?':'';
    const args=from&&to?[id,...types,fromDate,toExclusive]:[id,...types];
    const r=await db.prepare(`SELECT COALESCE(SUM(amount),0) total FROM transactions WHERE business_id=? AND status='active' AND transaction_type IN (${p})${dateClause}`).get(...args) as {total:number|string};
    return Number(r.total);
  };
  const [sales,cash,upi,card,credit,expenses,purchases,outstandingRow,business] = await Promise.all([
    sum(['cash_sale','upi_sale','card_sale','credit_sale']),
    sum(['cash_sale']),
    sum(['upi_sale']),
    sum(['card_sale']),
    sum(['credit_sale']),
    sum(['business_expense']),
    sum(['stock_purchase']),
    db.prepare(`SELECT COALESCE(SUM(CASE WHEN transaction_type='credit_sale' THEN amount WHEN transaction_type='customer_repayment' THEN -amount ELSE 0 END),0) total FROM transactions WHERE business_id=? AND status='active'`).get(id) as Promise<{total:number|string}>,
    db.prepare('SELECT opening_balance FROM businesses WHERE id=?').get(id) as Promise<{opening_balance:number|string}|undefined>
  ]);
  res.json({sales,cash,upi,card,credit,expenses,purchases,outstanding:Math.max(0,Number(outstandingRow.total)),openingBalance:Number(business?.opening_balance||0),from,to});
}));
app.post('/api/demo/reset',asyncRoute(async (req,res)=>{
  const id=businessId(req);
  if(!id) return error(res,400,'businessId is required.');
  const existing=await db.prepare('SELECT is_demo FROM businesses WHERE id=?').get(id) as {is_demo:number}|undefined;
  if(!existing) return error(res,404,'Business not found.');
  if(!existing.is_demo) return error(res,400,'Only a demo business can be reset.');
  await db.prepare('DELETE FROM businesses WHERE id=?').run(id);
  res.status(201).json(await createDemoBusiness());
}));

app.use((err: any,_req:Request,res:Response,_next:NextFunction)=>{
  console.error(err);
  error(res,500,'The server could not complete the request.');
});

const dist=path.resolve(process.cwd(),'client','dist');
if(fs.existsSync(dist)){ app.use(express.static(dist)); app.get('*',(_req,res)=>res.sendFile(path.join(dist,'index.html'))); }
if (!process.env.VERCEL || process.env.BOLOHISAB_CONTAINER === '1') {
  const port = Number(process.env.PORT||3001);
  app.listen(port,'0.0.0.0',()=>console.log(`BoloHisab listening on port ${port}`));
}

export default app;
