export const pad=n=>String(n).padStart(2,'0');
export const dateKey=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
export const parseDate=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d,12)};
export function monday(d){const v=new Date(d.getFullYear(),d.getMonth(),d.getDate(),12);v.setDate(v.getDate()-((v.getDay()+6)%7));return v}
export function plusDays(d,n){const v=new Date(d);v.setDate(v.getDate()+n);return v}
export function isoWeek(d){const v=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));v.setUTCDate(v.getUTCDate()+4-(v.getUTCDay()||7));const y=v.getUTCFullYear();return {year:y,week:Math.ceil((((v-new Date(Date.UTC(y,0,1)))/86400000)+1)/7)}}
export const uid=()=>crypto.randomUUID();
export const blankPage=(layout='weekly',color='#fafafa')=>({id:uid(),layout,color,paper:{texture:'natural',pattern:'grid'},items:[]});
export const meaningful=i=>i.type==='text'||i.type==='tab'?Boolean(i.text?.trim()):true;
export const hasContent=w=>w.pages.some(p=>p.items.some(meaningful));
export const cleanWeek=w=>({...w,pages:w.pages.filter(p=>p.items.some(meaningful)).map(p=>({...p,items:p.items.filter(meaningful)}))});
export const escapeHTML=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function lunar(d){try{const parts=new Intl.DateTimeFormat('zh-CN-u-ca-chinese',{month:'long',day:'numeric'}).formatToParts(d),month=parts.find(p=>p.type==='month')?.value||'',day=Number(parts.find(p=>p.type==='day')?.value);const digits=['','一','二','三','四','五','六','七','八','九','十'];let text=day<=10?'初'+digits[day]:day<20?'十'+digits[day-10]:day===20?'二十':day<30?'廿'+digits[day-20]:'三十';return month+text}catch{return '农历日期'}}
export function lunarYear(d){try{const parts=new Intl.DateTimeFormat('zh-CN-u-ca-chinese',{year:'numeric',month:'long',day:'numeric'}).formatToParts(d),year=Number(parts.find(p=>p.type==='relatedYear')?.value||d.getFullYear());return '甲乙丙丁戊己庚辛壬癸'[((year-4)%10+10)%10]+'子丑寅卯辰巳午未申酉戌亥'[((year-4)%12+12)%12]+'年'}catch{return ''}}
