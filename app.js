const SUPABASE_URL="https://ocviwpyfcfqcegeprnqb.supabase.co";
const SUPABASE_KEY="sb_publishable_-oEMz9nVKncU6UCAxt6XDg_TRfopUNd";
const db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
const $=id=>document.getElementById(id);
let isAdmin=false,allSites=[],activeCategory='全部',collectionQuery='';
let sitesLoadPromise=null,collectionSearchTimer=null;
let adminCheckVersion=0,adminInboxPoll=null,lastAdminSubmissionCount=null,lastAdminRequestCount=null;
function stopAdminInboxMonitor(){if(adminInboxPoll){clearInterval(adminInboxPoll);adminInboxPoll=null}lastAdminSubmissionCount=null;lastAdminRequestCount=null}
function startAdminInboxMonitor(){if(adminInboxPoll)return;loadAdminSubmissionCount();adminInboxPoll=setInterval(()=>{if(isAdmin)loadAdminSubmissionCount();else stopAdminInboxMonitor()},30000)}
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>el.classList.remove("show"),2600)}
async function copyUrlToClipboard(value){
 const text=String(value||"").trim();
 if(!text){toast("没有可复制的 URL");return}
 try{
  if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(text)}
  else{
   const field=document.createElement("textarea");
   field.value=text;field.setAttribute("readonly","");
   field.style.position="fixed";field.style.opacity="0";field.style.pointerEvents="none";
   document.body.appendChild(field);field.select();field.setSelectionRange(0,field.value.length);
   const copied=document.execCommand("copy");field.remove();
   if(!copied)throw new Error("clipboard copy failed");
  }
  toast("URL 已复制");
 }catch(error){console.error("复制 URL 失败：",error);toast("复制失败，请长按 URL 手动复制")}
}
function openModal(title,html){$("modalTitle").textContent=title;$("modalBody").innerHTML=html;$("modalBackdrop").classList.add("open")}
function closeModal(){$("modalBackdrop").classList.remove("open")}
$("modalClose").addEventListener("click",closeModal);
$("modalBackdrop").addEventListener("click",e=>{if(e.target===$("modalBackdrop"))closeModal()});
function goTo(id){const el=$(id);if(el)el.scrollIntoView({behavior:"smooth",block:"start"});document.querySelectorAll(".nav-tile").forEach(x=>x.classList.toggle("active",x.dataset.target===id));document.querySelectorAll(".dock-item").forEach(x=>x.classList.toggle("active",x.dataset.target===id))}
function emptyRow(){return '<div class="empty-state"><span class="empty-star">✧</span><strong>还没有收录站点</strong><span>推荐你常用且值得分享的工具，帮助更多人发现好用资源。</span></div>'}
function siteFlags(row){
 const d=(row.description||"").toLowerCase();
 const flags=[];
 if(/无签到|没签到|不签到/.test(d))flags.push("无签到");else if(/签到|可签到/.test(d))flags.push("有签到");
 if(/无试吃|没有试吃/.test(d))flags.push("无试吃");else if(/试吃|赠送额度|注册送/.test(d))flags.push("有试吃");
 return flags;
}
function visibleSiteDescription(row){
 let d=String(row.description||"").trim();
 // Remove only standalone status labels already displayed as badges; keep all other contributed copy unchanged.
 d=d.replace(/(^|[，,；;。\s]+)(?:有签到|无签到|有试吃|无试吃)(?=$|[，,；;。\s]+)/g,"$1");
 d=d.replace(/^[，,；;。\s]+|[，,；;。\s]+$/g,"").replace(/[，,；;。\s]{2,}/g,"，");
 return d||"暂无补充介绍";
}
function normalizeSiteSearchText(value){return String(value??"").normalize("NFKC").toLocaleLowerCase("zh-CN").replace(/[\s\p{P}\p{S}]+/gu,"")}

async function loadSiteRatingSummaries(){
 try{
  const {data,error}=await db.from("api_site_rating_summary").select("site_id,average_10,rating_count").limit(1000);
  if(error)throw error;
  const totals=new Map((data||[]).map(item=>[String(item.site_id),item]));
  allSites=allSites.map(row=>{const x=totals.get(String(row.id));const avg=x?Number(x.average_10):0;return {...row,_ratingAverage10:avg,_ratingAverage5:avg/2,_ratingCount:x?Number(x.rating_count):0}});
 }catch(error){console.warn("站点评分摘要暂不可用：",error);allSites=allSites.map(row=>({...row,_ratingAverage10:0,_ratingAverage5:0,_ratingCount:0}))}
}
function siteRatingLabel(row){
 const ten=Number(row._ratingAverage10||0).toFixed(1),five=Number(row._ratingAverage5||0).toFixed(1);
 return '<span class="site-rating-inline">评分 '+ten+'/10 · '+five+'/5 星</span>';
}

function renderCollection(){
 const host=$("collectionList"),cats=$("collectionCategories");
 if(!host)return;
 const categories=["全部","有签到","无签到","有试吃","无试吃"];
 cats.innerHTML=categories.map(c=>'<button class="category-chip '+(activeCategory===c?'active':'')+'" data-category="'+esc(c)+'">'+esc(c)+'</button>').join("");
 document.querySelectorAll('[data-category]').forEach(btn=>btn.classList.toggle("active",btn.dataset.category===activeCategory));
 const q=normalizeSiteSearchText(collectionQuery);
 const rows=allSites.filter(x=>(activeCategory==="全部"||siteFlags(x).includes(activeCategory))&&(!q||(x._searchText||normalizeSiteSearchText([x.name,x.description,x.category,x.website_url,x.endpoint_url,x.id].join(" "))).includes(q)));
 $("collectionCount").textContent=String(rows.length);
 host.innerHTML=rows.length?rows.map(row=>{
  const thumb=row.icon_url?'<img class="collection-thumb" src="'+esc(row.icon_url)+'" alt="" loading="lazy">':'<div class="collection-thumb placeholder">✧</div>';
  const flags=siteFlags(row).map(flag=>'<em class="collection-flag">'+esc(flag)+'</em>').join("");
  const signup=row.website_url?'<a class="collection-link signup-link" href="'+esc(row.website_url)+'" target="_blank" rel="noopener noreferrer">访问官网 ↗</a>':'';
  const endpoint=row.endpoint_url?'<a class="collection-link endpoint-link" href="'+esc(row.endpoint_url)+'" data-copy-url="'+esc(row.endpoint_url)+'">URL ↗</a>':'<span class="collection-link endpoint-missing">暂无接口地址</span>';
  return '<article class="collection-card">'+thumb+'<div class="collection-info"><strong>'+esc(row.name)+'</strong>'+siteRatingLabel(row)+'<div class="collection-flags">'+flags+'</div><p>'+esc(visibleSiteDescription(row))+'</p><div class="collection-links">'+signup+endpoint+'</div><button type="button" class="site-feedback-open" data-site-feedback="'+esc(row.id)+'"><span>评分与讨论</span><span class="feedback-button-arrow" aria-hidden="true">↗</span></button></div><span class="collection-arrow">✧</span></article>';
 }).join(""):'<div class="collection-empty"><span>✧</span><strong>'+(allSites.length?'没有找到相关站点':'正在加载站点…')+'</strong><p>'+(allSites.length?'可以更换分类，或尝试其他关键词。':'目前还没有可展示的站点资料。')+'</p></div>';
}
function renderSites(rows){
 const host=$("recentList");
 if(!host)return;
 // Show the latest published records without a hard-coded date cutoff.
 // Rows with a missing created_at must remain visible rather than silently disappearing.
 const recent=(Array.isArray(rows)?rows:[]).slice().sort((a,b)=>{
  const ta=a.created_at?new Date(a.created_at).getTime():0;
  const tb=b.created_at?new Date(b.created_at).getTime():0;
  return tb-ta;
 }).slice(0,10);
 $("latestCount").textContent=String(recent.length);
 if(!recent.length){host.innerHTML=emptyRow();return}
 host.innerHTML=recent.map(row=>{
  const thumb=row.icon_url?'<img class="site-thumb" src="'+esc(row.icon_url)+'" alt="" loading="lazy">':'<div class="site-thumb placeholder">✧</div>';
  const date=row.created_at?new Date(row.created_at).toLocaleDateString("zh-CN",{month:"2-digit",day:"2-digit"}):"近期收录";
  const signup=row.website_url?'<a class="collection-link signup-link" href="'+esc(row.website_url)+'" target="_blank" rel="noopener noreferrer">访问官网 ↗</a>':'';
  const endpoint=row.endpoint_url?'<a class="collection-link endpoint-link" href="'+esc(row.endpoint_url)+'" data-copy-url="'+esc(row.endpoint_url)+'">URL ↗</a>':'';
  return '<article class="site-row">'+thumb+'<div class="site-meta"><div class="site-name">'+esc(row.name)+'</div>'+siteRatingLabel(row)+'<div class="site-desc">'+esc(row.description||"暂无更多介绍")+'</div><div class="collection-links">'+signup+endpoint+'</div><time class="site-date">'+date+'</time><button type="button" class="site-feedback-open" data-site-feedback="'+esc(row.id)+'"><span class="feedback-button-icon" aria-hidden="true">✦</span><span>评分与讨论</span><span class="feedback-button-arrow" aria-hidden="true">↗</span></button></div></article>';
 }).join("");
}
async function loadSites(){
 if(sitesLoadPromise)return sitesLoadPromise;
 const host=$("collectionList");
 let hasUsableSiteCache=false;
 if(!allSites.length){
  try{
   const cached=JSON.parse(localStorage.getItem("liwo-api-sites-cache-v1")||"null");
   if(cached&&Array.isArray(cached.rows)&&Date.now()-Number(cached.savedAt)<5*60*1000){
    allSites=cached.rows;hasUsableSiteCache=true;
    const total=$("dashTotal");if(total)total.textContent=String(allSites.length);
    const apiCount=$("dashApiCount");if(apiCount)apiCount.textContent=String(allSites.filter(x=>typeof x.endpoint_url==="string"&&x.endpoint_url.trim()!=="").length);
    renderSites(allSites);renderCollection();
   }
  }catch(error){console.warn("站点缓存读取失败：",error)}
 }
 if(host&&!allSites.length)host.innerHTML='<div class="collection-empty"><span>✧</span><strong>正在载入站点资料…</strong></div>';
 sitesLoadPromise=(async()=>{
  const controller=new AbortController();
  const requestTimer=setTimeout(()=>controller.abort(),15000);
  try{
   const {data,error}=await db.from("api_sites").select("id,name,description,website_url,endpoint_url,category,icon_url,is_featured,status,created_at,sort_order").eq("status","published").order("sort_order",{ascending:true,nullsFirst:false}).order("created_at",{ascending:false}).limit(500).abortSignal(controller.signal);
   clearTimeout(requestTimer);
   if(error)throw error;
   allSites=(Array.isArray(data)?data:[]).map(row=>({...row,_siteFlags:siteFlags(row),_searchText:normalizeSiteSearchText([row.name,row.description,row.category,row.website_url,row.endpoint_url,row.id].join(" "))}));
   await loadSiteRatingSummaries();
   try{localStorage.setItem("liwo-api-sites-cache-v1",JSON.stringify({savedAt:Date.now(),rows:allSites}))}catch(error){console.warn("站点缓存写入失败：",error)}
   const total=$("dashTotal");if(total)total.textContent=String(allSites.length);const apiCount=$("dashApiCount");if(apiCount)apiCount.textContent=String(allSites.filter(x=>typeof x.endpoint_url==="string"&&x.endpoint_url.trim()!=="").length);
   renderSites(allSites);
   renderCollection();
   if(!allSites.length){
    console.error("api_sites returned no published rows");
    if(host)host.innerHTML='<div class="collection-empty"><span>✧</span><strong>暂未读取到站点资料</strong><p>已连接数据服务，但暂未获取到公开发布的站点资料。</p></div>';
   }
  }catch(error){
   clearTimeout(requestTimer);
   console.error("站点资料读取失败：",error);
   const failureMessage=controller.signal.aborted?"站点资料请求超时，请检查网络后重试。":(error.message||"请检查网络连接后重试，或稍后再试。");
   if(hasUsableSiteCache){
    renderSites(allSites);renderCollection();
    if(host)host.innerHTML='<div class="collection-empty"><strong>当前显示最近缓存的站点资料</strong><p>网络暂时不可用，稍后可重新加载最新内容。</p><button class="outline-action" onclick="loadSites()">重新尝试</button></div>';
   }else{
    allSites=[];renderSites([]);renderCollection();
    if(host)host.innerHTML='<div class="collection-empty"><span>!</span><strong>暂时无法加载站点</strong><p>'+esc(failureMessage)+'</p><button class="outline-action" onclick="loadSites()">重新尝试</button></div>';
   }
  }
 })();
 try{return await sitesLoadPromise}finally{sitesLoadPromise=null}
}
async function loadStats(){
 const {data,error}=await db.rpc("get_public_stats");
 if(error){console.warn(error);return}
 $("statPending").textContent=data.pending??0;$("statChecking").textContent=data.checking??0;$("statDone").textContent=data.done??0;$("statUnavailable").textContent=data.unavailable??0;
}
function submitForm(){
 openModal("推荐工具",'<p class="modal-copy">推荐你认为值得收藏的工具。审核通过后，将展示在站点合集中。</p><form class="form-stack" id="submitForm"><label>站点名称<input name="name" maxlength="100" required placeholder="例如：星阑 AI"></label><label>官网地址<input name="website_url" type="url" required placeholder="https://"></label><label>API 接口地址（选填）<input name="endpoint_url" type="url" placeholder="https://"></label><label>分类<select name="category"><option>AI 工具</option><option>绘图</option><option>视频</option><option>语音</option><option>写作</option><option>其他</option></select></label><label>工具简介<textarea name="description" maxlength="500" placeholder="简要说明工具用途或特色"></textarea></label><label>联系邮箱或账号（选填）<input name="contact" maxlength="120" placeholder="邮箱或社交账号"></label><button class="form-submit" type="submit">提交推荐</button></form>');
 $("submitForm").addEventListener("submit",async e=>{
  e.preventDefault();const f=new FormData(e.currentTarget);const payload=Object.fromEntries(f.entries());
  const {error}=await db.from("api_submissions").insert(payload);
  if(error){toast("提交未成功，请检查填写内容后重试。");console.error(error);return}
  closeModal();toast("推荐已提交，感谢你的分享。");loadStats();
 });
}
function requestForm(){
 openModal("提交寻站需求",'<p class="modal-copy">告诉我们你想找的工具或站点，并尽量提供相关线索。我们会跟进查找并更新进度。</p><form class="form-stack" id="requestForm"><label>想找的站点名称<input name="site_name" maxlength="100" required placeholder="输入工具名称或关键词"></label><label>补充线索（选填）<textarea name="details" maxlength="500" placeholder="可填写用途、功能、相关链接或其他线索"></textarea></label><label>联系邮箱或账号（选填）<input name="contact" maxlength="120" placeholder="联系方式（选填，便于反馈结果）"></label><button class="form-submit" type="submit">提交寻站需求</button></form>');
 $("requestForm").addEventListener("submit",async e=>{
  e.preventDefault();const payload=Object.fromEntries(new FormData(e.currentTarget).entries());
  const {error}=await db.from("site_requests").insert(payload);
  if(error){toast("提交未成功，请检查填写内容后重试。");console.error(error);return}
  closeModal();toast("需求已登记，我们会持续跟进。");loadStats();
 });
}
function searchModal(){
 openModal("搜索站点资料",'<input class="search-input" id="siteSearch" placeholder="输入输入站点名称、分类或关键词" autocomplete="off"><div class="search-results" id="searchResults"><p class="modal-copy">输入关键词，即可查找相关站点名称。</p></div>');
 const input=$("siteSearch");input.focus();input.addEventListener("input",()=>{
  const q=input.value.trim().toLowerCase();const found=allSites.filter(x=>(x.name+" "+x.description+" "+x.category).toLowerCase().includes(q));
  $("searchResults").innerHTML=q?found.map(x=>'<a class="search-result" href="'+esc(x.website_url)+'" target="_blank" rel="noopener">'+esc(x.name)+'<small> · '+esc(x.category||"")+'</small></a>').join("")||'<p class="modal-copy">没有找到匹配结果。</p>':'<p class="modal-copy">输入关键词，即可查找相关站点名称。</p>';
 });
}


