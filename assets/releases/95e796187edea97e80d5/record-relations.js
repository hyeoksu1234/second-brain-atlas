import { addRecordRelation, loadRecordRelations, removeRecordRelation, updateRecordRelation } from './api.js';

const relationshipNames = {
  evidence: { choice: '이 기록의 근거', forward: '근거', reverse: '이 기록을 근거로 삼음' },
  counterexample: { choice: '이 기록의 반례', forward: '반례', reverse: '이 기록이 반례로 쓰임' },
  follow_up: { choice: '이 기록의 후속 작업', forward: '후속 작업', reverse: '이 기록의 선행 작업' }
};
const pageLength = 8;
const searchText = value => (value || '').normalize('NFKC').toLocaleLowerCase('ko-KR');
const threadSource = /^codex:\/\/threads\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

function chatNeighbors(record, archive) {
  if (record.kind !== 'codex' || !threadSource.test(record.source)) return [];
  const time = Date.parse(record.created_at);
  let before, after;
  for (const candidate of archive) {
    if (candidate.kind !== 'codex' || candidate.source !== record.source || candidate.id === record.id) continue;
    const candidateTime = Date.parse(candidate.created_at);
    if (candidateTime < time && (!before || candidateTime > before.time)) before = {record:candidate,time:candidateTime};
    if (candidateTime > time && (!after || candidateTime < after.time)) after = {record:candidate,time:candidateTime};
  }
  return [['이전 작업',before?.record],['다음 작업',after?.record]].filter(([,item]) => item);
}

