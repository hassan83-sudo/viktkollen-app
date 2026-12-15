import { useState, useRef, useEffect } from 'react'
import './WardrobeBrush.css'

// Sample visible garment pixels only. The backdrop stays outside the saved canvas.
function prefersLightBackdrop(result) {
  const sample=document.createElement('canvas')
  sample.width=sample.height=48
  const ctx=sample.getContext('2d')
  ctx.drawImage(result,0,0,48,48)
  const {data}=ctx.getImageData(0,0,48,48)
  let dark=0,total=0
  for(let i=0;i<data.length;i+=4) {
    const weight=data[i+3]**2
    const luma=0.2126*data[i]+0.7152*data[i+1]+0.0722*data[i+2]
    total+=weight
    if(luma<120) dark+=weight
  }
  return dark>total/2
}

const backdrops = [
  ['Mörkblå','#101523'], ['Ljusgrå','#e7ebf2'], ['Vit','#ffffff'],
  ['Beige','#e4cbaa'], ['Grön','#739f92'], ['Blå','#86b7ed']
]

export default function WardrobeBrush({ source, result, change, retry, busy }) {
  const view = useRef(null)
  const stroke = useRef(null)
  const [radius, setRadius] = useState(10)
  const [zoom, setZoom] = useState(1)
  const [tool, setTool] = useState('erase')
  const [history, setHistory] = useState({past:[],future:[]})
  const [background,setBackground] = useState(()=>prefersLightBackdrop(result)?'#e7ebf2':'#101523')
  useEffect(() => {
    const canvas = view.current
    canvas.width = source.width
    canvas.height = source.height
    canvas.getContext('2d').drawImage(result,0,0)
  }, [source,result])
  function snapshot() {
    return view.current.getContext('2d').getImageData(0,0,source.width,source.height)
  }
  function move(event) {
    const prev = stroke.current
    if (!prev || prev.id !== event.pointerId) return
    const canvas = view.current
    const rect = canvas.getBoundingClientRect()
    const scale = canvas.width/rect.width
    const x = (event.clientX-rect.left)*scale
    const y = (event.clientY-rect.top)*scale
    const ctx = canvas.getContext('2d')
    ctx.save()
    ctx.lineWidth = 2*radius*scale
    ctx.lineCap = 'round'
    ctx.strokeStyle = ctx.createPattern(source,'no-repeat')
    if (tool === 'erase') ctx.globalCompositeOperation = 'destination-out'
    ctx.beginPath()
    ctx.moveTo(prev.x ?? x,prev.y ?? y)
    ctx.lineTo(x+0.001,y)
    ctx.stroke()
    ctx.restore()
    prev.x=x
    prev.y=y
  }
  function start(event) {
    if (tool === 'pan' || busy || stroke.current || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    setHistory({past:[...history.past.slice(-6),snapshot()],future:[]})
    stroke.current = {id:event.pointerId}
    move(event)
  }
  function end(event) {
    if (stroke.current?.id !== event.pointerId) return
    stroke.current=null
    change(view.current)
  }
  function step(from,to) {
    if (busy || stroke.current || !history[from].length) return
    setHistory({[from]:history[from].slice(0,-1),[to]:[...history[to],snapshot()]})
    view.current.getContext('2d').putImageData(history[from].at(-1),0,0)
    change(view.current)
  }
  return <section className="vk-brush" aria-label="Redigera bakgrund">
    <div className="vk-brush-stage" style={{backgroundColor:background}}>
      <canvas ref={view} aria-label="Förhandsvisning av plagg" style={{width:zoom*100+'%',touchAction:tool==='pan'?'auto':'none'}}
        onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}/>
    </div>
    <p>Bakgrund i förhandsvisningen</p>
    <div role="group" aria-label="Bakgrund i förhandsvisningen">
      {backdrops.map(([name,color])=>
        <button key={color} type="button" aria-label={name} title={name}
          aria-pressed={background===color} onClick={()=>setBackground(color)}
          style={{backgroundColor:color,padding:0,minWidth:32,color:color==='#101523'?'white':'#101523',fontSize:18}}>
          {background===color?'✓':null}
        </button>)}
      <input type="color" aria-label="Egen färg" title="Egen färg" value={background}
        style={{width:40,height:40,cursor:'pointer'}} onChange={event=>setBackground(event.target.value)}/>
    </div>
    <div>{[['erase','Sudda'],['restore','Återställ'],['pan','Flytta']].map(([key,title])=>
      <button type="button" key={key} aria-pressed={tool===key} onClick={()=>setTool(key)}>{title}</button>)}</div>
    <label>Pensel<input type="range" min="1" max="36" value={radius} onChange={e=>setRadius(+e.target.value)}/></label>
    <label>Zoom<input type="range" min="1" max="5" step="0.25" value={zoom} onChange={e=>setZoom(+e.target.value)}/></label>
    <div>
      <button type="button" disabled={busy||!history.past.length} onClick={()=>step('past','future')}>Ångra</button>
      <button type="button" disabled={busy||!history.future.length} onClick={()=>step('future','past')}>Gör om</button>
      <button type="button" onClick={()=>setBackground(background==='#101523'?'#e7ebf2':'#101523')}>{background!=='#101523'?'Mörk':'Ljus'} vy</button>
    </div>
    <p>En ny bearbetning utgår från originalet och ersätter dina penseldrag.</p>
    <div>{[['fast','Snabb'],['auto','BiRefNet · 98 MB'],['silueta','Silueta · 44 MB'],['detail','Detalj · 47 MB'],['original','Original']].map(([key,label])=>
      <button key={key} type="button" disabled={busy} onClick={()=>retry(key)}>{label}</button>)}</div>
  </section>
}
