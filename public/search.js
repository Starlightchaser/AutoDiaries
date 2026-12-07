export function searchWeek(value,week,query){
  if(!query.trim())return [];
  const hits=[];
  value.pages.forEach((page,pageIndex)=>page.items.forEach(item=>{
    const text=[item.text,item.title,item.customText,...(item.rows||[]),...(item.cells||[]).flat()].filter(Boolean).join(' · '),at=text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
    if(at>=0)hits.push({week,pageId:page.id,pageIndex,itemId:item.id,text:text.slice(Math.max(0,at-24),at+100)});
  }));
  return hits;
}
