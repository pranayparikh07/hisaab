import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard, Mic2, ReceiptText, Users, BarChart3, Settings,
  Plus, Search, ChevronRight, Volume2, RotateCcw, Check, X,
  IndianRupee, ShoppingBag, Landmark, CreditCard, WalletCards, AlertCircle
} from 'lucide-react';

type Business = { id:number; business_name:string; category:string; preferred_language:string; opening_balance:number; is_demo:number };
type Summary = { sales:number;cash:number;upi:number;card:number;credit:number;expenses:number;purchases:number;outstanding:number;openingBalance:number };
type Customer = {id:number;customer_name:string;phone_number?:string;outstanding:number};
type Transaction = {id:number;transaction_type:string;amount:number;payment_method?:string;description:string;transaction_date:string;status:string;customer_name?:string};
type Preview = {type?:string;customer?:string;amount?:number;currency:'INR';payment_method?:string|null;description:string;missing:string[];clarification?:string;status:string};

declare global {
  interface Window {
    SpeechRecognition?: any;
    webkitSpeechRecognition?: any;
  }
}

const api = async (path:string, options?:RequestInit) => {
  const r=await fetch(path,{...options,headers:{'Content-Type':'application/json',...(options?.headers||{})}});
  const body=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(body.error || 'The server is unavailable.');
  return body;
};
const money=(n:number)=>`₹${Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2})}`;
const typeLabels:Record<string,string>={cash_sale:'Cash sale',upi_sale:'UPI sale',card_sale:'Card sale',credit_sale:'Credit sale',customer_repayment:'Customer repayment',business_expense:'Expense',stock_purchase:'Stock purchase'};
const localeNames:Record<string,string>={'gu-IN':'ગુજરાતી','hi-IN':'हिन्दी','en-IN':'English'};

