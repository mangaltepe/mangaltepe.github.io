import {discover,errorText} from "./provider.js?v=5";
import {explainError} from "./errors.js?v=6";
import {conceptSchema,motionSchema,parseObject,validated} from "./contract.js?v=7";
const $=id=>document.getElementById(id);
let worker;
const logs=[];const bootId="v7";
function log(stage,detail){const key=$("key")?.value?.trim();let msg=String(detail||"").slice(0,1800);if(key)msg=msg.split(key).join("[gizli]");msg=msg.replace(/(?:AIza|sk-|gsk_)[A-Za-z0-9_-]{12,}/g,"[gizli]");logs.push(new Date().toISOString()+" | "+stage+" | "+msg);if(logs.length>150)logs.shift();$("diagnostic-log").textContent=logs.join("\n")}
$("download-log").onclick=()=>blobDownload("sprite-maker-diagnostics.txt",logs.join("\n"),"text/plain");
log("UI",bootId+" · "+navigator.userAgent);
let apiState="idle",discovery=null,discoveryTimer=null,apiEpoch=0,availableModels=[],testEpoch=0;
let seq=0, pending=new Map(), engine, concepts=[], selected=0, clip=null, frame=0, timer=null, busy=false, clipDNA=null;
const models={Mock:"",OpenAI:"gpt-4.1",Anthropic:"claude-sonnet-4-6",Gemini:"gemini-2.5-flash",Groq:"llama-3.3-70b-versatile",Ollama:"qwen2.5:7b"};
const info={Mock:"Ücretsiz: sabit karakter DNA'ları ve hareket presetleri.",OpenAI:"OpenAI Chat Completions. Model erişiminize göre değiştirin.",Anthropic:"Claude Messages API. Tarayıcı erişimine izin verilmelidir.",Gemini:"Google Gemini generateContent. Model kimliğini düzenleyebilirsiniz.",Groq:"Groq OpenAI-compatible API. JSON destekleyen model seçin.",Ollama:"127.0.0.1:11434 · Kendi bilgisayarınızda çalışan model; API anahtarı gerekmez."};
function initWorker(){worker=new Worker("./worker.js?v=7");worker.onmessage=({data})=>{if(data.progress){$("runtime").textContent=data.progress;log("Motor",data.progress);return}const p=pending.get(data.id);if(!p)return;pending.delete(data.id);data.error?p.reject(Error(data.error)):p.resolve(data.result)};worker.onerror=e=>{const message="Web Worker: "+(e.message||"başlatılamadı");log("Motor hatası",message);for(const p of pending.values())p.reject(Error(message));pending.clear();$("runtime").textContent="Motor hatası"};}
function call(op,args={}){return new Promise((resolve,reject)=>{if(!worker){reject(Error("Motor başlatılmadı"));return}log("Motor isteği",op);const id=++seq;const timeout=setTimeout(()=>{pending.delete(id);reject(Error(op==="init"?"Motor başlatma zaman aşımı. Ağ veya cihaz belleğini kontrol edin.":"Motor yanıt vermedi."))},op==="init"?180000:300000);pending.set(id,{resolve:v=>{clearTimeout(timeout);resolve(v)},reject:e=>{clearTimeout(timeout);reject(e)}});worker.postMessage({id,payload:{op,...args}})})}
function status(text){$("status").textContent=text;$("job-text").textContent=text;log("İş",text);const m=text.match(/^(\d)\/3/);if(m){$("job-progress").max=3;$("job-progress").value=Number(m[1])}else $("job-progress").removeAttribute("value")}
function renderError(target,raw,context){const e=explainError(raw,context);target.replaceChildren();const title=document.createElement("strong"),help=document.createElement("p"),details=document.createElement("details"),summary=document.createElement("summary"),pre=document.createElement("pre");title.textContent=e.title;help.textContent=e.help;summary.textContent="Teknik ayrıntılar · "+e.code;let safe=String(raw?.message||raw);const key=$("key").value.trim();if(key)safe=safe.split(key).join("[gizli]");pre.textContent=safe.replace(/(?:AIza|sk-|gsk_)[A-Za-z0-9_-]{12,}/g,"[gizli]").slice(0,2400);details.append(summary,pre);target.append(title,help,details);return e}
function updateSteps(){const mock=$("provider").value==="Mock",ready=mock||apiState==="verified";$("step-connect").dataset.state=ready?"done":"active";$("step-design").dataset.state=concepts.length?"done":ready?"active":"pending";$("step-animate").dataset.state=clip?"done":concepts.length&&ready?"active":"pending";$("step-export").dataset.state=clip?"active":"pending";$("design-hint").textContent=busy?"İşlem devam ediyor.":!engine?"Çizim motoru hazırlanıyor.":!ready?"Önce AI bağlantısını tamamla.":"Karakter üretimine hazır.";$("animate-hint").textContent=busy?"İşlem devam ediyor.":!engine?"Çizim motoru hazırlanıyor.":(!ready&&$("motion-mode").value!=="local")?"Önce AI bağlantısını tamamla.":!concepts.length?"Önce karakter oluştur.":"Seçilen karakter: "+concepts[selected].name;$("engine-state").textContent=engine?"Motor hazır":$("boot-error").hidden?"Motor hazırlanıyor":"Motor hatası";$("engine-state").dataset.state=engine?"done":$("boot-error").hidden?"active":"error";$("api-state").textContent=mock?"Ücretsiz mod":apiState==="verified"?"AI bağlı":apiState==="error"?"AI bağlantı hatası":apiState==="loading"||apiState==="testing"?"AI doğrulanıyor":"AI bağlı değil";$("api-state").dataset.state=ready?"done":apiState==="error"?"error":"active"}

