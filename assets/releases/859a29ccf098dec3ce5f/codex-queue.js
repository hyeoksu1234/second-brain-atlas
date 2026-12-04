import {
  cancelCodexJob, codexPageSize, getDetail, loadCodexQueue, loadCodexThread, loadCodexThreads, loadCodexTurns, sendCodexJob
} from './api.js';

const activeStates = new Set(['queued','running','canceling']);
const statusLabels = {
  queued:'대기 중', running:'실행 중', canceling:'취소하는 중', completed:'완료', failed:'실패', canceled:'취소됨'
};
const stages = {starting:'Mac에서 Codex를 여는 중', working:'요청을 검토하는 중', searching:'서재에서 근거를 찾는 중', answering:'답변을 정리하는 중'};
const online = device => Boolean(device) && Date.now()-Date.parse(device.last_seen)<60000;
const canRun = device => online(device) && device.ready && device.chat_protocol>=2;
const availability = device => !online(device)?'연결 끊김':device.chat_protocol<2?'연결 업데이트 필요':
  !device.ready?'Codex 로그인 필요':device.chat_protocol>=4?'전체 서재 검색 가능':device.chat_protocol>=3?'서재 검색 가능':'연결됨';
const newest = field => (a,b) => b[field].localeCompare(a[field]) || b.id.localeCompare(a.id);

