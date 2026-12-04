import {cancelCodexJob,loadCodexQueue,sendCodexJob} from './api.js';

const states = {
  queued:'대기 중',running:'실행 중',canceling:'취소하는 중',completed:'완료',failed:'실패',canceled:'취소됨'
};
const stages = {starting:'Mac에서 Codex를 여는 중',working:'요청을 검토하는 중',answering:'답변을 정리하는 중'};
const reachable = device => Date.now()-Date.parse(device.last_seen)<60000;
const availability = device => !reachable(device)?'연결 끊김':device.ready?'받을 수 있음':'Codex 로그인 필요';

export function codexQueuePage({e,box,section,button,pageHeader,expire,date,source,byId,openSource}) {
  const region=box('codex-queue');
  const control=new AbortController();
  let selectedSource=source;
  let devices=[];
  let sending=false;
  let reading=false;
  let renderedDevices='';
  let renderedLog='';
  const connect=download(e, 'Codex 연결 파일 다운로드');
  const setup=e('details','panel codex-setup');
  setup.append(e('summary','','Mac에서 Codex 연결 켜기'),
    e('p','','작업 서재에 연결된 Mac에서 압축을 풀고 ‘Codex 실행 연결.command’를 여세요. 그 Mac에서 이미 로그인한 ChatGPT 계정을 사용합니다.'),
    connect);

  const heading=e('h2','','새 작업');
  const device=e('select','filter-select');
  device.name='codex-worker';
  const deviceLabel=e('label','codex-field');
  deviceLabel.append(e('span','','실행할 Mac'),device);
  const intent=e('textarea','codex-prompt');
  intent.name='codex-prompt';intent.rows=4;intent.required=true;intent.maxLength=6000;
  intent.placeholder='예를 들어 실험 기록에서 다음 검증 항목을 정리해줘.';
  const label=e('label','codex-field');label.append(e('span','','Codex에 보낼 요청'),intent);
  const attachment=box('codex-attachment');
  if(selectedSource)attachment.append(e('span','','참고 기록 · '+selectedSource.title),
    button('text-button','참고 기록 빼기',()=>{selectedSource=null;attachment.replaceChildren();}));
  const submit=e('button','primary-button','Codex에 보내기');submit.type='submit';submit.disabled=true;
  const feedback=e('p','codex-feedback');feedback.setAttribute('role','status');
  const form=e('form','codex-compose');form.append(deviceLabel,label,attachment,submit,feedback);
  const log=section('panel codex-history',e('h2','','최근 Codex 작업'));
  const jobs=box('codex-job-list');
  log.append(jobs);
  region.append(section('panel codex-request',heading,form),setup,log);

  function readable(error) {
    if (!region.isConnected) return;
    if (error.code==='AUTH_REQUIRED') {expire();return;}
    feedback.textContent=error.message||'Codex 연결을 확인하지 못했습니다.';
    feedback.classList.add('form-error');
  }

  function renderDevices(items) {
    const previous=device.value;
    devices=items;
    const signature=JSON.stringify(items.map(item=>[item.id,item.label,availability(item)]));
    if(signature===renderedDevices){updateButton();return;}
    renderedDevices=signature;
    const options=[];
    if(!items.length) {
      const emptyOption=e('option','','연결한 Mac 없음');emptyOption.value='';options.push(emptyOption);
    }
    for(const item of items){
      const entry=e('option','',item.label+' · '+availability(item));
      entry.value=item.id;
      options.push(entry);
    }
    device.replaceChildren(...options);
    device.value=devices.some(row=>row.id===previous)?previous:(devices.find(item=>item.ready&&reachable(item))?.id||devices[0]?.id||'');
    device.disabled=!items.length||sending;
    updateButton();
  }

  function updateButton() {
    const active=devices.find(item=>item.id===device.value);
    submit.disabled=sending||!active?.ready||!reachable(active);
  }

  function renderJobs(items) {
    const signature=renderedDevices+JSON.stringify(items.map(({updated_at,...row})=>row));
    if(signature===renderedLog)return;
    renderedLog=signature;
    const open=new Set([...jobs.querySelectorAll('details[open]')].map(element=>element.dataset.jobId));
    if(!items.length){jobs.replaceChildren(e('p','codex-muted','이 서재에서 보낸 작업이 없습니다.'));return;}
    const widgets=items.map((item,index)=>{
      const entry=e('details','codex-job');entry.dataset.jobId=item.id;
      entry.open=open.has(item.id)||(!jobs.childElementCount&&index===0)||['queued','running','canceling'].includes(item.status);
      const headline=e('summary','codex-job-heading');
      const title=item.prompt.replace(/\s+/g,' ');
      headline.append(e('span','codex-badge '+item.status,states[item.status]||'상태 확인 중'),
        e('strong','',title.slice(0,78)+(title.length>78?'…':'')));
      entry.append(headline,e('p','codex-muted',date(item.created_at,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})),
        e('p','codex-job-prompt',item.prompt));
      const record=byId().get(item.source_id);
      if(record)entry.append(button('text-button','참고 기록 열기',()=>openSource(record)));
      if(item.status==='running'){
        const runner=devices.find(row=>row.id===item.worker_id);
        entry.append(e('p','codex-live-stage',runner&&!reachable(runner)?
          'Mac이 다시 연결되면 작업 상태를 확인할 수 있어요.':stages[item.stage]));
      }
      if(item.result)entry.append(e('div','codex-answer',item.result));
      if(item.failure)entry.append(e('p','form-error',item.failure));
      if(item.status==='queued'||item.status==='running'){
        const cancel=button('text-button','작업 취소',async()=>{
          cancel.disabled=true;
          try{await cancelCodexJob(item.id);await refresh();}
          catch(error){readable(error);cancel.disabled=false;}
        });
        entry.append(cancel);
      }
      return entry;
    });
    jobs.replaceChildren(...widgets);
  }

  async function refresh() {
    if(reading||control.signal.aborted)return;
    reading=true;
    try{
      const result=await loadCodexQueue({signal:control.signal});
      if(!region.isConnected)return;
      renderDevices(result.devices);
      renderJobs(result.jobs);
    }catch(error){if(!control.signal.aborted)readable(error);}
    finally{reading=false;}
  }

  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const text=intent.value.trim();
    if(!text){intent.setCustomValidity('보낼 요청을 적어주세요.');intent.reportValidity();return;}
    if(submit.disabled||sending)return;
    sending=true;updateButton();device.disabled=true;intent.disabled=true;
    feedback.classList.remove('form-error');feedback.textContent='요청을 보내는 중…';
    try{
      await sendCodexJob(device.value,text,selectedSource?.id);
      if(!region.isConnected)return;
      intent.value='';
      feedback.textContent='요청을 보냈어요. 선택한 Mac에서 받으면 상태가 바뀝니다.';
      await refresh();
    }catch(error){readable(error);}
    finally{sending=false;intent.disabled=false;device.disabled=!devices.length;updateButton();}
  });
  intent.addEventListener('input',()=>intent.setCustomValidity(''));
  device.addEventListener('change',updateButton);
  const timer=setInterval(()=>{
    if(!region.isConnected){clearInterval(timer);control.abort();return;}
    if(!document.hidden)refresh();
  },3000);
  refresh();
  return [pageHeader('Codex','연결한 Mac의 Codex에 요청을 보내고 상태와 답변을 확인하세요.'),region];
}

function download(e,label) {
  const anchor=e('a','secondary-button',label);
  anchor.href='./downloads/second-brain-mac.zip';
  anchor.download='second-brain-mac.zip';
  return anchor;
}
