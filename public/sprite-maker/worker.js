"use strict";
const CDN="https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
let py,dispatch,stage="Başlatma";
function progress(s){stage=s;self.postMessage({progress:s})}
async function boot(){
  progress("Python çalışma ortamı");
  importScripts(CDN+"pyodide.js");
  py=await loadPyodide({indexURL:CDN});
  progress("NumPy, Pillow ve Pydantic paketleri");
  await py.loadPackage(["numpy","pillow","pydantic"]);
  progress("Motor kaynak paketi");
  const bundles=await Promise.all(["a","b","c"].map(async name=>{
    const r=await fetch("./engine-"+name+".json?v=2");
    if(!r.ok)throw Error("Kaynak paketi HTTP "+r.status);
    return r.json();
  }));
  const files=Object.assign({},...bundles.map(b=>b.files));
  if(Object.keys(files).length!==27)throw Error("Eksik motor kaynak paketi");
  const root="/home/pyodide/sprite-engine";
  py.FS.mkdirTree(root);
  for(const [path,content] of Object.entries(files)){
    if(!/^studio\/(?:[a-zA-Z0-9_]+\/)*[a-zA-Z0-9_]+\.py$/.test(path)||typeof content!=="string")throw Error("Geçersiz kaynak yolu");
    const dest=root+"/"+path;
    py.FS.mkdirTree(dest.slice(0,dest.lastIndexOf("/")));
    py.FS.writeFile(dest,content,{encoding:"utf8"});
  }
  py.runPython("import sys\nsys.path.insert(0, '/home/pyodide/sprite-engine')\nimport numpy, PIL, pydantic");
  progress("Rig ve render modülleri");
  const r=await fetch("./browser.py?v=7");
  if(!r.ok)throw Error("Motor giriş dosyası HTTP "+r.status);
  py.runPython(await r.text());
  dispatch=py.globals.get("dispatch");
  progress("Motor hazır");
}
const ready=boot().then(()=>({ok:true}),error=>({ok:false,error:stage+": "+String(error?.message||error)}));
self.onmessage=async ({data})=>{
  try{
    const state=await ready;
    if(!state.ok)throw Error(state.error);
    const result=JSON.parse(dispatch(JSON.stringify(data.payload)));
    self.postMessage({id:data.id,result});
  }catch(e){self.postMessage({id:data.id,error:String(e.message||e).slice(-2400)});}
};
