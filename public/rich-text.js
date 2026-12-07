import {escapeHTML as esc} from './model.js';

export const FONTS={
  serif:'Georgia, Times New Roman, serif',
  sans:'Microsoft YaHei, PingFang SC, sans-serif',
  wenkai:'Diaries WenKai, KaiTi, serif',
  mashan:'Diaries MaShan, KaiTi, serif',
  longcang:'Diaries LongCang, KaiTi, cursive',
  zhimang:'Diaries ZhiMang, KaiTi, cursive',
  hand:'Diaries WenKai, KaiTi, serif',
  song:'SimSun, serif',
};
export const FONT_OPTIONS=[['serif','复古衬线'],['sans','简约黑体'],['wenkai','霞鹜文楷'],['mashan','马善政手写'],['longcang','龙藏手书'],['zhimang','志莽行书']];
export const safeColor=(color,fallback='#333333')=>/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(color||'')?color:fallback;
const STYLE_KEYS=['font','size','color','bold','italic','underline','strike'];
export function tidyRuns(runs){
  const result=[];
  for(const raw of Array.isArray(runs)?runs:[]){
    if(!raw||typeof raw.text!=='string'||!raw.text)continue;
    const run={text:raw.text};
    if(FONTS[raw.font])run.font=raw.font;
    if(Number.isFinite(Number(raw.size))&&raw.size!==undefined)run.size=Math.max(8,Math.min(160,Number(raw.size)));
    if(raw.color)run.color=safeColor(raw.color);
    for(const k of ['bold','italic','underline','strike'])if(typeof raw[k]==='boolean')run[k]=raw[k];
    const last=result.at(-1);
    if(last&&STYLE_KEYS.every(k=>last[k]===run[k]))last.text+=run.text;else result.push(run);
  }
  return result;
}
export function fieldRuns(item,key,text){
  const runs=tidyRuns(item.richText?.[key]);
  return runs.map(r=>r.text).join('')===String(text??'')?runs:tidyRuns([{text:String(text??'')}]);
}
export function runsHTML(runs){
  return tidyRuns(runs).map(r=>{
    const css=[];
    if(r.font)css.push(`font-family:${FONTS[r.font]}`);
    if(r.size)css.push(`font-size:${r.size}px`);
    if(r.color)css.push(`color:${safeColor(r.color)}`);
    if(r.bold!==undefined)css.push(`font-weight:${r.bold?'700':'400'}`);
    if(r.italic!==undefined)css.push(`font-style:${r.italic?'italic':'normal'}`);
    const decoration=[r.underline?'underline':'',r.strike?'line-through':''].filter(Boolean).join(' ');
    if(r.underline!==undefined||r.strike!==undefined)css.push(`text-decoration:${decoration||'none'}`);
    const attrs=STYLE_KEYS.filter(k=>r[k]!==undefined).map(k=>`data-r-${k}="${esc(r[k])}"`).join(' ');
    return `<span ${attrs} style="${esc(css.join(';'))}">${esc(r.text)}</span>`;
  }).join('');
}
export function applyRunStyle(runs,start,end,patch){
  const source=tidyRuns(runs),length=source.reduce((n,r)=>n+r.text.length,0);
  const a=Math.max(0,Math.min(length,start)),b=Math.max(a,Math.min(length,end));
  if(a===b)return source;
  let at=0;const next=[];
  for(const r of source){
    const from=at,to=at+r.text.length;at=to;
    if(to<=a||from>=b){next.push(r);continue}
    const left=Math.max(0,a-from),right=Math.min(r.text.length,b-from);
    if(left)next.push({...r,text:r.text.slice(0,left)});
    next.push({...r,...patch,text:r.text.slice(left,right)});
    if(right<r.text.length)next.push({...r,text:r.text.slice(right)});
  }
  return tidyRuns(next);
}
export function readFieldDOM(root){
  const runs=[];
  function walk(node,style={}){
    if(node.nodeType===3){if(node.nodeValue)runs.push({...style,text:node.nodeValue});return}
    if(node.nodeType!==1)return;
    const next={...style};
    for(const key of STYLE_KEYS){const value=node.getAttribute(`data-r-${key}`);if(value!==null)next[key]=['bold','italic','underline','strike'].includes(key)?value==='true':key==='size'?Number(value):value}
    if(node.tagName==='BR'){runs.push({...next,text:'\n'});return}
    const block=node!==root&&['DIV','P'].includes(node.tagName);
    if(block&&runs.length&&!runs.at(-1).text.endsWith('\n'))runs.push({text:'\n'});
    for(const child of node.childNodes)walk(child,next);
  }
  walk(root);return tidyRuns(runs);
}
export function selectionOffsets(root){
  const selection=window.getSelection();if(!selection?.rangeCount)return null;
  const range=selection.getRangeAt(0);
  if(!root.contains(range.startContainer)||!root.contains(range.endContainer))return null;
  const before=range.cloneRange();before.selectNodeContents(root);before.setEnd(range.startContainer,range.startOffset);
  return {start:before.toString().length,end:before.toString().length+range.toString().length};
}
export function restoreOffsets(root,start,end){
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);const nodes=[];let node;
  while(node=walker.nextNode())nodes.push(node);
  if(!nodes.length){root.focus();return}
  function endpoint(offset){let n=offset;for(const node of nodes){if(n<=node.length)return [node,n];n-=node.length}return [nodes.at(-1),nodes.at(-1).length]}
  const [a,ao]=endpoint(start),[b,bo]=endpoint(end);const range=document.createRange();range.setStart(a,ao);range.setEnd(b,bo);
  const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
}
