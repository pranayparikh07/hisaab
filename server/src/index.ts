import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { db, initDb, createDemoBusiness } from './db.js';
import { interpret } from './transactionParser.js';
import { askAccounts } from './queryEngine.js';

initDb();
const app = express();
app.use(cors());
app.use(express.json({ limit:'1mb' }));

const error = (res: Response, status: number, message: string) => res.status(status).json({ error: message });
const businessId = (req: Request) => Number(req.query.businessId || req.body?.businessId || req.params.businessId);

app.get('/api/health', (_req, res) => res.json({ ok:true, database:'connected' }));

app.get('/api/businesses', (_req, res) => {
  res.json(db.prepare('SELECT * FROM businesses ORDER BY id').all());
});
app.post('/api/businesses', (req, res) => {
  const { businessName, category, preferredLanguage, openingBalance, isDemo } = req.body;
  if (!businessName?.trim()) return error(res, 400, 'Business name is required.');
  const result = db.prepare(`INSERT INTO businesses (business_name,category,preferred_language,opening_balance,is_demo) VALUES (?,?,?,?,?)`)
    .run(businessName.trim(), category?.trim() || 'General retail', preferredLanguage || 'en-IN', Number(openingBalance) || 0, isDemo ? 1 : 0);
  res.status(201).json(db.prepare('SELECT * FROM businesses WHERE id=?').get(result.lastInsertRowid));
});
app.post('/api/demo', (_req, res) => {
  res.status(201).json(createDemoBusiness());
});
app.get('/api/businesses/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM businesses WHERE id=?').get(req.params.id);
  row ? res.json(row) : error(res, 404, 'Business not found.');
});
app.put('/api/businesses/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`UPDATE businesses SET business_name=COALESCE(?,business_name),category=COALESCE(?,category),preferred_language=COALESCE(?,preferred_language),opening_balance=COALESCE(?,opening_balance) WHERE id=?`)
    .run(req.body.businessName?.trim(), req.body.category?.trim(), req.body.preferredLanguage, req.body.openingBalance === undefined ? null : Number(req.body.openingBalance), id);
  res.json(db.prepare('SELECT * FROM businesses WHERE id=?').get(id));
});

app.get('/api/customers', (req, res) => {
  const id = businessId(req);
  if (!id) return error(res,400,'businessId is required.');
  const search = String(req.query.search || '').trim();
  const rows = db.prepare(`
    SELECT c.*, COALESCE(SUM(CASE WHEN t.status='active' AND t.transaction_type='credit_sale' THEN t.amount ELSE 0 END),0)
      - COALESCE(SUM(CASE WHEN t.status='active' AND t.transaction_type='customer_repayment' THEN t.amount ELSE 0 END),0) AS outstanding
    FROM customers c LEFT JOIN transactions t ON t.customer_id=c.id
    WHERE c.business_id=? AND (?='' OR c.customer_name LIKE ?)
    GROUP BY c.id ORDER BY c.customer_name`).all(id, search, `%${search}%`) as Array<any>;
  res.json(rows.map(r => ({...r, outstanding: Math.max(0, Number(r.outstanding))})));
});
app.post('/api/customers', (req, res) => {
  const id = businessId(req);
  if (!id || !req.body.customerName?.trim()) return error(res,400,'Business and customer name are required.');
  const normalized = req.body.customerName.trim();
  const candidates = db.prepare('SELECT * FROM customers WHERE business_id=? AND lower(customer_name)=lower(?)').all(id, normalized) as Array<any>;
  if (candidates.length) return res.json(candidates[0]);
  const result = db.prepare('INSERT INTO customers (business_id,customer_name,phone_number) VALUES (?,?,?)')
    .run(id, normalized, req.body.phoneNumber?.trim() || null);
  res.status(201).json(db.prepare('SELECT * FROM customers WHERE id=?').get(result.lastInsertRowid));
});
app.get('/api/customers/:id/transactions', (req, res) => {
  res.json(db.prepare('SELECT * FROM transactions WHERE customer_id=? ORDER BY transaction_date DESC').all(req.params.id));
});

function resolveCustomer(id: number, name?: string) {
  if (!name) return null;
  let exact = db.prepare('SELECT * FROM customers WHERE business_id=? AND lower(customer_name)=lower(?)').get(id, name.trim()) as any;
  if (exact) return exact;
  const candidates = db.prepare('SELECT * FROM customers WHERE business_id=?').all(id) as Array<any>;
  const partial = candidates.filter(c => c.customer_name.toLowerCase().includes(name.toLowerCase()) || name.toLowerCase().includes(c.customer_name.toLowerCase()));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) return { ambiguous: partial };
  const inserted = db.prepare('INSERT INTO customers (business_id,customer_name) VALUES (?,?)').run(id, name.trim());
  return db.prepare('SELECT * FROM customers WHERE id=?').get(inserted.lastInsertRowid);
}