export default function App(){
  const [businesses,setBusinesses]=useState<Business[]>([]);
  const [business,setBusiness]=useState<Business|null>(null);
  const [tab,setTab]=useState('dashboard');
  const [language,setLanguage]=useState('en-IN');
  const [summary,setSummary]=useState<Summary|null>(null);
  const [transactions,setTransactions]=useState<Transaction[]>([]);
  const [customers,setCustomers]=useState<Customer[]>([]);
  const [preset,setPreset]=useState('today');
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [onboarding,setOnboarding]=useState(false);
  const [customerSearch,setCustomerSearch]=useState('');

  useEffect(()=>{loadInitial()},[]);
  useEffect(()=>{if(business) refreshAll()},[business,preset,tab,customerSearch]);
  async function loadInitial(){
    try{
      const list=await api('/api/businesses') as Business[];
      setBusinesses(list);
      const saved=Number(localStorage.getItem('bolohisab_business'));
      const chosen=list.find(b=>b.id===saved)||list[0]||null;
      if(chosen){setBusiness(chosen);setLanguage(chosen.preferred_language||'en-IN');}
      else setOnboarding(true);
    }catch(e:any){setError(e.message)}finally{setLoading(false)}
  }
  async function refreshAll(){
    if(!business)return;
    try{
      setError('');
      const [s,t,c]=await Promise.all([
        api(`/api/reports/summary?businessId=${business.id}&preset=${preset}`),
        api(`/api/transactions?businessId=${business.id}`),
        api(`/api/customers?businessId=${business.id}&search=${encodeURIComponent(customerSearch)}`)
      ]);
      setSummary(s);setTransactions(t);setCustomers(c);
    }catch(e:any){setError(e.message)}
  }
  async function createBusiness(data:{businessName:string;category:string;preferredLanguage:string;openingBalance:string;isDemo:boolean}) {
    const created=await api(data.isDemo?'/api/demo':'/api/businesses',{method:'POST',body:JSON.stringify({businessName:data.businessName,category:data.category,preferredLanguage:data.preferredLanguage,openingBalance:data.openingBalance})});
    setBusinesses(v=>[...v,created]);setBusiness(created);setLanguage(created.preferred_language);localStorage.setItem('bolohisab_business',String(created.id));setOnboarding(false);refreshAll();
  }
  async function resetDemo(){
    if(!business)return;
    if(!window.confirm('Reset all records and restore the labelled sample data?'))return;
    const created=await api('/api/demo/reset',{method:'POST',body:JSON.stringify({businessId:business.id})});
    setBusiness(created);setLanguage(created.preferred_language);localStorage.setItem('bolohisab_business',String(created.id));await refreshAll();
  }
  async function switchBusiness(next:Business){
    setBusiness(next);setLanguage(next.preferred_language||'en-IN');localStorage.setItem('bolohisab_business',String(next.id));
  }
  async function saveLanguage(next:string){
    if(!business)return;
    try{
      const updated=await api(`/api/businesses/${business.id}`,{method:'PUT',body:JSON.stringify({preferredLanguage:next})}) as Business;
      setBusiness(updated);
      setBusinesses(v=>v.map(b=>b.id===updated.id?updated:b));
      setLanguage(updated.preferred_language||next);
      setError('');
    }catch(e:any){
      setError(e.message);
    }
  }
  if(loading)return <div className="loading">Loading BoloHisab…</div>;
  if(onboarding&&!business)return <Onboarding onCreate={createBusiness}/>;
  if(!business)return <Onboarding onCreate={createBusiness}/>;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">BH</div><div><strong>BoloHisab</strong><span>Speak. Record. Grow.</span></div></div>
      <nav>
        {[
          ['dashboard','Dashboard',LayoutDashboard],['voice','Voice Assistant',Mic2],['transactions','Transactions',ReceiptText],
          ['customers','Customers',Users],['reports','Reports',BarChart3],['settings','Settings',Settings]
        ].map(([key,label,Icon])=>{
          const I=Icon as typeof LayoutDashboard;
          return <button key={key as string} className={tab===key?'active':''} onClick={()=>setTab(key as string)}><I size={19}/><span>{label as string}</span></button>
        })}
      </nav>
      <div className="business-mini"><div className="avatar">{business.business_name[0]}</div><div><strong>{business.business_name}</strong><span>{business.is_demo?'Sample business':'Active business'}</span></div></div>
    </aside>
    <main>
      <header className="topbar">
        <button className="mobile-brand" onClick={()=>setTab('dashboard')}><div className="brand-mark">BH</div></button>
        <div className="topbar-title">
          <select value={business.id} onChange={e=>switchBusiness(businesses.find(b=>b.id===Number(e.target.value))||business)}>
            {businesses.map(b=> <option key={b.id} value={b.id}>{b.business_name}</option>)}
          </select>
        </div>
        <div className="top-actions">
          {business.is_demo&&<span className="demo-pill">DEMO DATA</span>}
          <select className="language-select" value={language} onChange={e=>{void saveLanguage(e.target.value)}}>
            <option value="gu-IN">ગુજરાતી</option><option value="hi-IN">हिन्दी</option><option value="en-IN">English</option>
          </select>
        </div>
      </header>
      {error&&<div className="error-banner"><AlertCircle size={18}/>{error}<button onClick={()=>setError('')}><X size={16}/></button></div>}
      {tab==='dashboard'&&<Dashboard business={business} summary={summary} transactions={transactions} customers={customers} preset={preset} setPreset={setPreset} openVoice={()=>setTab('voice')}/>}
      {tab==='voice'&&<VoiceAssistant business={business} language={language} onSaved={refreshAll}/>}
      {tab==='transactions'&&<Transactions business={business} transactions={transactions} refresh={refreshAll}/>}
      {tab==='customers'&&<Customers business={business} customers={customers} search={customerSearch} setSearch={setCustomerSearch} refresh={refreshAll}/>}
      {tab==='reports'&&<Reports summary={summary} preset={preset} setPreset={setPreset}/>}
      {tab==='settings'&&<SettingsPage business={business} language={language} setLanguage={saveLanguage} resetDemo={resetDemo}/>}
    </main>
    <MobileNav tab={tab} setTab={setTab}/>
  </div>
}

