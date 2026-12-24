import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../services/supabaseClient.js'
import BugMonitorPanel from './BugMonitorPanel.jsx'
import SecurityCenterPanel from './SecurityCenterPanel.jsx'
import SupportPanel from '../../features/aiHelp/SupportPanel.jsx'
import { requestSupport } from '../../features/aiHelp/supportClient.js'
import TestFeedbackAdminPanel from '../../features/testFeedback/TestFeedbackAdminPanel.jsx'
import { listTestFeedback } from '../../features/testFeedback/testFeedbackClient.js'
import { isNatureFeedback } from '../../features/testFeedback/testFeedbackOptions.js'
import AccountAccessAdmin from './AccountAccessAdmin.jsx'
import PlanCommercialAdmin from './PlanCommercialAdmin.jsx'
import SumUpCheckoutInspectAdmin from './SumUpCheckoutInspectAdmin.jsx'
import SalesSummaryAdmin from './SalesSummaryAdmin.jsx'
import PaymentMonitoringAdmin from './PaymentMonitoringAdmin.jsx'
import UserStatisticsAdmin from './UserStatisticsAdmin.jsx'
import './AdminPanel.css'

const ADMIN_SECTIONS=[
 {id:'support',title:'Kundtjänst',description:'Se och svara på frågor',symbol:'◯'},
 {id:'payments',title:'Betalningar',description:'Abonnemang och köp',symbol:'▣'},
 {id:'users',title:'Användare',description:'Konton och behörigheter',symbol:'◎'},
 {id:'system',title:'Systemstatus',description:'Säkerhet och tekniska fel',symbol:'⌁'},
]
const CATEGORY_LABELS={billing:'Betalning och abonnemang',technical:'Tekniskt fel',account:'Mitt konto',other:'Appen och funktioner',request_more_scans:'Request more scans'}
const STATUS_LABELS={open:'Nytt',in_progress:'Öppet',answered:'Svarat',resolved:'Klart'}

function ticketsWithLane(data){
 if(data?.queues)return[
  ...(data.queues.paid?.tickets||[]).map(ticket=>({...ticket,lane:'paid'})),
  ...(data.queues.free?.tickets||[]).map(ticket=>({...ticket,lane:'free'})),
 ]
 return(data?.tickets||[]).map(ticket=>({...ticket,lane:'all'}))
}
function latestCustomerMessage(ticket){return[...(ticket.thread||[])].reverse().find(item=>item.role==='customer')?.message||'Nytt supportärende'}