export function codexQueuePage({e,box,section,button,pageHeader,expire,date,source,byId,openSource,initialThread,onThread}) {
  const controller = new AbortController();
  const signal = controller.signal;
  const rooms = new Map();
  const drafts = new Map();
  let roomId = initialThread || '';
  let selectedSource = source;
  let submission = null;
  let devices = [];
  let turns = [];
  let roomCursor,roomStamp;
  let hasOlderTurns=false,loadingOlder=false,loadingRooms=false,reading=false,refreshQueued=false,sending=false;
  let observedRoom=false,renderedDevices='',renderedRooms='',renderedTurns='';

  const newChat = button('secondary-button','＋ 새 채팅',()=>choose(''));
  const roomList = box('codex-rooms');
  const olderRooms = button('text-button','이전 채팅 더 보기',pageRooms);
  olderRooms.hidden = true;
  const unsignedHelp = e('details','codex-setup');
  const download = e('a','text-button','연결 파일 다운로드');
  download.href='./downloads/second-brain-mac.zip';
  download.download='second-brain-mac.zip';
  unsignedHelp.append(e('summary','','Mac 연결 설정'),
    e('p','','연결 파일에서 ‘Codex 실행 연결.command’를 열어 이 Mac의 Codex를 연결하거나 업데이트하세요.'),download);
  const rail = e('aside','codex-rail');
  rail.setAttribute('aria-label','Codex 채팅 목록');
  rail.append(newChat,e('h2','codex-rail-label','채팅'),roomList,olderRooms,unsignedHelp);

  const mobileList = button('secondary-button codex-mobile-list','채팅 목록',()=>{
    const expanded=rail.classList.toggle('codex-rail-open');
    mobileList.setAttribute('aria-expanded',String(expanded));
  });
  mobileList.setAttribute('aria-expanded','false');
  const title = e('h2','codex-thread-title');
  const device = e('select','filter-select codex-machine');
  device.setAttribute('aria-label','실행할 Mac');
  const toolbar = box('codex-toolbar',mobileList,title,device);
  const transcript = box('codex-transcript');
  transcript.setAttribute('aria-label','Codex 대화');
  const live = e('p','codex-sr');
  live.setAttribute('role','status');
  const intent = e('textarea','codex-prompt');
  intent.name='codex-prompt';intent.rows=3;intent.required=true;intent.maxLength=6000;
  intent.setAttribute('aria-label','Codex에 보낼 메시지');
  const attachment=box('codex-attachment');
  const searchHint=e('p','codex-search-hint');
  searchHint.hidden=true;
  const notice=e('p','codex-feedback');notice.setAttribute('role','status');
  const submit=e('button','primary-button','보내기');submit.type='submit';submit.disabled=true;
  const form=e('form','codex-compose');
  form.append(attachment,intent,box('codex-compose-footer',box('',searchHint,notice),submit));
  const region=box('panel codex-queue',rail,section('codex-conversation',toolbar,transcript,live,form));

  function notify(text='',error=false) {
    notice.textContent=text;notice.classList.toggle('form-error',error);
  }

  function errorMessage(error) {
    if(!region.isConnected||signal.aborted)return;
    if(error.code==='AUTH_REQUIRED'){expire();return;}
    notify(error.message||'Codex 연결을 확인하지 못했어요.',true);
  }

  function activeTurn() {
    return turns.find(row=>activeStates.has(row.status));
  }

  function updateForm() {
    const worker=devices.find(row=>row.id===device.value), pending=activeTurn();
    submit.disabled=sending||!intent.value.trim()||!canRun(worker)||Boolean(pending)||(Boolean(roomId)&&!observedRoom);
    intent.disabled=sending;
    device.disabled=sending||!devices.length;
    intent.placeholder=roomId?'같은 대화에서 이어서 요청하기':'Codex에 무엇을 맡길까요?';
    submit.textContent=sending?'보내는 중…':'보내기';
    searchHint.hidden=!canRun(worker);
    searchHint.textContent=worker?.chat_protocol>=4?'여러 프로젝트의 기록을 한 질문으로 찾아 비교할 수 있어요.':
      '이 Mac의 연결을 업데이트하면 개선된 서재 검색을 쓸 수 있어요.';
  }

  function renderAttachment() {
    attachment.replaceChildren();
    if(!selectedSource)return;
    attachment.append(e('span','','참고 기록 · '+selectedSource.title),
      button('text-button','빼기',()=>{selectedSource=null;submission=null;renderAttachment();}));
  }

  function renderDevices(items) {
    const previous=device.value;
    devices=items;
    const signature=JSON.stringify(items.map(row=>[row.id,row.label,availability(row)]));
    if(signature!==renderedDevices){
      renderedDevices=signature;
      const options=items.map(row=>{
        const option=e('option','',row.label+' · '+availability(row));option.value=row.id;return option;
      });
      if(!options.length)options.push(e('option','','연결한 Mac 없음'));
      device.replaceChildren(...options);
      const preferred=items.filter(canRun).sort((a,b)=>b.chat_protocol-a.chat_protocol)[0]||items[0];
      device.value=items.some(row=>row.id===previous)?previous:(preferred?.id||'');
    }
    updateForm();
  }

  function renderRooms() {
    const entries=[...rooms.values()].sort(newest('updated_at'));
    const signature=JSON.stringify([roomId,entries]);
    if(signature===renderedRooms)return;
    renderedRooms=signature;
    title.textContent=rooms.get(roomId)?.title||(roomId?'Codex 채팅':'새 채팅');
    newChat.setAttribute('aria-pressed',String(!roomId));
    if(!entries.length){roomList.replaceChildren(e('p','codex-muted','아직 채팅이 없어요.'));return;}
    roomList.replaceChildren(...entries.map(room=>{
      const action=button('codex-room','',()=>choose(room.id));
      const day=e('time','codex-room-time',date(room.updated_at,{month:'numeric',day:'numeric'}));day.dateTime=room.updated_at;
      action.append(e('span','codex-room-title',room.title),day);
      if(room.id===roomId)action.setAttribute('aria-current','page');
      return action;
    }));
  }

  function choose(id) {
    if(sending)return;
    drafts.set(roomId,{text:intent.value,source:selectedSource,submission});
    roomId=id;
    const draft=drafts.get(id);
    intent.value=draft?.text||'';selectedSource=draft?.source||null;submission=draft?.submission||null;
    rail.classList.remove('codex-rail-open');mobileList.setAttribute('aria-expanded','false');
    resetTurns();
    renderAttachment();renderRooms();renderTurns(true);updateForm();notify();
    onThread(id);
    refresh();
    intent.focus({preventScroll:true});
  }

  function resetTurns() {
    turns=[];roomStamp=undefined;hasOlderTurns=false;observedRoom=false;renderedTurns='';
  }

  function evidenceLinks(ids) {
    const list=box('codex-evidence');
    list.append(e('p','codex-evidence-label','조회한 서재 기록'));
    ids.forEach((id,index)=>{
      const entry=byId().get(id);
      const action=button('codex-evidence-link',entry?.title||('기록 '+(index+1)+' 열기'),async()=>{
        action.disabled=true;
        try{
          const record=entry||await getDetail(id,undefined,{signal});
          if(region.isConnected)openSource(record);
        }catch(error){errorMessage(error);}
        finally{action.disabled=false;}
      });
      list.append(action);
    });
    return list;
  }

  function renderTurns(forceBottom=false, keepOffset=false) {
    const signature=JSON.stringify([roomId,observedRoom,hasOlderTurns,renderedDevices,
      turns.map(({updated_at,...row})=>row)]);
    if(signature===renderedTurns)return;
    renderedTurns=signature;
    const atBottom=transcript.scrollHeight-transcript.scrollTop-transcript.clientHeight<100;
    const oldHeight=transcript.scrollHeight;
    const oldPosition=transcript.scrollTop;
    const nodes=[];
    if(!turns.length){
      nodes.push(box('codex-empty',e('h3','',roomId&&!observedRoom?'대화를 불러오는 중…':'Codex와 대화하기'),
        roomId?null:e('p','','요청을 보내면 이 채팅에서 계속 이어서 이야기할 수 있어요.')));
    }
    if(hasOlderTurns)nodes.push(button('text-button codex-earlier','이전 메시지 보기',pageTurns));
    for(const turn of [...turns].reverse()){
      const user=box('codex-message codex-user-message',e('div','codex-user-bubble',turn.prompt));
      const record=byId().get(turn.source_id);
      if(record)user.append(button('codex-reference','참고 기록 · '+record.title,()=>openSource(record)));
      nodes.push(user);
      const response=box('codex-message codex-assistant-message',e('strong','codex-author','Codex'));
      if(turn.result)response.append(e('div','codex-answer',turn.result));
      if(turn.evidence_ids?.length)response.append(evidenceLinks(turn.evidence_ids));
      if(!turn.result||turn.status!=='completed'){
        const machine=devices.find(row=>row.id===turn.worker_id);
        const status=turn.status==='running'&&online(machine)?stages[turn.stage]||statusLabels.running:statusLabels[turn.status];
        const hint=machine&&!online(machine)&&activeStates.has(turn.status)?' · Mac 연결을 기다리는 중':'';
        response.append(e('p','codex-turn-status',status+hint));
      }
      if(turn.failure)response.append(e('p','form-error',turn.failure));
      if(turn.status==='queued'||turn.status==='running'){
        response.append(button('text-button','작업 취소',async event=>{
          const cancel=event.currentTarget;cancel.disabled=true;
          try{await cancelCodexJob(turn.id);await refresh();}
          catch(error){errorMessage(error);cancel.disabled=false;}
        }));
      }
      nodes.push(response);
    }
    transcript.replaceChildren(...nodes);
    if(keepOffset)transcript.scrollTop=oldPosition+transcript.scrollHeight-oldHeight;
    else if(forceBottom||atBottom)transcript.scrollTop=transcript.scrollHeight;
    const current=turns[0];
    live.textContent=current?'Codex '+statusLabels[current.status]:'';
  }

  async function updateTurns() {
    if(!roomId)return;
    const requested=roomId;
    if(!rooms.has(requested)){
      const found=await loadCodexThread(requested,{signal});
      if(requested!==roomId||!region.isConnected)return;
      if(!found){roomId='';onThread('');notify('이 계정에서 그 채팅을 찾을 수 없어요.',true);return;}
      rooms.set(found.id,found);
    }
    const changed=roomStamp!==rooms.get(requested).updated_at;
    if(observedRoom&&!changed&&!activeTurn())return;
    const latest=observedRoom&&!changed;
    const rows=await loadCodexTurns(requested,{latest,signal});
    if(requested!==roomId||!region.isConnected)return;
    const prior=new Map(turns.map(row=>[row.id,row]));
    const replacement=!latest&&rows.length===codexPageSize&&!rows.some(row=>prior.has(row.id));
    const merged=replacement?new Map():prior;
    for(const row of rows)merged.set(row.id,row);
    turns=[...merged.values()].sort(newest('created_at'));
    if(!observedRoom||replacement)hasOlderTurns=rows.length===codexPageSize;
    const initial=!observedRoom;
    observedRoom=true;
    roomStamp=rooms.get(requested).updated_at;
    renderTurns(initial);
  }

  async function pageTurns() {
    if(loadingOlder||!roomId||!turns.length)return;
    loadingOlder=true;
    const requested=roomId;
    try{
      const older=await loadCodexTurns(requested,{before:turns.at(-1),signal});
      if(requested!==roomId||!region.isConnected)return;
      const merged=new Map(turns.map(row=>[row.id,row]));
      for(const row of older)merged.set(row.id,row);
      turns=[...merged.values()].sort(newest('created_at'));
      hasOlderTurns=older.length===codexPageSize;
      renderTurns(false,true);
    }catch(error){errorMessage(error);}
    finally{loadingOlder=false;}
  }

  async function pageRooms() {
    if(loadingRooms||!roomCursor)return;
    loadingRooms=true;olderRooms.disabled=true;
    try{
      const older=await loadCodexThreads({before:roomCursor,signal});
      if(!region.isConnected)return;
      for(const entry of older)if(!rooms.has(entry.id))rooms.set(entry.id,entry);
      roomCursor=older.at(-1);
      olderRooms.hidden=older.length<codexPageSize;
      renderRooms();
    }catch(error){errorMessage(error);}
    finally{loadingRooms=false;olderRooms.disabled=false;}
  }

  async function refresh() {
    if(signal.aborted)return;
    if(reading){refreshQueued=true;return;}
    reading=true;
    try{
      const result=await loadCodexQueue({signal});
      if(!region.isConnected)return;
      for(const row of result.threads)rooms.set(row.id,row);
      if(roomCursor===undefined){
        roomCursor=result.threads.at(-1)||null;
        olderRooms.hidden=result.threads.length<codexPageSize;
      }
      renderDevices(result.devices);
      await updateTurns();
      if(!region.isConnected)return;
      renderRooms();renderTurns();updateForm();
    }catch(error){errorMessage(error);}
    finally{
      reading=false;
      if(refreshQueued){refreshQueued=false;if(region.isConnected)void refresh();}
    }
  }

  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const text=intent.value.trim();
    if(!text||submit.disabled||sending)return;
    const origin=roomId;
    const request={device:device.value,source:selectedSource?.id,thread:roomId,text};
    if(!submission||submission.intent!==JSON.stringify(request)){
      submission={id:crypto.randomUUID(),intent:JSON.stringify(request)};
    }
    sending=true;updateForm();notify('메시지를 보내는 중…');
    try{
      const receipt=await sendCodexJob(request.device,request.text,request.source,request.thread,submission.id);
      if(!region.isConnected)return;
      intent.value='';selectedSource=null;submission=null;drafts.delete(origin);
      if(roomId!==receipt.thread_id){
        roomId=receipt.thread_id;resetTurns();onThread(roomId);
      }
      const now=new Date().toISOString();
      turns=[{id:receipt.id,thread_id:roomId,worker_id:request.device,source_id:request.source,
        prompt:request.text,status:'queued',stage:'waiting',created_at:now,updated_at:now},
        ...turns.filter(row=>row.id!==receipt.id)];
      renderAttachment();renderTurns(true);notify();await refresh();
    }catch(error){errorMessage(error);}
    finally{sending=false;updateForm();if(region.isConnected)intent.focus({preventScroll:true});}
  });
  intent.addEventListener('input',()=>{submission=null;updateForm();});
  intent.addEventListener('keydown',event=>{
    // Some browsers report a composition-confirming Enter as key code 229.
    if(event.key!=='Enter'||event.shiftKey||event.isComposing||event.keyCode===229)return;
    event.preventDefault();
    if(!event.repeat&&!submit.disabled)form.requestSubmit(submit);
  });
  device.addEventListener('change',()=>{submission=null;updateForm();});
  const timer=setInterval(()=>{
    if(!region.isConnected){clearInterval(timer);controller.abort();return;}
    if(!document.hidden)refresh();
  },3000);
  renderAttachment();renderRooms();renderTurns(true);updateForm();refresh();
  return [pageHeader('Codex'),region];
}