function Onboarding({onCreate}:{onCreate:(d:any)=>Promise<void>}){
  const [mode,setMode]=useState<'choice'|'form'|null>(null);
  const [form,setForm]=useState({businessName:'',category:'Grocery & general store',preferredLanguage:'gu-IN',openingBalance:''});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function submit(e:any){e.preventDefault();setBusy(true);setError('');try{await onCreate({...form,isDemo:false})}catch(err:any){setError(err.message||'Could not create the business.')}finally{setBusy(false)}}
  async function demo(){setBusy(true);setError('');try{await onCreate({businessName:'Shree General Store',category:'Grocery & general store',preferredLanguage:'en-IN',openingBalance:'10000',isDemo:true})}catch(err:any){setError(err.message||'Could not open demo business.')}finally{setBusy(false)}}
  return <div className="onboarding">
    <div className="onboard-card">
      <div className="brand"><div className="brand-mark">BH</div><div><strong>BoloHisab</strong><span>Your business accounts, just speak.</span></div></div>
      {mode===null&&<>
        <h1>Set up your shop</h1><p>Use BoloHisab with your own records or open the clearly marked demonstration.</p>
        <button className="primary wide" onClick={()=>{setError('');setMode('form')}} disabled={busy}>Start with an empty ledger</button>
        <button className="secondary wide" onClick={demo} disabled={busy}>Open demo business</button>
      </>}
      {mode==='form'&&<form onSubmit={submit}>
        <h1>Shop details</h1>
        <label>Business name<input required value={form.businessName} onChange={e=>setForm({...form,businessName:e.target.value})}/></label>
        <label>Category<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}><option>Grocery & general store</option><option>Clothing & footwear</option><option>Stationery</option><option>Hardware & electrical</option><option>Mobile accessories</option><option>Other retail</option></select></label>
        <label>Preferred language<select value={form.preferredLanguage} onChange={e=>setForm({...form,preferredLanguage:e.target.value})}><option value="gu-IN">Gujarati</option><option value="hi-IN">Hindi</option><option value="en-IN">English</option></select></label>
        <label>Opening balance (optional)<input type="number" min="0" step="0.01" value={form.openingBalance} onChange={e=>setForm({...form,openingBalance:e.target.value})}/></label>
        <button className="primary wide" disabled={busy}>{busy?'Setting up…':'Create business'}</button>
      </form>}
      {error&&<div className="onboarding-error" role="alert">{error}</div>}
    </div>
  </div>
}

function MobileNav({tab,setTab}:{tab:string,setTab:(v:string)=>void}){
  return <nav className="mobile-nav">
    {[['dashboard','Home',LayoutDashboard],['voice','Speak',Mic2],['transactions','History',ReceiptText],['customers','Customers',Users],['settings','Settings',Settings]].map(([key,label,Icon])=>{
      const I=Icon as typeof LayoutDashboard;return <button key={key as string} className={tab===key?'active':''} onClick={()=>setTab(key as string)}><I size={20}/><span>{label as string}</span></button>
    })}
  </nav>
}