app.post('/api/transactions', (req, res) => {
  const id = businessId(req);
  const allowed = ['cash_sale','upi_sale','card_sale','credit_sale','customer_repayment','business_expense','stock_purchase'];
  if (!id) return error(res,400,'businessId is required.');
  const amount = Number(req.body.amount);
  if (!allowed.includes(req.body.transactionType) || !Number.isFinite(amount) || amount <= 0) return error(res,400,'Valid transaction type and positive amount are required.');
  if (!req.body.confirmed) return error(res,400,'Explicit confirmation is required.');
  if (req.body.transactionType === 'credit_sale' || req.body.transactionType === 'customer_repayment') {
    if (!req.body.customerName) return error(res,400,'Customer name is required.');
  }
  let customerId: number|null = null;
  if (req.body.customerName) {
    const customer = resolveCustomer(id, req.body.customerName);
    if ('ambiguous' in (customer || {})) return res.status(409).json({ error:'Multiple customers match this name.', candidates: customer.ambiguous });
    customerId = customer.id;
  }
  if (req.body.transactionType === 'customer_repayment' && customerId) {
    const bal = db.prepare(`SELECT COALESCE(SUM(CASE WHEN transaction_type='credit_sale' THEN amount ELSE -amount END),0) AS balance FROM transactions WHERE customer_id=? AND status='active'`).get(customerId) as {balance:number};
    if (bal.balance <= 0) return error(res,400,'This customer has no outstanding balance.');
    if (amount > bal.balance + 0.001) return error(res,400,`Repayment cannot exceed outstanding balance of ₹${bal.balance.toFixed(2)}.`);
  }
  const duplicate = db.prepare(`SELECT id FROM transactions WHERE business_id=? AND transaction_type=? AND amount=? AND COALESCE(customer_id,0)=? AND created_at>=datetime('now','-10 seconds')`).get(id, req.body.transactionType, amount, customerId || 0) as any;
  if (duplicate) return res.status(409).json({ error:'This transaction was just recorded. Wait before retrying.', duplicateTransactionId:duplicate.id });
  const date = req.body.transactionDate ? new Date(req.body.transactionDate).toISOString() : new Date().toISOString();
  const result = db.prepare(`INSERT INTO transactions (business_id,customer_id,transaction_type,amount,payment_method,description,transaction_date) VALUES (?,?,?,?,?,?,?)`)
    .run(id, customerId, req.body.transactionType, Math.round(amount*100)/100, req.body.paymentMethod || null, req.body.description?.trim() || '', date);
  res.status(201).json(db.prepare('SELECT t.*,c.customer_name FROM transactions t LEFT JOIN customers c ON c.id=t.customer_id WHERE t.id=?').get(result.lastInsertRowid));
});

app.get('/api/transactions', (req,res) => {
  const id = businessId(req);
  if (!id) return error(res,400,'businessId is required.');
  const type = String(req.query.type || '');
  const search = String(req.query.search || '');
  const from = String(req.query.from || '');
  const to = String(req.query.to || '');
  const rows = db.prepare(`
    SELECT t.*,c.customer_name FROM transactions t LEFT JOIN customers c ON c.id=t.customer_id
    WHERE t.business_id=? AND (?='' OR t.transaction_type=?)
      AND (?='' OR t.description LIKE ? OR c.customer_name LIKE ?)
      AND (?='' OR date(t.transaction_date)>=date(?))
      AND (?='' OR date(t.transaction_date)<=date(?))
    ORDER BY t.transaction_date DESC,t.id DESC`).all(id,type,type,search,`%${search}%`,`%${search}%`,from,from,to,to);
  res.json(rows);
});
app.get('/api/transactions/:id', (req,res) => {
  const row = db.prepare('SELECT t.*,c.customer_name FROM transactions t LEFT JOIN customers c ON c.id=t.customer_id WHERE t.id=?').get(req.params.id);
  row ? res.json(row) : error(res,404,'Transaction not found.');
});
app.put('/api/transactions/:id', (req,res) => {
  const id = Number(req.params.id);
  const before = db.prepare('SELECT * FROM transactions WHERE id=?').get(id) as any;
  if (!before) return error(res,404,'Transaction not found.');
  if (!req.body.confirmed) return error(res,400,'Explicit confirmation is required.');
  const amount = req.body.amount === undefined ? before.amount : Number(req.body.amount);
  if (!Number.isFinite(amount) || amount <= 0) return error(res,400,'Amount must be positive.');
  const description = req.body.description ?? before.description;
  const paymentMethod = req.body.paymentMethod ?? before.payment_method;
  db.prepare(`UPDATE transactions SET amount=?,description=?,payment_method=?,status='edited' WHERE id=?`).run(Math.round(amount*100)/100,description,paymentMethod,id);
  const after = db.prepare('SELECT * FROM transactions WHERE id=?').get(id);
  db.prepare(`INSERT INTO transaction_audit (transaction_id,previous_values,updated_values,action_type) VALUES (?,?,?,?)`).run(id,JSON.stringify(before),JSON.stringify(after),'edit');
  res.json(after);
});
app.post('/api/transactions/:id/reverse',(req,res) => {
  const id=Number(req.params.id);
  if (!req.body.confirmed) return error(res,400,'Explicit confirmation is required.');
  const before=db.prepare('SELECT * FROM transactions WHERE id=?').get(id) as any;
  if(!before) return error(res,404,'Transaction not found.');
  if(before.status==='reversed') return error(res,409,'Transaction is already reversed.');
  db.prepare(`UPDATE transactions SET status='reversed' WHERE id=?`).run(id);
  db.prepare(`INSERT INTO transaction_audit (transaction_id,previous_values,updated_values,action_type) VALUES (?,?,?,?)`).run(id,JSON.stringify(before),JSON.stringify(db.prepare('SELECT * FROM transactions WHERE id=?').get(id)),'reverse');
  res.json(db.prepare('SELECT * FROM transactions WHERE id=?').get(id));
});

