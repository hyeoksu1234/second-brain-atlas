import { getSession, hasTabSession, restoreTabSession, signIn, signOut, getDetail, passkeysSupported, registerPasskey, signInWithPasskey } from './api.js';
import { syncArchive } from './archive-sync.js';
import { codexQueuePage } from './codex-queue.js';
import { ontologyPage } from './ontology-ui.js';
import { showMacConsent, listenForMacSetup, announceMacSetup } from './mac-consent.js';
import { createPerspectiveViews } from './perspective-ui.js';
import { renderRevisitPanel } from './revisit.js';
import { recordRelations } from './record-relations.js';
import { createOffonViews, offonRoute, renderOffonBody } from './offon-projects.js';

const app = document.getElementById('app');
const pages = {dashboard:'대시보드', archive:'전체 기록', guides:'실무 가이드', perspectives:'나의 관점', ontology:'온톨로지', codex:'Codex', projects:'프로젝트', offon:'Offon 프로젝트', links:'저장한 링크'};
const kinds = {codex:'작업 카드', note:'메모', decision:'결정', link:'링크', document:'문서', activity:'파일 변경'};
const fields = [['decisions','결정 · 근거'],['outcomes','결과 · 배운 점'],['checks','검증 · 한계'],['next_steps','남은 일']];
const paths = {
  brand:['M3 8 12 3l9 5-9 5z','m3 12 9 5 9-5','m3 16 9 5 9-5'],
  dashboard:['M3 3h7v7H3z','M14 3h7v7h-7z','M3 14h7v7H3z','M14 14h7v7h-7z'],
  archive:['M4 3h16v5H4z','M5 8v12h14V8','M9 12h6'],
  guides:['M12 6c-2-2-6-3-10-2v15c4-1 8 0 10 2 2-2 6-3 10-2V4c-4-1-8 0-10 2z','M12 6v15'],
  projects:['M3 7V5a1 1 0 0 1 1-1h5l2 3h9v13H3z'],
  offon:['M3 4h7v6H3z','M14 14h7v6h-7z','M6 10v7h8'],
  perspectives:['M5 4h14v17l-7-4-7 4z','M9 9h6'],
  ontology:['M5 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4','M19 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4','M19 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4','m7 7 10-3','m7 9 10 8'],
  links:['m10 13 4-4','M8 15l-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0','M16 9l1-1a3 3 0 0 0-4-4l-3 3'],
  link:['m10 14 4-4','M9 16l-2 2a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0','m15 8 2-2a3.5 3.5 0 1 1 5 5l-4 4a3.5 3.5 0 0 1-5 0'],
  codex:['M4 4h16v16H4z','m8 9 3 3-3 3','M13 15h3'],
  note:['M5 3h14v15l-3 3H5z','M8 8h8','M8 12h6'],
  decision:['m12 3 9 9-9 9-9-9z','m9 12 2 2 4-4'],
  document:['M5 3h9l5 5v13H5z','M14 3v6h5','M8 13h8','M8 16h5'],
  activity:['m3 13 4 0 3-8 4 14 3-8h4'],
  search:['M16 16l5 5','M18 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0'],
  user:['M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0','M4 21v-2a8 5 0 0 1 16 0v2'],
  clock:['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0','M12 7v5l3 2'],
  menu:['M3 6h18','M3 12h18','M3 18h18'], close:['m6 6 12 12','M18 6 6 18'],
  logout:['M10 4H4v16h6','M9 12h12','m17 8 4 4-4 4'],
  lock:['M5 10h14v11H5z','M8 10V7a4 4 0 1 1 8 0v3'],
  fingerprint:['M4 11a8 8 0 0 1 16 0v2','M7 12a5 5 0 0 1 10 0v2c0 3 1 5 2 6','M10 12a2 2 0 0 1 4 0v3c0 3 1 5 2 7','M4 14c0 3-.5 4-1 5','M7 15c0 3-.6 5-1.5 6','M10 15c0 2-.3 4-1 6'],
  laptop:['M4 4h16v12H4z','m4 16-2 4h20l-2-4','M10 18h4'],
  download:['M12 3v12','m7 10 5 5 5-5','M4 16v5h16v-5'],
  check:['m4 12 5 5L20 6'],
  refresh:['M20 7v5h-5','M19 11a7.5 7.5 0 1 0-1 7'],
  right:['m9 5 7 7-7 7'], left:['m15 5-7 7 7 7'],
  calendar:['M3 6h18v15H3z','M7 3v6','M17 3v6','M3 11h18'],
  more:['M4 7h16','M4 12h16','M4 17h16'],
  external:['M12 4h8v8','M20 4 9 15','M10 5H4v15h15v-6'],
  sun:['M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0','M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2'],
  filter:['M3 6h18','M6 12h12','M9 18h6']
};
function e(tag, cls, value) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (value !== undefined && value !== null) node.textContent = value;
  return node;
}
function icon(name, cls='') {
  const ns = 'http://www.w3.org/2000/svg', node = document.createElementNS(ns,'svg');
  for (const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'20',height:'20',fill:'none',stroke:'currentColor','stroke-width':'1.65','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true','class':('icon '+cls).trim()})) node.setAttribute(key,value);
  for (const d of paths[name] || paths.note) { const p = document.createElementNS(ns,'path'); p.setAttribute('d',d); node.append(p); }
  return node;
}
function button(cls, label, action, glyph) {
  const el=e('button',cls); el.type='button';
  if(glyph) el.append(icon(glyph));
  if(label) el.append(e('span','',label));
  el.addEventListener('click',action); return el;
}
function iconButton(cls,label,glyph,action) {
  const el=button(cls,'',action,glyph);el.setAttribute('aria-label',label);el.title=label;return el;
}
function box(cls,...children){const v=e('div',cls);v.append(...children.filter(Boolean));return v;}
function section(cls,...children){const v=e('section',cls);v.append(...children.filter(Boolean));return v;}
function safeUrl(value,allowThread=false) {
  if (typeof value !== 'string' || !value) return '';
  if(allowThread && /^codex:\/\/threads\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value))return value;
  try { const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:''; } catch { return ''; }
}
const num = n=>new Intl.NumberFormat('ko-KR').format(n);
const date = (ts,opts={year:'numeric',month:'long',day:'numeric'}) => new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',...opts}).format(new Date(ts));
const keyOf = ts=>new Date(new Date(ts).getTime()+32400000).toISOString().slice(0,10);
const oneDay=86400000;
function dayStart(){return Date.parse(keyOf(Date.now())+'T00:00:00+09:00');}
function shortDate(ts) {
  const key=keyOf(ts),today=keyOf(Date.now());if(key===today)return '오늘';if(key===keyOf(dayStart()-oneDay))return '어제';
  return date(ts,{year:'2-digit',month:'2-digit',day:'2-digit'}).replace(/\s/g,'').replace(/\.$/,'');
}
function linkEl(text,url,allowThread=false){
  const target=safeUrl(url,allowThread);if(!target)return null;
  const a=e('a','source-link');a.href=target;if(!target.startsWith('codex:')){a.target='_blank';a.rel='noopener noreferrer';}
  a.append(e('span','',text),icon('external'));return a;
}
function textList(v){return Array.isArray(v)?v.filter(x=>typeof x==='string'&&x.trim()):[];}
function groupProjects(records) {
  const counts=new Map();
  for(const r of records) if(r.project){const old=counts.get(r.project);if(old)old.count++;else counts.set(r.project,{name:r.project,count:1,latest:r.created_at});}
  return [...counts.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'ko'));
}
const freshPerspectives=()=>({evidence:[],applications:[],perspectiveError:'',perspectiveReady:false});
const state={page:'dashboard',project:'',kind:'',query:'',sort:'new',p:1,records:[],byId:new Map(),projects:[],session:getSession(),pending:false,error:'',loadToken:0,...freshPerspectives()};
let loadingController=null,detailController=null,lastModal=null,shell,sidebar,main,top,search,account,crumb;
let updateDetailPerspectives=null;
let archiveSnapshot=null;
let codexQueueView=null,codexReference=null;
function codexRoute(){
  const match=/^#codex(?:\/([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}))?$/i.exec(location.hash);
  return match?(match[1]||''):null;
}
function linkedPage(){
  if(offonRoute(location.hash)!==null)return 'offon';
  if(location.hash==='#projects')return 'projects';
  if(location.hash==='#guides')return 'guides';
  return codexRoute()===null?null:'codex';
}
function replacePageHash(hash){
  const url=new URL(location.href);
  url.hash=hash;
  if(url.href!==location.href)history.replaceState(null,'',url);
}
function recordCodexRoute(thread){replacePageHash(thread?'codex/'+thread:'codex');}
const perspectiveViews=createPerspectiveViews({state,e,button,box,section,icon,pageHeader,head,detail,navigate,expire,renderPage,fetchArchive});
const offonViews=createOffonViews({state,e,box,section,button,icon,pageHeader,head,empty,linkEl,detail,expire});
const searchIndex=new WeakMap();
function indexed(r){
  if(!searchIndex.has(r)) searchIndex.set(r,[r.title,r.project,kinds[r.kind],r.purpose,r.body,...(r.tags||[]),...fields.flatMap(([k])=>textList(r[k]))].filter(Boolean).join(' ').toLocaleLowerCase('ko').normalize('NFC'));
  return searchIndex.get(r);
}
function setRecords(list){state.records=list;state.byId=new Map(list.map(r=>[r.id,r]));state.projects=groupProjects(list);}
function navigate(page, project='', fromHash=false){
  if(!pages[page])return;
  if(lastModal?.open)lastModal.close();
  if(page==='offon'&&!fromHash&&location.hash!=='#offon')history.pushState(null,'','#offon');
  Object.assign(state,{page,project,kind:'',query:'',sort:'new',p:1});search.value='';
  repaint();main.focus({preventScroll:true});window.scrollTo({top:0,behavior:'auto'});
}
function makeNav(){
  const nav=e('nav','nav-list');nav.setAttribute('aria-label','보관함 탐색');
  for(const [k,label] of Object.entries(pages)){
    const active=k===state.page&&!state.project;
    const b=button('nav-item'+(active?' is-active':''),label,()=>navigate(k),k);
    if(active)b.setAttribute('aria-current','page');nav.append(b);
  }
  return nav;
}
function sideContent(){
  const brand=button('brand','',()=>navigate('dashboard'));
  brand.setAttribute('aria-label','제2의 뇌 대시보드');
  brand.append(box('brand-mark',icon('brand')),e('strong','brand-name','제2의 뇌'));
  const area=box('side-projects');
  if(state.projects.length){
    area.append(e('div','side-section-label','프로젝트'));
    for(const [i,row] of state.projects.slice(0,4).entries()){
      const b=button('project-shortcut'+(state.project===row.name?' is-active':''),'',()=>navigate('archive',row.name));
      b.title=row.name;b.append(e('i','project-dot color-'+i),e('span','project-shortcut-name',row.name));area.append(b);
    }
  }
  const foot=box('side-account',box('account-avatar',icon('user')),box('account-text',e('strong','account-name','내 보관함'),e('span','account-caption',state.session.user.email)));
  foot.append(iconButton('icon-button signout','로그아웃','logout',logout));
  return [brand,makeNav(),area,foot];
}
function initShell(){
  shell=box('app-shell');sidebar=e('aside','sidebar');sidebar.id='sidebar';
  const ws=box('workspace');top=e('header','topbar');
  const toggle=iconButton('icon-button menu-toggle','탐색 메뉴 열기','menu',mobileMenu);
  const bread=box('breadcrumb',e('span','breadcrumb-root','워크스페이스'),e('span','breadcrumb-divider','/'));
  crumb=e('strong','breadcrumb-current',pages.dashboard);bread.append(crumb);
  const searchLabel=e('label','global-search');search=e('input','search-input');search.type='search';search.placeholder='기록 검색';search.autocomplete='off';search.setAttribute('aria-label','전체 기록 검색');
  search.addEventListener('input',()=>{if(state.page!=='archive'){Object.assign(state,{page:'archive',project:'',kind:'',sort:'new'});}state.query=search.value;state.p=1;repaint();});
  searchLabel.append(icon('search'),search,e('kbd','key-hint','/'));
  account=box('topbar-account');
  top.append(toggle,bread,box('topbar-tools',searchLabel,account));
  main=e('main','main-content');main.id='main-content';main.tabIndex=-1;
  ws.append(top,main);shell.append(sidebar,ws);app.replaceChildren(shell);
}
function accountContent(){
  const passkey=button('secondary-button account-action passkey-settings','패스키 등록',passkeyModal,'fingerprint');
  passkey.title='패스키 등록';passkey.setAttribute('aria-label','패스키 등록');
  const refresh=iconButton('icon-button refresh-button','최신 기록 불러오기','refresh',fetchArchive);
  refresh.disabled=state.pending;
  return [passkey,button('login-button connect-button','Mac 연결',connectMacModal,'laptop'),
          refresh];
}
function repaint(){sidebar.replaceChildren(...sideContent());crumb.textContent=pages[state.page]; account.replaceChildren(...accountContent());renderPage();}
function modal(cls,label){
  if(lastModal?.open) lastModal.close();
  const d=e('dialog','modal '+cls);d.setAttribute('aria-label',label);
  d.addEventListener('click',ev=>{if(ev.target===d&&d.getAttribute('aria-busy')!=='true'){const r=d.getBoundingClientRect();if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom)d.close();}});
  d.addEventListener('cancel',ev=>{if(d.getAttribute('aria-busy')==='true')ev.preventDefault();});
  d.addEventListener('close',()=>{if(lastModal===d)lastModal=null;d.remove();},{once:true});
  app.append(d);lastModal=d;return d;
}
function mobileMenu(){const d=modal('nav-modal','보관함 탐색');d.append(iconButton('icon-button modal-close','메뉴 닫기','close',()=>d.close()),...sideContent());d.showModal();}
function head(title, right=null){return box('section-head',e('h2','section-title',title),right);}
function pageHeader(title,subtitle='',action=null){
 const h=e('h1','page-title',title);const c=box('page-heading',h);
 if(subtitle)c.append(e('p','page-subtitle',subtitle));
 return box('page-header',c,action?box('view-actions',action):null);
}
function stats(){
  const today=dayStart();
  const weekStart=today-6*oneDay, priorStart=weekStart-7*oneDay, weekEnd=today+oneDay;
  let weekly=0, prior=0;
  for(const record of state.records){
    const timestamp=Date.parse(record.created_at);
    if(timestamp>=weekStart&&timestamp<weekEnd)weekly++;
    else if(timestamp>=priorStart&&timestamp<weekStart)prior++;
  }
  const difference=weekly-prior;
  const compared=difference?'지난주보다 '+num(Math.abs(difference))+'건 '+(difference>0?'증가':'감소'):'지난주와 같은 기록 수';
  const firstProject=state.projects[0];
  const cards=state.records.filter(r=>r.kind==='codex').length;
  const defs=[
    ['전체 기록',state.records.length,'건','archive','작업 카드 '+num(cards)+'건 포함'],
    ['프로젝트',state.projects.length,'개','projects',firstProject?firstProject.name+' · '+num(firstProject.count)+'건':'프로젝트로 분류한 기록 없음'],
    ['최근 7일',weekly,'건','activity',compared]
  ];
  return box('stats-grid',...defs.map(([label,total,unit,glyph,foot],i)=>{
    const c=box('stat-card stat-'+i);
    const v=e('strong','stat-value',num(total));v.append(e('span','stat-unit',unit));
    c.append(box('stat-top',box('stat-icon',icon(glyph)),e('span','stat-label',label)),v,e('span','stat-foot',foot));return c;
  }));
}
function dashboard(){
  const end=dayStart(), start=end-83*oneDay;
  const hero=section('hero');
  const statsByWeek=Array(12).fill(0);
  for(const r of state.records){const period=Math.floor((new Date(r.created_at).getTime()-start)/(7*oneDay));if(period>=0&&period<12)statsByWeek[period]++;}
  const activeWeeks=statsByWeek.filter(Boolean).length;
  const heroTitle=e('h2','hero-title','나의 기록 지도');
  const range=date(start,{month:'2-digit',day:'2-digit'}).replace(/\s/g,'').replace(/\.$/,'')+' — '+date(end,{month:'2-digit',day:'2-digit'}).replace(/\s/g,'').replace(/\.$/,'');
  const copy=box('hero-copy',e('span','hero-label','최근 12주'),heroTitle,e('p','hero-note',range+'  ·  '+num(activeWeeks)+'주 활동'));
  const art=box('hero-art');art.setAttribute('aria-hidden','true');hero.append(copy,art);
  const more=button('text-button view-all','전체 보기',()=>navigate('archive'));
  const revisit=state.perspectiveReady&&!state.pending?renderRevisitPanel({
    records:state.records,evidence:state.evidence,applications:state.applications,
    onOpen:record=>detail(record,true),onBrowse:()=>navigate('perspectives')
  }):null;
  return [pageHeader('작업 서재','',box('date-stamp',icon('calendar'),e('span','',date(Date.now(),{year:'numeric',month:'long',day:'numeric',weekday:'short'})))),hero,stats(),revisit,
    box('dashboard-grid',section('panel records-panel',head('최근 기록',more),recordList(state.records.slice(0,5))),activityPanel())].filter(Boolean);
}
function datedTime(r){const t=e('time','record-date',shortDate(r.created_at));t.dateTime=r.created_at;t.title=date(r.created_at);return t;}
function recordList(rows){
  const list=box('record-list');
  const selected=new Set(state.evidence.map(row=>row.recordId));
  if(!rows.length){list.append(empty('기록이 없습니다.'));return list;}
  for(const r of rows){
    const b=button('record-row','',()=>detail(r));
    const kind=Object.hasOwn(kinds,r.kind)?r.kind:'note';
    const meta=box('record-meta',e('span','type-tag tag-'+kind,kinds[r.kind]||'기록'));
    if(r.project)meta.append(e('span','meta-divider','·'),e('span','record-project',r.project));
    if(selected.has(r.id))meta.append(e('span','selected-record-tag','선별함'));
    const headline=e('span','record-title',r.title||'제목 없는 기록');
    b.append(box('record-icon type-'+kind,icon(kind)),box('record-main',headline,meta),box('record-end',datedTime(r),icon('right','row-chevron')));
    list.append(b);
  }
  return list;
}
function activityPanel(){
  const panel=section('panel activity-panel');panel.append(head('기록 활동',e('span','section-meta','최근 7일')));
  const days=Array.from({length:7},(_,i)=>({key:keyOf(dayStart()-(6-i)*oneDay),total:0,time:dayStart()-(6-i)*oneDay}));
  const counts=new Map(days.map(d=>[d.key,d]));
  for(const r of state.records){const d=counts.get(keyOf(r.created_at));if(d)d.total++;}
  const peak=Math.max(1,...days.map(d=>d.total));
  const chart=box('chart-bars');chart.setAttribute('role','img');chart.setAttribute('aria-label',days.map(d=>d.key+' '+d.total+'건').join(', '));
  for(const day of days){
    const col=box('chart-column'+(day.key===keyOf(Date.now())?' is-today':''));
    col.title=date(day.time,{month:'long',day:'numeric'})+' · '+day.total+'건';
    const bar=e('div','chart-bar'+(day.total===0?' is-zero':''));bar.style.height=Math.max(day.total?5:2,Math.round(day.total/peak*100))+'%';
    col.append(box('chart-track',bar),e('span','chart-label',date(day.time,{weekday:'narrow'})));chart.append(col);
  }
  panel.append(chart);
  const projects=box('activity-projects');
  const ranked=state.projects.slice(0,3);
  if(ranked.length){
    projects.append(e('h3','activity-subhead','기록이 많은 프로젝트'));
    ranked.forEach((p,i)=>{
      const b=button('project-rank','',()=>navigate('archive',p.name));b.append(e('i','project-dot color-'+i),e('span','rank-name',p.name),e('span','rank-value',num(p.count)+'건'));projects.append(b);
    });panel.append(projects);
  }
  return panel;
}
function empty(text, action=null) {
  return box('empty-state',box('empty-icon',icon('archive')),e('p','',text),action);
}
function selectFilter(label,value,pairs,change,css=''){
  const node=e('select','filter-select '+css);node.setAttribute('aria-label',label);
  for(const [key,title] of pairs){const option=e('option','',title);option.value=key;node.append(option);}
  node.value=value;node.addEventListener('change',()=>{change(node.value);state.p=1;renderPage();main.querySelector('.'+css)?.focus();});
  return node;
}
function archive(){
 const isLinks=state.page==='links';
 const projectSelect=selectFilter('프로젝트 필터',state.project,[['','모든 프로젝트'],...state.projects.map(p=>[p.name,p.name])],v=>{state.project=v;sidebar.replaceChildren(...sideContent());},'project-select');
 const typeSelect=selectFilter('기록 종류 필터',state.kind,[['','모든 종류'],...Object.entries(kinds)],v=>{state.kind=v;},'type-select');
 const sortSelect=selectFilter('정렬 기준',state.sort,[['new','최신순'],['old','오래된순']],v=>{state.sort=v;},'sort-select');
 const controls=box('filters',projectSelect,isLinks?null:typeSelect,sortSelect);
 const text=state.query.trim().toLocaleLowerCase('ko').normalize('NFC').split(/\s+/).filter(Boolean);
 const hits=state.records.filter(r=>(!state.project||state.project===r.project)&&(!isLinks||r.kind==='link')&&(!state.kind||state.kind===r.kind)&&(!text.length||text.every(t=>indexed(r).includes(t))));
 if(state.sort==='old')hits.reverse();
 const pageSize=12,pagesTotal=Math.max(1,Math.ceil(hits.length/pageSize));state.p=Math.min(state.p,pagesTotal);
 const label=state.project||pages[state.page];
 const summary=e('span','search-summary','기록 '+num(hits.length)+'건');
 const body=section('panel archive-panel'); body.append(box('archive-toolbar',summary,controls));
 if(hits.length)body.append(recordList(hits.slice((state.p-1)*pageSize,state.p*pageSize)));
 else body.append(empty(text.length?'검색 결과가 없습니다.':isLinks?'저장한 링크가 없습니다.':'조건에 맞는 기록이 없습니다.',
    text.length||state.project||state.kind?button('text-button','필터 지우기',()=>navigate(state.page)):null));
 if(pagesTotal>1){
   const changeBy=offset=>{state.p+=offset;renderPage();main.querySelector('.archive-panel')?.scrollIntoView({block:'start'});main.querySelector('[data-page-focus]')?.focus({preventScroll:true});};
   const prev=iconButton('page-button','이전 페이지','left',()=>changeBy(-1)),next=iconButton('page-button','다음 페이지','right',()=>changeBy(1));
   prev.disabled=state.p===1;next.disabled=state.p===pagesTotal;(next.disabled?prev:next).setAttribute('data-page-focus','');
   body.append(box('pagination',prev,e('span','page-count',state.p+' / '+pagesTotal),next));
 }
 return [pageHeader(label),body];
}
function projectPage(){
  const grid=box('project-grid');
  state.projects.forEach((p,i)=>{
    const b=button('project-card','',()=>navigate('archive',p.name));b.append(box('project-card-icon color-'+(i%4),icon('projects')),e('h2','project-title',p.name),e('span','project-count','기록 '+num(p.count)+'건'),e('span','project-latest','최근 '+date(p.latest,{month:'long',day:'numeric'})));grid.append(b);
  });
  if(!state.projects.length)grid.append(empty('프로젝트로 분류한 기록이 없습니다.'));
  return [pageHeader('프로젝트',num(state.projects.length)+'개 프로젝트',
    button('secondary-button','Offon 프로젝트 보기',()=>navigate('offon'),'offon')),grid];
}
function guidesPage(){
  const phases=['범위 합의','연동 설계','고객 검수','오픈·인수인계','운영 대응'];
  const groups=new Map(phases.map(phase=>[phase,[]]));
  let count=0;
  for(const record of state.records){
    if(record.kind!=='document')continue;
    const tags=textList(record.tags).map(tag=>tag.normalize('NFC').trim());
    if(!tags.includes('실무가이드'))continue;
    count++;
    const stages=new Set(tags.filter(tag=>tag.startsWith('단계/')).map(tag=>tag.slice(3).trim()).filter(Boolean));
    if(!stages.size)stages.add('단계 미분류');
    for(const stage of stages){
      if(!groups.has(stage))groups.set(stage,[]);
      groups.get(stage).push(record);
    }
  }
  const header=pageHeader(pages.guides,'',e('span','section-meta',num(count)+'개 가이드'));
  if(!count)return [header,empty('저장된 실무 가이드가 없습니다.')];
  const shelf=box('guide-shelf');
  for(const [stage,items] of groups){
    if(items.length)shelf.append(section('panel',head(stage),recordList(items)));
  }
  return [header,shelf];
}
function renderPage(){
  if(state.page!=='codex'){
    codexQueueView=null;codexReference=null;
    if(state.page==='guides')replacePageHash('guides');
    else if(state.page==='projects')replacePageHash('projects');
    else if(state.page==='offon'){if(offonRoute(location.hash)===null)replacePageHash('offon');}
    else if(linkedPage())replacePageHash('');
  }else if(codexRoute()===null)recordCodexRoute('');
  if(state.pending&&!state.records.length){
    main.setAttribute('aria-busy','true');
    main.replaceChildren(pageHeader(state.page==='dashboard'?'작업 서재':pages[state.page]),box('loading-state',e('span','spinner'),e('p','loading-copy','기록을 불러오는 중…')));
    return;
  }
  main.removeAttribute('aria-busy');
  if(state.error){
    const err=box('error-banner',e('span','',state.error),button('text-button','다시 불러오기',fetchArchive));
    err.setAttribute('role','alert');
    if(!state.records.length){main.replaceChildren(pageHeader('작업 서재'),err);return;}
    main.replaceChildren(err);
  }else{main.replaceChildren();}
  const renderers={
    dashboard,projects:projectPage,guides:guidesPage,perspectives:perspectiveViews.page,
    offon:()=>offonViews.page(offonRoute(location.hash)),
    codex:()=>codexQueueView??=codexQueuePage({e,box,section,button,pageHeader,expire,date,
      source:codexReference,byId:()=>state.byId,openSource:detail,
      initialThread:codexRoute(),onThread:recordCodexRoute}),
    ontology:()=>ontologyPage({e,button,box,section,pageHeader,date,byId:()=>state.byId,expire,
      openSource:(record,field)=>detail(record,false,field)})
  };
  const blocks=(renderers[state.page]||archive)();
  if(state.pending&&state.records.length){
    const sync=e('p','archive-sync-status','저장된 기록을 표시하고 있어요. 변경분을 확인하는 중…');
    sync.setAttribute('role','status');main.append(sync);
  }
  main.append(...blocks);
}
function renderLogin(notice='',retryRestore=false) {
  const screen=e('main','auth-screen');
  screen.id='main-content';screen.tabIndex=-1;
  const brand=box('auth-brand',box('brand-mark',icon('brand')),e('span','brand-name','제2의 뇌'));
  const identity=box('auth-identity',brand,box('auth-identity-copy',
    e('h2','','작업 서재'),e('p','','Codex 작업 카드와 저장한 자료를 한곳에서 찾아보세요.')));
  const art=box('auth-art');art.setAttribute('aria-hidden','true');identity.append(art);
  const title=e('h1','auth-title','내 보관함 로그인');
  const intro=e('p','modal-description','제2의 뇌에 연결한 계정으로 들어오세요.');
  const content=box('auth-content',title,intro);
  const pairingNotice=e('p','session-notice');pairingNotice.setAttribute('role','status');
  pairingNotice.hidden=true;content.append(pairingNotice);announceMacSetup(pairingNotice);
  if(notice){const n=e('p','session-notice',notice);n.setAttribute('role','status');content.append(n);}
  if(retryRestore)content.append(button('text-button','세션 복구 다시 시도',openWorkspace));
  const status=e('p','form-error');status.setAttribute('role','alert');status.hidden=true;
  const form=e('form','auth-form');
  function field(label,type,autocomplete){
    const wrap=e('label','form-field');
    const input=e('input','form-input');input.type=type;input.name=type==='email'?'email':'password';
    input.autocomplete=autocomplete;input.required=true;
    if(type==='email')input.placeholder='name@example.com';
    wrap.append(e('span','field-label',label),input);form.append(wrap);return input;
  }
  const email=field('이메일','email','username');
  const password=field('앱 비밀번호','password','current-password');
  const supported=passkeysSupported();
  const submit=e('button',supported?'secondary-button auth-submit':'primary-button auth-submit','이메일로 로그인');
  submit.type='submit';form.append(submit);
  const passkey=button('primary-button auth-passkey','패스키로 로그인',()=>authenticate(true),'fingerprint');
  if(supported){
    content.append(passkey,e('p','auth-help','등록한 패스키를 Touch ID 등으로 확인합니다.'),box('auth-divider',e('span','','또는')));
  }
  content.append(form,status);
  content.append(e('p','auth-footnote',supported?'처음이라면 이메일로 로그인한 뒤 패스키를 등록하세요.':'패스키를 지원하는 브라우저에서는 지문으로 로그인할 수 있습니다.'));
  let pending=false;
  async function authenticate(usePasskey){
    if(pending)return;
    pending=true;status.hidden=true;submit.disabled=true;passkey.disabled=true;
    const action=usePasskey?passkey.querySelector('span'):submit;
    const label=action.textContent;action.textContent=usePasskey?'패스키 확인 중…':'로그인 중…';
    content.setAttribute('aria-busy','true');
    try{
      const session=usePasskey?await signInWithPasskey():await signIn(email.value.trim(),password.value);
      password.value='';await enterWorkspace(session);
    }catch(error){
      if(!screen.isConnected)return;
      status.textContent=error.message||'로그인하지 못했습니다.';status.hidden=false;
      if(!usePasskey){password.focus();password.select();}
    }finally{
      pending=false;submit.disabled=false;passkey.disabled=false;action.textContent=label;content.removeAttribute('aria-busy');
    }
  }
  form.addEventListener('submit',event=>{event.preventDefault();authenticate(false);});
  screen.append(box('auth-layout',identity,content));app.replaceChildren(screen);document.title='로그인 · 제2의 뇌';
}
const consentActions = {
  onLogout:logout,
  onWorkspace(){
    const session=getSession();
    if(session)enterWorkspace(session);
    else expire();
  }
};
async function enterWorkspace(session){
  archiveSnapshot=null;
  Object.assign(state,{session,page:linkedPage()||'dashboard',project:'',kind:'',query:'',p:1,sort:'new',error:'',...freshPerspectives()});
  setRecords([]);document.title='작업 서재 · 제2의 뇌';
  if(showMacConsent(app,consentActions))return;
  initShell();
  await fetchArchive();
}
function passkeyModal(){
  const d=modal('setup-modal','패스키 등록');
  const close=iconButton('icon-button modal-close','패스키 창 닫기','close',()=>d.close());
  const heading=e('h2','modal-title','패스키 등록');
  const text=e('p','modal-description','이 계정에 패스키를 저장하면 다음 로그인부터 Touch ID 등으로 본인을 확인할 수 있습니다.');
  const email=e('p','setup-identity',state.session.user.email);
  d.append(close,box('setup-mark',icon('fingerprint')),heading,text,email);
  if(passkeysSupported()){
    const feedback=e('p','setup-feedback');feedback.setAttribute('role','status');feedback.hidden=true;
    const action=button('primary-button setup-action','이 계정에 패스키 등록',enroll,'fingerprint');
    const controller=new AbortController();
    d.addEventListener('close',()=>controller.abort(),{once:true});
    async function enroll(){
      action.disabled=true;feedback.hidden=true;
      try{
        await registerPasskey({signal:controller.signal});
        if(!d.open)return;
        action.replaceChildren(icon('check'),e('span','','패스키 등록 완료'));
        feedback.className='setup-feedback success';feedback.textContent='다음부터 로그인 화면에서 ‘패스키로 로그인’을 선택하세요.';feedback.hidden=false;
      }catch(error){
        if(!d.open||controller.signal.aborted)return;
        if(error.code==='AUTH_REQUIRED'){d.close();expire();return;}
        action.disabled=false;feedback.className='setup-feedback form-error';feedback.textContent=error.message||'패스키를 등록하지 못했습니다.';feedback.hidden=false;
      }
    }
    d.append(action,feedback);
  }else{
    d.append(e('p','setup-feedback','패스키 등록을 지원하는 브라우저에서 이 계정으로 로그인해 주세요.'));
  }
  d.showModal();
}
function connectMacModal(){
  const d=modal('setup-modal mac-setup','Mac 연결');
  const close=iconButton('icon-button modal-close','Mac 연결 창 닫기','close',()=>d.close());
  const isMac=/Mac/i.test(navigator.userAgentData?.platform||navigator.platform)&&!(navigator.maxTouchPoints>1&&/MacIntel/i.test(navigator.platform));
  d.append(close,box('setup-mark',icon('laptop')),e('h2','modal-title',isMac?'이 Mac 연결':'새 Mac 연결'),
    e('p','modal-description','이 Mac에 남아 있는 이전 Codex 작업을 카드로 정리합니다. 이후 Mac에 로그인해 있는 동안 15분마다 새 작업을 이 보관함에 동기화합니다.'),
    e('p','setup-identity',state.session.user.email));
  if(isMac){
    const list=e('ol','setup-steps');
    for(const line of ['설치 파일을 내려받아 압축을 풉니다.','‘이 맥 연결.command’를 열고 브라우저에서 계정을 확인해 연결을 승인합니다.'])list.append(e('li','',line));
    const download=e('a','primary-button setup-action');download.href='./downloads/second-brain-mac.zip';download.download='second-brain-mac.zip';
    download.addEventListener('click',()=>listenForMacSetup(app,consentActions));
    download.append(icon('download'),e('span','','Mac 연결 파일 다운로드'));
    const sync=e('a','secondary-button setup-action sync-now','지금 동기화');
    const hint=e('p','setup-subtitle','이 계정에 이미 연결한 Mac이라면');
    const owner=state.session.user.id;
    sync.setAttribute('aria-disabled','true');
    crypto.subtle.digest('SHA-256',new TextEncoder().encode(owner.toLowerCase())).then(digest=>{
      if(!d.isConnected||state.session?.user.id!==owner)return;
      const tag=Array.from(new Uint8Array(digest).slice(0,16),b=>b.toString(16).padStart(2,'0')).join('');
      sync.href='secondbrain-atlas://sync/'+tag;
      sync.removeAttribute('aria-disabled');
    }).catch(()=>{hint.textContent='Mac 연결 파일을 다시 열어 동기화를 시작하세요.';});
    d.append(list,download,box('existing-mac',hint,sync,
      e('p','auth-help','버튼이 열리지 않으면 위 설치 파일로 연결 도구를 업데이트하세요.')));
  }else{
    d.append(e('p','setup-feedback','연결할 Mac의 브라우저에서 이 사이트에 로그인하고 ‘Mac 연결’을 눌러주세요.'));
  }
  d.showModal();
}
function infoBlock(title,values){
  if(!values.length)return null;
  const sec=section('detail-section',e('h3','detail-label',title));
  if(values.length===1)sec.append(e('p','detail-text',values[0]));
  else{const list=e('ul','detail-list');for(const v of values)list.append(e('li','',v));sec.append(list);}
  return sec;
}
async function detail(record,focusTools=false,sourceField=''){
  detailController?.abort();const controller=new AbortController();detailController=controller;
  const d=modal('detail-modal','기록 상세');d.addEventListener('close',()=>controller.abort(),{once:true});
  const head=box('detail-header',e('span','detail-kicker','기록 상세'),iconButton('icon-button modal-close','기록 닫기','close',()=>d.close()));
  const content=box('detail-content');d.append(head,content);
  let shown=null;
  const perspectiveSlot=box('detail-perspectives');
  function renderTools(){
    if(shown)perspectiveSlot.replaceChildren(perspectiveViews.tools(shown,focusTools));
  }
  updateDetailPerspectives=renderTools;
  d.addEventListener('close',()=>{if(updateDetailPerspectives===renderTools)updateDetailPerspectives=null;},{once:true});
  function paint(r,loading=false,error=''){
    const kind=Object.hasOwn(kinds,r.kind)?r.kind:'note';
    const meta=box('detail-meta',e('span','type-tag tag-'+kind,kinds[r.kind]||'기록'),
        r.project?e('span','detail-project',r.project):null);
    const attrs=box('detail-attrs',box('detail-date',icon('calendar'),e('span','',date(r.created_at))),r.device?box('detail-device',icon('archive'),e('span','',r.device)):null);
    content.replaceChildren(meta,e('h2','detail-title',r.title||'제목 없는 기록'),attrs);
    if(loading){const l=e('p','detail-loading','기록을 불러오는 중…');l.setAttribute('role','status');content.append(l);return;}
    if(error){content.append(box('error-banner',e('span','',error),button('text-button','다시 시도',()=>detail(record))));return;}
    shown=r;
    content.append(perspectiveSlot);renderTools();
    if(focusTools)requestAnimationFrame(()=>perspectiveSlot.querySelector('button,summary')?.focus({preventScroll:true}));
    if(r.kind==='codex'){
      const status={aborted:'중단된 작업',incomplete:'완료 여부 미확인'}[r.state];if(status)content.append(e('p','detail-state',status));
      const entries=[['purpose','목적',r.purpose?[r.purpose]:[]],...fields.map(([k,label])=>[k,label,textList(r[k])])];
      for(const [key,label,values] of entries){const v=infoBlock(label,values);if(v){v.dataset.sourceField=key;content.append(v);}}
      if(r.body)content.append(infoBlock('기록',[r.body]));
    }else{
      const text=r.body||r.purpose||'';
      if(text){
        const body=infoBlock(r.kind==='link'?'요약':'기록',[text]);
        if(r.kind==='document'&&r.tags?.some(t=>/^Offon(?: |$)|^offon-id\//.test(t)))
          renderOffonBody(body.querySelector('.detail-text'),text,linkEl);
        body.dataset.sourceField='document';content.append(body);
      }
      if(r.kind==='link'&&['pending','metadata_only'].includes(r.state))content.append(e('p','detail-state',r.state==='pending'?'본문 확인 대기':'제목만 확인'));
    }
    const tags=(r.tags||[]).filter(t=>t!==r.project&&!/^offon-(id|key)\//.test(t));
    if(tags.length)content.append(box('detail-tags',...tags.map(t=>e('span','detail-tag',t))));
    const isCodex=r.kind==='codex',url=r.url||r.source;
    const anchor=linkEl(isCodex?'원래 Codex 채팅 열기':'출처 열기',url,isCodex);
    const send=button('text-button','이 기록으로 Codex에 요청',()=>{
      codexReference=r;codexQueueView=null;recordCodexRoute('');navigate('codex');
    });
    content.append(box('detail-source',anchor,send));
    if(!anchor&&r.source&&!r.source.includes('://'))content.append(infoBlock('출처',[r.source]));
    if(r.detail){const details=e('details','capture-details');details.append(e('summary','','수집 정보'),e('p','detail-text',r.detail));content.append(details);}
    content.append(recordRelations(r,{
      e, button, box, records:()=>state.records, byId:()=>state.byId, kindLabel:kind=>kinds[kind]||'기록',
      openRecord:detail, expire, signal:controller.signal
    }));
    if(sourceField)requestAnimationFrame(()=>{
      if(!d.open)return;
      const anchor=[...content.querySelectorAll('[data-source-field]')].find(node=>node.dataset.sourceField===sourceField);
      if(!anchor)return;
      anchor.classList.add('source-highlight');anchor.tabIndex=-1;
      anchor.focus({preventScroll:true});anchor.scrollIntoView({block:'start',behavior:'instant'});
    });
  }
  const load=Boolean(state.session&&record.kind!=='codex');paint(record,load);d.showModal();
  if(load){
    try{const result=await getDetail(record.id,record.kind,{signal:controller.signal});if(!controller.signal.aborted&&result)paint(result);}
    catch(ex){if(!controller.signal.aborted){if(ex.code==='AUTH_REQUIRED'){d.close();expire();}else paint(record,false,ex.message||'기록을 불러오지 못했습니다.');}}
  }
}
function returnToLogin(notice=''){
  state.loadToken++;loadingController?.abort();detailController?.abort();
  archiveSnapshot=null;
  offonViews.reset();
  codexQueueView=null;codexReference=null;
  if(lastModal?.open)lastModal.close();
  Object.assign(state,{session:null,page:'dashboard',project:'',kind:'',query:'',p:1,sort:'new',pending:false,error:'',...freshPerspectives()});
  setRecords([]);renderLogin(notice);
  shell=sidebar=main=top=search=account=crumb=null;
}
function expire(){returnToLogin('로그인 시간이 만료됐습니다. 다시 로그인해 주세요.');}
async function logout(){
  const task=signOut();returnToLogin();
  try{await task;}catch{/* The tab discarded its local session immediately. */}
}
async function fetchArchive(){
  if(!state.session)return;
  const token=++state.loadToken;loadingController?.abort();const controller=new AbortController();loadingController=controller;
  state.pending=true;state.error='';repaint();updateDetailPerspectives?.();
  const apply=(snapshot,pending)=>{
    if(state.loadToken!==token||controller.signal.aborted)return;
    archiveSnapshot=snapshot;
    if(state.records!==snapshot.records)setRecords(snapshot.records);
    Object.assign(state,{pending,evidence:snapshot.evidence,applications:snapshot.applications,
      perspectiveReady:!snapshot.perspectiveError,perspectiveError:snapshot.perspectiveError||''});
    repaint();updateDetailPerspectives?.();
  };
  try{
    const snapshot=await syncArchive(state.session.user.id,archiveSnapshot,{
      signal:controller.signal,onCached:cached=>apply(cached,true),onProgress:n=>{
        if(state.loadToken!==token)return;const label=main.querySelector('.loading-copy');
        if(label&&n>0)label.textContent='기록 '+num(n)+'건을 불러오는 중…';
      }
    });
    apply(snapshot,false);
  }catch(ex){
    if(state.loadToken!==token||controller.signal.aborted)return;
    if(ex.code==='AUTH_REQUIRED'){expire();return;}
    state.pending=false;state.error=ex.message||'기록을 불러오지 못했습니다.';repaint();updateDetailPerspectives?.();
  }
}
async function openWorkspace(){
  const current=getSession();
  if(current){await enterWorkspace(current);return;}
  if(!hasTabSession()){renderLogin();return;}
  const screen=e('main','auth-screen');
  screen.id='main-content';
  const wait=box('loading-state',e('span','spinner'),e('p','loading-copy','로그인 상태를 복구하는 중…'));
  wait.setAttribute('role','status');screen.append(wait);app.replaceChildren(screen);
  try{
    const restored=await restoreTabSession();
    if(restored)await enterWorkspace(restored);
    else renderLogin();
  }catch(error){
    if(error.code==='AUTH_REQUIRED'){expire();return;}
    renderLogin(error.message||'로그인 상태를 확인하지 못했습니다.',hasTabSession());
  }
}
openWorkspace();
window.addEventListener('hashchange',()=>{
  if(!state.session||!main)return;
  const page=linkedPage();
  if(page){codexQueueView=null;navigate(page,'',true);}
  else if(!location.hash&&['guides','codex','offon','projects'].includes(state.page))navigate('dashboard');
});
window.addEventListener('pageshow',event=>{
  if(event.persisted)window.location.reload();
});
document.addEventListener('keydown',ev=>{
  if(!state.session||!search)return;
  if(ev.key==='/'&&!ev.ctrlKey&&!ev.altKey&&!ev.metaKey&&!lastModal?.open&&!/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'')){
    ev.preventDefault();search.focus();search.select();
  }
  if(ev.key==='Escape'&&document.activeElement===search){search.value='';state.query='';state.p=1;repaint();search.blur();}
});