function Dashboard({business,summary,transactions,customers,preset,setPreset,openVoice}:{business:Business;summary:Summary|null;transactions:Transaction[];customers:Customer[];preset:string;setPreset:(v:string)=>void;openVoice:()=>void}){
  return <div className="page">
    <div className="page-heading"><div><span className="eyebrow">Business overview</span><h1>{preset==='today'?"Today's accounts":'Accounts summary'}</h1></div><select value={preset} onChange={e=>setPreset(e.target.value)}><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="week">This week</option><option value="month">This month</option></select></div>
    <div className="metrics-grid">
      <Metric label="Total sales" value={money(summary?.sales||0)} icon={IndianRupee} tone="green"/>
      <Metric label="Cash sales" value={money(summary?.cash||0)} icon={WalletCards} tone="blue"/>
      <Metric label="UPI & card" value={money((summary?.upi||0)+(summary?.card||0))} icon={CreditCard} tone="purple"/>
      <Metric label="Credit sales" value={money(summary?.credit||0)} icon={Landmark} tone="amber"/>
    </div>
    <div className="voice-banner"><div className="voice-copy"><span className="eyebrow">Voice assistant</span><h2>Your shop’s accounts, just speak.</h2><p>Try: “Today I made a cash sale of 1500 rupees”</p></div><button className="mic-cta" onClick={openVoice} aria-label="Open voice assistant"><Mic2 size={28}/></button></div>
    <div className="dashboard-grid">
      <section className="card"><div className="card-header"><h3>Recent transactions</h3></div><TransactionList transactions={transactions.slice(0,6)}/></section>
      <section className="card"><div className="card-header"><h3>Money in & out</h3></div><div className="stat-rows">
        <StatRow label="Expenses" value={money(summary?.expenses||0)} tone="red"/><StatRow label="Stock purchases" value={money(summary?.purchases||0)} tone="blue"/><StatRow label="Customer outstanding" value={money(summary?.outstanding||0)} tone="amber"/>
      </div></section>
    </div>
  </div>
}
function Metric({label,value,icon:Icon,tone}:{label:string;value:string;icon:any;tone:string}){return <div className="metric"><div className={`metric-icon ${tone}`}><Icon size={20}/></div><div><span>{label}</span><strong>{value}</strong></div></div>}
function StatRow({label,value,tone}:{label:string;value:string;tone:string}){return <div className="stat-row"><span className={`dot ${tone}`}/><span>{label}</span><strong>{value}</strong></div>}
function TransactionList({transactions}:{transactions:Transaction[]}){if(!transactions.length)return <div className="empty">No transactions yet.</div>;return <div className="transaction-list">{transactions.map(t=><div className="transaction-row" key={t.id}><div className={`tx-icon ${t.status==='reversed'?'reversed':''}`}><ReceiptText size={17}/></div><div className="tx-main"><strong>{typeLabels[t.transaction_type]||t.transaction_type}</strong><span>{t.customer_name||t.description||new Date(t.transaction_date).toLocaleDateString('en-IN')}</span></div><strong className={t.status==='reversed'?'muted':''}>{t.status==='reversed'?'Reversed':'+'+money(t.amount)}</strong></div>)}</div>}