export default function BugMonitorAdminEntry(){
 const[token,setToken]=useState('')
 const[activePanel,setActivePanel]=useState('overview')
 const[supportData,setSupportData]=useState(null)
 const[natureFeedback,setNatureFeedback]=useState(null)
 const[natureFeedbackFailed,setNatureFeedbackFailed]=useState(false)
 const[historyData,setHistoryData]=useState(null)
 const[queueFilter,setQueueFilter]=useState('all')
 const[focusedTicket,setFocusedTicket]=useState(null)
 const[reply,setReply]=useState('')
 const[replying,setReplying]=useState(false)
 const[replyNotice,setReplyNotice]=useState('')
 const[customerDetails,setCustomerDetails]=useState(null)
 const[customerLoading,setCustomerLoading]=useState(false)

 useEffect(()=>{let cancelled=false;(async()=>{if(!supabase)return;const{data}=await supabase.auth.getSession();const accessToken=data?.session?.access_token||'';if(!accessToken)return;const response=await fetch('/api/billing/capability',{headers:{Authorization:`Bearer ${accessToken}`}});const payload=await response.json().catch(()=>({}));if(!cancelled&&response.ok&&payload?.billing_admin===true)setToken(accessToken)})().catch(()=>{});return()=>{cancelled=true}},[])

 const loadSupport=useCallback(async()=>{if(!token)return;const[result,history]=await Promise.all([requestSupport({admin:true,query:{pagePaid:1,pageFree:1}}),requestSupport({admin:true,query:{history:1,historyPage:1}})]);if(result.ok)setSupportData(result);if(history.ok)setHistoryData(history)},[token])
 useEffect(()=>{void loadSupport()},[loadSupport])
 useEffect(()=>{
  if(!token||activePanel!=='overview')return
  let cancelled=false,loading=false
  async function load(){
   if(loading)return
   loading=true
   try{
    const result=await listTestFeedback()
    if(cancelled)return
    if(!result.ok){setNatureFeedbackFailed(true);return}
    const reports=result.reports||[]
    setNatureFeedback({count:reports.filter(report=>isNatureFeedback(report)&&['open','in_progress'].includes(report.status)).length,limited:reports.length>=500})
    setNatureFeedbackFailed(false)
   }catch{if(!cancelled)setNatureFeedbackFailed(true)}finally{loading=false}
  }
  void load()
  const interval=setInterval(load,30000)
  return()=>{cancelled=true;clearInterval(interval)}
 },[token,activePanel])

 const openTickets=useMemo(()=>ticketsWithLane(supportData).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))),[supportData])
 const historyTickets=useMemo(()=>(historyData?.tickets||[]).map(ticket=>({...ticket,lane:'history'})).sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at))),[historyData])
 const tickets=useMemo(()=>[...openTickets,...historyTickets].filter((ticket,index,all)=>all.findIndex(item=>item.id===ticket.id)===index).sort((a,b)=>String(b.updated_at||b.created_at).localeCompare(String(a.updated_at||a.created_at))),[openTickets,historyTickets])
 const today=new Date().toISOString().slice(0,10)
 const waiting=supportData?.waiting||{}
 const metrics=[
  {id:'all',label:'Öppna ärenden',value:waiting.total??tickets.filter(t=>['open','in_progress'].includes(t.status)).length},
  {id:'today',label:'Nya i dag',value:tickets.filter(t=>String(t.created_at||'').slice(0,10)===today).length},
  {id:'paid',label:'Betalande kö',value:waiting.paid??0},
  {id:'free',label:'Gratis kö',value:waiting.free??0},
  {id:'history',label:'Tidigare ärenden',value:historyData?.total??historyTickets.length},
 ]
 const filteredTickets=(queueFilter==='history'?historyTickets:openTickets).filter(ticket=>queueFilter==='all'||queueFilter==='history'||(queueFilter==='today'?String(ticket.created_at||'').slice(0,10)===today:ticket.lane===queueFilter))

 function openQueue(filter){setQueueFilter(filter);setFocusedTicket(null);setCustomerDetails(null);setReply('');setReplyNotice('');setActivePanel('queue')}
 function openTicket(ticket){setFocusedTicket(ticket);setCustomerDetails(null);setReply('');setReplyNotice('');setActivePanel('ticket')}
 async function showCustomerDetails(){
  if(!focusedTicket||customerLoading||customerDetails)return
  setCustomerLoading(true)
  const result=await requestSupport({admin:true,query:{customer:1,ticketId:focusedTicket.id}})
  if(result.ok)setCustomerDetails(result.customer)
  else setReplyNotice('Kontouppgifterna kunde inte hämtas.')
  setCustomerLoading(false)
 }
 async function sendReply(event){
  event.preventDefault();if(!focusedTicket||!reply.trim()||replying)return
  setReplying(true);setReplyNotice('')
  const result=await requestSupport({admin:true,command:{action:'reply',ticketId:focusedTicket.id,version:focusedTicket.version,message:reply.trim()}})
  if(result.ok){setReply('');setReplyNotice('Svaret skickades till kunden.');await loadSupport()}
  else setReplyNotice('Svaret kunde inte skickas. Försök igen.')
  setReplying(false)
 }
 function back(){if(activePanel==='ticket'){setActivePanel('queue');setFocusedTicket(null)}else setActivePanel('overview')}

 if(!token)return null
 return <section className="admin-panel" aria-label="Adminpanel">
  <header className="admin-panel__header">
   {activePanel!=='overview'?<button type="button" className="admin-panel__back" onClick={back} aria-label="Tillbaka">‹</button>:null}
   <div className="admin-panel__title"><h2>Adminpanel</h2></div>
   <div className="admin-panel__identity" role="group" aria-label="Administratör Hassan"><span className="admin-panel__shield" aria-hidden="true">✓</span><span><strong>Hassan</strong><small>Administratör</small></span></div>
  </header>

  {activePanel==='overview'?<>
   <div className="admin-panel__metrics admin-panel__metrics--five" role="group" aria-label="Administratörsöversikt">{metrics.map(metric=><button type="button" className="admin-panel__metric" key={metric.id} onClick={()=>openQueue(metric.id)} aria-label={`Öppna ${metric.label.toLowerCase()}: ${metric.value}`}><small>{metric.label}</small><strong>{metric.value}</strong></button>)}</div>
   <nav className="admin-panel__grid" aria-label="Adminområden">{ADMIN_SECTIONS.map(section=><button key={section.id} type="button" className="admin-panel__card" onClick={()=>setActivePanel(section.id)}><span className="admin-panel__card-symbol" aria-hidden="true">{section.symbol}</span><span><strong>{section.title}</strong><small>{section.description}</small></span><span className="admin-panel__chevron" aria-hidden="true">›</span></button>)}</nav>
   <button type="button" className="admin-panel__card" style={{width:'100%',marginBottom:'.5rem'}} onClick={()=>setActivePanel('statistics')}><span className="admin-panel__card-symbol" aria-hidden="true">▤</span><span><strong>User Statistics</strong><small>Användare, gratisperioder, betalande och skanningar</small></span><span className="admin-panel__chevron" aria-hidden="true">›</span></button>
   <button type="button" className="admin-panel__card" style={{width:'100%'}} onClick={()=>setActivePanel('nature-feedback')}><span className="admin-panel__card-symbol" aria-hidden="true">⌁</span><span><strong>Naturfeedback</strong><small>{natureFeedbackFailed?'Kunde inte hämta antal':natureFeedback?`${natureFeedback.count} öppna${natureFeedback.limited?' (senaste 500 rapporterna)':''}`:'Hämtar antal…'}</small></span><span className="admin-panel__chevron" aria-hidden="true">›</span></button>
   <TicketList title="Senaste supportärenden" tickets={tickets.slice(0,3)} onReply={openTicket}/>
  </>:null}

  {activePanel==='queue'?<TicketList title={metrics.find(metric=>metric.id===queueFilter)?.label||'Supportärenden'} tickets={filteredTickets} onReply={openTicket}/>:null}

  {activePanel==='ticket'&&focusedTicket?<section className="admin-panel__ticket-detail" aria-label="Svara på supportärende">
   <p className="eyebrow">{CATEGORY_LABELS[focusedTicket.category]||focusedTicket.category}</p>
   <h3>Svara kunden</h3>
   <div className="admin-panel__customer">
    <span><strong>{focusedTicket.customer?.name||'Kund'}</strong><small>{customerDetails?.email||focusedTicket.customer?.maskedEmail||'Ingen mejladress tillgänglig'}</small></span>
    {!customerDetails?<button type="button" onClick={showCustomerDetails} disabled={customerLoading}>{customerLoading?'Hämtar…':'Visa kontouppgifter'}</button>:null}
   </div>
   <div className="admin-panel__conversation">{(focusedTicket.thread||[]).map((item,index)=><p key={index}><strong>{item.role==='customer'?'Kund':'Support'}:</strong> {item.message}</p>)}</div>
   <form onSubmit={sendReply}><label htmlFor="admin-direct-reply">Meddelande</label><textarea id="admin-direct-reply" value={reply} maxLength={2000} onChange={event=>setReply(event.target.value)} placeholder="Skriv ditt svar till kunden" autoFocus/><button type="submit" className="admin-panel__reply admin-panel__reply--large" disabled={replying||!reply.trim()}>{replying?'Skickar…':'Skicka svar'}</button></form>
   {replyNotice?<p role="status">{replyNotice}</p>:null}
  </section>:null}

  <div className="admin-panel__content">
   {activePanel==='support'?<><div className="admin-panel__section-heading"><h3>Kundtjänst</h3><p>Alla köverktyg och massmeddelanden.</p></div><SupportPanel admin/></>:null}
   {activePanel==='payments'?<><div className="admin-panel__section-heading"><h3>Betalningar och abonnemang</h3></div><PaymentMonitoringAdmin token={token}/><SumUpCheckoutInspectAdmin/><SalesSummaryAdmin token={token}/></>:null}
   {activePanel==='users'?<><div className="admin-panel__section-heading"><h3>Användare och behörigheter</h3></div><AccountAccessAdmin token={token}/><PlanCommercialAdmin/></>:null}
   {activePanel==='nature-feedback'?<TestFeedbackAdminPanel natureOnly/>:null}
   {activePanel==='statistics'?<UserStatisticsAdmin token={token}/>:null}
   {activePanel==='system'?<><div className="admin-panel__section-heading"><h3>Systemstatus</h3></div><BugMonitorPanel token={token}/><SecurityCenterPanel token={token}/><TestFeedbackAdminPanel/></>:null}
  </div>
 </section>
}

function TicketList({title,tickets,onReply}){
 return <section className="admin-panel__recent" aria-label={title}><h3>{title}</h3>{tickets.length===0?<p>Inga ärenden i denna kö.</p>:tickets.map(ticket=><article className="admin-panel__ticket" key={ticket.id}><span className="admin-panel__avatar" aria-hidden="true">{CATEGORY_LABELS[ticket.category]?.slice(0,1)||'K'}</span><span className="admin-panel__ticket-copy"><strong>{ticket.customer?.name||'Kund'} · {CATEGORY_LABELS[ticket.category]||ticket.category}</strong><small>{ticket.customer?.maskedEmail?ticket.customer.maskedEmail+' · ':''}{latestCustomerMessage(ticket)}</small></span><span className={`admin-panel__badge admin-panel__badge--${ticket.status}`}>{STATUS_LABELS[ticket.status]||ticket.status}</span><button type="button" className="admin-panel__reply" onClick={()=>onReply(ticket)}>Svara</button></article>)}</section>
}
