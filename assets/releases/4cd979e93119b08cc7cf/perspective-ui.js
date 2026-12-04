import {
  savePerspectiveEvidence, removePerspectiveEvidence,
  savePerspectiveApplication, removePerspectiveApplication
} from './api.js';
import { suggestPerspectives, perspectivePatterns } from './perspectives.js';

const kinds = {criterion:'판단 기준', observation:'관찰', counterexample:'반례'};

export function createPerspectiveViews({state,e,button,box,section,icon,pageHeader,head,detail,navigate,expire,renderPage,fetchArchive}) {
  const browse = () => navigate('archive');
  const textAction = (label,action) => button('text-button perspective-action',label,action);
  const kindTag = row => e('span','perspective-kind '+row.kind,kinds[row.kind]);
  const title = id => state.byId.get(id)?.title || '기록 불러오기 필요';
  function sourceButton(id, prefix='') {
    const record=state.byId.get(id);
    if(!record)return e('span','perspective-meta','기록 목록을 새로고침해 주세요.');
    const b=button('perspective-source-link',prefix+title(id),()=>detail(record,true));
    b.title=prefix+title(id);
    return b;
  }
  function unavailable() {
    if(state.pending)return e('p','perspective-meta','관점을 불러오는 중…');
    const message=box('perspective-warning',e('span','',state.perspectiveError||'관점을 불러오지 못했습니다.'),
      textAction('다시 불러오기',fetchArchive));
    message.setAttribute('role','alert');return message;
  }
  function page() {
    const header=pageHeader('나의 관점','선별한 이유와 실제 작업에서 달라진 점을 모았습니다.',
      button('secondary-button perspective-cta','기록에서 선별하기',browse,'archive'));
    if(state.pending||!state.perspectiveReady)return [header,unavailable()];
    if(!state.evidence.length){
      const panel=section('panel perspective-empty',box('perspective-symbol',icon('perspectives')),
        e('h2','','첫 관점을 남겨보세요.'),e('p','perspective-meta','다시 쓰고 싶은 링크나 작업 카드를 열고, 무엇을 기억할지 내 말로 적어보세요.'),
        button('primary-button','전체 기록 열기',browse));
      return [header,panel];
    }
    const patterns=perspectivePatterns(state.records,state.evidence,state.applications);
    const sections=[header];
    const patternsPanel=section('panel perspective-patterns',head('작업에서 보인 경향'));
    if(patterns.length){
      for(const pattern of patterns){
        const sources=box('perspective-citations');
        const refs=e('details','perspective-refs');
        refs.append(e('summary','','근거 기록 보기'),sources);
        refs.addEventListener('toggle',()=>{
          if(!refs.open||sources.childElementCount)return;
          for(const id of new Set(pattern.sourceIds))sources.append(sourceButton(id,'선별 · '));
          for(const id of new Set(pattern.targetIds))sources.append(sourceButton(id,'적용 · '));
        });
        patternsPanel.append(box('perspective-pattern',e('p','',pattern.text),refs));
      }
    }else{
      const next=state.records.find(r=>(r.kind==='codex'||r.kind==='decision')&&r.id!==state.evidence[0].recordId);
      patternsPanel.append(box('perspective-pattern',e('p','perspective-meta',
        '서로 다른 프로젝트나 Codex 채팅에서 같은 질문을 남기거나 같은 관점을 적용하면, 여기에 경향과 근거 기록이 함께 나타납니다.'),
        next?textAction('최근 작업에서 관점 꺼내보기',()=>detail(next,true)):null));
    }
    sections.push(patternsPanel);
    const panel=section('panel perspective-library');
    const summary=e('span','section-meta','적용 기록 '+state.applications.length+'건');
    panel.append(head('선별한 관점 '+state.evidence.length+'개',summary));
    const counts=new Map();
    for(const use of state.applications)counts.set(use.sourceId,(counts.get(use.sourceId)||0)+1);
    const rows=state.evidence.slice().sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.recordId.localeCompare(b.recordId));
    const list=box('perspective-list');panel.append(list);
    let shown=0;
    const more=button('secondary-button perspective-more','더 보기',()=>appendRows(true));
    function appendRows(focus=false) {
      const start=shown;const end=Math.min(shown+15,rows.length);
      for(const row of rows.slice(start,end)){
        const applied=counts.get(row.recordId)||0;
        const entry=e('article','perspective-entry');
        const metadata=box('perspective-entry-top',kindTag(row),applied?e('span','perspective-meta','작업에 적용 '+applied+'회'):null);
        const source=sourceButton(row.recordId,'원래 기록 · ');
        entry.append(metadata,e('p','perspective-reason',row.reason));
        if(row.question)entry.append(e('p','perspective-question',row.question));
        entry.append(source);list.append(entry);
        if(focus&&shown===start){entry.tabIndex=-1;entry.focus();}
        shown++;
      }
      more.hidden=shown>=rows.length;
    }
    panel.append(more);appendRows();sections.push(panel);return sections;
  }

  function field(label,name,max,value,required=false) {
    const wrap=e('label','perspective-field'), input=e('textarea');
    input.name=name;input.rows=2;input.maxLength=max;input.required=required;input.value=value||'';
    wrap.append(e('span','',label),input);return {wrap,input};
  }
  function submit(label) {
    const node=e('button','primary-button',label);node.type='submit';return node;
  }
  function tools(record,startExpanded=false) {
    const shell=box('perspective-tools');
    if(state.pending||!state.perspectiveReady){shell.append(unavailable());return shell;}
    const owner=state.session;
    const live=e('p','perspective-feedback');live.setAttribute('role','status');live.hidden=true;
    const body=box('perspective-tool-body');shell.append(live,body);
    let editing='',confirming='',busy=false,picked='';
    const existing=()=>state.evidence.find(row=>row.recordId===record.id);
    function renderAndFocus(selector='') {
      render();
      if(selector)body.querySelector(selector)?.focus({preventScroll:true});
    }
    function edit(key) {
      confirming='';editing=key;live.hidden=true;
      renderAndFocus(key?'form textarea':'[data-first]');
    }
    function confirm(key) {
      editing='';confirming=key;live.hidden=true;
      renderAndFocus(key?'.perspective-confirm .secondary-button':'[data-first]');
    }
    async function mutate(write,apply,message) {
      if(busy)return;
      busy=true;live.hidden=true;
      const dialog=shell.closest('dialog');
      const active=Array.from(dialog.querySelectorAll('button:not(:disabled),textarea:not(:disabled),select:not(:disabled)'));
      active.forEach(el=>{el.disabled=true;});dialog.setAttribute('aria-busy','true');
      try{
        const result=await write();
        if(state.session!==owner)return;
        apply(result);editing='';confirming='';renderPage();
        if(shell.isConnected){
          live.className='perspective-feedback';live.textContent=message;live.hidden=false;
          renderAndFocus('[data-first]');
        }
      }catch(error){
        if(state.session!==owner)return;
        if(error.code==='AUTH_REQUIRED'){expire();return;}
        live.className='perspective-feedback form-error';live.textContent=error.message||'저장하지 못했습니다. 다시 시도해 주세요.';live.hidden=false;
        live.tabIndex=-1;live.focus();
      }finally{
        active.forEach(el=>{el.disabled=false;});dialog.removeAttribute('aria-busy');busy=false;
      }
    }
    function confirmBox(message,label,action) {
      const node=box('perspective-confirm',e('p','',message),
        box('perspective-actions',button('secondary-button','취소',()=>confirm('')),
          button('perspective-danger',label,action)));
      return node;
    }
    function evidenceForm(row) {
      const form=e('form','perspective-form'),type=e('select'),wrap=e('label','perspective-field');
      type.name='kind';
      for(const [key,label] of Object.entries(kinds)){const opt=e('option','',label);opt.value=key;type.append(opt);}
      type.value=row?.kind||'observation';wrap.append(e('span','','어떤 관점인가요?'),type);
      const reason=field('선별한 이유','reason',1000,row?.reason,true);
      const question=field('다른 작업에서 꺼내볼 질문 (선택)','question',300,row?.question);
      form.append(wrap,reason.wrap,question.wrap,box('perspective-actions',submit('관점 저장'),textAction('취소',()=>edit(''))));
      form.addEventListener('submit',event=>{
        event.preventDefault();const value=reason.input.value.trim();
        if(!value){reason.input.setCustomValidity('선별한 이유를 적어주세요.');reason.input.reportValidity();return;}
        mutate(()=>savePerspectiveEvidence(record.id,{reason:value,question:question.input.value.trim(),kind:type.value}),
          saved=>{state.evidence=[saved,...state.evidence.filter(r=>r.recordId!==record.id)];},'내 관점에 저장했습니다.');
      });
      reason.input.addEventListener('input',()=>reason.input.setCustomValidity(''));return form;
    }
    function applicationForm(sourceId,row) {
      const form=e('form','perspective-form');
      const effect=field('적용해 보니 무엇이 달라졌나요?','effect',1000,row?.effect,true);
      effect.input.placeholder='시도한 일과 결과를 적어보세요. 효과가 없었던 이유도 좋습니다.';
      form.append(effect.wrap,box('perspective-actions',submit('적용 결과 저장'),textAction('취소',()=>edit(''))));
      form.addEventListener('submit',event=>{
        event.preventDefault();const value=effect.input.value.trim();
        if(!value){effect.input.setCustomValidity('적용한 결과를 적어주세요.');effect.input.reportValidity();return;}
        mutate(()=>savePerspectiveApplication(sourceId,record.id,value),
          saved=>{state.applications=[saved,...state.applications.filter(r=>r.sourceId!==sourceId||r.targetId!==record.id)];},'두 기록에 적용 결과를 연결했습니다.');
      });
      effect.input.addEventListener('input',()=>effect.input.setCustomValidity(''));return form;
    }
    function applicationResult(use) {
      const prompt=use.sourceQuestion||use.sourceReason;
      return box('perspective-use-result',
        prompt?box('perspective-use-quote',e('span','perspective-meta',use.sourceQuestion?'적용 당시 질문':'적용 당시 선별 이유'),
          e('p','perspective-question',prompt)):null,
        e('span','perspective-meta','적용 결과'),e('p','perspective-effect',use.effect));
    }
    function evidenceBlock(row) {
      const block=box('perspective-choice');
      const label=row?'선별한 내 관점':'내 관점으로 선별';
      const toggle=button(row?'perspective-edit':'secondary-button perspective-cta',row?'수정':label,()=>edit('evidence'),row?undefined:'perspectives');
      toggle.setAttribute('data-first','');
      if(row){
        block.append(box('perspective-entry-top',kindTag(row),toggle),e('p','perspective-reason',row.reason));
        if(row.question)block.append(e('p','perspective-question',row.question));
      }else if(editing!=='evidence'){block.append(toggle);}
      if(editing==='evidence'){
        const form=evidenceForm(row);block.append(form);
        if(row)form.append(textAction('선별 해제',()=>confirm('evidence')));
      }
      if(confirming==='evidence'){
        block.append(confirmBox('이 관점과 이 관점을 사용한 작업의 적용 기록을 함께 지울까요? 원래 작업 카드는 보관됩니다.','선별 해제',()=>{
          mutate(()=>removePerspectiveEvidence(record.id),()=>{
            state.evidence=state.evidence.filter(r=>r.recordId!==record.id);
            state.applications=state.applications.filter(r=>r.sourceId!==record.id);
          },'선별을 해제했습니다.');
        }));
      }
      const uses=state.applications.filter(a=>a.sourceId===record.id);
      if(uses.length){
        const related=e('details','perspective-refs');
        related.append(e('summary','','이 관점을 적용한 작업 '+uses.length+'건'));
        for(const use of uses)related.append(box('perspective-attached',sourceButton(use.targetId),applicationResult(use)));
        block.append(related);
      }
      return block;
    }
    function reuseBlock(expanded) {
      const block=e('details','perspective-reuse');block.open=expanded;
      const applied=state.applications.filter(a=>a.targetId===record.id);
      for(const use of applied){
        const row=box('perspective-attached',sourceButton(use.sourceId,'원본 · '),applicationResult(use));
        if(editing===use.sourceId)row.append(applicationForm(use.sourceId,use),textAction('적용 기록 삭제',()=>confirm(use.sourceId)));
        else row.append(textAction('적용 결과 수정',()=>edit(use.sourceId)));
        if(confirming===use.sourceId)row.append(confirmBox('이 작업에 적은 적용 결과를 삭제할까요?','적용 기록 삭제',()=>{
          mutate(()=>removePerspectiveApplication(use.sourceId,record.id),()=>{
            state.applications=state.applications.filter(r=>r.sourceId!==use.sourceId||r.targetId!==record.id);
          },'적용 기록을 삭제했습니다.');
        }));
        block.append(row);
      }
      const suggestions=suggestPerspectives(record,state.records,state.evidence,state.applications);
      const eligible=state.evidence.filter(row=>row.recordId!==record.id&&!applied.some(a=>a.sourceId===row.recordId));
      if(picked&&!suggestions.some(row=>row.evidence.recordId===picked)){
        const chosen=eligible.find(row=>row.recordId===picked);
        if(chosen)suggestions.unshift({evidence:chosen,explanation:'직접 고른 관점입니다.'});
      }
      if(suggestions.length&&applied.length)block.append(e('h3','','함께 볼 다른 관점'));
      for(const {evidence,explanation} of suggestions){
        const row=box('perspective-suggestion',e('p','perspective-meta',explanation),
          e('p','perspective-prompt',evidence.question||evidence.reason),sourceButton(evidence.recordId,'출처 · '));
        row.append(editing===evidence.recordId?applicationForm(evidence.recordId):textAction('이 작업에 적용',()=>edit(evidence.recordId)));
        block.append(row);
      }
      if(eligible.length>suggestions.length){
        const finder=e('details','perspective-refs');
        const query=e('input','perspective-search');query.type='search';query.placeholder='제목, 선별 이유, 질문 검색';
        query.setAttribute('aria-label','선별한 관점 검색');
        const hits=box('perspective-citations');
        function searchRows() {
          const words=query.value.trim().toLocaleLowerCase('ko').split(/\s+/).filter(Boolean);
          const matches=eligible.filter(row=>{
            const text=[title(row.recordId),row.reason,row.question].join(' ').toLocaleLowerCase('ko');
            return words.every(word=>text.includes(word));
          });
          hits.replaceChildren();
          for(const row of matches.slice(0,12))hits.append(textAction((row.question||row.reason)+' · '+title(row.recordId),()=>{
            picked=row.recordId;edit(row.recordId);
          }));
          if(!matches.length)hits.append(e('p','perspective-meta','검색 결과가 없습니다.'));
          if(matches.length>12)hits.append(e('p','perspective-meta','더 찾으려면 검색어를 입력하세요.'));
        }
        query.addEventListener('input',searchRows);
        finder.append(e('summary','','다른 관점 찾기'),query,hits);
        finder.addEventListener('toggle',()=>{if(finder.open&&!hits.childElementCount)searchRows();});
        block.append(finder);
      }
      if(!block.childElementCount)return null;
      const label=applied.length?'이 작업의 적용 기록 '+applied.length+'건':'이 작업에서 꺼내볼 관점 '+suggestions.length+'개';
      block.prepend(e('summary','',label));return block;
    }
    function render() {
      const expanded=body.querySelector('.perspective-reuse')?.open??startExpanded;
      body.replaceChildren(evidenceBlock(existing()));
      if(record.kind==='codex'||record.kind==='decision'){const reuse=reuseBlock(expanded);if(reuse)body.append(reuse);}
    }
    render();return shell;
  }
  return {page,tools};
}
