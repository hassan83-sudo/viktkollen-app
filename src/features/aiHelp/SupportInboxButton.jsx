import { useSupportUnreadCount } from './supportUnread.js'

export default function SupportInboxButton({ userId, onOpen }) {
  const count = useSupportUnreadCount(userId)
  if (!userId) return null
  return <button type="button" className="secondary-button" aria-label={'Supportmeddelanden, ' + count + ' olästa'} onClick={onOpen} style={{position:'relative',display:'inline-flex',alignItems:'center',gap:6}}>
    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>
    {count > 0 && <span style={{background:'#b91c1c',color:'white',borderRadius:20,padding:'2px 6px',fontSize:12}}>{count}</span>}
  </button>
}
