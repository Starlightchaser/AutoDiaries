export function readFile(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('无法读取图片'));r.readAsDataURL(file)})}
export function imageFrom(src){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error('这张图片无法打开'));image.src=src})}
export function validateImage(file){if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('请使用 PNG、JPEG 或 WebP');if(file.size>25*1024*1024)throw new Error('单张图片不能超过25MB')}
export const CUTOUT_PROMPT='请对我上传的图片进行抠图，仅保留主体，移除背景。保留主体的细节、原有配色、手绘质感和完整轮廓；清理边缘白边，允许柔和的半透明边缘。请输出真正带 Alpha 透明通道的 PNG，单张图片一个主体，主体四周留 4%–8% 透明边距，长边约 1600 像素。不要把灰白棋盘格画进图片，不要添加白底、场景、文字或水印。若无法输出真实透明 PNG，请明确说明，不要用棋盘格假装透明。';
export function createAssetTools({api,onAsset,onPageImage,onError,toast,showModal,closeModal,ensureEdit,esc}){
  const $=s=>document.querySelector(s);let mode='library';
  function choose(next){if(next==='page'&&!ensureEdit())return;mode=next;$('#imageInput').value='';$('#imageInput').click()}
  async function fromFile(file){
    validateImage(file);const data=await readFile(file),image=await imageFrom(data);
    if(mode==='page'){
      const asset=await api('/api/assets',{name:file.name.replace(/\.[^.]+$/,''),category:'照片',data});onAsset(asset);onPageImage(asset,image);return;
    }
    const ratio=Math.min(1,2200/Math.max(image.width,image.height));
    const width=Math.round(image.width*ratio),height=Math.round(image.height*ratio);
    showModal(`<div class="asset-editor"><h2>添加素材</h2><p>棋盘格表示透明区域。已有透明背景可直接保存。</p><div class="asset-preview checker"><canvas id="assetCanvas" width="${width}" height="${height}"></canvas></div><label>素材名称<input id="assetName" value="${esc(file.name.replace(/\.[^.]+$/,''))}"></label><label class="inline-label">移除相近底色<input type="checkbox" id="removeBg"></label><label class="inline-label">背景颜色<input type="color" id="bgColor" value="#ffffff"></label><label class="inline-label">去底容差<input type="range" min="0" max="180" value="35" id="bgTolerance"></label><label class="inline-label">素材透明度<input type="range" min="10" max="100" value="100" id="assetOpacity"></label><p>近色去底会影响主体内的相近颜色，复杂背景建议先用图像 AI 抠图。</p><div class="modal-actions"><button class="secondary" id="cancelAsset">取消</button><button class="primary" id="saveAsset">保存透明 PNG</button></div></div>`);
    const canvas=$('#assetCanvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,width,height);const original=ctx.getImageData(0,0,width,height);
    function redraw(){
      const data=new ImageData(new Uint8ClampedArray(original.data),width,height),color=$('#bgColor').value;
      const r=parseInt(color.slice(1,3),16),g=parseInt(color.slice(3,5),16),b=parseInt(color.slice(5),16),t=Number($('#bgTolerance').value),opacity=Number($('#assetOpacity').value)/100;
      for(let i=0;i<data.data.length;i+=4){let a=original.data[i+3]*opacity;if($('#removeBg').checked){const distance=Math.hypot(data.data[i]-r,data.data[i+1]-g,data.data[i+2]-b);a*=Math.max(0,Math.min(1,(distance-t)/20))}data.data[i+3]=a}ctx.putImageData(data,0,0);
    }
    document.querySelectorAll('.asset-editor input[type=checkbox],.asset-editor input[type=color],.asset-editor input[type=range]').forEach(el=>el.oninput=redraw);
    $('#cancelAsset').onclick=closeModal;
    $('#saveAsset').onclick=async()=>{
      const button=$('#saveAsset');button.disabled=true;
      try{const asset=await api('/api/assets',{name:$('#assetName').value||'未命名素材',category:'贴纸',data:canvas.toDataURL('image/png')});onAsset(asset);closeModal();toast('素材已保存在本机')}catch(e){onError(e);button.disabled=false}
    };
  }
  $('#imageInput').onchange=e=>{if(e.target.files[0])fromFile(e.target.files[0]).catch(onError)};
  function guide(){
    showModal(`<div class="guide"><h2>素材格式与抠图</h2><p>透明贴纸首选带 Alpha 通道的 PNG，透明 WebP 也可；JPEG 适合照片。建议一图一主体，长边800–2000像素，文件不超过25MB。</p><p>在支持图像编辑的网页 AI 上传原图，粘贴下面的提示词，再下载原始 PNG。不要截图保存；不要把画出来的棋盘格当成透明背景。</p><pre>${esc(CUTOUT_PROMPT)}</pre><button class="secondary" id="copyPrompt">复制抠图提示词</button><div class="modal-actions"><button class="primary" id="closeGuide">关闭</button></div></div>`);
    $('#copyPrompt').onclick=()=>navigator.clipboard.writeText(CUTOUT_PROMPT).then(()=>toast('提示词已复制')).catch(()=>toast('请选中文字复制'));$('#closeGuide').onclick=closeModal;
  }
  return {choose,guide};
}
