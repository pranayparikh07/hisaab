import { db } from './db.js';

export async function askAccounts(businessId: number, text: string, language = 'en-IN') {
  const lower = text.toLowerCase();
  const today = new Date();
  const todayIso = today.toISOString().slice(0,10);
  const startOfWeek = new Date(today); startOfWeek.setDate(today.getDate() - ((today.getDay()+6)%7));
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const start = (d: Date) => d.toISOString().slice(0,10);

  let from = '1970-01-01';
  let answerScope = 'all time';
  if (/today|आज|આજે/u.test(lower)) { from = todayIso; answerScope = 'today'; }
  else if (/week|सप्ताह|અઠવાડિય|week/u.test(lower)) { from = start(startOfWeek); answerScope = 'this week'; }
  else if (/month|महीना|મહિનો/u.test(lower)) { from = start(monthStart); answerScope = 'this month'; }

  if (/pending|pending payment|owe|outstanding|बकाया|बाकी|ઉધાર|બાકી/u.test(lower)) {
    const customerMatch = text.match(/(?:how much (?:does|do) |show |રમેશ)/i);
    const names = await db.prepare(`SELECT c.id,c.customer_name,
      COALESCE(SUM(CASE WHEN t.transaction_type='credit_sale' THEN t.amount ELSE 0 END),0) -
      COALESCE(SUM(CASE WHEN t.transaction_type='customer_repayment' THEN t.amount ELSE 0 END),0) AS balance
      FROM customers c LEFT JOIN transactions t ON t.customer_id=c.id AND t.status='active'
      WHERE c.business_id=? GROUP BY c.id
      HAVING COALESCE(SUM(CASE WHEN t.transaction_type='credit_sale' THEN t.amount ELSE 0 END),0) -
        COALESCE(SUM(CASE WHEN t.transaction_type='customer_repayment' THEN t.amount ELSE 0 END),0)>0
      ORDER BY balance DESC`).all(businessId) as Array<{id:number;customer_name:string;balance:number|string}>;
    const customerNameMatch = text.match(/(?:does|how much)\s+([A-Za-z][A-Za-z'-]*|[\u0900-\u097F\u0A80-\u0AFF]+)/u);
    if (customerNameMatch?.[1]) {
      const name = customerNameMatch[1];
      const found = names.find(n => n.customer_name.toLowerCase().includes(name.toLowerCase()));
      if (found) return `₹${Number(found.balance).toLocaleString('en-IN')} is outstanding for ${found.customer_name}.`;
    }
    if (/how much|कितना|કેટલું/u.test(lower) && names.length === 1) return `₹${Number(names[0].balance).toLocaleString('en-IN')} is outstanding for ${names[0].customer_name}.`;
    if (!names.length) return 'No customers have pending payments.';
    return names.map(n => `${n.customer_name}: ₹${Number(n.balance).toLocaleString('en-IN')}`).join('; ');
  }

  const types: string[] = [];
  if (/expense|kharch|खर्च|ખર્ચ|rent|किराया|ભાડ/u.test(lower)) types.push('business_expense');
  else if (/purchas|buy|goods|सामान|માલ|खरीद/u.test(lower)) types.push('stock_purchase');
  else if (/upi|युपीआई|યુપીઆઈ/u.test(lower)) types.push('upi_sale');
  else if (/card|कार्ड|કાર્ડ/u.test(lower)) types.push('card_sale');
  else if (/cash|नकद|રોકડ/u.test(lower)) types.push('cash_sale');
  else if (/sale|sell|sold|sales|विक्र|बिक्री|વેચાણ/u.test(lower)) types.push('cash_sale','upi_sale','card_sale','credit_sale');

  if (!types.length) return 'I can retrieve sales, expenses, purchases, UPI or card receipts, and customer outstanding balances.';
  const placeholders = types.map(() => '?').join(',');
  const fromDate = new Date(`${from}T00:00:00.000Z`);
  const toDate = new Date();
  toDate.setUTCHours(0,0,0,0);
  toDate.setUTCDate(toDate.getUTCDate() + 1);
  const row = await db.prepare(`SELECT COALESCE(SUM(amount),0) AS total FROM transactions WHERE business_id=? AND status='active' AND transaction_type IN (${placeholders}) AND transaction_date>=? AND transaction_date<?`).get(businessId, ...types, fromDate.toISOString(), toDate.toISOString()) as {total:number|string};
  const label = types.length > 1 ? 'Sales' : types[0].replace(/_/g,' ');
  return `${label} ${answerScope}: ₹${Number(row.total).toLocaleString('en-IN')}.`;
}