export function recordRelations(record, context) {
  const {e, button, box, records, byId, kindLabel, openRecord, expire, signal} = context;
  const panel = e('section','relation-panel');
  const heading = e('h3','relation-title','기록 연결');
  const add = button('text-button','기록 연결하기',() => openEditor());
  const feedback = e('p','relation-feedback');
  feedback.setAttribute('role','status');
  const rows = box('relation-rows');
  const editor = box('relation-editor');
  panel.append(box('relation-heading',heading,add),feedback,rows,editor);
  const neighbors = chatNeighbors(record,records());
  if (neighbors.length) {
    const chat = box('relation-context',e('h4','','같은 Codex 채팅'));
    for (const [caption,item] of neighbors) {
      chat.append(box('relation-context-row',e('span','',caption),
        button('relation-record',item.title,() => openRecord(item))));
    }
    panel.append(chat);
  }

  let links = [];
  let limit = pageLength;
  add.disabled = true;

  function message(text = '', error = false) {
    feedback.textContent = text;
    feedback.classList.toggle('form-error', error);
  }

  function report(error) {
    if (signal.aborted) return;
    if (error.code === 'AUTH_REQUIRED') { expire(); return; }
    message(error.message || '기록의 연결을 처리하지 못했습니다.', true);
    if (error.code === 'RELATION_CHANGED') {
      feedback.append(button('text-button','다시 불러오기',() => load()));
    }
  }

  function renderRows() {
    rows.replaceChildren();
    if (!links.length) {
      rows.append(e('p','relation-empty','근거, 반례, 후속 작업을 다른 기록과 연결해 보세요.'));
      return;
    }
    const ordered = links.slice().sort((a,b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    for (const link of ordered.slice(0, limit)) {
      const outward = link.fromId === record.id;
      const target = byId().get(outward ? link.toId : link.fromId);
      const label = relationshipNames[link.kind]?.[outward ? 'forward' : 'reverse'];
      const title = target ? button('relation-record',target.title,() => openRecord(target)) :
        e('span','relation-empty','연결된 기록을 보려면 전체 목록을 새로고침하세요.');
      const remove = button('text-button','연결 삭제',() => confirmDelete(link, target));
      rows.append(box('relation-row',
        e('span','relation-tag '+link.kind,label),
        title,
        e('p','relation-reason',link.reason),
        box('relation-actions',button('text-button','이유 수정',() => openEditor(link)),remove)
      ));
    }
    if (ordered.length > limit) rows.append(button('text-button','연결 더 보기',() => {
      const previousLimit = limit;
      limit += pageLength;
      renderRows();
      rows.querySelectorAll('.relation-row')[previousLimit]?.querySelector('button')?.focus();
    }));
  }

  async function load() {
    add.disabled = true;
    editor.replaceChildren();
    rows.replaceChildren();
    message('연결을 불러오는 중…');
    try {
      const fetched = await loadRecordRelations(record.id,{signal});
      if (signal.aborted) return;
      links = fetched;
      add.disabled = false;
      message();
      renderRows();
    } catch (error) {
      report(error);
      if (!signal.aborted) rows.append(button('text-button','다시 불러오기',() => load()));
    }
  }

  function closeEditor() {
    editor.replaceChildren();
    add.disabled = false;
    add.focus();
  }

  async function write(operation, after, confirmation, status) {
    const available = [...panel.querySelectorAll('button:not(:disabled), input:enabled, textarea:enabled, select:enabled')];
    for (const control of available) control.disabled = true;
    message(status);
    try {
      const changes = await operation();
      if (signal.aborted) return;
      after(changes);
      renderRows();
      closeEditor();
      message(confirmation);
    } catch (error) {
      report(error);
    } finally {
      for (const control of available) control.disabled = false;
    }
  }

  function confirmDelete(link, target) {
    add.disabled = true;
    message();
    const cancel = button('secondary-button','취소',closeEditor);
    editor.replaceChildren(
      e('p','',target ? '“'+target.title+'”과의 연결을 삭제할까요?' : '이 연결을 삭제할까요?'),
      box('relation-actions',cancel,button('perspective-danger','연결 삭제 확인',() =>
        write(() => removeRecordRelation(link),() => {
          links = links.filter(row => row.id !== link.id);
        },'연결을 삭제했습니다.','연결을 삭제하는 중…')))
    );
    cancel.focus();
  }

  function openEditor(link) {
    add.disabled = true;
    message();
    const form = e('form','relation-form');
    let selected;
    let select;
    const reason = e('textarea');
    reason.name = 'relation-reason';
    reason.required = true;
    reason.maxLength = 500;
    reason.rows = 2;
    reason.value = link?.reason || '';
    const why = e('label','relation-field');
    why.append(e('span','','연결한 이유'),reason);
    const save = e('button','primary-button',link ? '이유 저장' : '연결 저장');
    save.type = 'submit';

    if (!link) {
      select = e('select');
      for (const [kind,names] of Object.entries(relationshipNames)) {
        const option = e('option','',names.choice);
        option.value = kind;
        select.append(option);
      }
      const field = e('label','relation-field');
      field.append(e('span','','어떤 연결인가요?'),select);
      const choose = box('relation-picker');
      const query = e('input','relation-search');
      query.type = 'search';
      query.setAttribute('aria-label','연결할 기록 검색');
      query.placeholder = '기록 제목, 프로젝트 또는 태그';
      const results = box('relation-results');
      const picked = e('p','relation-picked');
      picked.setAttribute('role','status');
      save.disabled = true;
      function search() {
        const words = searchText(query.value).trim().split(/\s+/).filter(Boolean);
        const matches = [];
        for (const candidate of records()) {
          if (candidate.id === record.id) continue;
          if (words.length) {
            const index = searchText([candidate.title, candidate.project, ...candidate.tags].join(' '));
            if (!words.every(word => index.includes(word))) continue;
          }
          matches.push(candidate);
          if (matches.length > 6) break;
        }
        results.replaceChildren();
        for (const candidate of matches.slice(0,6)) {
          const match = button('relation-choice','',() => {
            selected = candidate;
            picked.textContent = candidate.title + ' 선택됨';
            for (const control of results.querySelectorAll('button')) control.setAttribute('aria-pressed','false');
            match.setAttribute('aria-pressed','true');
            save.disabled = false;
            reason.focus();
          });
          match.setAttribute('aria-pressed',String(selected?.id === candidate.id));
          match.append(e('strong','',candidate.title),e('span','',[
            kindLabel(candidate.kind),candidate.project
          ].filter(Boolean).join(' · ')));
          results.append(match);
        }
        const summary = !matches.length ? '일치하는 기록이 없습니다.' : matches.length > 6 && words.length ?
          '다른 단어를 더 입력해 범위를 좁힐 수 있어요.' : '';
        if (summary) results.append(e('p','relation-empty',summary));
      }
      query.addEventListener('input',search);
      choose.append(query,picked,results);
      form.append(field,choose);
      search();
    }
    form.append(why,box('relation-actions',save,button('secondary-button','취소',closeEditor)));
    form.addEventListener('submit',event => {
      event.preventDefault();
      const note = reason.value.trim();
      if (!note) { reason.setCustomValidity('연결한 이유를 적어주세요.'); reason.reportValidity(); return; }
      if (!link && !selected) return;
      const operation = link ? () => updateRecordRelation(link,note) :
        () => addRecordRelation(record.id,selected.id,select.value,note);
      write(operation,saved => {
        links = [saved,...links.filter(row => row.id !== saved.id)];
      },'연결을 저장했습니다.','연결을 저장하는 중…');
    });
    reason.addEventListener('input',() => reason.setCustomValidity(''));
    editor.replaceChildren(form);
    (select || reason).focus();
  }

  load();
  return panel;
}
