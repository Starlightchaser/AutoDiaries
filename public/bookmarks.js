export function inferEdge(tab){
  if(['left','right','top','bottom'].includes(tab.edge))return tab.edge;
  const cx=tab.x+tab.w/2,cy=tab.y+tab.h/2;
  return [['left',Math.abs(cx)],['right',Math.abs(1000-cx)],['top',Math.abs(cy)],['bottom',Math.abs(680-cy)]].sort((a,b)=>a[1]-b[1])[0][0];
}
export function bounds(i){
  const rad=(i.rotation||0)*Math.PI/180,c=Math.abs(Math.cos(rad)),s=Math.abs(Math.sin(rad));
  const w=i.w*c+i.h*s,h=i.w*s+i.h*c,cx=i.x+i.w/2,cy=i.y+i.h/2;
  return {x:cx-w/2,y:cy-h/2,w,h};
}
export const mirrorTab=t=>({...t,x:1000-t.x-t.w,rotation:-(t.rotation||0),edge:t.edge==='left'?'right':t.edge==='right'?'left':t.edge});
export function overlapRatio(a,b){
  a=bounds(a);b=bounds(b);
  const area=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
  return area/Math.max(1,Math.min(a.w*a.h,b.w*b.h));
}
export const overlap=(a,b)=>overlapRatio(a,b)>=.7-1e-8;
export function tabPosition(tab,edge,slot,resetRotation=false){
  const t={...tab,edge,w:tab.w||100,h:tab.h||32,edgeVersion:2,opacity:Math.min(.8,tab.opacity??.65)};delete t.slot;
  if(resetRotation||t.rotation===undefined)t.rotation=['top','bottom'].includes(edge)?90:0;
  const b=bounds(t);
  if(edge==='left')t.x+=-Math.min(35,b.w*.4)-b.x;
  if(edge==='right')t.x+=1000-Math.max(b.w-35,b.w*.6)-b.x;
  if(edge==='top')t.y+=-Math.min(35,b.h*.4)-b.y;
  if(edge==='bottom')t.y+=680-Math.max(b.h-35,b.h*.6)-b.y;
  if(['left','right'].includes(edge))t.y=Math.max(4,Math.min(676-t.h,t.y));
  else t.x=Math.max(8,Math.min(992-t.w,t.x));
  return t;
}
export function placeTab(tab,others,edge=inferEdge(tab),preferred=tab.slot,resetRotation=false){
  const base=tabPosition(tab,edge,null,resetRotation),vertical=['left','right'].includes(edge);
  for(let n=0;n<180;n++)for(const sign of n?[1,-1]:[1]){
    const c={...base};if(vertical)c.y+=n*4*sign;else c.x+=n*4*sign;
    if(vertical?(c.y<4||c.y+c.h>676):(c.x<8||c.x+c.w>992))continue;
    if(!others.some(o=>o.id!==tab.id&&(overlap(c,o)||overlap(c,mirrorTab(o)))))return c;
  }
  return null;
}
export function normalizeBookmarks(list){
  const placed=[];
  for(const raw of list){const legacy=raw.edgeVersion!==2,edge=legacy?(raw.x+raw.w/2<500?'left':'right'):inferEdge(raw);const p=placeTab(raw,placed,edge,null,legacy);if(p)placed.push(p)}
  return placed;
}
export function projectBookmark(tab,current){
  const order=String(current.week).localeCompare(String(tab.week))||((current.pageIndex||0)-(tab.pageIndex||0));
  const projected=order<0?mirrorTab(tab):{...tab};
  const distance=Math.abs((Date.parse(current.week)-Date.parse(tab.week))/604800000*200+(current.pageIndex||0)-(tab.pageIndex||0));
  return {...projected,distance};
}
