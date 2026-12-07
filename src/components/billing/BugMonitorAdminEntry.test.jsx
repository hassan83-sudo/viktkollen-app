/* @vitest-environment jsdom */
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {afterEach,describe,expect,it,vi} from 'vitest'
import BugMonitorAdminEntry from './BugMonitorAdminEntry.jsx'
const getSession=vi.fn(),requestSupport=vi.fn()
vi.mock('../../features/aiHelp/SupportPanel.jsx',()=>({default:()=> <section aria-label="Support admin queue"/>}))
vi.mock('../../features/aiHelp/supportClient.js',()=>({requestSupport:(...args)=>requestSupport(...args)}))
vi.mock('./PlanCommercialAdmin.jsx',()=>({default:()=> <section aria-label="Planadministration"/>}))
vi.mock('./SumUpCheckoutInspectAdmin.jsx',()=>({default:()=> <section aria-label="Betalningsadministration"/>}))
vi.mock('../../features/testFeedback/TestFeedbackAdminPanel.jsx',()=>({default:()=>null}))
vi.mock('../../services/supabaseClient.js',()=>({supabase:{auth:{getSession:(...args)=>getSession(...args)}}}))
function setup(){getSession.mockResolvedValue({data:{session:{access_token:'token'}}});vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({billing_admin:true})})));requestSupport.mockResolvedValue({ok:true,waiting:{total:1,paid:1,free:0},queues:{paid:{tickets:[{id:'1',version:1,category:'billing',status:'open',created_at:new Date().toISOString(),thread:[{role:'customer',message:'Min fråga'}]}]},free:{tickets:[]}}})}
describe('Adminpanel queues',()=>{afterEach(()=>{cleanup();getSession.mockReset();requestSupport.mockReset();vi.unstubAllGlobals()})
 it('opens every metric as a filtered queue',async()=>{setup();render(<BugMonitorAdminEntry/>);await screen.findByText('Senaste supportärenden');fireEvent.click(screen.getByRole('button',{name:/Öppna betalande kö/}));expect(screen.getByRole('region',{name:'Betalande kö'})).toBeTruthy()})
 it('opens the selected ticket directly and sends the reply',async()=>{setup();render(<BugMonitorAdminEntry/>);await screen.findByText('Min fråga');fireEvent.click(screen.getByRole('button',{name:'Svara'}));expect(screen.getByRole('region',{name:'Svara på supportärende'})).toBeTruthy();fireEvent.change(screen.getByLabelText('Meddelande'),{target:{value:'Mitt svar'}});fireEvent.click(screen.getByRole('button',{name:'Skicka svar'}));await waitFor(()=>expect(requestSupport).toHaveBeenCalledWith(expect.objectContaining({command:expect.objectContaining({action:'reply',ticketId:'1',message:'Mitt svar'})})))})
})