app.post('/api/voice/interpret',(req,res) => {
  const id=businessId(req);
  if(!id) return error(res,400,'businessId is required.');
  const text=String(req.body.text||'').trim();
  if(!text) return error(res,400,'Transcript is required.');
  if(/how much|how many|which customers|what were|show my|show ramesh|કેટલું|બાકી|કયા ગ્રાહક|कितना|दिखाओ|क्या/i.test(text)) {
    return res.json({ kind:'query', answer:askAccounts(id,text,req.body.language||'en-IN') });
  }
  res.json({ kind:'transaction', preview:interpret(text) });
});
app.post('/api/conversations',(req,res)=>{
  const id=businessId(req);
  if(!id) return error(res,400,'businessId is required.');
  const r=db.prepare('INSERT INTO conversations (business_id,language) VALUES (?,?)').run(id,req.body.language||'en-IN');
  res.status(201).json(db.prepare('SELECT * FROM conversations WHERE id=?').get(r.lastInsertRowid));
});
app.post('/api/conversations/:id/messages',(req,res)=>{
  if(!req.body.speaker || !req.body.message) return error(res,400,'Speaker and message are required.');
  const r=db.prepare('INSERT INTO conversation_messages (conversation_id,speaker,message) VALUES (?,?,?)').run(req.params.id,req.body.speaker,req.body.message);
  res.status(201).json(db.prepare('SELECT * FROM conversation_messages WHERE id=?').get(r.lastInsertRowid));
});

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
app.get('/api/reports/summary',(req,res)=>{
  const id=businessId(req); if(!id)return error(res,400,'businessId is required.');
  const {from,to}=dateWhere(req);
  const dateClause=(from&&to)?` AND date(transaction_date)>=date(?) AND date(transaction_date)<=date(?)`:'';
  const params=(from&&to)?[id,from,to]:[id];
  const sum=(types:string[])=>{
    const p=types.map(()=>'?').join(',');
    const args=(from&&to)?[id,...types,from,to]:[id,...types];
    const r=db.prepare(`SELECT COALESCE(SUM(amount),0) total FROM transactions WHERE business_id=? AND status='active' AND transaction_type IN (${p})${dateClause}`).get(...args) as {total:number};
    return r.total;
  };
  const sales=sum(['cash_sale','upi_sale','card_sale','credit_sale']);
  const cash=sum(['cash_sale']);
  const upi=sum(['upi_sale']);
  const card=sum(['card_sale']);
  const credit=sum(['credit_sale']);
  const expenses=sum(['business_expense']);
  const purchases=sum(['stock_purchase']);
  const outstandingRow=db.prepare(`SELECT COALESCE(SUM(CASE WHEN transaction_type='credit_sale' THEN amount WHEN transaction_type='customer_repayment' THEN -amount ELSE 0 END),0) total FROM transactions WHERE business_id=? AND status='active'`).get(id) as {total:number};
  res.json({sales,cash,upi,card,credit,expenses,purchases,outstanding:Math.max(0,outstandingRow.total),openingBalance:(db.prepare('SELECT opening_balance FROM businesses WHERE id=?').get(id) as any)?.opening_balance||0,from,to});
});
app.post('/api/demo/reset',(req,res)=>{
  const id=businessId(req);
  if(!id) return error(res,400,'businessId is required.');
  const existing=db.prepare('SELECT is_demo FROM businesses WHERE id=?').get(id) as {is_demo:number}|undefined;
  if(!existing) return error(res,404,'Business not found.');
  if(!existing.is_demo) return error(res,400,'Only a demo business can be reset.');
  db.prepare('DELETE FROM businesses WHERE id=?').run(id);
  res.status(201).json(createDemoBusiness());
});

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
