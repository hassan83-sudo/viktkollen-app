import { describe, expect, it } from 'vitest'
import { bodySpec, clothingGroups, buildFigureParts, garmentPanelsFromPixels, classifyPantsFit } from './wardrobe3dFit.js'

const fit = name => ({ name, bands: { hip:1.04, thigh:1, knee:{slim:.66,regular:.85,loose:1.02}[name], calf:{slim:.55,regular:.78,loose:1.03}[name], hem:{slim:.48,regular:.73,loose:1.05}[name] } })
const pants = name => [{slot:'bottom',type:'Byxor',color:'#547a99',pantsFit:fit(name)}]
function specimen() {
  const width=96,height=140,data=new Uint8ClampedArray(width*height*4)
  for(let y=5;y<135;y++)for(let x=14;x<82;x++) {
    if(y>=43 && x>=41 && x<55)continue
    data.set([x+80,y+50,(x+y)%2?90:160,255],(y*width+x)*4)
  }
  return {data,width,height}
}
const extent = ring => Math.max(...ring.map(p=>p.x))-Math.min(...ring.map(p=>p.x))

describe('new independent trouser pattern',()=>{
  it('keeps all three fits clear of both unchanged arms on both mannequins',()=>{
    for(const sex of ['woman','man'])for(const name of ['slim','regular','loose']) {
      const spec=bodySpec(sex)
      const rows=spec.arm
      for(const group of clothingGroups(sex,pants(name)))for(const point of group.rings.flat()) {
        if(point.y>rows[0].y || point.y<rows.at(-1).y)continue
        const index=rows.findIndex((r,i)=>i<rows.length-1 && point.y<=r.y && point.y>=rows[i+1].y)
        const a=rows[index],b=rows[index+1],t=(a.y-point.y)/(a.y-b.y)
        const inner=(a.x-a.rx)*(1-t)+(b.x-b.rx)*t
        expect(Math.abs(point.x)).toBeLessThan(inner-.5)
      }
    }
  })
  it('preserves a straight or loose hem instead of shrinking it to the ankle',()=>{
    for(const sex of ['woman','man']) {
      const widths=['slim','regular','loose'].map(name=>extent(clothingGroups(sex,pants(name))[0].rings.at(-1)))
      expect(widths[0]).toBeLessThan(widths[1])
      expect(widths[1]).toBeLessThan(widths[2])
      expect(widths[1]).toBeGreaterThan(bodySpec(sex).leg.at(-1).rx*2.7)
    }
  })
  it('has a continuous sewn surface with openings only at the waist and hems',()=>{
    for(const sex of ['woman','man']) {
      const meshes=buildFigureParts(sex,pants('regular')).filter(p=>p.slot==='bottom')
      const faces=new Set(),edges=new Map(),vertices=new Map()
      const key=(p,i)=>[p[i],p[i+1],p[i+2]].map(n=>(Math.abs(n)<.00005?0:n).toFixed(4)).join(',')
      for(const mesh of meshes)for(let i=0;i<mesh.indices.length;i+=3) {
        const ids=[0,1,2].map(j=>key(mesh.positions,mesh.indices[i+j]*3))
        if(new Set(ids).size<3)continue
        const face=[...ids].sort().join('|');if(faces.has(face))continue;faces.add(face)
        for(let j=0;j<3;j++) {
          const a=ids[j],b=ids[(j+1)%3],edge=[a,b].sort().join('|')
          vertices.set(a,a.split(',').map(Number));vertices.set(b,b.split(',').map(Number))
          edges.set(edge,(edges.get(edge)||0)+1)
        }
      }
      const ys=[...vertices.values()].map(v=>v[1]),top=Math.max(...ys),hem=Math.min(...ys)
      for(const [edge,count] of edges) {
        if(count===2)continue
        const [a,b]=edge.split('|').map(k=>vertices.get(k))
        expect(count,edge).toBe(1)
        expect((Math.abs(a[1]-top)<.001 && Math.abs(b[1]-top)<.001)||(Math.abs(a[1]-hem)<.001 && Math.abs(b[1]-hem)<.001),edge).toBe(true)
      }
    }
  })
  it('maps every trouser vertex onto original opaque fabric without altering the source pixels',()=>{
    const {data,width,height}=specimen(),original=data.slice()
    const panels=garmentPanelsFromPixels(data,width,height,'bottom')
    for(const sex of ['woman','man']) {
      const meshes=buildFigureParts(sex,pants('regular'),{bottom:panels}).filter(p=>p.slot==='bottom')
      expect(meshes).toHaveLength(2)
      for(const mesh of meshes) {
        expect(mesh.directUv).toBe(true)
        for(let i=0;i<mesh.uvs.length;i+=2) {
          const x=Math.floor(mesh.uvs[i]*width),y=Math.floor(mesh.uvs[i+1]*height)
          expect(data[(y*width+x)*4+3],`${mesh.id}: ${x},${y}`).toBe(255)
        }
      }
    }
    expect(data).toEqual(original)
  })
  it('does not classify a narrow leg as loose just because the rise is broad',()=>{
    expect(classifyPantsFit(.55,.50,1.6)).toBe('slim')
    expect(classifyPantsFit(.79,.76,1.42)).toBe('regular')
    expect(classifyPantsFit(1.02,1.04,1.1)).toBe('loose')
  })
})
