import {pad,dateKey,parseDate,monday,plusDays,isoWeek,uid,blankPage,cleanWeek,escapeHTML as esc,lunar,lunarYear} from './model.js';
import {FONTS,FONT_OPTIONS,safeColor,fieldRuns,runsHTML,applyRunStyle,readFieldDOM,selectionOffsets,restoreOffsets} from './rich-text.js';
import {inferEdge,placeTab,normalizeBookmarks,projectBookmark} from './bookmarks.js';
import {SceneBackground} from './backgrounds.js';
import {createAssetTools,readFile,validateImage} from './assets.js';
import {capturePage,analysisPrompt} from './snapshots.js';
import {searchWeek} from './search.js';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const MONTHS=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'],DAYS=['MON','TUE','WED','THU','FRI','SAT','SUN'];
const builtins=['橄榄枝','一杯慢时光','邮寄春天','纸胶带','小太阳','蝴蝶标本','格纹蝴蝶结','山间来信'].map((name,i)=>({id:`builtin-${i+1}`,name,category:'贴纸',url:`/stickers/${i+1}.svg`}));
const SHAPES=[['line','直线'],['dashed','虚线'],['circle','空心圆'],['filledCircle','填充圆'],['rectangle','矩形'],['rounded','圆角矩形'],['triangle','三角形'],['arrow','箭头'],['star','星形'],['heart','爱心']];
let assets=[],assetPreferences={},contextRow=null,token='',savedWeeks=[],savedBookmarks=[],settings={backgroundMode:'dark',backgroundImages:{}};
let currentKey='',week=null,baseline=null,pageIndex=0,calendarDate=new Date(),view='journal',edit=false,dirty=false,selected=null,category='全部',scale=1,history=[],future=[];
let draftTimer=null,draftQueue=Promise.resolve(),navigating=false,saving=false,mutation=0,drag=null,insertPoint=null,activeField=null,textSelection=null,inlineRemembered=false;
const modal=$('#modal'),scene=new SceneBackground($('#rainCanvas'),$('#sceneBackground'));
const currentPage=()=>week?.pages[pageIndex],selectedItem=()=>currentPage()?.items.find(i=>i.id===selected),allAssets=()=>[...builtins,...assets].map(a=>({...a,...assetPreferences[a.id]})),assetById=id=>allAssets().find(a=>a.id===id);
const fieldElement=()=>activeField?$(`.journal-item[data-id="${activeField.itemId}"] [data-field="${activeField.key}"]`):null;
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').classList.remove('show'),2600)}
function onError(e){console.error(e);toast(e.message||'操作失败，请重试')}
async function api(path,data){const response=await fetch(path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Diaries-Token':token},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw new Error(result.error||'操作失败');return result}
function closeMenus(keepToolbar=false){for(const id of ['insertMenu','shapeMenu','formatPopover','backgroundMenu','searchMenu','assetMenu'])$('#'+id).hidden=true;if(!keepToolbar)$('#formatToolbar').hidden=true}
function placeMenu(el,x,y){el.hidden=false;const r=el.getBoundingClientRect();el.style.left=`${Math.max(8,Math.min(innerWidth-r.width-8,x))}px`;el.style.top=`${Math.max(8,Math.min(innerHeight-r.height-8,y))}px`}
function showModal(html){closeMenus();$('#modalBody').innerHTML=html;if(!modal.open)modal.showModal()}
function closeModal(){modal.close()}
function ask(title,description,choices){return new Promise(resolve=>{showModal(`<h2>${esc(title)}</h2><p>${esc(description)}</p><div class="modal-actions">${choices.map((c,i)=>`<button class="${i===choices.length-1?'primary':'secondary'}" data-choice="${i}">${esc(c)}</button>`).join('')}</div>`);const finish=i=>{modal.removeEventListener('cancel',cancel);closeModal();resolve(i)},cancel=e=>{e.preventDefault();finish(-1)};modal.addEventListener('cancel',cancel,{once:true});$$('[data-choice]').forEach(b=>b.onclick=()=>finish(Number(b.dataset.choice)))})}
function ensureEdit(){if(!edit){toast('请先开启编辑模式');return false}return true}
function remember(){history.push({week:structuredClone(week),pageIndex});if(history.length>60)history.shift();future=[]}
function markDirty(){mutation++;dirty=true;renderStatus();scheduleDraft()}
function change(fn){if(!ensureEdit())return;finishInline();remember();fn();markDirty();renderBook()}
function scheduleDraft(){clearTimeout(draftTimer);draftTimer=setTimeout(()=>{const key=currentKey,snapshot=structuredClone(week);draftQueue=draftQueue.catch(()=>{}).then(()=>api(`/api/drafts/${key}`,snapshot)).catch(e=>toast(`草稿写入失败：${e.message}`))},700)}
async function flushDraft(){clearTimeout(draftTimer);await draftQueue}
async function save(){
  if(saving)return false;saving=true;$('#saveBtn').classList.add('saving');
  try{await flushDraft();const snapshot=structuredClone(week),version=mutation;const result=await api(`/api/weeks/${currentKey}`,cleanWeek(snapshot));
    week.revision=result.revision;snapshot.revision=result.revision;baseline=snapshot;dirty=mutation!==version;
    if(result.stored&&!savedWeeks.includes(currentKey))savedWeeks.push(currentKey);if(!result.stored)savedWeeks=savedWeeks.filter(k=>k!==currentKey);
    if(result.bookmarks)savedBookmarks=normalizeBookmarks(result.bookmarks);renderStatus();renderCalendar();finishInline();renderItems();
    toast(dirty?'已保存，仍有新修改待保存':result.stored?'已保存在本机':'空白页未存储');if(dirty)scheduleDraft();return !dirty;
  }catch(e){onError(e);if(dirty)scheduleDraft();return false}finally{saving=false;$('#saveBtn').classList.remove('saving')}
}
async function guard(){if(!dirty)return true;const answer=await ask('尚有未保存内容','保存后继续，或放弃这次修改。',['取消','放弃修改','保存并继续']);if(answer===2)return save();if(answer===1){await flushDraft();await api(`/api/drafts/${currentKey}`,{discard:true});week=structuredClone(baseline);pageIndex=Math.min(pageIndex,week.pages.length-1);selected=null;history=[];future=[];dirty=false;finishInline();closeMenus();return true}return false}
function bookmarks(){const own=[];for(const [pageIndex,page] of (week?.pages||[]).entries())for(const i of page.items)if(i.type==='tab'&&i.text?.trim())own.push({...i,week:currentKey,pageId:page.id,pageIndex});return [...savedBookmarks.filter(b=>b.week!==currentKey),...own]}
function normalizeWeek(value){
  if(!value.pages.length)value.pages=[blankPage()];const placed=savedBookmarks.filter(b=>b.week!==currentKey);
  for(const [pageIndex,page] of value.pages.entries()){
    page.id||=uid();page.items||=[];
    for(const i of page.items)if(i.type==='tab'){
      const legacy=i.edgeVersion!==2,edge=legacy?(i.x+i.w/2<500?'left':'right'):inferEdge(i);
      const p=placeTab(i,placed,edge,null,legacy);if(p){Object.assign(i,p);placed.push({...i,week:currentKey,pageId:page.id,pageIndex})}
    }
  }
  return value;
}
async function goWeek(d,force=false,pageId=null){
  if(navigating)return false;navigating=true;
  try{if(!force&&!await guard())return false;await flushDraft();finishInline();closeMenus();const key=dateKey(monday(d)),result=await api(`/api/weeks/${key}`);
    currentKey=key;calendarDate=new Date(d);week=normalizeWeek(result.saved||{schemaVersion:2,revision:0,pages:[blankPage()]});baseline=structuredClone(week);dirty=false;pageIndex=0;selected=null;history=[];future=[];
    if(result.draft){const a=await ask('找到未保存草稿','这份草稿比正式保存的版本更新，是否恢复？',['保留正式版本','恢复草稿']);if(a===1){week=normalizeWeek(result.draft);dirty=true}}
    if(pageId){const index=week.pages.findIndex(p=>p.id===pageId);if(index>=0)pageIndex=index;else toast('来源页已不存在')}renderAll();return true;
  }catch(e){onError(e);return false}finally{navigating=false}
}
async function jumpBookmark(b){if(b.week===currentKey){if(!await guard())return;const index=week.pages.findIndex(p=>p.id===b.pageId);if(index<0)return toast('来源页已不存在');pageIndex=index;selected=null;finishInline();closeMenus();renderAll()}else await goWeek(parseDate(b.week),false,b.pageId)}
function renderStatus(){$('#saveStatus').textContent=dirty?'● 有修改 · 尚未保存':savedWeeks.includes(currentKey)?'✓ 已保存在本机':'空白周 · 尚未存储';$('#saveStatus').classList.toggle('dirty',dirty)}
function fitBook(){const available=$('#desk').clientWidth-16;scale=Math.max(.38,Math.min(1.1,available/1150));$('#bookSpace').style.transform=`scale(${scale})`;$('#scaledWrap').style.width=`${1150*scale}px`;$('#scaledWrap').style.height=`${780*scale}px`}
function renderAll(){renderBook();renderDrawer();renderLibrary();renderStatus();setView();requestAnimationFrame(fitBook)}
function renderBook(){
  if(!week)return;const p=currentPage(),start=parseDate(currentKey),end=plusDays(start,6),n=isoWeek(start);
  $('#weekTitle').textContent=`${start.getFullYear()} / ${pad(start.getMonth()+1)}.${pad(start.getDate())} — ${pad(end.getMonth()+1)}.${pad(end.getDate())}`;$('#weekChip').textContent=`W${pad(n.week)}`;$('#runningWeek').textContent=`WEEK ${pad(n.week)} · ${MONTHS[start.getMonth()]}`;
  $('#book').style.setProperty('--paper',p.color);$('#book').classList.toggle('editing',edit);$('#book').classList.toggle('free-layout',p.layout==='free');$('#layoutSelect').value=p.layout;$('#layoutSelect').disabled=!edit;$$('[data-color]').forEach(b=>{b.classList.toggle('active',b.dataset.color===p.color);b.disabled=!edit});
  renderCalendar();$('#monthRail').innerHTML=`<div class="rail-year"><button data-year="-1" aria-label="上一年">‹</button>${calendarDate.getFullYear()}<button data-year="1" aria-label="下一年">›</button></div>${MONTHS.map((m,i)=>`<button class="${calendarDate.getMonth()===i?'active':''}" data-month="${i}" aria-label="${i+1}月">${m}</button>`).join('')}`;
  $$('[data-month]').forEach(b=>b.onclick=()=>goWeek(new Date(calendarDate.getFullYear(),Number(b.dataset.month),1,12)));$$('[data-year]').forEach(b=>b.onclick=()=>goWeek(new Date(calendarDate.getFullYear()+Number(b.dataset.year),calendarDate.getMonth(),1,12)));
  renderItems();$('#pageIndicator').textContent=`第 ${pageIndex+1} / ${week.pages.length} 页`;$('#prevPage').disabled=pageIndex===0;$('#nextPage').disabled=pageIndex===week.pages.length-1;$('#addPage').disabled=!edit;$('#editBtn').setAttribute('aria-pressed',edit);$('#editingHint').textContent=edit?'编辑模式 · 双击添加 · 右击编辑 · 圆柄旋转':'阅读模式 · 纸签可跨页导航';$$('.component-dock>button').forEach(b=>b.disabled=!edit);
}
function renderCalendar(){
  if(!week)return;const first=new Date(calendarDate.getFullYear(),calendarDate.getMonth(),1,12),gridStart=monday(first),start=parseDate(currentKey),p=currentPage();
  let html=`<div class="calendar-cell"><div class="calendar-title"><span>${MONTHS[first.getMonth()]} ${first.getFullYear()}</span><span><button data-cal-shift="-1" aria-label="月历上一月">‹</button><button data-cal-shift="1" aria-label="月历下一月">›</button></span></div><table class="mini-calendar" aria-label="月份日历"><thead><tr><th>W</th>${DAYS.map(d=>`<th>${d[0]}</th>`).join('')}</tr></thead><tbody>`;
  for(let r=0;r<6;r++){const rowStart=plusDays(gridStart,r*7),key=dateKey(rowStart);html+=`<tr class="${key===currentKey?'selected-week':''}"><td class="week-no"><button data-date="${key}" aria-label="W${isoWeek(rowStart).week}">W${isoWeek(rowStart).week}</button></td>`;for(let c=0;c<7;c++){const d=plusDays(rowStart,c),dk=dateKey(d);html+=`<td><button data-date="${dk}" aria-label="${dk}" class="${d.getMonth()!==first.getMonth()?'other ':''}${dk===dateKey(new Date())?'current-day ':''}${savedWeeks.includes(key)?'has-content':''}">${d.getDate()}</button></td>`}html+='</tr>'}
  html+='</tbody></table></div>';if(p.layout!=='free')for(let i=0;i<7;i++){const d=plusDays(start,i);html+=`<div class="day-cell ${dateKey(d)===dateKey(new Date())?'today':''} ${i>4?'weekend':''}"><span class="day-number">${pad(d.getDate())}</span><span class="day-name">${DAYS[i]}</span></div>`}
  $('#weeklyGrid').innerHTML=html;$$('[data-date]').forEach(b=>b.onclick=()=>goWeek(parseDate(b.dataset.date)));$$('[data-cal-shift]').forEach(b=>b.onclick=()=>{calendarDate=new Date(first.getFullYear(),first.getMonth()+Number(b.dataset.calShift),1,12);renderCalendar()});
}
function getField(i,key){if(key==='main')return i.customText?.trim()?i.customText:String(parseDate(i.date||currentKey).getDate());const parts=key.split(':');if(parts[0]==='row')return i.rows?.[Number(parts[1])]||'';if(parts[0]==='cell')return i.cells?.[Number(parts[1])]?.[Number(parts[2])]||'';return String(i[key]??'')}
function setField(i,key,text){if(key==='main'){i.customText=text;return}const p=key.split(':');if(p[0]==='row'){i.rows[Number(p[1])]=text;return}if(p[0]==='cell'){i.cells||=[];i.cells[Number(p[1])]||=[];i.cells[Number(p[1])][Number(p[2])]=text;return}i[key]=text}
function richField(i,key,tag='span',className='',placeholder=''){const active=edit&&activeField?.itemId===i.id&&activeField.key===key;return `<${tag} class="rich-field ${className}" data-field="${key}" style="${i.type==='note'&&key==='main'?`font-size:${Math.max(1,...fieldRuns(i,key,getField(i,key)).map(r=>r.size||i.fontSize||86))}px;`:''}line-height:${Number(i.fieldLineHeights?.[key]??i.lineHeight??(i.type==='note'?1.15:1.5))}" contenteditable="${active?'true':'false'}" spellcheck="false" data-placeholder="${esc(placeholder)}" ${active?'role="textbox" aria-label="纸上文字"':''}>${runsHTML(fieldRuns(i,key,getField(i,key)))}</${tag}>`}
function shapeSVG(i){
  const stroke=safeColor(i.color||'#444444'),width=Math.max(1,Math.min(12,i.strokeWidth||2)),fill=i.filled||i.kind==='filledCircle'?stroke:'none';const attrs=`stroke="${stroke}" stroke-width="${width}" fill="${fill}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" ${i.kind==='dashed'||i.dashed?'stroke-dasharray="7 6"':''}`;let path='';
  if(['line','dashed'].includes(i.kind))path=`<path d="M5 50H95" ${attrs}/>`;else if(i.kind==='arrow')path=`<path d="M5 50H95M77 32L95 50 77 68" ${attrs}/>`;else if(['circle','filledCircle'].includes(i.kind))path=`<ellipse cx="50" cy="50" rx="44" ry="44" ${attrs}/>`;else if(i.kind==='triangle')path=`<path d="M50 6L95 93H5Z" ${attrs}/>`;else if(i.kind==='star'){const pts=Array.from({length:10},(_,n)=>{const a=n*Math.PI/5-Math.PI/2,r=n%2?20:46;return `${50+Math.cos(a)*r},${50+Math.sin(a)*r}`}).join(' ');path=`<polygon points="${pts}" ${attrs}/>`}else if(i.kind==='heart')path=`<path d="M50 90C-10 52 7 1 34 17Q46 21 50 34Q57 10 76 15C112 24 101 62 50 90Z" ${attrs}/>`;else path=`<rect x="5" y="5" width="90" height="90" rx="${i.kind==='rounded'?12:0}" ${attrs}/>`;
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${path}</svg>`;
}
function itemHTML(i,ghost=false){
  if(i.type==='text')return `<div class="item-body" style="font-family:${FONTS[i.font]||FONTS.wenkai};font-size:${i.fontSize||23}px;color:${safeColor(i.color||'#444444')}">${richField(i,'text','div','text-content','输入文字…')}</div>`;
  if(i.type==='image'){const a=assetById(i.assetId);return `<div class="item-body">${a?`<img draggable="false" src="${esc(a.url)}" alt="${esc(a.name)}">`:'素材未找到'}</div>`}
  if(i.type==='tab')return `<div class="edge-tab" style="--tab-color:${safeColor(i.paperColor||i.color||'#d9bdac')};font-family:${FONTS[i.font]||FONTS.wenkai};font-size:${i.fontSize||14}px;color:${safeColor(i.textColor||'#444444')}">${ghost?runsHTML(fieldRuns(i,'text',i.text)):richField(i,'text','span','','纸签')}</div>`;
  if(i.type==='shape')return `<div class="item-body shape-body">${shapeSVG(i)}</div>`;
  if(i.type==='tracker'){const rows=i.rows||['阅读','喝水','运动','早睡'],align=['left','center','right'].includes(i.titleAlign)?i.titleAlign:'center';return `<div class="tracker" style="font-family:${FONTS[i.font]||FONTS.sans};font-size:${i.fontSize||12}px;color:${safeColor(i.color||'#555555')}"><h3 style="font-size:${i.titleFontSize||16}px;text-align:${align}">${richField(i,'title')}</h3><table><thead><tr><th></th>${['M','T','W','T','F','S','S'].map(d=>`<th>${d}</th>`).join('')}</tr></thead><tbody>${rows.map((row,r)=>`<tr><td>${richField(i,`row:${r}`,'span','','项目')}</td>${Array.from({length:7},(_,c)=>`<td class="${i.mode==='circles'?'circle-cell':i.mode==='bars'?'bar-cell':''}">${richField(i,`cell:${r}:${c}`)}</td>`).join('')}</tr>`).join('')}</tbody></table>${edit?`<button class="tracker-add-row" data-add-row="${i.id}" title="新增一行" aria-label="新增打卡行">＋</button>`:''}</div>`}
  if(i.type==='note'){const d=parseDate(i.date||currentKey);return `<div class="vintage-note"><div class="note-weekday">${['SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY'][d.getDay()]}</div><div class="note-date">${d.getFullYear()} / ${pad(d.getMonth()+1)} / ${pad(d.getDate())}</div><div class="note-lunar">${esc(lunarYear(d))} ${esc(lunar(d))}</div><div class="note-main" style="font-family:${FONTS[i.font]||FONTS.wenkai};font-size:${i.fontSize||86}px;color:${safeColor(i.color||'#666551')}">${richField(i,'main')}</div></div>`}return '';
}
const handles=()=>'<span class="resize-handle" role="button" aria-label="拖动缩放" title="拖动缩放"></span><span class="rotate-handle" role="button" aria-label="拖动旋转" title="拖动旋转 · Shift吸附15°">↻</span>';
function applyItemStyle(el,i){Object.assign(el.style,{left:`${i.x}px`,top:`${i.y}px`,width:`${i.w}px`,height:`${i.h}px`,transform:`rotate(${i.rotation||0}deg)`,opacity:i.type==='tab'?Math.min(.8,i.opacity??.65):i.opacity??1});el.classList.toggle('selected',edit&&selected===i.id)}
function renderItems(){
  if(!week)return;const page=currentPage();
  $('#itemsLayer').innerHTML=page.items.map(i=>`<div class="journal-item" data-id="${i.id}" data-type="${i.type}">${itemHTML(i)}${handles()}</div>`).join('');
  const ghosts=bookmarks().filter(b=>b.week!==currentKey||b.pageId!==page.id).map(b=>projectBookmark(b,{week:currentKey,pageId:page.id,pageIndex})).sort((a,b)=>b.distance-a.distance);
  $('#bookmarkLayer').innerHTML=ghosts.map(b=>`<button class="journal-item bookmark-ghost" data-bookmark="${b.id}" data-type="tab" aria-label="纸签：${esc(b.text)}，跳转到来源页" title="跳转至 ${esc(b.week)} 第${(b.pageIndex||0)+1}页">${itemHTML(b,true)}</button>`).join('');
  $$('.journal-item[data-id]').forEach(el=>applyItemStyle(el,page.items.find(i=>i.id===el.dataset.id)));
  $$('.bookmark-ghost').forEach((el,index)=>{applyItemStyle(el,ghosts[index]);el.style.zIndex=index+1});
}
function refreshItem(){const i=selectedItem(),el=$(`.journal-item[data-id="${selected}"]`);if(!i||!el)return;el.innerHTML=itemHTML(i)+handles();applyItemStyle(el,i)}
function syncSelection(){$$('.journal-item[data-id]').forEach(el=>el.classList.toggle('selected',edit&&el.dataset.id===selected))}

function finishInline(){
  const field=fieldElement();if(field){field.contentEditable='false';field.removeAttribute('role');field.removeAttribute('aria-label')}
  activeField=null;textSelection=null;inlineRemembered=false;
}
function beginInline(itemId,key,selectAll=false){
  if(!edit)return;finishInline();closeMenus();selected=itemId;activeField={itemId,key};inlineRemembered=false;syncSelection();
  const field=fieldElement();if(!field)return;field.contentEditable='true';field.setAttribute('role','textbox');field.setAttribute('aria-label','纸上文字');field.focus();
  const length=field.textContent.length;restoreOffsets(field,selectAll?0:length,length);textSelection={start:selectAll?0:length,end:length};
}
function captureSelection(){const field=fieldElement();if(!field)return;const offsets=selectionOffsets(field);if(offsets)textSelection=offsets}
document.addEventListener('selectionchange',captureSelection);
function storeInline(field){
  const id=field.closest('.journal-item').dataset.id,i=currentPage().items.find(i=>i.id===id);if(!i)return;
  if(!inlineRemembered){remember();inlineRemembered=true}
  const key=field.dataset.field,runs=readFieldDOM(field);setField(i,key,runs.map(r=>r.text).join(''));i.richText||={};i.richText[key]=runs;markDirty();captureSelection();
}
function insertPlainText(field,text){
  const selection=window.getSelection();if(!selection?.rangeCount)return;const range=selection.getRangeAt(0);range.deleteContents();const node=document.createTextNode(text);range.insertNode(node);range.setStartAfter(node);range.collapse(true);selection.removeAllRanges();selection.addRange(range);storeInline(field);
}
$('#itemsLayer').addEventListener('input',e=>{const field=e.target.closest('[data-field][contenteditable="true"]');if(field&&edit)storeInline(field)});
$('#itemsLayer').addEventListener('beforeinput',e=>{const field=e.target.closest('[data-field][contenteditable="true"]');if(field&&['insertParagraph','insertLineBreak'].includes(e.inputType)){e.preventDefault();insertPlainText(field,'\n')}});

function addItem(type,props={},point=insertPoint){
  if(!ensureEdit())return;finishInline();closeMenus();
  const positions={text:[550,120,220,80],image:[580,160,135,135],tracker:[560,90,320,205],note:[700,350,200,210],tab:[-28,190,100,32],shape:[570,160,150,100]};
  const [x,y,w,h]=positions[type];let item={id:uid(),type,x:point?.x??x,y:point?.y??y,w,h,rotation:type==='note'?-3:0,opacity:1,...props};
  if(type==='tab'){item.opacity=Math.min(.8,props.opacity??.65);const edge=props.edge||(point?inferEdge(item):'left');item=placeTab(item,bookmarks(),edge,undefined,!props.edge);if(!item)return toast('这个位置过于拥挤，请换一侧')}
  else{item.x=Math.max(0,Math.min(1000-item.w,item.x));item.y=Math.max(0,Math.min(680-item.h,item.y))}
  change(()=>{currentPage().items.push(item);selected=item.id});insertPoint=null;
  if(type==='text'||type==='tab')beginInline(item.id,'text',type==='tab');
}
function addText(){addItem('text',{text:'',font:'wenkai',fontSize:23,color:'#333333'})}
function addTracker(){addItem('tracker',{title:'Habit tracker',rows:['阅读','喝水','运动','早睡'],mode:'grid',font:'sans',fontSize:12,titleFontSize:16,titleAlign:'center'})}
function addNote(){addItem('note',{date:dateKey(calendarDate),customText:'',font:'wenkai',fontSize:86})}
function addTab(){addItem('tab',{text:'纸签',edgeVersion:2,font:'wenkai',fontSize:14,paperColor:'#d9bdac',textColor:'#333333'})}
function addShape(kind){const line=['line','dashed','arrow'].includes(kind);addItem('shape',{kind,color:'#444444',strokeWidth:2,filled:kind==='filledCircle',w:line?180:120,h:line?36:110})}
function addRow(id){const i=currentPage().items.find(i=>i.id===id);if(!i||!ensureEdit())return;if(i.rows.length>=20)return toast('最多20行，可再加一个打卡组件');selected=id;change(()=>{i.rows.push('');i.h=Math.min(650,i.h+29)});beginInline(id,`row:${i.rows.length-1}`)}
function shapeMenu(x,y){if(!ensureEdit())return;closeMenus();$('#shapeMenu').innerHTML=SHAPES.map(([kind,name])=>`<button data-shape="${kind}"><span>${shapeSVG({kind,color:'#555555',strokeWidth:2})}</span>${name}</button>`).join('');placeMenu($('#shapeMenu'),x,y);$$('[data-shape]').forEach(b=>b.onclick=()=>addShape(b.dataset.shape))}
function insertMenu(point,client){if(!ensureEdit())return;finishInline();closeMenus();insertPoint=point;placeMenu($('#insertMenu'),client.x,client.y)}

function textKeys(i){if(['text','tab'].includes(i.type))return ['text'];if(i.type==='note')return ['main'];if(i.type==='tracker')return ['title',...i.rows.map((_,n)=>`row:${n}`),...i.rows.flatMap((_,r)=>Array.from({length:7},(_,c)=>`cell:${r}:${c}`))];return []}
function selectedMark(key){
  const i=selectedItem();if(!i)return false;
  if(activeField?.itemId===i.id){const runs=fieldRuns(i,activeField.key,getField(i,activeField.key));let at=0;for(const r of runs){if((textSelection?.start||0)<at+r.text.length)return Boolean(r[key]);at+=r.text.length}}
  return Boolean(i[key]);
}
function applyTextStyle(patch,keepUIFocus=false){
  const i=selectedItem();if(!i||!edit)return;remember();
  if(activeField?.itemId===i.id){
    const key=activeField.key,text=getField(i,key),runs=fieldRuns(i,key,text),range=textSelection&&textSelection.end>textSelection.start?textSelection:{start:0,end:text.length};
    const next=applyRunStyle(runs,range.start,range.end,patch);i.richText||={};i.richText[key]=next;
    if(!text.length){for(const [k,v] of Object.entries(patch))i[k==='size'?'fontSize':k]=v}
    const field=fieldElement();if(field){field.innerHTML=runsHTML(next);if(i.type==='note')field.style.fontSize=`${Math.max(1,...next.map(r=>r.size||i.fontSize||86))}px`;if(!keepUIFocus){field.focus();restoreOffsets(field,range.start,range.end)}textSelection=range}
  }else{
    for(const [k,v] of Object.entries(patch)){if(k==='color'&&i.type==='tab')i.textColor=v;else i[k==='size'?'fontSize':k]=v}
    i.richText||={};for(const key of textKeys(i)){const text=getField(i,key);i.richText[key]=applyRunStyle(fieldRuns(i,key,text),0,text.length,patch)}refreshItem();
  }
  markDirty();
}
function showFormatToolbar(itemId,x,y,rowIndex=null){
  if(!ensureEdit())return;
  if(selected!==itemId||activeField?.itemId!==itemId)finishInline();else captureSelection();
  selected=itemId;syncSelection();closeMenus();const i=selectedItem(),textual=textKeys(i).length>0;
  $$('#formatToolbar [data-format-menu="font"],#formatToolbar [data-format-menu="size"],#formatToolbar [data-mark]').forEach(b=>b.disabled=!textual);
  contextRow=rowIndex;$('#formatDeleteRow').hidden=i.type!=='tracker'||!Number.isInteger(rowIndex);$('#formatToolbar [data-format-menu="lineHeight"]').disabled=!textual;
  $('#formatColor').disabled=i.type==='image';$('#formatColor').value=safeColor(i.type==='tab'?i.textColor:i.color,'#333333');placeMenu($('#formatToolbar'),x-40,y-48);
}
function duplicateSelected(){
  const i=selectedItem();if(!i)return;let copy=structuredClone(i);copy.id=uid();copy.x+=18;copy.y+=18;
  if(copy.type==='tab'){copy.y+=12;copy=placeTab(copy,bookmarks(),copy.edge);if(!copy)return toast('没有可用的纸签位置')}
  closeMenus();change(()=>{currentPage().items.push(copy);selected=copy.id});
}
function deleteSelected(){const i=selectedItem();if(!i)return;closeMenus();change(()=>{currentPage().items=currentPage().items.filter(v=>v.id!==i.id);selected=null})}
function showFormatPopover(kind,button){
  const i=selectedItem();if(!i)return;const pop=$('#formatPopover');let html='';
  if(kind==='font')html=FONT_OPTIONS.map(([key,name])=>`<button data-pick-font="${key}" style="font-family:${FONTS[key]}">${name}</button>`).join('');
  if(kind==='size')html=`<label>字号 <input id="textSizeInput" type="number" min="8" max="160" value="${i.fontSize||18}" aria-label="文字字号"></label><div class="size-presets">${[12,14,16,18,20,24,32,48,64,86].map(n=>`<button data-pick-size="${n}">${n}</button>`).join('')}</div>`;
  if(kind==='lineHeight')html=`<label>行距（倍） <input id="lineHeightInput" type="number" min="0.5" max="4" step="0.1" value="${i.fieldLineHeights?.[activeField?.key]??i.lineHeight??(i.type==='note'?1.15:1.5)}" aria-label="文字行距"></label><p>正在输入时调整当前文字区，否则调整整个组件。</p>`;
  if(kind==='opacity')html=`<label>透明度 <input id="opacityInput" type="range" min="0" max="${i.type==='tab'?80:100}" step="1" value="${Math.round((i.opacity??(i.type==='tab'?.65:1))*100)}" aria-label="组件透明度"></label>`;
  if(kind==='component'){
    if(i.type==='note')html=`<label>日期 <input id="noteDateInput" type="date" value="${esc(i.date||currentKey)}"></label><p>点击纸上大字直接输入或选择部分文字设定样式。</p>`;
    else if(i.type==='tracker')html=`<label>底图 <select id="trackerMode">${[['grid','空白'],['circles','圆圈'],['bars','刻度']].map(([v,n])=>`<option value="${v}" ${i.mode===v?'selected':''}>${n}</option>`).join('')}</select></label><label>标题 <select id="trackerAlign">${[['center','居中'],['left','左对齐'],['right','右对齐']].map(([v,n])=>`<option value="${v}" ${(i.titleAlign||'center')===v?'selected':''}>${n}</option>`).join('')}</select></label><p>点击标题、项目或格子直接输入，表格左下角＋增加一行。</p>`;
    else if(i.type==='tab')html=`<label>边缘 <select id="tabEdge">${[['left','左侧'],['right','右侧'],['top','上方'],['bottom','下方']].map(([v,n])=>`<option value="${v}" ${inferEdge(i)===v?'selected':''}>${n}</option>`).join('')}</select></label><label>纸色 <input type="color" id="tabPaperColor" value="${safeColor(i.paperColor||i.color||'#d9bdac')}"></label><p>可沿四周自由拖动；其他页只显示伸出纸外的部分，并按前后页左右镜像。</p>`;
    else if(i.type==='shape')html=`<label>线宽 <input id="shapeStrokeWidth" type="range" min="1" max="12" value="${i.strokeWidth||2}"></label><label><input type="checkbox" id="shapeFilled" ${i.filled?'checked':''}> 填充</label><label><input type="checkbox" id="shapeDashed" ${i.dashed?'checked':''}> 虚线</label>`;
    else html='<p>拖动虚线上的圆柄旋转；右下角圆点缩放。</p>';
  }
  pop.innerHTML=html;const r=button.getBoundingClientRect();placeMenu(pop,r.left,r.bottom+7);
  $$('[data-pick-font]').forEach(b=>b.onclick=()=>{applyTextStyle({font:b.dataset.pickFont});pop.hidden=true});$$('[data-pick-size]').forEach(b=>b.onclick=()=>{applyTextStyle({size:Number(b.dataset.pickSize)});pop.hidden=true});
  if($('#textSizeInput'))$('#textSizeInput').oninput=e=>{if(e.target.value&&Number(e.target.value)>=8)applyTextStyle({size:Math.min(160,Number(e.target.value))},true)};
  if($('#lineHeightInput'))$('#lineHeightInput').oninput=e=>{const n=Number(e.target.value);if(n<.5||n>4)return;remember();if(activeField?.itemId===i.id){i.fieldLineHeights||={};i.fieldLineHeights[activeField.key]=n;fieldElement().style.lineHeight=n}else{i.lineHeight=n;delete i.fieldLineHeights;refreshItem()}markDirty()};
  if($('#opacityInput'))$('#opacityInput').oninput=e=>{if(!edit)return;remember();i.opacity=Number(e.target.value)/100;markDirty();applyItemStyle($(`.journal-item[data-id="${i.id}"]`),i)};
  if($('#noteDateInput'))$('#noteDateInput').onchange=e=>{if(e.target.value)change(()=>i.date=e.target.value)};
  if($('#trackerMode'))$('#trackerMode').onchange=e=>change(()=>i.mode=e.target.value);
  if($('#trackerAlign'))$('#trackerAlign').onchange=e=>change(()=>i.titleAlign=e.target.value);
  if($('#tabEdge'))$('#tabEdge').onchange=e=>{const p=placeTab(i,bookmarks().filter(b=>b.id!==i.id),e.target.value,undefined,true);if(p)change(()=>Object.assign(i,p));else toast('该边缘没有不重叠的位置')};
  if($('#tabPaperColor'))$('#tabPaperColor').oninput=e=>{remember();i.paperColor=e.target.value;markDirty();refreshItem()};
  if($('#shapeStrokeWidth'))$('#shapeStrokeWidth').oninput=e=>{remember();i.strokeWidth=Number(e.target.value);markDirty();refreshItem()};
  if($('#shapeFilled'))$('#shapeFilled').onchange=e=>change(()=>i.filled=e.target.checked);
  if($('#shapeDashed'))$('#shapeDashed').onchange=e=>change(()=>i.dashed=e.target.checked);
}
$('#formatToolbar').addEventListener('pointerdown',e=>{if(e.target.closest('button'))e.preventDefault()});
$('#formatPopover').addEventListener('pointerdown',e=>{if(e.target.closest('button'))e.preventDefault()});
$$('[data-format-menu]').forEach(b=>b.onclick=()=>showFormatPopover(b.dataset.formatMenu,b));
$$('[data-mark]').forEach(b=>b.onclick=()=>applyTextStyle({[b.dataset.mark]:!selectedMark(b.dataset.mark)}));
$('#formatColor').oninput=e=>applyTextStyle({color:e.target.value},true);
$('#formatCopy').onclick=duplicateSelected;
$('#formatDeleteRow').onclick=()=>{
  const i=selectedItem(),r=contextRow;if(!i||i.type!=='tracker'||!Number.isInteger(r))return;
  change(()=>{i.rows.splice(r,1);i.cells?.splice(r,1);const next={};for(const [key,value] of Object.entries(i.richText||{})){const parts=key.split(':');if(['row','cell'].includes(parts[0])){const index=Number(parts[1]);if(index===r)continue;if(index>r)parts[1]=String(index-1)}next[parts.join(':')]=value}i.richText=next;const heights={};for(const [key,value] of Object.entries(i.fieldLineHeights||{})){const p=key.split(':');if(['row','cell'].includes(p[0])){const index=Number(p[1]);if(index===r)continue;if(index>r)p[1]=String(index-1)}heights[p.join(':')]=value}i.fieldLineHeights=heights});closeMenus();
};
$('#formatFront').onclick=()=>{const i=selectedItem();if(i)change(()=>{currentPage().items=currentPage().items.filter(v=>v.id!==i.id);currentPage().items.push(i)})};

let suppressClick=false;
$('#book').addEventListener('pointerdown',e=>{
  const el=e.target.closest('.journal-item[data-id]');if(!edit||!el||e.button!==0||e.target.closest('[data-add-row]'))return;
  if(e.target.closest('[data-field][contenteditable="true"]'))return;
  finishInline();closeMenus();selected=el.dataset.id;syncSelection();const i=selectedItem(),r=el.getBoundingClientRect();
  const mode=e.target.closest('.rotate-handle')?'rotate':e.target.closest('.resize-handle')?'resize':'move';
  drag={id:i.id,pointer:e.pointerId,x:e.clientX,y:e.clientY,old:structuredClone(i),mode,fieldKey:e.target.closest('[data-field]')?.dataset.field,moved:false,cx:r.left+r.width/2,cy:r.top+r.height/2};
  drag.angle=Math.atan2(e.clientY-drag.cy,e.clientX-drag.cx)*180/Math.PI;suppressClick=false;
  el.setPointerCapture?.(e.pointerId);e.preventDefault();
});
window.addEventListener('pointermove',e=>{
  if(!drag||!edit)return;const i=currentPage().items.find(i=>i.id===drag.id);if(!i)return;
  const dx=(e.clientX-drag.x)/scale,dy=(e.clientY-drag.y)/scale;if(!drag.moved&&Math.hypot(dx,dy)<2)return;if(!drag.moved){remember();drag.moved=true}
  if(drag.mode==='rotate'){
    let angle=(drag.old.rotation||0)+Math.atan2(e.clientY-drag.cy,e.clientX-drag.cx)*180/Math.PI-drag.angle;
    if(e.shiftKey)angle=Math.round(angle/15)*15;i.rotation=Math.round((((angle+180)%360+360)%360-180)*10)/10;
  }else if(drag.mode==='resize'){
    const radians=(drag.old.rotation||0)*Math.PI/180,c=Math.cos(radians),s=Math.sin(radians),lx=dx*c+dy*s,ly=-dx*s+dy*c;
    let w=Math.max(24,Math.min(980,drag.old.w+lx)),h=e.shiftKey?Math.max(24,w*drag.old.h/drag.old.w):Math.max(24,Math.min(650,drag.old.h+ly));
    if(e.shiftKey){const factor=Math.min(1,980/w,650/h);w*=factor;h*=factor}
    const dw=(w-drag.old.w)/2,dh=(h-drag.old.h)/2;i.w=w;i.h=h;i.x=drag.old.x+dw*c-dh*s-dw;i.y=drag.old.y+dw*s+dh*c-dh;
  }else{i.x=Math.max(-35,Math.min(970,drag.old.x+dx));i.y=Math.max(-35,Math.min(670,drag.old.y+dy))}
  applyItemStyle($(`.journal-item[data-id="${i.id}"]`),i);
});
window.addEventListener('pointerup',()=>{
  if(!drag)return;const i=currentPage().items.find(i=>i.id===drag.id);
  if(drag.moved&&i){
    if(i.type==='tab'){const edge=drag.mode==='move'?inferEdge({...i,edge:undefined}):inferEdge(i),p=placeTab(i,bookmarks().filter(b=>b.id!==i.id),edge,null,edge!==drag.old.edge);if(p)Object.assign(i,p);else{Object.assign(i,drag.old);toast('纸签重叠达到70%，已恢复原位置')}}
    suppressClick=true;markDirty();renderItems();
  }else if(i&&drag.fieldKey)beginInline(i.id,drag.fieldKey);
  drag=null;
});
$('#bookmarkLayer').addEventListener('click',e=>{const el=e.target.closest('[data-bookmark]');if(el){const b=bookmarks().find(b=>b.id===el.dataset.bookmark);if(b)jumpBookmark(b).catch(onError)}});
$('#itemsLayer').addEventListener('click',e=>{
  const ghost=e.target.closest('[data-bookmark]');if(ghost){const b=bookmarks().find(b=>b.id===ghost.dataset.bookmark);if(b)jumpBookmark(b).catch(onError);return}
  const row=e.target.closest('[data-add-row]');if(row){addRow(row.dataset.addRow);return}
  if(suppressClick){suppressClick=false;return}
  const field=e.target.closest('[data-field]'),el=e.target.closest('.journal-item[data-id]');
  if(edit&&field&&el&&!field.isContentEditable)beginInline(el.dataset.id,field.dataset.field);
});
$('#book').addEventListener('dblclick',e=>{
  if(e.target.closest('button,.journal-item'))return;const r=$('#book').getBoundingClientRect();insertMenu({x:(e.clientX-r.left)/scale,y:(e.clientY-r.top)/scale},{x:e.clientX,y:e.clientY});
});
$('#book').addEventListener('contextmenu',e=>{const el=e.target.closest('.journal-item[data-id]');if(!edit||!el)return;e.preventDefault();showFormatToolbar(el.dataset.id,e.clientX,e.clientY,e.target.closest('tbody tr')?[...e.target.closest('tbody').children].indexOf(e.target.closest('tbody tr')):null)});
document.addEventListener('click',e=>{
  if(e.target.closest('.floating-menu,.format-toolbar,[data-field],.journal-item,.journal-toolbar,.component-dock,.drawer-shell,dialog'))return;
  closeMenus();finishInline();selected=null;syncSelection();
});
window.addEventListener('resize',closeMenus);
document.addEventListener('scroll',e=>{if(!e.target.closest?.('.floating-menu'))closeMenus()},true);

$$('[data-insert]').forEach(b=>b.onclick=()=>{
  if(b.dataset.insert==='text')addText();else if(b.dataset.insert==='image'){closeMenus();assetTools.choose('page')}else if(b.dataset.insert==='tracker')addTracker();else if(b.dataset.insert==='note')addNote();else if(b.dataset.insert==='tab')addTab();else{const r=b.getBoundingClientRect();shapeMenu(r.left,r.bottom+5)}
});
$('#editBtn').onclick=()=>{finishInline();closeMenus();edit=!edit;selected=null;renderBook()};
$('#saveBtn').onclick=save;$('#prevWeek').onclick=()=>goWeek(plusDays(parseDate(currentKey),-7));$('#nextWeek').onclick=()=>goWeek(plusDays(parseDate(currentKey),7));$('#todayBtn').onclick=()=>goWeek(new Date());
async function pageMove(index){if(!await guard())return;finishInline();closeMenus();pageIndex=Math.max(0,Math.min(index,week.pages.length-1));selected=null;renderAll()}
$('#prevPage').onclick=()=>pageMove(pageIndex-1);$('#nextPage').onclick=()=>pageMove(pageIndex+1);
$('#addPage').onclick=async()=>{if(!ensureEdit()||!await guard())return;finishInline();closeMenus();const p=currentPage(),empty=week.pages.findIndex(p=>!p.items.length);if(empty>=0)pageIndex=empty;else{week.pages.push(blankPage(p.layout,p.color));pageIndex=week.pages.length-1}selected=null;renderBook()};
$('#layoutSelect').onchange=e=>change(()=>currentPage().layout=e.target.value);$$('[data-color]').forEach(b=>b.onclick=()=>change(()=>currentPage().color=b.dataset.color));
$('#addText').onclick=()=>{insertPoint=null;addText()};$('#addImage').onclick=()=>{insertPoint=null;assetTools.choose('page')};$('#addTracker').onclick=()=>{insertPoint=null;addTracker()};$('#addNote').onclick=()=>{insertPoint=null;addNote()};$('#addTab').onclick=()=>{insertPoint=null;addTab()};$('#addShape').onclick=e=>{insertPoint=null;const r=e.currentTarget.getBoundingClientRect();shapeMenu(r.left,r.top-170)};

function renderDrawer(){
  $('#stickerGrid').innerHTML=allAssets().filter(a=>!a.hidden&&a.category!=='背景'&&(category==='全部'||a.category===category)).map(a=>`<button class="sticker-card" data-asset="${a.id}" title="添加 ${esc(a.name)}"><img src="${esc(a.url)}" alt="${esc(a.name)}"><span>${esc(a.name)}</span></button>`).join('');
  $$('[data-category]').forEach(b=>b.classList.toggle('active',b.dataset.category===category));$$('#stickerGrid [data-asset]').forEach(b=>b.onclick=()=>addItem('image',{assetId:b.dataset.asset}));
}
function renderLibrary(){
  const search=$('#assetSearch').value.toLowerCase(),list=allAssets().filter(a=>!a.hidden&&a.category!=='背景'&&a.name.toLowerCase().includes(search));$('#assetCount').textContent=`${list.length} 枚素材`;
  $('#libraryGrid').innerHTML=list.map(a=>`<article class="library-card" data-manage="${a.id}"><div class="checker"><img src="${esc(a.url)}" alt="${esc(a.name)}"></div><h3>${esc(a.name)}</h3><small>${a.id.startsWith('builtin')?'内置手绘':esc(a.category)}</small><button data-use="${a.id}">贴到本页 ↗</button></article>`).join('');
  $$('[data-use]').forEach(b=>b.onclick=async()=>{if(!await navigateView('journal'))return;edit=true;renderBook();addItem('image',{assetId:b.dataset.use})});
}
function setView(){$('#journalView').hidden=view!=='journal';$('#labelsView').hidden=view!=='labels';$('#cornerLogo').hidden=view!=='journal';if(view==='labels')closeMenus()}
async function navigateView(next){if(next===view)return true;if(!await guard()){location.hash=view;return false}finishInline();closeMenus();view=next;location.hash=next;renderAll();return true}
$('#journalNav').onclick=e=>{e.preventDefault();navigateView('journal').catch(onError)};$('#cornerLogo').onclick=e=>{e.preventDefault();navigateView('journal').catch(onError)};$('#labelNav').onclick=e=>{e.preventDefault();navigateView('labels').catch(onError)};
window.addEventListener('hashchange',()=>{const next=location.hash==='#labels'?'labels':'journal';if(next!==view)navigateView(next).catch(onError)});
$('#assetSearch').oninput=renderLibrary;$$('[data-category]').forEach(b=>b.onclick=()=>{category=b.dataset.category;renderDrawer()});
function setDrawer(collapsed,persist=true){$('#journalView').classList.toggle('drawer-collapsed',collapsed);$('#drawerBtn').setAttribute('aria-expanded',String(!collapsed));$('#drawerBtn').setAttribute('aria-label',collapsed?'展开素材抽屉':'收起素材抽屉');$('#drawerBtn span').textContent=collapsed?'▶':'◀';if(persist)try{localStorage.setItem('diaries-drawer-collapsed',String(collapsed))}catch{}}
let drawerPreference=null;try{drawerPreference=localStorage.getItem('diaries-drawer-collapsed')}catch{}setDrawer(drawerPreference===null?innerWidth<740:drawerPreference==='true',false);$('#drawerBtn').onclick=()=>setDrawer(!$('#journalView').classList.contains('drawer-collapsed'));

const assetTools=createAssetTools({api,onAsset:a=>{assets.push(a);renderDrawer();renderLibrary()},onPageImage:(a,image)=>{const ratio=Math.min(280/image.width,330/image.height,1);addItem('image',{assetId:a.id,w:image.width*ratio,h:image.height*ratio})},onError,toast,showModal,closeModal,ensureEdit,esc});
$('#importAsset').onclick=()=>assetTools.choose('library');$('#quickImport').onclick=()=>assetTools.choose('library');$('#formatGuide').onclick=assetTools.guide;

let settingsQueue=Promise.resolve();
function sceneImage(mode){const custom=assetById(settings.backgroundImages?.[mode]);if(custom)return custom.url;if(mode==='sunny')return assets.find(a=>a.backgroundPreset==='sunny')?.url||'/backgrounds/night-city.png';return '/backgrounds/night-city.png'}
function applyScene(){scene.set(settings.backgroundMode,sceneImage(settings.backgroundMode)).catch(onError)}
function persistScene(){const snapshot=structuredClone(settings);settingsQueue=settingsQueue.catch(()=>{}).then(()=>api('/api/settings',snapshot)).catch(onError);return settingsQueue}
function renderBackgroundMenu(){
  const menu=$('#backgroundMenu');menu.querySelector('.background-gallery')?.remove();
  const mode=settings.backgroundMode,list=mode==='sunny'?assets.filter(a=>a.backgroundPreset==='sunny'):assets.filter(a=>a.backgroundPreset==='rain');
  const gallery=document.createElement('div');gallery.className='background-gallery';
  gallery.innerHTML=(mode==='rain'?'<button data-default-rain title="默认夜景"><img src="/backgrounds/night-city.png" alt="默认夜景"></button>':'')+list.map(a=>`<button data-background-asset="${a.id}" title="${esc(a.name)}"><img src="${esc(a.url)}" loading="lazy" alt="${esc(a.name)}"></button>`).join('');
  if(mode!=='dark')menu.insertBefore(gallery,menu.querySelector('hr'));
  $$('[data-scene]').forEach(b=>b.classList.toggle('active',b.dataset.scene===mode));
  $$('[data-background-asset]').forEach(b=>b.onclick=()=>{settings.backgroundImages[settings.backgroundMode]=b.dataset.backgroundAsset;applyScene();persistScene();closeMenus()});
  if($('[data-default-rain]'))$('[data-default-rain]').onclick=()=>{delete settings.backgroundImages.rain;applyScene();persistScene();closeMenus()};
}
$('#backgroundBtn').onclick=e=>{const r=e.currentTarget.getBoundingClientRect();closeMenus();renderBackgroundMenu();placeMenu($('#backgroundMenu'),r.left,r.bottom+8)};
$$('[data-scene]').forEach(b=>b.onclick=()=>{settings.backgroundMode=b.dataset.scene;applyScene();persistScene();renderBackgroundMenu()});
$('#changeBackground').onclick=()=>{if(settings.backgroundMode==='dark')settings.backgroundMode='sunny';$('#backgroundInput').value='';$('#backgroundInput').click()};
$('#backgroundInput').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{validateImage(file);const asset=await api('/api/assets',{name:file.name.replace(/\.[^.]+$/,''),category:'背景',backgroundPreset:settings.backgroundMode,data:await readFile(file)});assets.push(asset);settings.backgroundImages[settings.backgroundMode]=asset.id;applyScene();await persistScene();closeMenus();toast('背景已保存在本机')}catch(error){onError(error)}};

window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
window.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();save();return}
  if(e.key==='Escape'&&!modal.open){finishInline();closeMenus();selected=null;syncSelection();e.target.blur?.();return}
  if(e.target.closest('input,textarea,select,[contenteditable="true"]')||modal.open||!edit||view!=='journal')return;
  if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();const redo=e.key.toLowerCase()==='y'||e.shiftKey,source=redo?future:history,dest=redo?history:future;if(!source.length)return;dest.push({week:structuredClone(week),pageIndex});const state=source.pop(),revision=week.revision;week=state.week;week.revision=revision;pageIndex=state.pageIndex;selected=null;finishInline();closeMenus();markDirty();renderBook()}
  if(e.key==='Delete'&&selected){e.preventDefault();deleteSelected()}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='c'&&selected){e.preventDefault();navigator.clipboard.writeText('DIARIES_ELEMENT:'+JSON.stringify(selectedItem())).then(()=>toast('组件已复制')).catch(onError)}
});
window.addEventListener('paste',async e=>{
  if(!edit||view!=='journal'||modal.open||e.target.closest('input,textarea'))return;
  const field=e.target.closest('[data-field][contenteditable="true"]');if(field){e.preventDefault();insertPlainText(field,e.clipboardData.getData('text/plain'));return}
  try{const file=[...(e.clipboardData?.files||[])].find(f=>f.type.startsWith('image/'));if(file){e.preventDefault();validateImage(file);const asset=await api('/api/assets',{name:file.name||'粘贴图片',category:'照片',data:await readFile(file)});assets.push(asset);renderDrawer();addItem('image',{assetId:asset.id});return}
    const text=e.clipboardData?.getData('text/plain');if(text?.startsWith('DIARIES_ELEMENT:')){e.preventDefault();const item=JSON.parse(text.slice(16));if(!['text','image','tracker','note','tab','shape'].includes(item.type))return;if(item.type==='image'&&!assetById(item.assetId))return toast('素材不在本机素材库中');delete item.id;addItem(item.type,{...item,x:Number(item.x)+18,y:Number(item.y)+18});return}
    if(text){e.preventDefault();addItem('text',{text,font:'wenkai',fontSize:23,color:'#333333'})}
  }catch(error){onError(error)}
});
$('#helpBtn').onclick=()=>{
  showModal('<div class="guide"><h2>手账操作</h2><p>开启编辑模式，双击空白处添加文字、图片、打卡、便利贴、形状或纸签。文字、便利贴大字、打卡标题/项目/格子可直接点击输入。</p><p>选中文字后右击，用 Aa、字号、加粗、斜体、下划线和颜色设置局部样式。工具条右侧有置顶、透明度、复制及组件选项；表格右击可删除当前行。</p><p>选中组件后，拖虚线上的圆柄旋转，拖右下角缩放。先点空白结束输入，再拖组件移动。Shift 旋转按15°吸附，缩放时保持比例。</p><p>纸签自动避让其他纸签；在别的周或页也能看到，点击会返回来源页。纸签半透明，按来源页前后关系左右镜像，其他页只露出纸外部分。</p><p>Ctrl+S保存，Ctrl+Z撤销、Ctrl+Y重做。正式周文件在 data/weeks，素材在 data/assets，草稿在 data/drafts，覆盖前备份在 data/backups。请备份整个 data 文件夹。</p><div class="modal-actions"><button id="helpFormats" class="secondary">素材格式</button><button id="helpClose" class="primary">关闭</button></div></div>');$('#helpClose').onclick=closeModal;$('#helpFormats').onclick=assetTools.guide;
};
new ResizeObserver(fitBook).observe($('#desk'));
let searchVersion=0;
async function runSearch(){
  const query=$('#journalSearch').value.trim(),version=++searchVersion;
  if(!query){$('#searchResults').textContent='输入关键词，检索所有已保存手账及当前页未保存文字。';return}
  try{const result=await api('/api/search?q='+encodeURIComponent(query));if(version!==searchVersion)return;
    const hits=[...searchWeek(week,currentKey,query),...result.results.filter(r=>r.week!==currentKey)];
    $('#searchResults').innerHTML=hits.length?hits.map((hit,n)=>`<button data-search-hit="${n}"><small>${esc(hit.week)} · 第${hit.pageIndex+1}页</small><span>${esc(hit.text)}</span></button>`).join(''):'没有找到匹配文字';
    $$('[data-search-hit]').forEach(b=>b.onclick=async()=>{const hit=hits[Number(b.dataset.searchHit)];let ok=true;
      if(hit.week!==currentKey)ok=await goWeek(parseDate(hit.week),false,hit.pageId);
      else if(currentPage().id!==hit.pageId){if(!await guard())return;pageIndex=Math.max(0,week.pages.findIndex(p=>p.id===hit.pageId));finishInline();renderAll()}
      if(!ok)return;closeMenus();const el=$(`.journal-item[data-id="${hit.itemId}"]`);el?.classList.add('search-hit');el?.scrollIntoView({block:'nearest',behavior:'smooth'});setTimeout(()=>el?.classList.remove('search-hit'),3500);
    });
  }catch(e){onError(e)}
}
$('#searchBtn').onclick=e=>{finishInline();closeMenus();const r=e.currentTarget.getBoundingClientRect();placeMenu($('#searchMenu'),r.left,r.bottom+8);$('#journalSearch').focus();runSearch()};
$('#journalSearch').oninput=()=>{clearTimeout(runSearch.timer);runSearch.timer=setTimeout(runSearch,180)};

async function manageAsset(id,action,name){
  const result=await api('/api/assets/manage',{id,action,name});assetPreferences=result.preferences;renderDrawer();renderLibrary();renderItems();
  toast(action==='delete'?'已移到已删除素材，现有手账引用保留':action==='restore'?'素材已恢复':'素材已重命名');
}
document.addEventListener('contextmenu',e=>{
  const card=e.target.closest('#stickerGrid [data-asset],#libraryGrid [data-manage]');if(!card)return;e.preventDefault();closeMenus();
  const id=card.dataset.asset||card.dataset.manage,a=assetById(id);if(!a)return;
  $('#assetMenu').innerHTML='<button data-asset-action="rename">重命名</button><button data-asset-action="delete">删除素材</button>';placeMenu($('#assetMenu'),e.clientX,e.clientY);
  $('[data-asset-action="rename"]').onclick=()=>{showModal(`<h2>重命名素材</h2><label>名称<input id="assetNameInput" maxlength="100" value="${esc(a.name)}"></label><div class="modal-actions"><button id="renameCancel" class="secondary">取消</button><button id="renameSave" class="primary">保存名称</button></div>`);$('#assetNameInput').focus();$('#renameCancel').onclick=closeModal;$('#renameSave').onclick=async()=>{try{await manageAsset(id,'rename',$('#assetNameInput').value);closeModal()}catch(error){onError(error)}}};
  $('[data-asset-action="delete"]').onclick=()=>{closeMenus();manageAsset(id,'delete').catch(onError)};
});
$('#assetTrash').onclick=()=>{
  const list=allAssets().filter(a=>a.hidden);showModal(`<h2>已删除素材</h2><p>删除会从素材库移除，已经贴到手账的内容仍然保留。</p>${list.map(a=>`<div class="trash-row"><span>${esc(a.name)}</span><button class="secondary" data-restore-asset="${a.id}">恢复</button></div>`).join('')||'<p>这里还没有素材。</p>'}<div class="modal-actions"><button id="trashClose" class="primary">关闭</button></div>`);
  $('#trashClose').onclick=closeModal;$$('[data-restore-asset]').forEach(b=>b.onclick=async()=>{try{await manageAsset(b.dataset.restoreAsset,'restore');b.closest('.trash-row').remove()}catch(error){onError(error)}});
};
let capturing=false;
async function saveSnapshot(analyze=false){
  if(capturing)return;capturing=true;finishInline();closeMenus();$('#snapshotBtn').disabled=$('#analysisBtn').disabled=true;
  try{
    toast('正在生成本页图片…');const key=currentKey,page=pageIndex+1,prompt=analyze?analysisPrompt(key,page):'';
    const data=await capturePage(),result=await api('/api/snapshots',{week:key,page,data,prompt});
    showModal(`<h2>${analyze?'快照已保存 · 快速分析':'本页图片已保存'}</h2><img class="snapshot-preview" src="${esc(result.url)}" alt="本页PNG快照"><p class="saved-path">${esc(result.path)}</p>${analyze?`<p>将这张图片和下面的提示词一起提交给你使用的网页 AI。</p><textarea id="analysisPrompt" readonly aria-label="分析提示词">${esc(prompt)}</textarea>`:''}<div class="modal-actions"><a class="secondary" href="${esc(result.url)}" target="_blank" rel="noopener">打开图片</a>${analyze?'<button class="secondary" id="copyAnalysis">复制提示词</button>':''}<button class="primary" id="snapshotClose">关闭</button></div>`);
    $('#snapshotClose').onclick=closeModal;if($('#copyAnalysis'))$('#copyAnalysis').onclick=()=>navigator.clipboard.writeText(prompt).then(()=>toast('提示词已复制')).catch(onError);
  }catch(e){onError(e)}finally{capturing=false;$('#snapshotBtn').disabled=$('#analysisBtn').disabled=false}
}
$('#snapshotBtn').onclick=()=>saveSnapshot(false);$('#analysisBtn').onclick=()=>saveSnapshot(true);
async function boot(){
  try{const init=await api('/api/init');token=init.token;assets=init.assets;assetPreferences=init.assetPreferences||{};savedWeeks=init.weeks;savedBookmarks=normalizeBookmarks(init.bookmarks||[]);settings={backgroundMode:'dark',backgroundImages:{},...init.settings};settings.backgroundImages||={};applyScene();view=location.hash==='#labels'||location.pathname==='/labels'?'labels':'journal';
    const requested=new URLSearchParams(location.search).get('week');await goWeek(requested&&/^\d{4}-\d{2}-\d{2}$/.test(requested)?parseDate(requested):new Date(),true);
  }catch(e){showModal(`<h2>本地手账无法连接</h2><p>${esc(e.message)}。请双击 AutoDiaries.exe 重新打开。</p>`)}
}
boot();
