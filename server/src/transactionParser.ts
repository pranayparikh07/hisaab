export type TransactionType = 'cash_sale'|'upi_sale'|'card_sale'|'credit_sale'|'customer_repayment'|'business_expense'|'stock_purchase';

export interface Preview {
  type?: TransactionType;
  customer?: string;
  amount?: number;
  currency: 'INR';
  payment_method?: 'cash'|'upi'|'card'|null;
  description: string;
  missing: string[];
  clarification?: string;
  status: 'preview'|'clarification';
}

function devaDigits(text: string) {
  return text.replace(/[०-९૦-૯]/g, d => {
    const digits = '०१२३४५६७८९૦૧૨૩૪૫૬૭૮૯';
    return String(digits.indexOf(d) % 10);
  });
}

export function extractAmount(text: string): number | undefined {
  const normalized = devaDigits(text).replace(/,/g, '');
  const matches = normalized.match(/(?:₹|rs\.?|rupees?|rupiya|rupaye|રૂપીયા|પaisa|रुपए|रुपये| રૂપિયા)\s*[:=]?\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*(?:₹|rs\.?|rupees?|rupiya|rupaye|રૂપીયા|रुपए|रुपये| રૂપિયા)/i);
  if (matches) return Number(matches[1] || matches[2]);
  const any = normalized.match(/\b(\d{1,8}(?:\.\d{1,2})?)\b/);
  if (any) return Number(any[1]);
  const words: Record<string, number> = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10, fifty:50, hundred:100, thousand:1000 };
  for (const [word, value] of Object.entries(words)) if (new RegExp(`\\b${word}\\b`, 'i').test(normalized)) return value;
  return undefined;
}

function extractCustomer(text: string): string | undefined {
  const patterns = [
    /(?:gave|give|gave to|gave\s+to)\s+([A-Za-z][A-Za-z .'-]*?)\s+(?:\d|₹|rs\b|rupees?\b|rupiya\b|worth\b)/i,
    /(?:gave|gave? to|give|to)\s+([A-Za-z][A-Za-z .'-]{1,40}?)(?=\s+(?:\d|₹|rs|rupees?|rupiya|on|worth|the|is|for)\b)/i,
    /(?:credit|udhaar|उधार)\s+(?:to\s+)?([A-Za-z][A-Za-z .'-]{1,40}?)(?=\s+(?:of\b|\d|₹|rs\b|is\b|for\b))/i,
    /^([A-Za-z][A-Za-z .'-]{1,40}?)\s+(?:repaid|paid|gave|repayment|paid back)\b/i,
    /(?:from|by)\s+([A-Za-z][A-Za-z .'-]{1,40}?)(?=\s+(?:\d|₹|rs|rupees?|rupiya)\b)/i,
    /^([^\d૦-૯०-९₹,।॥]{2,35}?)(?:\s*(?:ને|को|ने)\s+)/u
  ];
  for (const re of patterns) {
    const match = text.match(re);
    if (match?.[1]) return match[1].trim().replace(/^(mr|mrs)\s+/i, '');
  }
  const devanagari = text.match(/([^\d०-९\s₹,]{2,30})(?:\s*(?:को|ने)\s+)/u);
  if (devanagari?.[1]) return devanagari[1].trim();
  const gujarati = text.match(/([^\d૦-૯\s₹,]{2,30}?)(?:ને)/u);
  if (gujarati?.[1]) return gujarati[1].trim();
  return undefined;
}

export function interpret(text: string): Preview {
  const raw = text.trim();
  const lower = raw.toLowerCase();
  if (!raw) return { currency:'INR', description:'', missing:['type','amount'], clarification:'Please tell me the transaction and amount.', status:'clarification' };

  const isRepayment = /repa(y|id)|paid back|back|વાપસ|પાછા|પરત|पैसे वापस|पैसा वापस|वापस|लौट/u.test(lower);
  const isCredit = /credit|udhaar|udhar|ઉધાર|धार|उधार/u.test(lower);
  const isExpense = /rent|kharch|kharcha|expense|expenses|ભાડ|ખર્ચ|કર્યું|કર્યો|ચૂકવ્યા|किराया|खर्च/u.test(lower);
  const isPurchase = /purchased|purchase|stock|goods|maal|સામાન|માલ|ખરીદ|सामान|खरीद/u.test(lower);
  const isSale = /sale|sold|vechan|वेचाण|વેચાણ|વેચ્યું|बिक्री|बिक/u.test(lower);
  let type: TransactionType | undefined;
  if (isRepayment) type = 'customer_repayment';
  else if (isCredit) type = 'credit_sale';
  else if (isExpense) type = 'business_expense';
  else if (isPurchase) type = 'stock_purchase';
  else if (isSale) {
    if (/upi|युपीआई|યુપીઆઈ/u.test(lower)) type = 'upi_sale';
    else if (/card|कार्ड|ક્રેડિટ કાર્ડ/u.test(lower)) type = 'card_sale';
    else type = 'cash_sale';
  }

  const amount = extractAmount(raw);
  const customer = (type === 'credit_sale' || type === 'customer_repayment') ? extractCustomer(raw) : undefined;
  const missing: string[] = [];
  if (!type) missing.push('type');
  if (!amount) missing.push('amount');
  if ((type === 'credit_sale' || type === 'customer_repayment') && !customer) missing.push('customer');

  let clarification: string | undefined;
  if (!type) clarification = 'Which transaction type did you mean: sale, expense, purchase, credit sale or repayment?';
  else if (!amount) clarification = 'How much was the amount in rupees?';
  else if ((type === 'credit_sale' || type === 'customer_repayment') && !customer) {
    clarification = type === 'credit_sale' ? 'Which customer received the credit?' : 'Which customer made the repayment?';
  }

  let payment_method: 'cash'|'upi'|'card'|null = null;
  if (type === 'upi_sale') payment_method = 'upi';
  if (type === 'card_sale') payment_method = 'card';
  if (type === 'cash_sale' || type === 'customer_repayment' || type === 'business_expense') {
    if (/upi|युपीआई|યુપીઆઈ/u.test(lower)) payment_method = 'upi';
    else if (/card|कार્ડ|कार्ड/u.test(lower)) payment_method = 'card';
    else if (/cash|नकद|રોકડ/u.test(lower) || type !== 'customer_repayment') payment_method = 'cash';
  }
  return { type, customer, amount, currency:'INR', payment_method, description: raw, missing, clarification, status: missing.length ? 'clarification':'preview' };
}