function VoiceAssistant({business,language,onSaved}:{business:Business;language:string;onSaved:()=>Promise<void>}){
  const [status,setStatus]=useState<'idle'|'listening'|'processing'|'awaiting'|'speaking'|'error'>('idle');
  const [messages,setMessages]=useState<{speaker:'user'|'assistant';text:string}[]>([]);
  const [transcript,setTranscript]=useState('');
  const [text,setText]=useState('');
  const [preview,setPreview]=useState<Preview|null>(null);
  const [edit,setEdit]=useState(false);
  const recognitionRef=useRef<any>(null);
  const transcriptRef=useRef('');
  const recognitionErrorRef=useRef(false);
  const Recognition=typeof window!=='undefined'?(window.SpeechRecognition||window.webkitSpeechRecognition):undefined;

  function speak(message:string,returnToAwaiting=false){
    if(!('speechSynthesis' in window))return;
    window.speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(message);u.lang=language;u.rate=.92;
    u.onstart=()=>setStatus('speaking');u.onend=()=>setStatus(returnToAwaiting?'awaiting':'idle');
    window.speechSynthesis.speak(u);
  }
  async function interpret(value:string){
    if(!value.trim())return;
    transcriptRef.current=value;
    setMessages(v=>[...v,{speaker:'user',text:value}]);setTranscript(value);setStatus('processing');
    const pending=preview?.status==='clarification'?preview:null;
    let interpretedText=value;
    if(pending?.missing.includes('customer')){
      interpretedText=pending.type==='credit_sale'
        ?`credit to ${value} ${pending.amount||''}`.trim()
        :`repayment from ${value} ${pending.amount||''}`.trim();
    }else if(pending?.missing.includes('amount')){
      interpretedText=`${pending.description} ${value}`;
    }else if(pending?.missing.includes('type')){
      interpretedText=`${value} ${pending.description}`;
    }
    try{
      const r=await api('/api/voice/interpret',{method:'POST',body:JSON.stringify({businessId:business.id,text:interpretedText,language})});
      if(r.kind==='query'){setPreview(null);setMessages(v=>[...v,{speaker:'assistant',text:r.answer}]);speak(r.answer)}
      else{
        const parsed=r.preview as Preview;
        const p=pending?{...parsed,description:`${pending.description} ${value}`.trim()}:parsed;
        setPreview(p);
        if(p.status==='clarification'){const msg=p.clarification||'Please provide the missing details.';setMessages(v=>[...v,{speaker:'assistant',text:msg}]);setStatus('awaiting');speak(msg,true)}
        else{const msg=`I understood ${typeLabels[p.type||'']||p.type} of ${money(p.amount||0)}${p.customer?` for ${p.customer}`:''}. Should I record it?`;setMessages(v=>[...v,{speaker:'assistant',text:msg}]);setStatus('awaiting');speak(msg,true)}
      }
    }catch(e:any){setStatus('error');setMessages(v=>[...v,{speaker:'assistant',text:e.message}])}
  }
  function startListening(){
    if(!Recognition){setStatus('error');setMessages(v=>[...v,{speaker:'assistant',text:'Speech recognition is not available in this browser. Please use the text input.'}]);return}
    const rec=new Recognition();rec.lang=language;rec.interimResults=true;rec.continuous=false;
    transcriptRef.current='';recognitionErrorRef.current=false;setTranscript('');
    rec.onstart=()=>setStatus('listening');
    rec.onresult=(event:any)=>{
      const recognized=Array.from(event.results as ArrayLike<any>).map(result=>result[0].transcript).join(' ').trim();
      transcriptRef.current=recognized;
      setTranscript(recognized);
    };
    rec.onend=()=>{
      recognitionRef.current=null;
      if(recognitionErrorRef.current)return;
      const recognized=transcriptRef.current.trim();
      if(recognized)void interpret(recognized);
      else{
        setStatus('error');
        setMessages(v=>[...v,{speaker:'assistant',text:'I did not hear any speech. Please try again or type your transaction.'}]);
      }
    };
    rec.onerror=(event:any)=>{
      recognitionErrorRef.current=true;
      setStatus('error');
      const errorMessages:Record<string,string>={
        'not-allowed':'Microphone permission was denied. Allow microphone access for this site, then try again.',
        'service-not-allowed':'This browser or device blocks its speech service. Try an up-to-date Chrome/Edge browser or use text entry.',
        'language-not-supported':`${localeNames[language]} speech recognition is not available from this browser. Switch language or use text entry.`,
        'network':'The browser speech service needs a working internet connection. Check your connection or use text entry.',
        'audio-capture':'No usable microphone was found. Check the microphone connection and Windows input settings.',
        'no-speech':'No speech was detected. Check the selected microphone and speak closer to it.',
        'aborted':'Speech recognition was interrupted. Try again.'
      };
      setMessages(v=>[...v,{speaker:'assistant',text:errorMessages[event.error]||`Speech recognition failed (${event.error||'unknown error'}). Try again or use text entry.`}]);
    };
    recognitionRef.current=rec;
    try{rec.start()}catch{
      recognitionRef.current=null;
      setStatus('error');
      setMessages(v=>[...v,{speaker:'assistant',text:'Could not start speech recognition. Please check microphone access or use text entry.'}]);
    }
  }
  function stopListening(){
    try{recognitionRef.current?.stop()}catch{
      setStatus('error');
      setMessages(v=>[...v,{speaker:'assistant',text:'Could not stop speech recognition. Please try again or use text entry.'}]);
    }
  }
  async function confirm(){
    if(!preview?.type||!preview.amount)return;
    setStatus('processing');
    try{
      await api('/api/transactions',{method:'POST',body:JSON.stringify({businessId:business.id,transactionType:preview.type,amount:preview.amount,paymentMethod:preview.payment_method,customerName:preview.customer,description:preview.description,confirmed:true})});
      const msg=`Recorded successfully: ${typeLabels[preview.type]} of ${money(preview.amount)}.`;setMessages(v=>[...v,{speaker:'assistant',text:msg}]);setPreview(null);setStatus('idle');setTranscript('');transcriptRef.current='';speak(msg);await onSaved();
    }catch(e:any){setStatus('error');setMessages(v=>[...v,{speaker:'assistant',text:e.message}])}
  }
  return <div className="page voice-page">
    <div className="voice-layout">
      <section className="assistant-panel">
        <div className="assistant-status"><span className={`status-dot ${status}`}/>{status==='idle'?'Ready':status==='listening'?'Listening':status==='processing'?'Processing':status==='awaiting'?'Awaiting confirmation':status==='speaking'?'Speaking':'Needs attention'} · {localeNames[language]}</div>
        <div className={`mic-zone ${status==='listening'?'listening':''}`}>
          <button className="mic-button" onClick={status==='listening'?stopListening:startListening} aria-label={status==='listening'?'Stop listening':'Start listening'}>{status==='listening'?<X size={34}/>:<Mic2 size={34}/>}</button>
          <strong>{status==='listening'?'Tap to stop':'Tap to speak'}</strong><span>{Recognition?'Browser voice recognition':'Text entry mode'}</span>
        </div>
        {transcript&&<div className="transcript"><span>Transcript</span><strong>“{transcript}”</strong></div>}
        <form className="text-entry" onSubmit={e=>{e.preventDefault();interpret(text);setText('')}}><input value={text} onChange={e=>setText(e.target.value)} placeholder="Or type a transaction or question…"/><button type="submit"><ChevronRight size={20}/></button></form>
      </section>
      <section className="conversation-panel">
        <div className="conversation-head"><h3>Assistant</h3><button onClick={()=>window.speechSynthesis?.cancel()} title="Stop playback"><Volume2 size={18}/></button></div>
        <div className="messages">
          {messages.length===0&&<div className="assistant-empty"><div className="empty-icon"><Mic2 size={22}/></div><strong>Record or ask</strong><p>Try a sale, expense, purchase, customer payment or account question.</p></div>}
          {messages.map((m,i)=><div key={i} className={`message ${m.speaker}`}><span>{m.speaker==='user'?'You':'BoloHisab'}</span><p>{m.text}</p>{m.speaker==='assistant'&&<button onClick={()=>speak(m.text)}><Volume2 size={15}/></button>}</div>)}
        </div>
        {preview?.status==='preview'&&<div className="preview-card">
          <div className="preview-head"><span>Transaction preview</span><span className="pending">Pending confirmation</span></div>
          <div className="preview-data">
            <div><span>Type</span><strong>{typeLabels[preview.type||'']||preview.type}</strong></div>
            <div><span>Amount</span><strong>{money(preview.amount||0)}</strong></div>
            {preview.customer&&<div><span>Customer</span><strong>{preview.customer}</strong></div>}
          </div>
          <div className="preview-actions">
            <button className="secondary" onClick={()=>{
              const amount=window.prompt('Correct amount',String(preview.amount||''));
              if(amount&&Number(amount)>0)setPreview({...preview,amount:Number(amount)});
            }}>Edit</button>
            <button className="danger" onClick={()=>{setPreview(null);setStatus('idle');setMessages(v=>[...v,{speaker:'assistant',text:'Transaction cancelled.'}])}}><X size={16}/>Cancel</button>
            <button className="primary" onClick={confirm}><Check size={17}/>Confirm & record</button>
          </div>
        </div>}
      </section>
    </div>
  </div>
}