let adminCheckinDiscovery=[];
async function checkinErrorMessage(error){
 const fallback=error?.message||"未知错误";
 try{
  const response=error?.context;
  if(response&&typeof response.clone==="function"){
   const payload=await response.clone().json();
   if(payload?.error)return String(payload.error);
   if(payload?.message)return String(payload.message);
  }
 }catch{}
 return fallback;
}
async function openAdminCheckinManager(){
 if(!isAdmin)return;
 openModal("自动签到中心",'<p class="modal-copy">自动识别站子签到接口，使用兼容的 New API 登录与签到流程。账号密码仅需添加一次，并由 Supabase Vault 加密保管。</p><div class="checkin-toolbar"><button type="button" class="form-submit" id="checkinRunAll">一键签到全部账号</button><button type="button" class="outline-action" id="checkinScan">自动扫描站子</button></div><div id="checkinScanSummary" class="checkin-scan-summary">正在扫描有签到标记的站子…</div><input id="checkinSearch" class="admin-site-search" type="search" placeholder="搜索站子名称…"><div id="adminCheckinList" class="admin-checkin-list"></div><div id="adminCheckinResults" class="admin-checkin-results" aria-live="polite"></div>');
 $("checkinRunAll").addEventListener("click",()=>runAdminCheckin(null));
 $("checkinScan").addEventListener("click",scanAdminCheckinSites);
 $("checkinSearch").addEventListener("input",e=>{const q=e.target.value.trim().toLowerCase();document.querySelectorAll("#adminCheckinList .admin-checkin-row").forEach(row=>{row.hidden=!row.dataset.checkinSearch.includes(q)})});
 $("adminCheckinList").addEventListener("click",async e=>{
  const add=e.target.closest("[data-checkin-add]");if(add){openAutoCheckinAccountForm(add.dataset.checkinAdd);return}
  const run=e.target.closest("[data-checkin-run]");if(run){await runAdminCheckin([run.dataset.checkinRun]);return}
  const remove=e.target.closest("[data-checkin-remove]");if(remove){await removeAutoCheckinAccount(remove.dataset.checkinRemove);return}
 });
 await scanAdminCheckinSites();
}
async function scanAdminCheckinSites(){
 if(!isAdmin)return;
 const host=$("adminCheckinList"),summary=$("checkinScanSummary");if(!host)return;
 host.innerHTML='<p class="modal-copy">正在探测站点状态接口…</p>';summary.textContent="自动识别中，请稍候…";
 const button=$("checkinScan");if(button)button.disabled=true;
 try{
  const {data,error}=await db.functions.invoke("api-site-checkin",{body:{action:"discover"}});
  if(error)throw error;
  adminCheckinDiscovery=data?.results||[];
  summary.textContent="扫描完成："+adminCheckinDiscovery.length+" 个资料标记有签到的站子。";
  await loadAdminCheckinManager();
 }catch(e){const detail=await checkinErrorMessage(e);summary.textContent="扫描失败："+detail;host.innerHTML='<p class="modal-copy">无法完成自动扫描：'+esc(detail)+'</p>'}
 finally{if(button)button.disabled=false}
}
async function loadAdminCheckinManager(){
 if(!isAdmin)return;
 const host=$("adminCheckinList");if(!host)return;
 const [{data:accounts,error:accountError},{data:runs,error:runError}]=await Promise.all([
  db.from("api_site_checkin_accounts").select("id,site_id,account_label,username,enabled,updated_at").order("updated_at",{ascending:false}),
  db.from("api_site_checkin_runs").select("site_id,status,http_status,response_excerpt,created_at").order("created_at",{ascending:false}).limit(200)
 ]);
 if(accountError||runError){host.innerHTML='<p class="modal-copy">读取账号或签到记录失败：'+esc((accountError||runError).message)+'</p>';return}
 const accountMap=new Map();(accounts||[]).forEach(a=>{if(!accountMap.has(a.site_id))accountMap.set(a.site_id,[]);accountMap.get(a.site_id).push(a)});
 const latest=new Map();(runs||[]).forEach(x=>{if(!latest.has(x.site_id))latest.set(x.site_id,x)});
 const statusLabel={success:"签到成功",already:"今日已签到",auth_failed:"账号认证失败",need_verification:"需要人工验证",unsupported:"签到接口需适配",failed:"签到失败"};
 host.innerHTML=adminCheckinDiscovery.map(site=>{
  const rows=accountMap.get(site.site_id)||[],last=latest.get(site.site_id);
  const scan=site.discovery==="reachable"?(site.checkin_enabled===false?"站点关闭签到":site.turnstile?"检测到验证码保护":"New API 接口可用"):site.discovery==="unknown"?"接口格式不同，需适配":"探测失败";
  const accountsHtml=rows.length?rows.map(a=>'<div class="checkin-account-chip"><span>'+esc(a.account_label||a.username)+' · '+esc(a.username)+'</span><button type="button" data-checkin-remove="'+esc(a.id)+'" aria-label="删除账号">×</button></div>').join(""):'<small class="checkin-empty">尚未添加登录账号</small>';
  return '<article class="admin-checkin-row" data-checkin-search="'+esc(site.site_name.toLowerCase())+'"><div class="admin-checkin-row-main"><strong>'+esc(site.site_name)+'</strong><span class="checkin-state '+(rows.length?'is-enabled':'')+'">'+esc(scan)+(site.version?' · '+esc(site.version):'')+'</span>'+accountsHtml+'<small>'+(last?(statusLabel[last.status]||last.status)+(last.http_status?' · HTTP '+last.http_status:'')+' · '+new Date(last.created_at).toLocaleString():'暂无签到记录')+'</small><small class="checkin-note">'+esc(site.message||"")+'</small></div><div class="admin-row-actions"><button type="button" class="outline-action" data-checkin-add="'+esc(site.site_id)+'">添加账号</button><button type="button" class="outline-action" data-checkin-run="'+esc(site.site_id)+'" '+(!rows.length?'disabled':'')+'>签到</button></div></article>';
 }).join("")||'<p class="modal-copy">没有扫描到标注有签到的站子。</p>';
}
function openAutoCheckinAccountForm(siteId){
 if(!isAdmin)return;
 const site=adminCheckinDiscovery.find(x=>x.site_id===siteId);if(!site)return;
 openModal("添加账号 · "+site.site_name,'<p class="modal-copy">只需要提供这个站子的登录账号和密码。系统会自动调用标准登录与签到接口，不需要填写 URL、请求头或签到参数。</p><form class="form-stack checkin-config-form" id="autoCheckinAccountForm"><label>账号标识（选填）<input name="account_label" maxlength="60" placeholder="例如：主账号 / 备用账号"></label><label>登录用户名 / 邮箱<input name="username" required autocomplete="username"></label><label>登录密码<input name="password" type="password" required autocomplete="current-password"></label><p class="checkin-security-note">密码通过管理员专用 RPC 写入 Supabase Vault 加密保存；列表不会回显密码。请勿使用与其他重要服务相同的密码。</p><button class="form-submit" type="submit">安全保存账号</button></form>');
 $("autoCheckinAccountForm").addEventListener("submit",async e=>{
  e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]'),fd=new FormData(form);
  button.disabled=true;button.textContent="加密保存中…";
  const {data,error}=await db.rpc("admin_save_api_site_checkin_account",{p_site_id:siteId,p_username:String(fd.get("username")).trim(),p_password:String(fd.get("password")),p_account_label:String(fd.get("account_label")||"默认账号")});
  if(error){button.disabled=false;button.textContent="安全保存账号";toast("保存失败："+error.message);return}
  toast("账号已安全保存");await openAdminCheckinManager();
 });
}
async function removeAutoCheckinAccount(accountId){
 if(!isAdmin||!confirm("确定移除此站子的自动签到账号？"))return;
 const {error}=await db.from("api_site_checkin_accounts").delete().eq("id",accountId);
 if(error){toast("删除失败："+error.message);return}
 toast("账号已移除");await loadAdminCheckinManager();
}
async function runAdminCheckin(siteIds){
 if(!isAdmin)return;
 const buttons=[$("checkinRunAll"),$("checkinScan"),...Array.from(document.querySelectorAll("[data-checkin-run]"))].filter(Boolean);
 buttons.forEach(b=>b.disabled=true);
 const host=$("adminCheckinResults");if(host)host.innerHTML='<p class="modal-copy">正在自动登录并执行签到…</p>';
 try{
  const {data,error}=await db.functions.invoke("api-site-checkin",{body:{action:"run",site_ids:siteIds||null}});
  if(error)throw error;
  const results=data?.results||[];
  const labels={success:"签到成功",already:"今日已签到",auth_failed:"账号认证失败",need_verification:"需要人工验证",unsupported:"接口需单独适配",failed:"签到失败"};
  if(host)host.innerHTML='<h3>本次签到结果 · '+results.length+' 个账号</h3>'+(results.length?results.map(r=>'<article class="checkin-result '+(r.status==="success"||r.status==="already"?"success":r.status==="failed"||r.status==="auth_failed"?"failed":"unverified")+'"><strong>'+esc(r.site_name||"站点")+' · '+esc(r.account_label||r.username||"账号")+'</strong><span>'+esc(labels[r.status]||r.status)+(r.http_status?' · HTTP '+r.http_status:'')+'</span><p>'+esc(r.message||"无返回信息")+'</p></article>').join(""):'<p class="modal-copy">没有已保存的登录账号。</p>');
  const ok=results.filter(r=>r.status==="success"||r.status==="already").length;
  toast("签到执行完毕："+ok+"/"+results.length+" 个账号成功或今日已签");
  await loadAdminCheckinManager();
 }catch(e){const detail=await checkinErrorMessage(e);if(host)host.innerHTML='<p class="modal-copy">签到任务失败：'+esc(detail)+'</p>';toast("签到任务未能完成："+detail)}
 finally{buttons.forEach(b=>b.disabled=false)}
}

