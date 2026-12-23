/* Browser-only storage adapter. No remote API, credentials, or analytics. */
(function(root) {
  'use strict';
  const scope = location.pathname.replace(/index\.html$/, '').replace(/\/$/, '');
  const key = 'gather-family-v1:' + scope;
  const draftKey = 'gather-reading-draft-v1:' + scope;
  const clone = value => JSON.parse(JSON.stringify(value));
  const tokenize = text => ReaderEngine.tokenize(text).map(w => w.key);
  const uuid = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(Number(c)^crypto.getRandomValues(new Uint8Array(1))[0]&15>>Number(c)/4).toString(16));
  function read() {
    let state;
    try { state = JSON.parse(localStorage.getItem(key) || '{"readers":[],"sessions":[]}'); }
    catch { throw Error('Browser data could not be read. Import a backup or use another browser; your stored data has not been overwritten.'); }
    return validate(state);
  }
  function validate(state) {
    if (!state || !Array.isArray(state.readers) || !Array.isArray(state.sessions)) throw Error('Expected a vocabulary/history JSON backup.');
    const ids = new Set(), names = new Set();
    for (const r of state.readers) {
      if (typeof r.id !== 'string' || !r.id || typeof r.name !== 'string' || !r.name.trim() || ids.has(r.id) || names.has(r.name) || !Array.isArray(r.vocabulary) || r.vocabulary.some(w=>typeof w!=='string')) throw Error('Backup contains invalid or duplicate reader profiles.');
      ids.add(r.id); names.add(r.name);
    }
    const sessions = new Set();
    for (const s of state.sessions) {
      if (!s || typeof s.id!=='string' || sessions.has(s.id) || typeof s.title!=='string' || !Number.isFinite(Date.parse(s.created)) || !Array.isArray(s.readers)) throw Error('Backup contains an invalid session.');
      sessions.add(s.id);const used=new Set();
      for(const r of s.readers) {
        if(!ids.has(r.id)||used.has(r.id)||typeof r.name!=='string') throw Error('Backup session has an unknown or duplicate reader.');
        used.add(r.id);checkCounts(r);
        for(const field of ['added','removed'])if(!Number.isSafeInteger(r[field])||r[field]<0)throw Error('Invalid vocabulary totals in backup.');
      }
    }
    return state;
  }
  function checkCounts(r) {
    for(const k of ['correct','attempted','timedCorrect','timedAttempted','elapsedMs'])if(!Number.isSafeInteger(r[k])||r[k]<0)throw Error('Invalid session totals.');
    if(!(r.timedCorrect<=r.correct&&r.correct<=r.attempted&&r.timedCorrect<=r.timedAttempted&&r.timedAttempted<=r.attempted))throw Error('Inconsistent session totals.');
  }
  function write(state) {
    try { localStorage.setItem(key, JSON.stringify(state)); }
    catch { throw Error('Browser storage is full or unavailable. Export a backup. Your previous saved data is unchanged; keep this reading draft open.'); }
  }
  async function mutate(fn) {
    const perform=()=>{const state=read();const result=fn(state);write(state);return result;};
    return navigator.locks ? navigator.locks.request(key,perform) : perform();
  }
  async function scriptureDB() {
    return new Promise((resolve,reject)=>{const req=indexedDB.open('gather-scriptures:'+scope,1);req.onupgradeneeded=()=>req.result.createObjectStore('files');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error('Scripture storage is unavailable in this browser.'));});
  }
  async function scriptureFile(value) {
    const db=await scriptureDB();
    return new Promise((resolve,reject)=>{const tx=db.transaction('files',value===undefined?'readonly':'readwrite');const store=tx.objectStore('files');const req=value===undefined?store.get('verses'):store.put(value,'verses');let result;req.onsuccess=()=>{result=req.result;};tx.oncomplete=()=>{db.close();resolve(result);};tx.onerror=tx.onabort=()=>{db.close();reject(Error('Could not store or load scriptures. Check browser storage space.'));};});
  }
  async function importScriptures(text) {
    const rows=JSON.parse(text);
    if(!Array.isArray(rows)||!rows.length)throw Error('Expected an array of scripture verses.');
    const verses=rows.map(v=>{
      if(typeof v.book_title!=='string'||!v.book_title.trim()||typeof v.scripture_text!=='string'||!Number.isInteger(Number(v.chapter_number))||Number(v.chapter_number)<1||!Number.isInteger(Number(v.verse_number))||Number(v.verse_number)<1)throw Error('The scripture JSON has an invalid verse.');
      return {book_title:v.book_title,chapter_number:Number(v.chapter_number),verse_number:Number(v.verse_number),scripture_text:v.scripture_text};
    });
    await scriptureFile(verses);return verses.length;
  }
  function htmlText(html,xml=false) {
    const doc=new DOMParser().parseFromString(html,xml?'application/xhtml+xml':'text/html');
    if(doc.querySelector('parsererror'))throw Error('Could not parse book chapter.');
    doc.querySelectorAll('script,style,nav,head,iframe,object').forEach(n=>n.remove());
    doc.querySelectorAll('p,div,br,li,h1,h2,h3').forEach(n=>{n.append(doc.createTextNode('\n'));});
    return (doc.body||doc.documentElement).textContent.split(/\n+/).map(s=>s.trim()).filter(Boolean).join('\n');
  }
  function importText(data) {
    const bytes=Uint8Array.from(atob(data.data),c=>c.charCodeAt(0));
    if(bytes.length>10000000)throw Error('File exceeds 10 MB.');
    const ext=data.name.split('.').pop().toLowerCase();let text;
    if(ext==='epub') {
      let expanded=0;
      const files=fflate.unzipSync(bytes,{filter:f=>{expanded+=f.originalSize;if(expanded>30000000)throw Error('Expanded EPUB exceeds 30 MB.');return true;}});
      const xml=name=>{if(!files[name])throw Error('Missing EPUB file: '+name);const doc=new DOMParser().parseFromString(new TextDecoder().decode(files[name]),'application/xml');if(doc.querySelector('parsererror'))throw Error('Invalid EPUB XML.');return doc;};
      const opf=xml('META-INF/container.xml').getElementsByTagName('rootfile')[0]?.getAttribute('full-path');
      if(!opf)throw Error('EPUB has no root document.');const doc=xml(opf);
      const manifest=Object.fromEntries(Array.from(doc.getElementsByTagName('item'),e=>[e.getAttribute('id'),e.getAttribute('href')]));
      text=Array.from(doc.getElementsByTagName('itemref'),e=>{
        const href=manifest[e.getAttribute('idref')];if(!href)throw Error('Missing EPUB chapter.');
        const path=decodeURIComponent(new URL(href,new URL(opf,'https://epub.invalid/')).pathname.slice(1));
        if(!files[path])throw Error('Missing EPUB chapter: '+path);
        return htmlText(new TextDecoder().decode(files[path]),true);
      }).join('\n\n');
    } else if(['txt','md','html','htm'].includes(ext)) {
      text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);if(['html','htm'].includes(ext))text=htmlText(text);
    } else throw Error('Use TXT, MD, HTML or DRM-free EPUB.');
    if(text.length>200000)throw Error('Text exceeds 200,000 characters. Import one chapter at a time.');return {text};
  }
  async function api(path,data) {
    if(path==='/api/bootstrap')return {readers:clone(read().readers)};
    if(path==='/api/history')return clone(read().sessions).sort((a,b)=>b.created.localeCompare(a.created));
    if(path==='/api/readers')return mutate(state=>{
      const name=data.name.trim();if(!name||name.length>60)throw Error('Enter a name of 1–60 characters.');
      if(state.readers.some(r=>r.name===name))throw Error('A reader with that name already exists.');
      state.readers.push({id:uuid(),name,vocabulary:[...new Set(tokenize(data.vocabulary||''))].sort()});return {readers:clone(state.readers)};
    });
    if(path==='/api/session')return mutate(state=>{
      if(state.sessions.some(s=>s.id===data.id))return {saved:true,duplicate:true};
      const used=new Set();const rows=[];
      for(const row of data.readers) {
        const r=state.readers.find(r=>r.id===row.id);if(!r||used.has(r.id))throw Error('Unknown or duplicate reader.');used.add(r.id);checkCounts(row);
        const selection=kind=>{if(!Array.isArray(row[kind])||row[kind].some(w=>typeof w!=='string'||tokenize(w).length!==1))throw Error('Invalid vocabulary selection.');return [...new Set(row[kind].map(w=>tokenize(w)[0]))];};
        const add=selection('add'),remove=selection('remove');if(add.some(w=>remove.includes(w)))throw Error('Conflicting vocabulary changes.');
        const words=new Set(r.vocabulary);const added=add.filter(w=>!words.has(w)).length;add.forEach(w=>words.add(w));const removed=remove.filter(w=>words.has(w)).length;remove.forEach(w=>words.delete(w));r.vocabulary=[...words].sort();
        rows.push({...clone(row),name:r.name,added,removed,add,remove});
      }
      state.sessions.push({id:data.id,title:data.title,created:new Date().toISOString(),difficulty:data.difficulty,readers:rows});return {saved:true};
    });
    if(path.startsWith('/api/scripture?')){
      const q=new URLSearchParams(path.split('?')[1]);let all=await scriptureFile();
      if(!all){const response=await fetch(new URL('./scriptures.json',document.baseURI));if(!response.ok)throw Error('Bundled scriptures could not be loaded. Use the scripture JSON import option.');all=await response.json();await scriptureFile(all);}
      const verses=all.filter(v=>v.book_title.toLowerCase()===q.get('book').toLowerCase()&&v.chapter_number===Number(q.get('chapter'))).sort((a,b)=>a.verse_number-b.verse_number);
      if(!verses.length)throw Error('No verses matched that book and chapter.');
      return {title:verses[0].book_title+' '+verses[0].chapter_number,paragraphs:verses.map(v=>({label:String(v.verse_number),text:v.scripture_text}))};
    }
    if(path==='/api/import')return importText(data);
    throw Error('Unsupported local action.');
  }
  function download(name,text,type) {
    const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function exportBackup(){download('reading-backup.json',JSON.stringify(read(),null,2),'application/json');}
  function mergePlan(current, incoming) {
    const result=clone(current), mapping=new Map(), matches=[];
    const nameKey=name=>name.trim().toLocaleLowerCase();
    for(const reader of incoming.readers) {
      const byId=result.readers.find(r=>r.id===reader.id);
      const byName=result.readers.filter(r=>nameKey(r.name)===nameKey(reader.name));
      if(byName.length>1 || (byId && byName.some(r=>r.id!==byId.id))) throw Error('Ambiguous profile match for '+reader.name+'. No data changed.');
      const target=byId||byName[0];
      if(target) {
        mapping.set(reader.id,target.id);
        matches.push(reader.name+' → '+target.name+' (combine)');
        target.vocabulary=[...new Set([...target.vocabulary,...reader.vocabulary])].sort();
      } else {
        mapping.set(reader.id,reader.id);result.readers.push(clone(reader));
        matches.push(reader.name+' (new profile)');
      }
    }
    // Compare stable session content, ignoring reader display names and key order.
    const canonical=value=>JSON.stringify(normalize(value));
    function normalize(value) {
      if(Array.isArray(value))return value.map(normalize);
      if(value && typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,normalize(value[k])]));
      return value;
    }
    const comparable=session=>({...session,readers:session.readers.map(({name,...row})=>row).sort((a,b)=>a.id.localeCompare(b.id))});
    let added=0, skipped=0;
    for(const session of incoming.sessions) {
      const mapped=clone(session);
      mapped.readers=mapped.readers.map(row=>({...row,id:mapping.get(row.id)}));
      if(new Set(mapped.readers.map(r=>r.id)).size!==mapped.readers.length)throw Error('Two readers in a session would become the same profile. No data changed.');
      const existing=result.sessions.find(s=>s.id===mapped.id);
      if(existing) {
        if(canonical(comparable(existing))!==canonical(comparable(mapped)))throw Error('A session with the same ID has different data. Merge stopped without changing saved data.');
        skipped++;
      } else {result.sessions.push(mapped);added++;}
    }
    validate(result);
    return {state:result,matches,added,skipped};
  }
  function previewMerge(text) {
    const current=read();const plan=mergePlan(current,validate(JSON.parse(text)));
    return {matches:plan.matches,added:plan.added,skipped:plan.skipped,revision:JSON.stringify(current)};
  }
  async function mergeBackup(text,revision) {
    const incoming=validate(JSON.parse(text));
    return mutate(current=>{
      if(JSON.stringify(current)!==revision)throw Error('Saved data changed in another tab. Choose the backup again to review a fresh merge.');
      const plan=mergePlan(current,incoming);
      current.readers=plan.state.readers;current.sessions=plan.state.sessions;
    });
  }
  async function importBackup(text){const state=validate(JSON.parse(text));return mutate(current=>{current.readers=clone(state.readers);current.sessions=clone(state.sessions);});}
  function exportCSV(){
    const lines=[['session_id','date_utc','passage','reader','attempted','correct','accuracy_percent','timed_seconds','timed_correct','timed_attempted','correct_wpm','vocab_added','vocab_removed']];
    for(const s of read().sessions)for(const r of s.readers)lines.push([s.id,s.created,s.title,r.name,r.attempted,r.correct,r.attempted?(r.correct*100/r.attempted).toFixed(1):'',r.elapsedMs/1000,r.timedCorrect,r.timedAttempted,r.elapsedMs?(r.timedCorrect*60000/r.elapsedMs).toFixed(1):'',r.added,r.removed]);
    const csv=lines.map(row=>row.map(v=>{let s=String(v);if(/^[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}).join(',')).join('\r\n');download('reading-stats.csv',csv,'text/csv');
  }
  root.GatherStorage={api,draftKey,importScriptures,exportBackup,importBackup,exportCSV,validate,previewMerge,mergeBackup};
})(globalThis);