function apiStatus(state,text){log("API "+$("provider").value+" / "+state,text);apiState=state;$("provider-result").dataset.state=state;if(state==="error")renderError($("provider-result"),text,"api");else $("provider-result").textContent=text;lock(busy)}
function lock(value){busy=value;const mock=$("provider").value==="Mock",ready=mock||apiState==="verified";$("design").disabled=value||!engine||!ready;$("animate").disabled=value||!engine||!concepts.length||(!ready&&$("motion-mode").value!=="local");$("import").disabled=value||!engine;$("provider").disabled=value;$("model").disabled=value||mock||!availableModels.length;$("key").disabled=value||mock||$("provider").value==="Ollama";$("clear").disabled=value||mock;$("refresh-models").disabled=value||mock;$("test-provider").disabled=value||mock||!$("model").value||["loading","testing"].includes(apiState);$("job-progress").hidden=!value;$("design").textContent=value?"İşleniyor…":"5 konsept üret";$("animate").textContent=value?"İşleniyor…":"Animasyon üret";updateSteps()}
function invalidate(){apiEpoch++;testEpoch++;clearTimeout(discoveryTimer);discovery?.abort();availableModels=[];$("model").replaceChildren(new Option("Önce anahtarı girin",""));apiStatus("idle","Anahtar doğrulaması bekleniyor.")}
async function loadModels(){const provider=$("provider").value,key=$("key").value.trim();if(provider==="Mock")return;invalidate();const id=apiEpoch;if(!key&&provider!=="Ollama")return;discovery=new AbortController();const controller=discovery;const timeout=setTimeout(()=>controller.abort(),30000);apiStatus("loading","API anahtarı doğrulanıyor ve modeller yükleniyor…");try{const rows=await discover(provider,key,controller.signal);if(id!==apiEpoch)return;if(!rows.length)throw Error("Kullanılabilir model bulunamadı.");log("Model listesi",rows.length+" model · HTTP başarılı");availableModels=rows;const select=$("model");select.replaceChildren(...rows.map(m=>new Option(m,m)));const preferred=rows.find(m=>m===models[provider])||rows.find(m=>/flash/i.test(m)&&!/preview|experimental|lite/i.test(m))||rows[0];select.value=preferred;apiStatus("listed","✓ Anahtar kabul edildi · "+rows.length+" model bulundu. Modeli seçip test edin.");await verifyModel()}catch(e){if(id!==apiEpoch)return;apiStatus("error",e.name==="AbortError"?"Bağlantı zaman aşımı. Tekrar deneyin.":e instanceof TypeError?"Ağ/CORS hatası; sağlayıcıya ulaşılamadı ("+e.message+").":e.message)}finally{clearTimeout(timeout)}}
async function verifyModel(){const id=++testEpoch,epoch=apiEpoch;if(!$("model").value)return;apiStatus("testing","Seçilen modelle küçük JSON testi yapılıyor…");try{const r=await requestJSON('Return exactly {"ok":true}.',2048,true);if(id!==testEpoch||epoch!==apiEpoch)return;if(r?.ok!==true)throw Error("Model geçerli test çıktısı döndürmedi.");apiStatus("verified","✓ Bağlı · "+$("model").value+" · üretime hazır")}catch(e){if(id!==testEpoch||epoch!==apiEpoch)return;apiStatus("error",e.message+" · Başka model seçebilir veya tekrar test edebilirsiniz.")}}
function providerChanged(){invalidate();const p=$("provider").value;$("key").value="";$("provider-note").textContent=info[p];if(p==="Mock")apiStatus("verified","✓ Ücretsiz yerel mod");else if(p==="Ollama")loadModels();else apiStatus("idle","API anahtarını girin; modeller otomatik listelenir.")}
$("provider").addEventListener("change",providerChanged);
$("key").addEventListener("input",()=>{invalidate();if($("key").value.trim())discoveryTimer=setTimeout(loadModels,800)});
$("model").addEventListener("change",()=>{apiStatus("listed","Yeni model doğrulanıyor…");verifyModel()});
$("refresh-models").onclick=loadModels;$("test-provider").onclick=verifyModel;
$("clear").onclick=()=>{$("key").value="";invalidate();status("Anahtar temizlendi.")};
$("yaw").oninput=()=>$("angle").textContent=$("yaw").value+"°";
$("motion-mode").onchange=()=>lock(busy);
function parseJSON(text){return parseObject(text)}
async function requestJSON(prompt,maxTokens=8192,testing=false,schema=null){
  const provider=$("provider").value,model=$("model").value.trim(),key=$("key").value.trim();
  if(!model||(!key&&provider!=="Ollama"))throw Error("Model ve API anahtarı girin.");
  let url,body,headers={"Content-Type":"application/json"},extract;
  const instruction=prompt+"\nReturn only a valid JSON object. Do not wrap in Markdown.";
  if(provider==="Anthropic"){
    url="https://api.anthropic.com/v1/messages";headers={...headers,"x-api-key":key,"anthropic-version":"2023-06-01","anthropic-dangerous-direct-browser-access":"true"};
    body={model,max_tokens:maxTokens,messages:[{role:"user",content:instruction}]};extract=d=>d.content.filter(c=>c.type==="text").map(c=>c.text).join("");
  }else if(provider==="Gemini"){
    url="https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(model.replace(/^models\//,""))+":generateContent";headers["x-goog-api-key"]=key;
    body={contents:[{parts:[{text:instruction}]}],generationConfig:{responseMimeType:"application/json",maxOutputTokens:maxTokens,...(schema?{responseJsonSchema:schema}:{})}};extract=d=>{const c=d.candidates?.[0];if(d.promptFeedback?.blockReason)throw Error("Gemini: "+d.promptFeedback.blockReason);if(c?.finishReason&&c.finishReason!=="STOP")throw Error("Gemini çıktı durumu: "+c.finishReason);return c?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||"").join("")};
  }else if(provider==="Ollama"){
    url="http://127.0.0.1:11434/api/chat";body={model,stream:false,format:"json",messages:[{role:"user",content:instruction}]};extract=d=>d.message.content;
  }else{
    url=provider==="Groq"?"https://api.groq.com/openai/v1/chat/completions":"https://api.openai.com/v1/chat/completions";headers.Authorization="Bearer "+key;
    body={model,messages:[{role:"user",content:instruction}],response_format:{type:"json_object"},...(provider==="OpenAI"?{max_completion_tokens:maxTokens}:{max_tokens:Math.min(maxTokens,4096)})};extract=d=>{const c=d.choices?.[0];if(c?.finish_reason==="length")throw Error("Model çıktı sınırı aşıldı");return c?.message?.content};
  }
  let r;const controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),testing?45000:180000);
  log("API istek",provider+" · "+model+" · "+(testing?"bağlantı testi":"üretim"));
  try{r=await fetch(url,{method:"POST",headers,body:JSON.stringify(body),credentials:"omit",referrerPolicy:"no-referrer",signal:controller.signal})}
  catch(e){log("API ağ hatası",e.name+" · "+e.message);throw Error(provider+": "+(e.name==="AbortError"?"API zaman aşımı.":"Ağ/CORS bağlantısı başarısız. "+e.message))}
  finally{clearTimeout(deadline)}
  log("API HTTP",provider+" · "+r.status);
  let data;try{data=await r.json()}catch{throw Error(provider+" HTTP "+r.status+" · JSON olmayan yanıt")}
  if(!r.ok)throw Error(errorText(provider,r.status,data,key));
  const output=extract(data);try{const parsed=parseJSON(output);log("API JSON","Geçerli JSON · "+String(output).length+" karakter");return parsed}catch{log("API JSON","JSON ayrıştırma başarısız");throw Error("Model geçerli JSON döndürmedi. Farklı bir model deneyin.")}
}
function showConcepts(rows){
  concepts=rows;selected=0;const grid=$("concepts");grid.replaceChildren();
  rows.forEach((c,i)=>{const b=document.createElement("button");b.className="concept";const im=document.createElement("img");im.src=c.image;im.alt=c.name;const name=document.createElement("span");name.textContent=c.name;b.append(im,name);b.onclick=()=>{selected=i;selectConcept()};grid.append(b)});
  selectConcept();
}
function stop(){if(timer!==null){clearInterval(timer);timer=null}$("play").textContent="▶ Oynat"}
function resetClip(){stop();clip=null;clipDNA=null;$("timeline").replaceChildren();$("clip-label").textContent="Henüz klip yok";$("frame-info").textContent="—";for(const id of ["play","scrub","sheet","zip"])$(id).disabled=true}
function selectConcept(){resetClip();[...$("concepts").children].forEach((n,i)=>n.classList.toggle("active",i===selected));const c=concepts[selected];$("selection").textContent=c.name;$("preview").src=c.image;$("dna").disabled=false;$("preview-empty").hidden=true;updateSteps()}
async function task(fn){if(busy)return;$("job-error").hidden=true;lock(true);try{await fn()}catch(e){const error=renderError($("job-error"),e,"job");status(error.title);log("İş hatası",e.message);$("job-error").hidden=false}finally{lock(false)}}
$("design").onclick=()=>task(async()=>{
  status("1/3 · Konseptler hazırlanıyor…");let dna;
  if($("provider").value!=="Mock"){
    const prompt="Design exactly five distinct adult game characters for: "+$("brief").value+". Use only the allowed fields and enum values. All colors #RRGGBB. Schema "+JSON.stringify(conceptSchema);
    dna=await validated(extra=>requestJSON(prompt+extra,4096,false,conceptSchema),data=>call("compile_concepts",{data}),()=>status("1/3 · Model çıktısı düzeltiliyor (1 ek API isteği)…"));
  }
  status("2/3 · DNA doğrulanıyor ve karakterler çiziliyor…");showConcepts(await call("concepts",{dna}));status("3/3 · Konseptler hazır; birini seçin.");
});
$("import").onchange=()=>task(async()=>{const f=$("import").files[0];if(!f)return;if(f.size>2000000)throw Error("DNA en fazla 2 MB olabilir.");showConcepts(await call("concepts",{dna:[JSON.parse(await f.text())]}));status("DNA yüklendi.");$("import").value=""});
$("animate").onclick=()=>task(async()=>{
  const c=concepts[selected];const preset=$("preset").value;const size=Number($("size").value),count=Number($("count").value),yaw=Number($("yaw").value),style=$("style").value,loop=$("loop").checked;
  status("1/3 · Hareket hazırlanıyor…");let score,direction;
  const mode=$("motion-mode").value;
  if($("provider").value!=="Mock"&&mode!=="local"){
    if(mode==="guided"){
      const schema=motionSchema(engine.presets);
      const prompt="Direct a game animation using an existing engine preset. User motion: "+JSON.stringify($("motion").value||preset)+". Preferred preset: "+preset+". Character: "+c.name+". Select the closest preset and bounded controls; no custom keyframes. Schema "+JSON.stringify(schema);
      direction=await validated(extra=>requestJSON(prompt+extra,4096,false,schema),data=>call("compile_direction",{data,dna:c.dna}),()=>status("1/3 · AI hareket komutunu düzeltiyor (1 ek istek)…"));
      log("Motor yönlendirmesi",direction.preset+" · "+direction.expression);
    }else{
      const prompt="Author a normalized full-body choreography for "+($("motion").value||preset)+". Character DNA: "+JSON.stringify(c.dna)+". Use 3–8 beats, reachable hands in shoulder-relative chest space cm, grounded feet, matching periodic endpoints. Schema "+JSON.stringify(engine.motion_schema);
      score=await validated(extra=>requestJSON(prompt+extra,8192),data=>call("validate_score",{data,dna:c.dna}),()=>status("1/3 · Koreografi doğrulama hatası düzeltiliyor (1 ek istek)…"));
    }
  }
  status("2/3 · Python motoru planı doğruluyor ve "+count+" kare çiziyor…");
  const next=await call("render",{dna:c.dna,preset,score,direction,size,count,yaw,style,loop});
  clip=next;clipDNA=c.dna;frame=0;stop();
  const row=$("timeline");row.replaceChildren();clip.frames.forEach((src,i)=>{const b=document.createElement("button");const im=document.createElement("img");im.src=src;im.alt="Kare "+(i+1);b.append(im,String(i+1));b.onclick=()=>{stop();showFrame(i)};row.append(b)});
  $("clip-label").textContent=count+" kare · "+size+" px · "+(clip.loop?"Loop":"Tek atım");
  $("scrub").max=count-1;for(const id of ["play","scrub","sheet","zip"])$(id).disabled=false;showFrame(0);status("3/3 · Klip hazır. Oynatabilir veya indirebilirsin.");updateSteps();
});
function showFrame(i){if(!clip)return;frame=i;$("preview").src=clip.frames[i];$("scrub").value=i;$("frame-info").textContent=(i+1)+" / "+clip.frames.length;[...$("timeline").children].forEach((n,j)=>n.classList.toggle("active",i===j))}
function fps(){return Math.max(1,Math.min(60,Number($("fps").value)||12))}
$("scrub").oninput=()=>{stop();showFrame(Number($("scrub").value))};
$("play").onclick=()=>{if(timer!==null){stop();return}if(!clip)return;if(frame===clip.frames.length-1)showFrame(0);$("play").textContent="Ⅱ Duraklat";timer=setInterval(()=>{if(frame===clip.frames.length-1&&!clip.loop){stop();return}showFrame((frame+1)%clip.frames.length)},1000/fps())};
$("fps").onchange=()=>{if(timer!==null){stop();$("play").click()}};
function download(name,href){const a=document.createElement("a");a.href=href;a.download=name;a.click()}
function blobDownload(name,data,type){const u=URL.createObjectURL(new Blob([data],{type}));download(name,u);setTimeout(()=>URL.revokeObjectURL(u),1000)}
$("sheet").onclick=()=>{if(clip)download("sprite-sheet.png",clip.sheet)};
$("dna").onclick=()=>blobDownload("character.json",JSON.stringify(concepts[selected].dna,null,2),"application/json");
$("zip").onclick=()=>task(async()=>{if(!clip)return;const b=await call("export",{clip,dna:clipDNA,fps:fps()});blobDownload("sprite-pack.zip",Uint8Array.from(atob(b),c=>c.charCodeAt(0)),"application/zip")});
(async()=>{providerChanged();try{initWorker();engine=await call("init");for(const p of engine.presets){const opt=document.createElement("option");opt.value=p;opt.textContent=p;$("preset").append(opt)}$("preset").value="Relaxed walk";$("runtime").textContent="Örnek karakterler çiziliyor…";const bootEngine=engine;engine=null;lock(busy);showConcepts(await call("concepts"));engine=bootEngine;$("runtime").textContent="● Motor hazır";status("Motor hazır. Sağlayıcı bağlantısı ayrıca doğrulanabilir.");lock(busy)}catch(e){$("runtime").textContent=engine?"Örnek karakterler yüklenemedi":"Motor yüklenemedi";$("boot-error").hidden=false;renderError($("boot-detail"),e,"motor");log("Motor başlatma hatası",e.message);status("Çizim motoru açılamadı. AI bağlantısını yine de test edebilirsin.");$("job-progress").hidden=true;lock(busy);$("job-progress").hidden=true}})();