function loginModal(){
 const adminPanel='<div class="admin-checkin-entry"><div><strong>自动签到中心</strong><small>自动识别 New API 站子，一键执行所有已保存账号</small></div><button type="button" class="form-submit" id="adminCheckinOpen">打开签到中心</button></div><div class="admin-summary"><strong>站点资料管理</strong><span>共 '+allSites.length+' 条已收录</span></div><details class="admin-add-details"><summary>＋ 添加站点</summary><form class="form-stack" id="adminSiteForm"><label>站点名称<input name="name" required maxlength="100"></label><label>官网地址<input name="website_url" type="url" required placeholder="https://"></label><label>接口地址<input name="endpoint_url" type="url" placeholder="https://"></label><label>分类<input name="category" value="API站点名称" maxlength="60"></label><label>站点简介<textarea name="description" maxlength="500"></textarea></label><label>缩略图官网地址（选填）<input name="icon_url" type="url" placeholder="https://"></label><button class="form-submit">添加站点</button></form></details><details class="admin-add-details admin-data-details"><summary>昵称修改记录 · 数据后台</summary><div class="admin-list-head"><strong>公开昵称变更记录</strong><span>仅管理员可见，最近 500 条</span></div><div id="nicknameAuditList" class="admin-sites-list"><p class="modal-copy">正在载入记录……</p></div></details><div class="admin-list-head"><strong>已发布站点</strong><span>选择站点可查看或编辑详情</span></div><input id="adminSiteSearch" class="admin-site-search" type="search" placeholder="搜索站点名称或简介…"><div class="admin-sites-list" id="adminSitesList">'+allSites.map(x=>'<div class="admin-site-row" data-admin-search="'+esc((x.name||"")+" "+(x.description||""))+'"><span class="admin-site-name">'+esc(x.name)+'</span><div class="admin-row-actions"><button type="button" class="admin-move" data-move-site="'+esc(x.id)+'" data-direction="-1" aria-label="上移">↑</button><button type="button" class="admin-move" data-move-site="'+esc(x.id)+'" data-direction="1" aria-label="下移">↓</button><button type="button" class="outline-action" data-edit-site="'+esc(x.id)+'">编辑</button><button type="button" class="outline-action admin-delete" data-delete-site="'+esc(x.id)+'">删除</button></div></div>').join('')+'</div><button class="outline-action admin-signout" id="signOutBtn">退出管理</button>';
 openModal(isAdmin?"管理中心":"管理员验证",isAdmin?adminPanel:'<p class="modal-copy">此入口仅供站点资料管理员使用。</p><form class="form-stack" id="loginForm"><label>进入管理中心邮箱<input name="email" type="email" required autocomplete="username"></label><label>密码<input name="password" type="password" required autocomplete="current-password"></label><button class="form-submit" id="loginSubmit">进入管理中心</button><p class="modal-copy" id="loginError" role="alert"></p></form>');
 if(isAdmin){
  $("adminCheckinOpen").addEventListener("click",openAdminCheckinManager);
  loadNicknameAudit();
  $("adminSiteSearch").addEventListener("input",e=>{const q=e.target.value.trim().toLowerCase();document.querySelectorAll("#adminSitesList .admin-site-row").forEach(row=>{row.hidden=!row.dataset.adminSearch.toLowerCase().includes(q)})});
  $("adminSiteForm").addEventListener("submit",async e=>{e.preventDefault();const payload=Object.fromEntries(new FormData(e.currentTarget).entries());const nextOrder=(allSites.reduce((m,x)=>Math.max(m,Number(x.sort_order)||0),0)+1);const {error}=await db.from("api_sites").insert({...payload,status:"published",sort_order:nextOrder});if(error){toast("发布失败："+error.message);console.error(error);return}toast("站点名称已新增");await loadSites();loginModal();loadStats()});
  $("signOutBtn").addEventListener("click",async()=>{const {error}=await db.auth.signOut();if(error){toast("退出失败："+error.message);return}isAdmin=false;stopAdminInboxMonitor();closeModal();toast("已退出")});
 }else{
  $("loginForm").addEventListener("submit",async e=>{
   e.preventDefault();const form=e.currentTarget,button=$("loginSubmit"),err=$("loginError"),f=new FormData(form);
   button.disabled=true;button.textContent="正在验证身份…";err.textContent="";
   try{
    const {error}=await db.auth.signInWithPassword({email:String(f.get("email")).trim(),password:String(f.get("password"))});
    if(error){err.textContent="进入管理中心失败："+error.message;return}
    const allowed=await checkAdmin();
    if(!allowed){await db.auth.signOut();err.textContent="账号验证通过，但当前账号尚未获得管理员权限。";return}
    loginModal();
   }catch(ex){err.textContent="验证时发生错误："+(ex?.message||"未知原因");}
   finally{button.disabled=false;button.textContent="进入管理中心"}
  });
 }
}
async function loadNicknameAudit(){
 const host=$("nicknameAuditList");if(!host)return;
 const {data,error}=await db.rpc("admin_mail_nickname_audit");
 if(error){host.innerHTML='<p class="modal-copy">记录读取失败：'+esc(error.message)+'</p>';return}
 if(!data?.length){host.innerHTML='<p class="modal-copy">暂时没有昵称修改记录。</p>';return}
 const grouped=new Map();
 data.forEach(x=>{if(!grouped.has(x.visitor_id))grouped.set(x.visitor_id,[]);grouped.get(x.visitor_id).push(x)});
 host.innerHTML=Array.from(grouped.entries()).map(([visitorId,events])=>{
  const timeline=events.map(x=>{
   const first=!x.old_nickname;
   const change=first?'首次设置昵称：<strong>'+esc(x.new_nickname)+'</strong>':esc(x.old_nickname)+' → <strong>'+esc(x.new_nickname)+'</strong>';
   return '<div class="nickname-audit-event"><span>'+change+'</span><small>'+new Date(x.changed_at).toLocaleString()+'</small></div>';
  }).join('');
  return '<section class="nickname-audit-account"><div class="nickname-audit-account-head"><strong>同一访客</strong><small>身份编号：'+esc(visitorId)+'</small><span>'+events.length+' 条记录</span></div>'+timeline+'</section>';
 }).join('');
}
async function checkAdmin(){
 const checkVersion=++adminCheckVersion;
 try{
  const {data:{user},error:userError}=await db.auth.getUser();
  if(userError)throw userError;
  if(!user){
   if(checkVersion!==adminCheckVersion)return isAdmin;
   isAdmin=false;stopAdminInboxMonitor();document.body.classList.remove("is-admin");return false;
  }
  const {data:adminRow,error:adminError}=await db.from("site_admins").select("user_id").eq("user_id",user.id).maybeSingle();
  if(adminError)throw new Error("管理员权限验证失败："+adminError.message);
  if(checkVersion!==adminCheckVersion)return isAdmin;
  isAdmin=!!adminRow;
  document.body.classList.toggle("is-admin",isAdmin);
  if(isAdmin)startAdminInboxMonitor();else stopAdminInboxMonitor();
  return isAdmin;
 }catch(error){
  if(checkVersion!==adminCheckVersion)return isAdmin;
  isAdmin=false;document.body.classList.remove("is-admin");
  console.error("checkAdmin failed",error);return false;
 }
}
async function renderRecentSectionForRole(admin){
 const section=$("recent");if(!section)return;
 section.hidden=false;
 const heading=section.querySelector(".section-heading h2");
 const sub=section.querySelector(".section-heading p");
 const pill=section.querySelector(".latest-pill");
 const host=$("recentList");
 const footer=section.querySelector(".outline-action");
 if(!admin){
  if(heading)heading.textContent="近期收录";
  if(sub)sub.textContent="RECENTLY ADDED";
  if(pill)pill.innerHTML='最近 <b id="latestCount">0</b> 条';
  if(footer){footer.dataset.target="collection";footer.removeAttribute("data-action");footer.innerHTML='浏览全部站点 <span>→</span>'}
  renderSites(allSites);return;
 }
 if(heading)heading.textContent="蹲站需求";
 if(sub)sub.textContent="SITE REQUESTS";
 if(pill)pill.innerHTML='最近 <b>…</b> 条';
 if(footer){footer.removeAttribute("data-target");footer.dataset.action="admin-requests";footer.innerHTML='管理全部需求 <span>→</span>'}
 if(host)host.innerHTML='<div class="empty-state"><span class="empty-star">✧</span><strong>正在载入寻站需求…</strong></div>';
 const {data,error}=await db.from("site_requests").select("id,site_name,details,contact,status,created_at").neq("status","found").order("created_at",{ascending:false}).limit(10);
 if(error){if(host)host.innerHTML='<div class="empty-state"><strong>暂时无法读取需求</strong><span>'+esc(error.message)+'</span></div>';return}
 const countEl=pill?.querySelector("b");if(countEl)countEl.textContent=String(data?.length||0);
 const labels={pending:"待处理",searching:"寻找中",found:"已找到",unavailable:"暂无法找到"};
 if(!data?.length){if(host)host.innerHTML='<div class="empty-state"><span class="empty-star">✧</span><strong>目前还没有新的寻站需求</strong><span>用户提交的寻站需求会显示在这里。</span></div>';return}
 if(host)host.innerHTML=data.map(row=>'<article class="site-row admin-request-preview"><div class="site-thumb placeholder">◎</div><div class="site-meta"><div class="site-name">'+esc(row.site_name)+'</div><div class="site-desc">'+esc(row.details||"暂无更多介绍")+'</div><div class="collection-links"><span class="collection-flag">'+esc(labels[row.status]||row.status)+'</span></div></div><time class="site-date">'+new Date(row.created_at).toLocaleDateString("zh-CN",{month:"2-digit",day:"2-digit"})+'</time></article>').join("");
}
async function loadAdminSiteRequests(){
 if(!isAdmin)return;
 openModal("提交寻站需求",'<div id="adminSiteRequests" class="admin-submissions"><p class="modal-copy">正在载入需求…</p></div>');
 const host=$("adminSiteRequests");if(!host)return;
 const {data,error}=await db.from("site_requests").select("id,site_name,details,contact,status,created_at").neq("status","found").order("created_at",{ascending:false}).limit(200);
 if(error){host.innerHTML='<p class="modal-copy">暂时无法读取需求：'+esc(error.message)+'</p>';return}
 if(!data?.length){host.innerHTML='<p class="modal-copy">目前还没有收到寻站需求。</p>';return}
 const labels={pending:"待处理",searching:"寻找中",found:"已找到",unavailable:"暂无法找到"};
 host.innerHTML='<div class="admin-list-head"><strong>提交寻站需求</strong><span>共 '+data.length+' 条</span></div>'+data.map(row=>'<article class="admin-submission-card"><div class="admin-submission-head"><strong>'+esc(row.site_name)+'</strong><span>'+esc(labels[row.status]||row.status)+'</span></div><p>'+esc(row.details||"暂无更多介绍")+'</p><p>联系方式：'+esc(row.contact||"未填写")+'</p><small>'+new Date(row.created_at).toLocaleString("zh-CN")+'</small><div class="admin-row-actions"><button type="button" class="outline-action" data-request-status="'+esc(row.id)+'" data-status="searching">寻找中</button><button type="button" class="outline-action" data-request-status="'+esc(row.id)+'" data-status="found">已找到</button><button type="button" class="outline-action admin-delete" data-request-status="'+esc(row.id)+'" data-status="unavailable">暂无法找到</button></div></article>').join('');
}
async function loadAdminSubmissionCount(){
 if(!isAdmin)return;
 const [submissions,requests]=await Promise.all([
  db.from("api_submissions").select("id",{count:"exact",head:true}).eq("status","pending"),
  db.from("site_requests").select("id",{count:"exact",head:true}).in("status",["pending","searching"])
 ]);
 const el=$("adminInboxCount");
 if(submissions.error||requests.error){if(el)el.textContent="收件箱读取失败，请重新登录或刷新";console.error("管理员收件箱计数读取失败",submissions.error,requests.error);return}
 const submissionCount=submissions.count||0,requestCount=requests.count||0;
 if(el)el.textContent="待审投稿 "+submissionCount+" 条 · 蹲站需求 "+requestCount+" 条（每 30 秒自动检查）";
 if(lastAdminSubmissionCount!==null&&submissionCount>lastAdminSubmissionCount)toast("收到新的站点投稿，请查看审核收件箱。");
 if(lastAdminRequestCount!==null&&requestCount>lastAdminRequestCount)toast("收到新的蹲站需求，请查看需求列表。");
 lastAdminSubmissionCount=submissionCount;lastAdminRequestCount=requestCount;
}
function normalizeSubmissionMatch(value){
 let text=String(value??"").normalize("NFKC").trim().toLowerCase();
 text=text.replaceAll("https://","").replaceAll("http://","");
 if(text.startsWith("www."))text=text.slice(4);
 text=text.split("/")[0].split("?")[0].split("#")[0];
 return text.split(" ").join("").split("-").join("").split("_").join("").split(".").join("");
}
function submissionHost(value){
 try{
  let raw=String(value??"").trim();
  if(!raw)return "";
  if(!/^https?:\/\//i.test(raw))raw="https://"+raw;
  return new URL(raw).hostname.toLowerCase().replace(/^www\./,"");
 }catch(error){
  const raw=String(value??"").toLowerCase();
  const match=raw.match(/(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/i);
  return match?match[1].replace(/^www\./,""):"";
 }
}
function submissionAlreadyListed(row){
 const name=normalizeSubmissionMatch(row.name);
 const hosts=[row.website_url,row.endpoint_url].map(submissionHost).filter(Boolean);
 return allSites.find(site=>{
  const siteName=normalizeSubmissionMatch(site.name);
  const siteHosts=[site.website_url,site.endpoint_url].map(submissionHost).filter(Boolean);
  return (name&&siteName===name)||hosts.some(host=>siteHosts.includes(host));
 });
}
async function loadAdminSubmissions(){
 if(!isAdmin)return;
 const host=$("adminSubmissions");if(!host)return;
 host.innerHTML='<p class="modal-copy">正在载入待处理投稿…</p>';
 const {data,error}=await db.from("api_submissions").select("id,name,website_url,endpoint_url,category,description,contact,status,created_at").eq("status","pending").order("created_at",{ascending:false}).limit(200);
 if(error){host.innerHTML='<p class="modal-copy">投稿读取失败：'+esc(error.message)+'</p>';return}
 if(!data?.length){host.innerHTML='<div class="admin-list-head"><strong>待处理投稿</strong><span>0 条</span></div><p class="modal-copy">目前没有待处理投稿。已收录、已拒绝或已标记重复的投稿不会显示在这里。</p>';await loadAdminSubmissionCount();return}
 host.innerHTML='<div class="admin-list-head"><strong>待处理投稿</strong><span>'+data.length+' 条</span></div>'+data.map(row=>{
  const existing=submissionAlreadyListed(row);
  return '<article class="admin-submission-card"><div class="admin-submission-head"><strong>'+esc(row.name)+'</strong><span>'+(existing?'疑似重复（名称或域名相同，邀请码差异已忽略）· 已有站点：'+esc(existing.name):'等待审核')+'</span></div><p>'+esc(visibleSiteDescription(row))+'</p><p>分类：'+esc(row.category||"其他")+'</p><p>网站：<a href="'+esc(row.website_url)+'" target="_blank" rel="noopener">'+esc(row.website_url)+'</a></p><p>API：'+(row.endpoint_url?'<a href="'+esc(row.endpoint_url)+'" target="_blank" rel="noopener">'+esc(row.endpoint_url)+'</a>':'未填写')+'</p><p>联系方式：'+esc(row.contact||"未填写")+'</p><small>'+new Date(row.created_at).toLocaleString("zh-CN")+'</small><div class="admin-row-actions"><button type="button" class="outline-action" data-edit-submission="'+esc(row.id)+'">编辑链接</button><button type="button" class="outline-action" data-approve-submission="'+esc(row.id)+'">审核通过并收录</button><button type="button" class="outline-action" data-mark-already-listed="'+esc(row.id)+'">已在站内收录</button><button type="button" class="outline-action admin-delete" data-reject-submission="'+esc(row.id)+'">不予收录</button></div></article>';
 }).join("");
 await loadAdminSubmissionCount();
}
function simpleModal(title,body){openModal(title,'<div class="modal-copy">'+body+'</div>')}

let mailActiveThread=null,mailPage=null;
function getVisitorMailToken(){
 const key="pear_blossom_visitor_mail_token_v1";
 let token=localStorage.getItem(key);
 if(!token){
  const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);
  token=btoa(Array.from(bytes,b=>String.fromCharCode(b)).join("")).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
  localStorage.setItem(key,token);
 }
 return token;
}
function mailDate(value){try{return new Date(value).toLocaleString("zh-CN",{month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"})}catch{return ""}}
function mailShell(title,subtitle,body){
 return '<div class="mail-page" id="mailPage"><div class="mail-wrap"><header class="mail-top"><button class="mail-back" type="button" data-mail-back aria-label="返回">‹</button><div><h2>'+esc(title)+'</h2><small>'+esc(subtitle)+'</small></div></header>'+body+'</div></div>';
}
async function updateMailUnreadDot(){
 try{
  let unread=0;
  if(isAdmin){
   const {count,error}=await db.from("site_mail_messages").select("id",{count:"exact",head:true}).is("read_at",null).eq("sender_role","visitor");
   if(error)throw error;unread=count||0;
  }else{
   const {data,error}=await db.rpc("visitor_mail_unread_count",{p_token:getVisitorMailToken()});
   if(error)throw error;unread=Number(data)||0;
  }
  const dot=$("mailUnreadDot");if(dot)dot.hidden=!(unread>0);
 }catch(e){console.warn("mail unread count",e)}
}
async function openMailbox(){
 try{
  await checkAdmin();
  mailPage=isAdmin?{user:(await db.auth.getUser()).data.user,admin:true}:{token:getVisitorMailToken(),admin:false};
  await renderMailList();
 }catch(error){toast(error.message||"留言页面暂时无法打开");console.error("mailbox identity",error)}
}
async function renderMailList(){
 if(!mailPage)return;
 mailActiveThread=null;
 const admin=!!mailPage.admin;
 const body='<p class="mail-intro">'+(admin?'这里是梨涡私信收件箱。每位游客的留言与对话彼此隔离，点开即可查看、标记已读、回复或删除。':'这里可以给梨涡提建议、反馈问题，也可以随手写下想说的话。发送时可以选择公开或私密；公开对话的回复也会公开。无需注册或登录，系统会自动保存本设备的访客身份。')+'</p>'+
 (admin?'':'<form class="mail-card mail-form" id="mailNewForm"><label>留言主题<input name="subject" maxlength="100" required placeholder="例如：网站建议 / 想对梨涡说的话"></label><label>留言内容<textarea name="content" maxlength="5000" required placeholder="把想说的话写在这里……"></textarea></label><label>公开昵称<input name="nickname" maxlength="20" minlength="2" required placeholder="设置公开昵称（2–20字）"></label><small class="mail-visibility-hint">昵称全站唯一。首次设置后，7 天内不能修改；此后每满 7 天可修改一次。已发布的历史留言和评论会保留发布时的昵称。</small><label>对话可见范围<select name="visibility" class="mail-visibility"><option value="private">仅自己与梨涡可见（私密）</option><option value="public">公开给所有访客查看</option></select></label><small class="mail-visibility-hint">公开留言会出现在「公开留言」中，所有访客都能阅读和参与讨论。</small><button class="mail-primary" type="submit">发送给梨涡</button></form>')+
 (admin?'':'<div class="mail-tabs" role="tablist"><button type="button" class="mail-tab active" data-mail-tab="mine">我的留言</button><button type="button" class="mail-tab" data-mail-tab="public">公开留言 <span id="mailPublicCount">0</span></button></div>')+
 '<div id="mailThreadList"><div class="mail-empty">正在载入留言……</div></div>';
 $("mailPage")?.remove();
 document.body.insertAdjacentHTML("beforeend",mailShell(admin?"梨涡留言收件箱":"给梨涡留言","PRIVATE MESSAGE · PEAR BLOSSOM",body));
 mailPage.el=$("mailPage");
 if(!admin){const {data:nick}=await db.rpc("visitor_mail_get_nickname",{p_token:mailPage.token});const nickInput=$("mailNewForm")?.querySelector('input[name="nickname"]');if(nickInput&&nick)nickInput.value=nick;}
 $("mailPage").querySelector("[data-mail-back]").addEventListener("click",closeMailbox);
 if(!admin){
  $("mailNewForm").addEventListener("submit",async e=>{
   e.preventDefault();const form=e.currentTarget;const fd=new FormData(form);
   const subject=String(fd.get("subject")||"").trim(),content=String(fd.get("content")||"").trim(),isPublic=String(fd.get("visibility")||"private")==="public",nickname=String(fd.get("nickname")||"").trim();
   if(!subject||!content)return;
   const button=form.querySelector("button");button.disabled=true;button.textContent="发送中…";
   if(isPublic){const {error:nickError}=await db.rpc("visitor_mail_set_nickname",{p_token:mailPage.token,p_nickname:nickname});if(nickError){button.disabled=false;button.textContent="发送给梨涡";toast("昵称设置失败："+nickError.message);return}}
   const {data:threadId,error}=await db.rpc("visitor_mail_create",{p_token:mailPage.token,p_subject:subject,p_content:content,p_is_public:isPublic});
   if(error){button.disabled=false;button.textContent="发送给梨涡";toast("创建留言失败："+error.message);return}
   toast("已发送给梨涡");await renderMailList();updateMailUnreadDot();
  });
 }
 await loadMailThreads();
}
async function loadMailThreads(){
 const host=$("mailThreadList");if(!host||!mailPage)return;
 let threads=[];
 if(mailPage.admin){
  const {data,error}=await db.from("site_mail_threads").select("id,owner_id,subject,created_at,updated_at,is_public").order("updated_at",{ascending:false}).limit(300);
  if(error){host.innerHTML='<div class="mail-empty">读取留言失败：'+esc(error.message)+'</div>';return}
  threads=data||[];
  if(threads.length){
   const ids=threads.map(t=>t.id);
   const {data:messages,error:messageError}=await db.from("site_mail_messages").select("thread_id,sender_role,read_at,content,created_at").in("thread_id",ids).order("created_at",{ascending:false});
   if(messageError){host.innerHTML='<div class="mail-empty">读取留言内容失败：'+esc(messageError.message)+'</div>';return}
   const latest=new Map(),unread=new Map();
   (messages||[]).forEach(m=>{if(!latest.has(m.thread_id))latest.set(m.thread_id,m);if(!m.read_at&&m.sender_role==="visitor")unread.set(m.thread_id,(unread.get(m.thread_id)||0)+1)});
   threads=threads.map(t=>({...t,last:latest.get(t.id),unread:unread.get(t.id)||0,is_owner:true}));
  }
 }else{
  const {data,error}=await db.rpc("visitor_mail_list",{p_token:mailPage.token});
  if(error){host.innerHTML='<div class="mail-empty">读取留言失败：'+esc(error.message)+'</div>';return}
  threads=(data||[]).map(t=>({id:t.thread_id,subject:t.subject,updated_at:t.updated_at,last:{content:t.last_content},unread:Number(t.unread_count)||0,adminRead:!!t.last_visitor_read_at,is_public:!!t.is_public,is_owner:!!t.is_owner}));
  mailPage.threads=threads;mailPage.listMode=mailPage.listMode||"mine";
  const pubCount=$("mailPublicCount");if(pubCount)pubCount.textContent=String(threads.filter(t=>t.is_public).length);
  $("mailPage").querySelectorAll("[data-mail-tab]").forEach(tab=>tab.addEventListener("click",()=>{mailPage.listMode=tab.dataset.mailTab;$("mailPage").querySelectorAll("[data-mail-tab]").forEach(x=>x.classList.toggle("active",x===tab));renderVisitorMailThreads(mailPage.listMode)}));
  renderVisitorMailThreads(mailPage.listMode);return;
 }
 if(mailPage.admin){if(!threads.length){host.innerHTML='<div class="mail-empty">✧<br>'+(mailPage.admin?'暂时还没有收到留言。':'还没有留言记录。<br>上方可以写下第一条想对梨涡说的话。')+'</div>';return}
 host.innerHTML=threads.map(t=>{
  const n=t.unread||0;
  return '<button type="button" class="mail-card" data-mail-open="'+esc(t.id)+'" style="width:100%;text-align:left;color:inherit;cursor:pointer"><div class="mail-card-head"><strong>'+esc(t.subject)+'</strong><span class="mail-status">'+(t.is_public?'公开':'私密')+'</span><span class="mail-status '+(n?'mail-unread':'')+'">'+(mailPage.admin?(n?'未读 '+n:'已读'):(n?'梨涡有新回信':(t.adminRead?'梨涡已读':'等待梨涡阅读')))+'</span></div><p>'+esc(t.last?t.last.content.slice(0,110):'暂无内容')+'</p><small>'+(mailPage.admin?'访客留言':'最近更新')+' · '+mailDate(t.updated_at)+'</small></button>';
 }).join("");
 host.querySelectorAll("[data-mail-open]").forEach(btn=>btn.addEventListener("click",()=>openMailThread(btn.dataset.mailOpen)));
 await updateMailUnreadDot();}
async function renderVisitorMailThreads(mode){
 const host=$("mailThreadList");if(!host||!mailPage)return;
 const all=mailPage.threads||[];
 const threads=mode==="public"?all.filter(t=>t.is_public):all.filter(t=>t.is_owner);
 if(!threads.length){host.innerHTML='<div class="mail-empty">✧<br>'+(mode==="public"?"暂时还没有公开留言。<br>成为第一个公开分享想法的人吧。":"你还没有留言记录。<br>上方可以写下第一条想对梨涡说的话。")+'</div>';return}
 host.innerHTML=threads.map(t=>{const n=t.unread||0;const status=t.is_owner?(n?"梨涡有新回信":(t.adminRead?"梨涡已读":"等待梨涡阅读")):"公开讨论";return '<button type="button" class="mail-card" data-mail-open="'+esc(t.id)+'" style="width:100%;text-align:left;color:inherit;cursor:pointer"><div class="mail-card-head"><strong>'+esc(t.subject)+'</strong><span class="mail-status">'+(t.is_public?"公开":"私密")+'</span><span class="mail-status '+(n?"mail-unread":"")+'">'+status+'</span></div><p>'+esc(t.last?t.last.content.slice(0,110):"暂无内容")+'</p><small>'+(t.is_owner?"我的留言":"访客公开讨论")+' · '+mailDate(t.updated_at)+'</small></button>'}).join("");
 host.querySelectorAll("[data-mail-open]").forEach(btn=>btn.addEventListener("click",()=>openMailThread(btn.dataset.mailOpen)));
}
 await updateMailUnreadDot();
}
async function openMailThread(threadId){
 if(!mailPage)return;
 let thread,messages=[];
 if(mailPage.admin){
  const {data,error}=await db.from("site_mail_threads").select("id,owner_id,subject,created_at,is_public").eq("id",threadId).single();
  if(error||!data){toast("无法读取这条留言："+(error?.message||"记录不存在"));return}
  thread=data;thread.is_owner=true;
  const {data:rows,error:msgError}=await db.from("site_mail_messages").select("id,thread_id,sender_id,sender_role,sender_nickname,content,read_at,created_at").eq("thread_id",threadId).order("created_at",{ascending:true});
  if(msgError){toast("读取对话失败："+msgError.message);return}
  messages=rows||[];
  const incoming=messages.filter(m=>!m.read_at&&m.sender_role==="visitor");
  if(incoming.length){
   const ids=incoming.map(m=>m.id);
   const {error:readError}=await db.from("site_mail_messages").update({read_at:new Date().toISOString()}).in("id",ids);
   if(readError)console.warn("mark mail read",readError);
   else incoming.forEach(m=>m.read_at=new Date().toISOString());
  }
 }else{
  const {data,error}=await db.rpc("visitor_mail_get_messages",{p_token:mailPage.token,p_thread_id:threadId});
  if(error||!data?.length){toast("无法读取这条留言："+(error?.message||"记录不存在"));return}
  messages=data;thread={id:threadId,subject:data[0].subject,is_public:!!data[0].is_public,is_owner:!!data[0].is_owner};
 }
 mailActiveThread=thread;
 const history=messages.map(m=>{
  const mine=!!m.is_mine;
  const who=m.sender_role==='admin'?'梨涡':(m.sender_role==='system'?'系统':(m.sender_nickname||(mine?'你':'访客')));
  const receipt=m.sender_role==='admin'?(thread.is_owner?(m.read_at?' · 你已读':' · 未读'):''):(m.sender_role==='visitor'?(m.read_at?' · 梨涡已读':' · 梨涡未读'):'');
  const canDelete=mailPage.admin||(thread.is_public&&mine&&m.sender_role==='visitor');
  if(m.sender_role==='system')return '<article class="mail-message system"><small>'+mailDate(m.created_at)+'</small><p>'+esc(m.content)+'</p></article>';
  return '<article class="mail-message '+(m.sender_role==='admin'?'admin':'visitor')+(mine?' mine':'')+'"><div class="mail-message-meta"><small>'+esc(who)+' · '+mailDate(m.created_at)+receipt+'</small>'+(canDelete?'<button type="button" class="mail-message-delete" data-mail-delete="'+esc(m.id)+'">删除</button>':'')+'</div><p>'+esc(m.content)+'</p></article>'
 }).join("");
 const canReply=!!mailPage.admin||!!thread.is_owner||!!thread.is_public;
 const visibilityLabel=thread.is_public?'公开对话 · 所有访客均可阅读':'私密对话 · 仅你与梨涡可见';
 const visibilityControl=(!mailPage.admin&&thread.is_owner)?'<form class="mail-card mail-form mail-visibility-edit" id="mailVisibilityForm"><label>修改这条对话的可见范围<select name="visibility" class="mail-visibility"><option value="private" '+(!thread.is_public?'selected':'')+'>私密 · 仅自己与梨涡可见</option><option value="public" '+(thread.is_public?'selected':'')+'>公开 · 所有访客可查看和评论</option></select></label><small class="mail-visibility-hint">修改后立即生效。改为私密后，其他游客将无法再查看整段对话；改为公开后，历史留言和回复也会一并公开。</small><button class="mail-primary" type="submit">保存可见范围</button></form>':'';
 const body='<div class="mail-card"><div class="mail-card-head"><strong>'+esc(thread.subject)+'</strong><span class="mail-status">'+(thread.is_public?'公开':'私密')+'</span></div><small>'+(mailPage.admin?visibilityLabel:(thread.is_public?(thread.is_owner?'公开对话 · 梨涡的回复也会公开':'公开展示 · 你可以阅读，但不能代发起者回复'):'仅你与梨涡可见'))+'</small></div>'+visibilityControl+'<div id="mailHistory">'+(history||'<div class="mail-empty">暂无消息</div>')+'</div>'+
 (canReply?'<form class="mail-card mail-form" id="mailReplyForm">'+(!mailPage.admin&&thread.is_public?'<label>公开昵称<input name="nickname" maxlength="20" minlength="2" required placeholder="设置公开昵称（2–20字）"></label><small class="mail-visibility-hint">7 天内不能再次修改昵称；历史评论昵称不会随之变化。</small>':'')+'<label>'+(mailPage.admin?'梨涡回复':(thread.is_owner?'继续留言':'参与公开讨论'))+'<textarea name="content" maxlength="5000" required placeholder="'+(mailPage.admin?'写下给对方的回复……':(thread.is_owner?'继续写下你的留言……':'在这里发表公开评论……'))+'"></textarea></label><button class="mail-primary" type="submit">'+(mailPage.admin?'发送回信':(thread.is_owner?'发送给梨涡':'发布评论'))+'</button></form>':'<div class="mail-card"><small>这是私密对话，仅发起者与梨涡可以查看和回复。</small></div>')+
 (mailPage.admin?'<div class="mail-actions"><button class="mail-danger" type="button" id="mailDeleteThread">删除整条留言</button></div>':'');
 $("mailPage").innerHTML=mailShell("留言详情","PRIVATE CONVERSATION",body);
 if(!mailPage.admin&&thread.is_public){const {data:nick}=await db.rpc("visitor_mail_get_nickname",{p_token:mailPage.token});const nickInput=$("mailReplyForm")?.querySelector('input[name="nickname"]');if(nickInput&&nick)nickInput.value=nick;}
 $("mailPage").querySelector("[data-mail-back]").addEventListener("click",renderMailList);
 if(!mailPage.admin&&thread.is_owner){
  $("mailVisibilityForm").addEventListener("submit",async e=>{
   e.preventDefault();const form=e.currentTarget;const button=form.querySelector("button");
   const isPublic=new FormData(form).get("visibility")==="public";
   button.disabled=true;button.textContent="保存中…";
   const {error}=await db.rpc("visitor_mail_set_visibility",{p_token:mailPage.token,p_thread_id:threadId,p_is_public:isPublic});
   if(error){button.disabled=false;button.textContent="保存可见范围";toast("修改失败："+error.message);return}
   toast(isPublic?"这条对话已设为公开":"这条对话已设为私密");
   await openMailThread(threadId);
  });
 }
 if(canReply)$("mailReplyForm").addEventListener("submit",async e=>{
  e.preventDefault();const form=e.currentTarget,fd=new FormData(form),content=String(fd.get("content")||"").trim(),nickname=String(fd.get("nickname")||"").trim();if(!content)return;
  const button=form.querySelector("button");button.disabled=true;button.textContent="发送中…";
  let error;
  if(!mailPage.admin&&thread.is_public){const {error:nickError}=await db.rpc("visitor_mail_set_nickname",{p_token:mailPage.token,p_nickname:nickname});if(nickError){button.disabled=false;button.textContent=thread.is_owner?"发送给梨涡":"发布评论";toast("昵称设置失败："+nickError.message);return}}
  if(mailPage.admin){
   ({error}=await db.from("site_mail_messages").insert({thread_id:threadId,sender_id:mailPage.user.id,sender_role:"admin",content}));
  }else if(thread.is_owner){
   ({error}=await db.rpc("visitor_mail_reply",{p_token:mailPage.token,p_thread_id:threadId,p_content:content}));
  }else{
   ({error}=await db.rpc("visitor_mail_public_comment",{p_token:mailPage.token,p_thread_id:threadId,p_content:content}));
  }
  if(error){button.disabled=false;button.textContent=mailPage.admin?"发送回信":(thread.is_owner?"发送给梨涡":"发布评论");toast("发送失败："+error.message);return}
  toast(mailPage.admin?"回信已发送":(thread.is_owner?"回信已发送给梨涡":"评论已公开发布"));await openMailThread(threadId);updateMailUnreadDot();
 });
 $("mailHistory").querySelectorAll("[data-mail-delete]").forEach(btn=>btn.addEventListener("click",async()=>{
  if(!window.confirm("确定删除这条消息吗？删除后会留下删除提示。"))return;
  btn.disabled=true;btn.textContent="删除中…";
  const args=mailPage.admin?{p_message_id:btn.dataset.mailDelete}:{p_token:mailPage.token,p_message_id:btn.dataset.mailDelete};
  const {error}=await db.rpc(mailPage.admin?"admin_mail_delete_message":"visitor_mail_delete_message",args);
  if(error){btn.disabled=false;btn.textContent="删除";toast("删除失败："+error.message);return}
  toast("消息已删除");await openMailThread(threadId);
 }));
 if(mailPage.admin){
  $("mailDeleteThread").addEventListener("click",async()=>{
   if(!window.confirm("确定删除这条留言及其全部对话记录吗？此操作不可撤销。"))return;
   const button=$("mailDeleteThread");button.disabled=true;button.textContent="删除中…";
   const {error}=await db.from("site_mail_threads").delete().eq("id",threadId);
   if(error){button.disabled=false;button.textContent="删除整条留言";toast("删除失败："+error.message);return}
   toast("留言已删除");await renderMailList();updateMailUnreadDot();
  });
 }
 await updateMailUnreadDot();
}
function closeMailbox(){
 $("mailPage")?.remove();mailPage=null;mailActiveThread=null;
}


/* 梨涡庭院氛围乐：Web Audio 原创五声音阶循环，无外部音源依赖 */
function initGardenMusic(){
 const button=$("gardenMusicToggle"),panel=$("gardenMusicPanel"),slider=$("gardenMusicVolume");
 if(!button||!panel||!slider)return;
 let audio=null,master=null,playing=false,step=0,timer=null;
 let savedVolume=null;try{savedVolume=localStorage.getItem("liwo-music-volume")}catch(e){}
 let volume=Number(savedVolume);
 if(!Number.isFinite(volume))volume=.14;
 volume=Math.max(0,Math.min(.35,volume));
 slider.value=String(Math.round(volume*100));
 const scale=[293.66,349.23,392,440,523.25,587.33,659.25,783.99];
 const low=[146.83,174.61,196,220];
 function tone(freq,start,duration,gain,type="sine",decay=.9){
  const osc=audio.createOscillator(),amp=audio.createGain();
  osc.type=type;osc.frequency.setValueAtTime(freq,start);
  amp.gain.setValueAtTime(.0001,start);
  amp.gain.exponentialRampToValueAtTime(Math.max(.0002,gain),start+.035);
  amp.gain.exponentialRampToValueAtTime(.0001,start+duration*decay);
  osc.connect(amp);amp.connect(master);osc.start(start);osc.stop(start+duration+.04);
 }
 function phrase(){
  if(!playing||!audio)return;
  const now=audio.currentTime+.08;
  const notes=[4,2,1,3,5,4,2,0,3,2,5,6,4,2,1,3];
  const idx=notes[step%notes.length];
  tone(scale[idx],now,2.5,.10,"triangle",.94);
  if(step%4===0){
   tone(low[(step/4|0)%low.length],now,5,.035,"sine",.98);
   tone(scale[(idx+3)%scale.length]*2,now+.16,2.8,.018,"sine",.95);
  }
  if(step%8===4)tone(scale[(idx+2)%scale.length]*.5,now+.05,3.8,.025,"sine",.98);
  step++;timer=setTimeout(phrase,1550);
 }
 function paint(){
  button.textContent=playing?"♫":"♪";
  button.setAttribute("aria-label",playing?"暂停庭院音乐":"播放庭院音乐");
  button.classList.toggle("is-playing",playing);
  $("gardenMusicState").textContent=playing?"正在播放 · 庭院清音":"轻触开启庭院清音";
 }
 async function start(){
  const Ctx=window.AudioContext||window.webkitAudioContext;
  if(!Ctx){toast("当前浏览器不支持背景音乐");return}
  if(!audio){audio=new Ctx();master=audio.createGain();master.gain.value=volume;master.connect(audio.destination)}
  if(audio.state==="suspended")await audio.resume();
  if(playing)return;
  playing=true;phrase();paint();
 }
 function stop(){playing=false;clearTimeout(timer);paint()}
 button.addEventListener("click",async()=>{panel.hidden=false;if(playing)stop();else await start()});
 slider.addEventListener("input",()=>{
  volume=Number(slider.value)/100;
  try{localStorage.setItem("liwo-music-volume",String(volume))}catch(e){}
  if(master)master.gain.setTargetAtTime(volume,audio.currentTime,.08);
 });
 $("gardenMusicClose").addEventListener("click",()=>{panel.hidden=true});
 document.addEventListener("visibilitychange",()=>{if(document.hidden&&playing&&audio)audio.suspend();else if(!document.hidden&&playing&&audio)audio.resume()});
 paint();
}


/* Site ratings, reviews and Q&A share the existing visitor identity and nickname. */
async function ensureSiteNickname(){
 const token=getVisitorMailToken();
 const {data,error}=await db.rpc("visitor_mail_get_nickname",{p_token:token});
 if(error)throw error;
 if(data)return data;
 return await new Promise((resolve,reject)=>{
  openModal("先设置游客昵称",'<p class="modal-copy">发布评分、评价、提问或回答前，需要先设置昵称。这里沿用「给梨涡留言」的游客昵称和每 7 天修改一次规则。</p><form class="form-stack" id="siteNicknameForm"><label>游客昵称<input name="nickname" minlength="2" maxlength="20" required placeholder="2–20 个字符"></label><button class="form-submit" type="submit">设置昵称并继续</button></form>');
  $("siteNicknameForm").addEventListener("submit",async e=>{
   e.preventDefault();const form=e.currentTarget,button=form.querySelector("button");
   button.disabled=true;button.textContent="设置中…";
   const nickname=String(new FormData(form).get("nickname")||"").trim();
   const {error:setError}=await db.rpc("visitor_mail_set_nickname",{p_token:token,p_nickname:nickname});
   if(setError){button.disabled=false;button.textContent="设置昵称并继续";toast("昵称设置失败："+setError.message);return}
   closeModal();resolve(nickname);toast("昵称已设置");
  });
 });
}
function renderSiteFeedbackRows(rows){
 if(!rows.length)return '<div class="site-feedback-empty">还没有评价或讨论，来写下第一条吧。</div>';
 const replies=new Map();rows.filter(x=>x.parent_id).forEach(x=>{if(!replies.has(x.parent_id))replies.set(x.parent_id,[]);replies.get(x.parent_id).push(x)});
 const roots=rows.filter(x=>!x.parent_id);
 const label={review:"评价",question:"提问",answer:"回答"};
 return roots.map(root=>'<article class="site-feedback-item"><div class="site-feedback-meta"><strong>'+esc(root.nickname)+'</strong><span>'+label[root.feedback_type]+'</span><time>'+mailDate(root.created_at)+'</time></div><p>'+esc(root.content)+'</p><button type="button" class="site-feedback-reply" data-feedback-reply="'+esc(root.id)+'">回答 / 回复</button><div class="site-feedback-replies">'+(replies.get(root.id)||[]).map(reply=>'<div class="site-feedback-reply-item"><div class="site-feedback-meta"><strong>'+esc(reply.nickname)+'</strong><span>'+label[reply.feedback_type]+'</span><time>'+mailDate(reply.created_at)+'</time></div><p>'+esc(reply.content)+'</p></div>').join("")+'</div></article>').join("");
}
async function refreshSiteFeedback(siteId){
 const [ratings,feedback]=await Promise.all([
  db.from("api_site_ratings").select("rating_10").eq("site_id",siteId),
  db.from("api_site_feedback").select("id,site_id,parent_id,nickname,feedback_type,content,created_at").eq("site_id",siteId).order("created_at",{ascending:true}).limit(300)
 ]);
 if(ratings.error)throw ratings.error;if(feedback.error)throw feedback.error;
 const scores=ratings.data||[],avg=scores.length?scores.reduce((n,x)=>n+Number(x.rating_10),0)/scores.length:0;
 const stats=$("siteRatingStats");
 if(stats)stats.innerHTML='<strong>'+avg.toFixed(1)+'/10</strong><span class="site-stars">'+(avg/2).toFixed(1)+' / 5 星</span><small>'+scores.length+' 人评分</small>';
 const list=$("siteFeedbackList");if(list){list.dataset.siteId=siteId;list.innerHTML=renderSiteFeedbackRows(feedback.data||[]);}
}
async function openSiteFeedback(siteId){
 const row=allSites.find(x=>String(x.id)===String(siteId));if(!row)return;
 const existing=$("siteFeedbackPage");if(existing)existing.remove();
 const page=document.createElement("section");page.id="siteFeedbackPage";page.className="site-feedback-page";page.setAttribute("aria-label",row.name+"评分与讨论");
 page.innerHTML='<header class="site-feedback-page-head"><button type="button" class="site-feedback-back" id="siteFeedbackBack" aria-label="返回站点合集"><span aria-hidden="true">←</span> 返回</button><div class="site-feedback-page-brand">LIWO · API COLLECTION</div><span class="site-feedback-head-spacer"></span></header><main class="site-feedback-page-main"><div class="site-feedback-page-kicker">SITE REVIEW & DISCUSSION</div><h1>'+esc(row.name)+'</h1><p class="site-feedback-page-intro">评分、使用评价与问题讨论</p><div class="site-feedback-panel"><section class="site-feedback-section"><h2>站点评分</h2><div class="site-rating-stats" id="siteRatingStats">正在读取评分…</div><form class="site-feedback-form site-rating-form" id="siteRatingForm"><label>给这个站点打几颗星？</label><div class="star-rating-picker" role="radiogroup" aria-label="选择一到五颗星">'+Array.from({length:5},(_,i)=>'<button type="button" class="rating-star" data-star-value="'+(i+1)+'" role="radio" aria-checked="false" aria-label="'+(i+1)+' 颗星">★</button>').join("")+'</div><input type="hidden" name="rating" value="0"><div class="star-rating-hint" id="starRatingHint">请选择 1–5 颗星</div><button type="submit" class="form-submit" disabled>提交评分</button></form></section><section class="site-feedback-section"><h2>分享使用体验</h2><form class="site-feedback-form" id="siteReviewForm"><label>写一条评价<textarea name="content" maxlength="2000" required placeholder="分享使用体验、优点或需要改进的地方"></textarea></label><button type="submit" class="form-submit">发布评价</button></form></section><section class="site-feedback-section"><h2>提出问题</h2><form class="site-feedback-form" id="siteQuestionForm"><label>有什么想了解的？<textarea name="content" maxlength="2000" required placeholder="写下你在使用过程中遇到的问题"></textarea></label><button type="submit" class="form-submit">发布提问</button></form></section><section class="site-feedback-section"><h2>评价与讨论</h2><div id="siteFeedbackList" class="site-feedback-list">正在读取讨论…</div></section></div></main>';
 document.body.appendChild(page);document.body.classList.add("feedback-page-open");
 history.pushState({siteFeedback:String(siteId)},"","#site-"+encodeURIComponent(siteId));
 $("siteFeedbackBack").addEventListener("click",()=>{if(history.state&&history.state.siteFeedback)history.back();else closeSiteFeedbackPage()});
 try{await refreshSiteFeedback(siteId)}catch(error){console.error(error);$("siteFeedbackList").textContent="暂时无法读取评价与讨论："+error.message}
 const ratingForm=$("siteRatingForm"),ratingChoice=ratingForm.querySelector('[name="rating"]'),ratingButtons=[...ratingForm.querySelectorAll("[data-star-value]")],ratingHint=$("starRatingHint"),ratingSubmit=ratingForm.querySelector('button[type="submit"]');
 const paintStars=value=>{ratingButtons.forEach(btn=>{const active=Number(btn.dataset.starValue)<=value;btn.classList.toggle("selected",active);btn.setAttribute("aria-checked",String(Number(btn.dataset.starValue)===value))});ratingHint.textContent=value?value+" 颗星 · "+(value*2)+" 分":"请选择 1–5 颗星";ratingSubmit.disabled=!value};
 ratingButtons.forEach(btn=>btn.addEventListener("click",()=>{ratingChoice.value=btn.dataset.starValue;paintStars(Number(ratingChoice.value))}));
 $("siteRatingForm").addEventListener("submit",async e=>{
  e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]');button.disabled=true;
  try{await ensureSiteNickname();const values=new FormData(form),rating=Number(values.get("rating"))*2;if(rating<2||rating>10)throw new Error("请先选择星级");const {error}=await db.rpc("visitor_site_rate",{p_token:getVisitorMailToken(),p_site_id:siteId,p_rating_10:rating});if(error)throw error;toast("评分已提交");await refreshSiteFeedback(siteId);await loadSiteRatingSummaries();renderCollection();renderSites(allSites)}
  catch(error){toast(error.message||"评分失败")}finally{button.disabled=false}
 });
 $("siteReviewForm").addEventListener("submit",e=>submitSiteFeedbackForm(e,siteId,"review",null));
 $("siteQuestionForm").addEventListener("submit",e=>submitSiteFeedbackForm(e,siteId,"question",null));
}
function closeSiteFeedbackPage(){const page=$("siteFeedbackPage");if(page)page.remove();document.body.classList.remove("feedback-page-open");if(location.hash.startsWith("#site-"))history.replaceState(null,"",location.pathname+location.search)}
window.addEventListener("popstate",()=>{if($("siteFeedbackPage"))closeSiteFeedbackPage()});
async function submitSiteFeedbackForm(e,siteId,type,parentId){
 e.preventDefault();const form=e.currentTarget,button=form.querySelector("button"),content=String(new FormData(form).get("content")||"").trim();if(!content)return;
 button.disabled=true;button.textContent="发布中…";
 try{await ensureSiteNickname();const {error}=await db.rpc("visitor_site_feedback",{p_token:getVisitorMailToken(),p_site_id:siteId,p_feedback_type:type,p_content:content,p_parent_id:parentId});if(error)throw error;form.reset();toast(type==="question"?"问题已发布":"内容已发布");await refreshSiteFeedback(siteId)}
 catch(error){toast(error.message||"发布失败")}finally{button.disabled=false;button.textContent=type==="question"?"发布提问":type==="review"?"发布评价":"提交回复"}
}

document.addEventListener("click",async e=>{ const siteFeedbackButton=e.target.closest("[data-site-feedback]");
 if(siteFeedbackButton){e.preventDefault();openSiteFeedback(siteFeedbackButton.dataset.siteFeedback);return}
 const feedbackReply=e.target.closest("[data-feedback-reply]");
 if(feedbackReply){
  const item=feedbackReply.closest(".site-feedback-item");if(!item)return;
  if(item.querySelector(".site-feedback-inline-form"))return;
  const form=document.createElement("form");form.className="site-feedback-form site-feedback-inline-form";
  form.innerHTML='<label>回复内容<textarea name="content" maxlength="2000" required placeholder="写下你的回答或补充"></textarea></label><button type="submit" class="form-submit">提交回复</button>';
  item.appendChild(form);
  form.addEventListener("submit",ev=>submitSiteFeedbackForm(ev,$("siteFeedbackList")?.dataset.siteId,"answer",feedbackReply.dataset.feedbackReply));
  return
 }
 
  const copyButton=e.target.closest("[data-copy-url]");
  if(copyButton){e.preventDefault();e.stopPropagation();await copyUrlToClipboard(copyButton.dataset.copyUrl);return}
 const editSubmission=e.target.closest("[data-edit-submission]");
 if(editSubmission&&isAdmin){
  const {data:row,error}=await db.from("api_submissions").select("id,name,website_url,endpoint_url,status").eq("id",editSubmission.dataset.editSubmission).single();
  if(error||!row){toast("读取投稿失败："+(error?.message||"记录不存在"));return}
  if(row.status&&row.status!=="pending"){toast("只能修改等待审核投稿");return}
  const website=window.prompt("修改站点名称官网链接：",row.website_url||"");
  if(website===null)return;
  const endpoint=window.prompt("编辑接口链接（可留空）：",row.endpoint_url||"");
  if(endpoint===null)return;
  const validUrl=v=>!v||/^https?:\/\//i.test(v.trim());
  if(!validUrl(website)||!validUrl(endpoint)){toast("链接需以 http:// 或 https:// 开头");return}
  editSubmission.disabled=true;editSubmission.textContent="保存中…";
  const {error:saveError}=await db.from("api_submissions").update({website_url:website.trim(),endpoint_url:endpoint.trim()}).eq("id",row.id).eq("status","pending");
  if(saveError){editSubmission.disabled=false;editSubmission.textContent="编辑链接";toast("修改未能保存："+saveError.message);return}
  toast("链接已更新，审核收录时将采用最新资料。");await loadAdminSubmissions();return;
 }
  const requestStatus=e.target.closest("[data-request-status]");
 if(requestStatus&&isAdmin){
  const status=requestStatus.dataset.status;
  const labels={searching:"寻找中",found:"已找到",unavailable:"暂无法找到"};
  if(!window.confirm("确认将此寻站需求更新为「"+labels[status]+"」？"))return;
  requestStatus.disabled=true;
  const {error}=await db.from("site_requests").update({status,reviewed_at:new Date().toISOString()}).eq("id",requestStatus.dataset.requestStatus);
  if(error){requestStatus.disabled=false;toast("更新失败："+error.message);return}
  toast("需求进度已更新");await loadAdminSiteRequests();return;
 }
  const approve=e.target.closest("[data-approve-submission]");
 if(approve&&isAdmin){
  const {data:row,error:readError}=await db.from("api_submissions").select("*").eq("id",approve.dataset.approveSubmission).single();
  if(readError||!row){toast("读取投稿失败："+(readError?.message||"记录不存在"));return}
  if(row.status!=="pending"){toast("此投稿已完成处理");await loadAdminSubmissions();return}
  approve.disabled=true;approve.textContent="正在收录…";
  const {error:insertError}=await db.from("api_sites").insert({name:row.name,website_url:row.website_url,endpoint_url:row.endpoint_url||"",category:row.category||"其他",description:row.description||"",icon_url:"",status:"published",sort_order:allSites.length+1});
  if(insertError){approve.disabled=false;approve.textContent="审核通过并收录";toast("收录失败："+insertError.message);return}
  const {error:updateError}=await db.from("api_submissions").update({status:"approved",reviewed_at:new Date().toISOString()}).eq("id",row.id);
  if(updateError){toast("站点名称已发布，但投稿状态更新失败："+updateError.message);return}
  toast("审核完成，站点已成功发布。");await loadSites();await loadAdminSubmissions();loadStats();return;
 }
 const alreadyListed=e.target.closest("[data-mark-already-listed]");
 if(alreadyListed&&isAdmin){
  if(!window.confirm("确认将这条投稿标记为「已在站内收录」？这只会关闭审核项，不会新增或删除站点。"))return;
  alreadyListed.disabled=true;alreadyListed.textContent="处理中…";
  const {error}=await db.from("api_submissions").update({status:"already_listed",reviewed_at:new Date().toISOString()}).eq("id",alreadyListed.dataset.markAlreadyListed).eq("status","pending");
  if(error){alreadyListed.disabled=false;alreadyListed.textContent="已在站内收录";toast("标记失败："+error.message);return}
  toast("已标记为站内已有，该投稿已从待审核列表移除。");
  await loadAdminSubmissions();await loadAdminSubmissionCount();return;
 }
 const reject=e.target.closest("[data-reject-submission]");
 if(reject&&isAdmin){
  if(!window.confirm("确定不予收录这条投稿吗？"))return;
  reject.disabled=true;const {error}=await db.from("api_submissions").update({status:"rejected",reviewed_at:new Date().toISOString()}).eq("id",reject.dataset.rejectSubmission);
  if(error){reject.disabled=false;toast("操作失败："+error.message);return}
  toast("未通过投稿");await loadAdminSubmissions();return;
 }
 const remove=e.target.closest("[data-delete-site]");
 if(remove&&isAdmin){
  const row=allSites.find(x=>String(x.id)===remove.dataset.deleteSite);
  if(!row)return;
  const confirmed=window.confirm('确定永久删除「'+row.name+'」吗？此操作不可撤销，关联的站点名称更新记录也会一并删除。');
  if(!confirmed)return;
  remove.disabled=true;remove.textContent="删除中…";
  const {error}=await db.from("api_sites").delete().eq("id",row.id);
  if(error){remove.disabled=false;remove.textContent="删除";toast("删除失败："+error.message);console.error("删除站点名称失败：",error);return}
  toast("已删除站点名称："+row.name);
  await loadSites();loadStats();loginModal();return;
 }
 const move=e.target.closest("[data-move-site]");
 if(move&&isAdmin){
  const ordered=allSites.slice().sort((a,b)=>(Number(a.sort_order)||999999)-(Number(b.sort_order)||999999));
  const i=ordered.findIndex(x=>String(x.id)===move.dataset.moveSite),j=i+Number(move.dataset.direction);
  if(i<0||j<0||j>=ordered.length)return;
  const first=ordered[i],second=ordered[j],firstOrder=Number(first.sort_order)||i+1,secondOrder=Number(second.sort_order)||j+1;
  const results=await Promise.all([
   db.from("api_sites").update({sort_order:secondOrder}).eq("id",first.id),
   db.from("api_sites").update({sort_order:firstOrder}).eq("id",second.id)
  ]);
  const failed=results.find(x=>x.error);if(failed){toast("排序失败："+failed.error.message);return}
  toast("站点名称顺序已调整");await loadSites();loginModal();return;
 }
 const edit=e.target.closest("[data-edit-site]");
 if(edit&&isAdmin){
  const row=allSites.find(x=>String(x.id)===edit.dataset.editSite);if(!row)return;
  const val=k=>esc(row[k]||"");
  openModal("编辑站点资料名称",'<p class="modal-copy">修改后会直接更新已发布站点。</p><form class="form-stack" id="editSiteForm"><input type="hidden" name="id" value="'+val("id")+'"><label>站点名称<input name="name" required maxlength="100" value="'+val("name")+'"></label><label>官网地址<input name="website_url" type="url" required value="'+val("website_url")+'"></label><label>接口地址<input name="endpoint_url" type="url" value="'+val("endpoint_url")+'"></label><label>分类<input name="category" maxlength="60" value="'+val("category")+'"></label><label>站点简介<textarea name="description" maxlength="500">'+val("description")+'</textarea></label><label>缩略图官网地址<input name="icon_url" type="url" value="'+val("icon_url")+'"></label><button class="form-submit">保存修改</button></form>');
  $("editSiteForm").addEventListener("submit",async ev=>{ev.preventDefault();const f=Object.fromEntries(new FormData(ev.currentTarget).entries());const id=f.id;delete f.id;const {error}=await db.from("api_sites").update(f).eq("id",id);if(error){toast("保存失败："+error.message);console.error(error);return}toast("站点资料已更新");await loadSites();loginModal()});
  return;
 }
 const target=e.target.closest("[data-target]");if(target){e.preventDefault();goTo(target.dataset.target);return}
 const action=e.target.closest("[data-action]")?.dataset.action;
 if(action==="submit")submitForm();
 else if(action==="mailbox")openMailbox();
 else if(action==="submission-info")simpleModal("投稿须知","请填写准确的站点名称、官网地址及简明介绍，尽量避免重复投稿。提交后将进入审核队列；审核通过后收录至站点合集。");
 else if(action==="submission-process")simpleModal("投稿须知与流程","请提交真实有效的工具名称、官网地址及简明介绍，尽量避免重复投稿。提交后进入待审核队列，管理员会核对链接与资料；如有必要，可能需要补充信息。审核通过后，站点将正式收录至站点合集；未通过的投稿不会公开展示。");
 else if(action==="request-process")simpleModal("蹲站流程","提交希望收录的站点名称，并尽量附上官网线索、相关链接或补充说明。需求登记后进入处理队列，管理员会安排查找并核验站点信息。确认可用后收录至站点合集；暂未找到的需求也会更新处理状态。通常会在 1–3 个工作日内启动初步处理，实际进度以核验情况为准。");
 else if(action==="inbox"){if(isAdmin){openModal("收到的投稿",'<div id="adminSubmissions" class="admin-submissions"></div>');loadAdminSubmissions();}}
 else if(action==="admin-requests"){if(isAdmin)loadAdminSiteRequests();}
 else if(action==="request")requestForm();
 else if(action==="guide")simpleModal("使用指南","可按分类筛选或搜索站点，查看功能介绍与访问入口。发现值得分享的工具，可提交投稿；尚未收录的站点，可提交寻站需求。投稿经审核后发布。");
 else if(action==="about")simpleModal("关于梨涡","梨涡是一处持续整理与分享工具资源的空间，关注 AI、创作与效率领域。愿你在这里找到趁手的工具，也遇见新的灵感。");
 else if(action==="my-submissions")simpleModal("我的投稿","推荐提交后将进入审核队列。目前支持推荐提交与寻站需求登记；个人投稿进度查询功能将在后续开放。");
});
$("collectionSearch")?.addEventListener("input",e=>{
 collectionQuery=e.target.value;
 clearTimeout(collectionSearchTimer);
 collectionSearchTimer=setTimeout(()=>renderCollection(),120);
});
$("collectionCategories")?.addEventListener("click",e=>{const chip=e.target.closest("[data-category]");if(!chip)return;activeCategory=chip.dataset.category;renderCollection()});
$("dockUser").addEventListener("click",async()=>{await checkAdmin();loginModal()});
$("moonBtn")?.addEventListener("click",()=>{});
db.auth.onAuthStateChange(()=>{Promise.resolve().then(()=>checkAdmin())});
try{initGardenMusic()}catch(error){console.warn("背景音乐初始化失败，不影响页面操作：",error)}
Promise.all([loadSites(),loadStats(),checkAdmin()]);
