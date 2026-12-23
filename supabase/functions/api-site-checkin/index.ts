import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: corsHeaders });

function privateHost(host: string) {
  const h=host.toLowerCase();
  if(h==="localhost"||h.endsWith(".localhost")||h.endsWith(".local")||h.endsWith(".internal"))return true;
  const p=h.split(".");
  if(p.length===4&&p.every(x=>/^\d+$/.test(x))){const [a,b]=p.map(Number);return a===0||a===10||a===127||a>=224||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168);}
  return h==="::1"||h.startsWith("fc")||h.startsWith("fd")||/^fe[89ab]/.test(h);
}
function excerpt(s:string){return s.slice(0,1000).replace(/(token|cookie|password|authorization|secret)\s*[:=]\s*[^,\s;"]+/gi,"$1=[redacted]");}
function originOf(raw:string){const u=new URL(raw.trim());if(u.protocol!=="https:"||u.username||u.password||privateHost(u.hostname))throw new Error("站点地址不是安全的公开 HTTPS 地址");return u.origin;}
function messageOf(data:any,raw:string){return String(data?.message||data?.msg||raw.slice(0,250)||"无返回信息");}

Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return json({error:"需要管理员登录"},401);
  const url=Deno.env.get("SUPABASE_URL")||"";
  const rawSecretKeys=Deno.env.get("SUPABASE_SECRET_KEYS")||"";
  let parsedSecretKeys:any=null;
  if(rawSecretKeys){try{parsedSecretKeys=JSON.parse(rawSecretKeys)}catch{parsedSecretKeys=null}}
  const serviceKey=
    (typeof parsedSecretKeys?.default==="string"?parsedSecretKeys.default:"")||
    (Array.isArray(parsedSecretKeys)?(parsedSecretKeys.find((x:any)=>x?.name==="default")?.api_key||parsedSecretKeys.find((x:any)=>typeof x?.api_key==="string")?.api_key||""):"")||
    (rawSecretKeys.startsWith("sb_secret_")?rawSecretKeys:"")||
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
  const publicKey=Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY")||"";
  if(!url||!serviceKey||!publicKey)return json({error:"签到服务环境变量不完整"},500);
  const authDb=createClient(url,publicKey,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:authError}=await authDb.auth.getUser();
  if(authError||!userData?.user)return json({error:"登录状态无效"},401);
  const {data:adminRow}=await authDb.from("site_admins").select("user_id").eq("user_id",userData.user.id).maybeSingle();
  if(!adminRow)return json({error:"仅管理员可以执行"},403);
  const adminDb=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const body=await req.json().catch(()=>({}));
  const action=body?.action||"run";

  if(action==="discover"){
   const {data:sites,error}=await adminDb.from("api_sites").select("id,name,website_url,endpoint_url,description").eq("status","published");
   if(error)return json({error:error.message},500);
   const candidates=(sites||[]).filter(s=>/签到/.test(s.description||"")&&!/(无签到|没有签到|没签到|不签到)/.test(s.description||""));
   const results=[];
   for(let i=0;i<candidates.length;i+=8){
    const batch=await Promise.all(candidates.slice(i,i+8).map(async(site:any)=>{
     try{
      let base:string;try{base=originOf(site.website_url||"")}catch{base=originOf(site.endpoint_url||"")}
      const r=await fetch(base+"/api/status",{redirect:"manual",signal:AbortSignal.timeout(7000)});
      const raw=await r.text();let d:any={};try{d=JSON.parse(raw)}catch{}
      const info=d?.data||d;
      const turnstile=Boolean(info?.turnstile_check||info?.turnstile_enabled);
      const declared=typeof info?.checkin_enabled==="boolean";
      const compatible=Boolean(info?.version||info?.system_name||declared||typeof info?.turnstile_check==="boolean");
      return {site_id:site.id,site_name:site.name,base_url:base,discovery:r.ok&&compatible?"reachable":r.ok?"unknown":"http_error",http_status:r.status,version:info?.version||null,system_name:info?.system_name||null,checkin_enabled:declared?info.checkin_enabled:null,turnstile,login_api:"/api/user/login",checkin_api:"/api/user/checkin",message:!r.ok?"站点状态接口不可用":!compatible?"状态接口不是标准 New API 响应，需单独适配":turnstile?"站点启用了 Turnstile，自动签到可能需要人工验证":declared&&!info.checkin_enabled?"站点明确关闭签到":"已识别为 New API 兼容候选"};
     }catch(e){return {site_id:site.id,site_name:site.name,discovery:"failed",message:e instanceof Error?e.message:"探测失败"};}
    }));
    results.push(...batch);
   }
   return json({results,count:results.length});
  }

  const {data:accounts,error:accountError}=await adminDb.rpc("get_api_site_checkin_credentials");
  if(accountError){console.error("check-in credential RPC failed",accountError.code,accountError.message);return json({error:"读取安全凭证失败："+accountError.message},500);}
  const siteIds=Array.isArray(body?.site_ids)?body.site_ids.map(String):null;
  const selected=(accounts||[]).filter((a:any)=>!siteIds||siteIds.includes(a.site_id));
  const results=[];
  for(const a of selected){
   const started=Date.now();let status="failed",httpStatus:number|null=null,message="",quota:string|null=null;
   try{
    let base:string;try{base=originOf(a.website_url)}catch{base=originOf(a.endpoint_url||"")}
    const statusResponse=await fetch(base+"/api/status",{headers:{"Accept":"application/json"},redirect:"manual",signal:AbortSignal.timeout(9000)});
    if(statusResponse.ok){
     const statusRaw=await statusResponse.text();let statusData:any={};try{statusData=JSON.parse(statusRaw)}catch{}
     const statusInfo=statusData?.data||statusData;
     if(statusInfo?.checkin_enabled===false){status="skipped_disabled";message="站点已明确关闭签到功能";throw new Error("__CHECKIN_SKIP__");}
     if(statusInfo?.turnstile_check===true||statusInfo?.turnstile_enabled===true){status="need_verification";message="站点启用了 Turnstile，需人工完成验证";throw new Error("__CHECKIN_SKIP__");}
    }
    const login=await fetch(base+"/api/user/login",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({username:a.username,password:a.password}),redirect:"manual",signal:AbortSignal.timeout(15000)});
    const loginRaw=await login.text();let loginData:any={};try{loginData=JSON.parse(loginRaw)}catch{}
    if(!login.ok||loginData?.success===false)throw new Error("登录失败（HTTP "+login.status+"）："+messageOf(loginData,loginRaw));
    const d=loginData?.data||loginData;
    const userId=d?.id||d?.user_id||d?.user?.id||null;
    const accessToken=d?.token||d?.access_token||null;
    const setCookie=(login.headers as any).getSetCookie?.()||[login.headers.get("set-cookie")||""];
    const cookieParts=setCookie.flatMap((v:string)=>v.split(/,(?=[^;,]+=)/)).map((v:string)=>v.split(";")[0].trim()).filter(Boolean);
    const sessionCookie=cookieParts.filter((v:string)=>/^(session|new_api_session)=/i.test(v)).join("; ");
    if(!accessToken&&!sessionCookie)throw new Error("登录成功但未取得可用会话凭证，需该站专用适配");
    const headers=new Headers({"Accept":"application/json"});
    if(accessToken)headers.set("Authorization","Bearer "+accessToken);
    if(sessionCookie)headers.set("Cookie",sessionCookie);
    if(userId)headers.set("New-Api-User",String(userId));
    const checkinPath=(a.checkin_path||"/api/user/checkin").startsWith("/")?a.checkin_path||"/api/user/checkin":"/api/user/checkin";
    const checkin=await fetch(base+checkinPath,{method:"POST",headers,redirect:"manual",signal:AbortSignal.timeout(15000)});
    httpStatus=checkin.status;
    const raw=await checkin.text();let data:any={};try{data=JSON.parse(raw)}catch{}
    const msg=messageOf(data,raw);
    if(checkin.ok&&(data?.success===true||/今日已签到|已经签到|签到成功|已签到/.test(msg))){status=/今日已签到|已经签到|已签到/.test(msg)?"already":"success";message=msg;quota=data?.data?.quota_awarded?String(data.data.quota_awarded):null;}
    else if(checkin.status===401||checkin.status===403){status="auth_failed";message="登录凭证未被签到接口接受："+msg;}
    else if(checkin.status===404){status="unsupported";message="未找到标准签到接口，需为该站单独适配";}
    else if(/turnstile|captcha|验证码/i.test(raw)){status="need_verification";message="站点要求验证码，不能自动绕过";}
    else {status="failed";message=msg||"签到接口返回异常";}
   }catch(e){if(e instanceof Error&&e.message==="__CHECKIN_SKIP__"){}else message=e instanceof Error?e.message:"签到失败";}
   const duration=Date.now()-started;
   await adminDb.from("api_site_checkin_runs").insert({site_id:a.site_id,status,http_status:httpStatus,response_excerpt:message,duration_ms:duration,created_by:userData.user.id});
   results.push({site_id:a.site_id,site_name:a.site_name,account_label:a.account_label,username:a.username,status,http_status:httpStatus,duration_ms:duration,message,quota});
  }
  return json({results,count:results.length,accounts:selected.length});
 }catch(e){console.error("api-site-checkin unhandled error",e instanceof Error?e.message:String(e));return json({error:e instanceof Error?e.message:"签到服务内部错误"},500);}
});