function Transactions({business,transactions,refresh}:{business:Business;transactions:Transaction[];refresh:()=>Promise<void>}){
  const [filter,setFilter]=useState('');
  const [search,setSearch]=useState('');
  const [detail,setDetail]=useState<Transaction|null>(null);
  const [editAmount,setEditAmount]=useState('');
  const filtered=useMemo(()=>transactions.filter(t=>(!filter||t.transaction_type===filter)&&(!search||(`${t.description} ${t.customer_name||''}`).toLowerCase().includes(search.toLowerCase()))),[transactions,filter,search]);
  async function reverse(t:Transaction){if(!confirm('Reverse this transaction? This keeps an audit trail.'))return;await api(`/api/transactions/${t.id}/reverse`,{method:'POST',body:JSON.stringify({confirmed:true})});setDetail(null);await refresh()}
  async function edit(t:Transaction){const amount=Number(editAmount);if(!amount||amount<=0)return alert('Enter a valid positive amount.');await api(`/api/transactions/${t.id}`,{method:'PUT',body:JSON.stringify({amount,confirmed:true})});setDetail(null);await refresh()}
  return <div className="page">
    <div className="page-heading"><div><span className="eyebrow">Record of accounts</span><h1>Transactions</h1></div></div>
    <div className="toolbar">
      <div className="search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search transactions"/></div>
      <select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All types</option>{Object.entries(typeLabels).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select>
    </div>
    <section className="card table-card">
      <div className="table">
        <div className="tr th"><span>ID</span><span>Date</span><span>Type</span><span>Customer</span><span>Amount</span><span>Status</span></div>
        {filtered.map(t=>(
          <button className="tr" key={t.id} onClick={()=>{setDetail(t);setEditAmount(String(t.amount))}}>
            <span>#{t.id}</span>
            <span>{new Date(t.transaction_date).toLocaleDateString('en-IN',{day:'2-digit',month:'short'})}</span>
            <span>{typeLabels[t.transaction_type]}</span>
            <span>{t.customer_name||'-'}</span>
            <strong>{money(t.amount)}</strong>
            <span className={`status ${t.status}`}>{t.status}</span>
          </button>
        ))}
      </div>
      {!filtered.length&&<div className="empty">No matching transactions.</div>}
    </section>
    {detail&&(
      <div className="modal-backdrop" onClick={()=>setDetail(null)}>
        <div className="modal" onClick={e=>e.stopPropagation()}>
          <div className="modal-head"><h3>Transaction #{detail.id}</h3><button onClick={()=>setDetail(null)}><X size={18}/></button></div>
          <div className="detail-grid">
            <div><span>Type</span><strong>{typeLabels[detail.transaction_type]}</strong></div>
            <div><span>Amount</span><strong>{money(detail.amount)}</strong></div>
            <div><span>Date</span><strong>{new Date(detail.transaction_date).toLocaleString('en-IN')}</strong></div>
            <div><span>Status</span><strong>{detail.status}</strong></div>
          </div>
          <label>Correct amount<input type="number" min=".01" step=".01" value={editAmount} onChange={e=>setEditAmount(e.target.value)} disabled={detail.status==='reversed'}/></label>
          <div className="modal-actions"><button className="danger" disabled={detail.status==='reversed'} onClick={()=>reverse(detail)}>Reverse</button><button className="primary" disabled={detail.status==='reversed'} onClick={()=>edit(detail)}>Save correction</button></div>
        </div>
      </div>
    )}
  </div>
}

function Customers({business,customers,search,setSearch,refresh}:{business:Business;customers:Customer[];search:string;setSearch:(v:string)=>void;refresh:()=>Promise<void>}){
  const [open,setOpen]=useState(false);const [name,setName]=useState('');const [phone,setPhone]=useState('');
  async function add(e:any){e.preventDefault();await api('/api/customers',{method:'POST',body:JSON.stringify({businessId:business.id,customerName:name,phoneNumber:phone})});setOpen(false);setName('');setPhone('');await refresh()}
  return <div className="page"><div className="page-heading"><div><span className="eyebrow">Udhaar ledger</span><h1>Customers</h1></div><button className="primary" onClick={()=>setOpen(true)}><Plus size={17}/>Add customer</button></div><div className="toolbar"><div className="search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search customers"/></div></div><div className="customer-grid">{customers.map(c=><article className="customer-card" key={c.id}><div className="customer-avatar">{c.customer_name[0]}</div><div className="customer-info"><strong>{c.customer_name}</strong><span>{c.phone_number||'No phone number'}</span></div><div className="customer-balance"><span>Outstanding</span><strong>{money(c.outstanding)}</strong></div></article>)}</div>{!customers.length&&<div className="empty-card">No customers found.</div>}
  {open&&<div className="modal-backdrop" onClick={()=>setOpen(false)}><form className="modal" onClick={e=>e.stopPropagation()} onSubmit={add}><div className="modal-head"><h3>Add customer</h3><button type="button" onClick={()=>setOpen(false)}><X size={18}/></button></div><label>Customer name<input required value={name} onChange={e=>setName(e.target.value)}/></label><label>Phone number (optional)<input value={phone} onChange={e=>setPhone(e.target.value)}/></label><button className="primary wide" type="submit">Add customer</button></form></div>}
  </div>
}

function Reports({summary,preset,setPreset}:{summary:Summary|null;preset:string;setPreset:(v:string)=>void}){
  return <div className="page"><div className="page-heading"><div><span className="eyebrow">Accounting reports</span><h1>Reports</h1></div><select value={preset} onChange={e=>setPreset(e.target.value)}><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="week">This week</option><option value="month">This month</option></select></div><div className="report-grid"><article className="report-card"><span>Collections</span><strong>{money((summary?.cash||0)+(summary?.upi||0)+(summary?.card||0))}</strong><p>Cash, UPI and card received</p></article><article className="report-card"><span>Sales</span><strong>{money(summary?.sales||0)}</strong><p>All recorded sales</p></article><article className="report-card"><span>Outstanding credit</span><strong>{money(summary?.outstanding||0)}</strong><p>Total customer balances</p></article><article className="report-card"><span>Expenses</span><strong>{money(summary?.expenses||0)}</strong><p>Operating money spent</p></article><article className="report-card"><span>Purchases</span><strong>{money(summary?.purchases||0)}</strong><p>Stock purchased separately</p></article></div></div>
}

function SettingsPage({business,language,setLanguage,resetDemo}:{business:Business;language:string;setLanguage:(l:string)=>Promise<void>;resetDemo:()=>Promise<void>}){
  return <div className="page"><div className="page-heading"><div><span className="eyebrow">Configuration</span><h1>Settings</h1></div></div><div className="settings-grid"><section className="card"><h3>Business</h3><div className="setting-row"><span>Name</span><strong>{business.business_name}</strong></div><div className="setting-row"><span>Category</span><strong>{business.category}</strong></div><div className="setting-row"><span>Record type</span><strong>{business.is_demo?'Clearly labelled demo':'Personal ledger'}</strong></div></section><section className="card"><h3>Language & voice</h3><label>Preferred language<select value={language} onChange={e=>setLanguage(e.target.value)}><option value="gu-IN">Gujarati (gu-IN)</option><option value="hi-IN">Hindi (hi-IN)</option><option value="en-IN">English (en-IN)</option></select></label><p className="help-text">Voice recognition availability varies by browser. Text entry always remains available.</p></section><section className="card"><h3>Demo data</h3><p className="help-text">Restore a labelled demonstration business with realistic sample transactions.</p><button className="danger" onClick={resetDemo}><RotateCcw size={16}/>Reset demo data</button></section></div></div>
}
