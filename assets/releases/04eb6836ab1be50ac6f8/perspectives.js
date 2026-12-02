// Recommendations can use card text. Observations about the user only use their
// own selections, questions and explicitly recorded applications.
const bookkeeping = new Set(['codex', '결정·근거', '결과·배운 점', '검증·한계', '남은 일']);
const common = new Set(('codex 작업 기록 카드 결과 근거 목적 결정 자료 관점 검증 다음 관련 확인 다시 이번 지금 ' +
  '내용 정리 추가 적용 방법 기준 질문 사용 요청 변경 생각 하는 하고 하면 어떤 있는 없는 대한 위해 ' +
  '있게 싶은 같은 좋은 먼저 문제 필요 만들기 해줘 주세요 그리고 수있는 the and with for this that from into').split(' '));
const clean = value => typeof value === 'string' ? value.normalize('NFKC').trim() : '';
const folded = value => clean(value).toLowerCase();
const quote = value => '“' + (value.length > 74 ? value.slice(0, 73).trimEnd() + '…' : value) + '”';

function topicWords(record, note) {
  const project = folded(record.project);
  const tags = (record.tags || []).filter(tag => !bookkeeping.has(folded(tag)) && folded(tag) !== project);
  const context = [record.title, record.purpose, ...tags, note?.reason, note?.question].map(folded).join(' ');
  const words = new Set();
  for (const token of context.match(/[\p{L}\p{N}]+/gu) || []) {
    // Reduce frequent Korean particles so e.g. "접근성을" will match "접근성".
    const word = token.replace(/^([가-힣]{2,}?)(?:에서|에게|으로|까지|부터|보다|처럼|에는|에도|은|는|을|를|과|와|의|에|로|이|가|도)$/u, '$1');
    if (word.length > 1 && word.length <= 32 && !common.has(word) && !/^\d+$/.test(word)) words.add(word);
  }
  return words;
}

function projectOf(record) {
  const project = clean(record?.project);
  return folded(project) === 'codex' ? '' : project;
}

function chatOf(record) {
  const match = /^codex:\/\/threads\/([a-z0-9-]+)\/?$/i.exec(clean(record?.source));
  return match?.[1].toLowerCase() || '';
}

// Choose a stable discovery card per target, even when none share vocabulary.
function discoveryOrder(targetId, sourceId) {
  let hash = 2166136261;
  for (const char of targetId + '/' + sourceId) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

export function suggestPerspectives(record, records, evidence, applications) {
  if (!record?.id || !evidence.length) return [];
  const byId = new Map(records.map(item => [item.id, item]));
  const project = projectOf(record);
  const words = topicWords(record);
  const alreadyUsed = new Set();
  const usedInProject = new Set();
  for (const use of applications) {
    if (use.targetId === record.id) alreadyUsed.add(use.sourceId);
    else if (project && projectOf(byId.get(use.targetId)) === project) usedInProject.add(use.sourceId);
  }
  const ranked = [];
  for (const note of evidence) {
    const source = byId.get(note.recordId);
    if (!source || source.id === record.id || alreadyUsed.has(source.id) || !clean(note.reason)) continue;
    const overlaps = [...topicWords(source, note)].filter(word => words.has(word));
    const usedHere = usedInProject.has(source.id);
    const sameProject = project && project === projectOf(source);
    const score = (usedHere ? 6 : 0) + Math.min(overlaps.length, 3) * 3 + (sameProject ? 2 : 0);
    let explanation = '다른 각도에서 읽어 볼 만한 관점으로 골랐어요.';
    if (usedHere) explanation = '이 프로젝트의 다른 작업에 적용 기록을 남긴 관점이에요.';
    else if (overlaps.length) explanation = '이 작업과 관점 기록에 ' + quote(overlaps.slice(0, 2).join(', ')) + ' 표현이 함께 있어요.';
    else if (sameProject) explanation = '같은 프로젝트에서 선별한 관점이에요.';
    ranked.push({evidence:note, explanation, score, order:discoveryOrder(record.id, source.id)});
  }
  ranked.sort((a, b) => b.score - a.score || a.order - b.order || a.evidence.recordId.localeCompare(b.evidence.recordId));
  const suggestions = ranked.filter(item => item.score > 0).slice(0, 3);
  const discovery = ranked.find(item => item.score === 0);
  if (discovery && suggestions.length < 3) suggestions.push(discovery);
  return suggestions.map(({evidence, explanation}) => ({evidence, explanation}));
}

function distinctContexts(records) {
  const projects = new Set(records.map(projectOf).filter(Boolean));
  const chats = records.map(chatOf);
  const knownChats = new Set(chats.filter(Boolean));
  if (projects.size >= 2 && (knownChats.size !== 1 || chats.some(chat => !chat))) {
    return {count:projects.size, label:'서로 다른 프로젝트 ' + projects.size + '곳'};
  }
  if (knownChats.size >= 2) return {count:knownChats.size, label:'서로 다른 Codex 채팅 ' + knownChats.size + '개'};
  return null;
}

const selectionKinds = {criterion:'판단 기준', counterexample:'반례', observation:'관찰'};

function applicationPatterns(byId, sourceId, links) {
  // A source may be edited after use. Only immutable snapshots establish
  // which version of its reason and question was applied on a target.
  const versions = new Map();
  const otherTargets = new Set();
  for (const use of links) {
    const reason = clean(use.sourceReason);
    if (!reason || typeof use.sourceQuestion !== 'string' || !Object.hasOwn(selectionKinds, use.sourceKind)) {
      otherTargets.add(use.targetId);
      continue;
    }
    const question = clean(use.sourceQuestion);
    const key = JSON.stringify([use.sourceKind, reason, question]);
    if (!versions.has(key)) versions.set(key, {reason, question, kind:use.sourceKind, targets:new Set()});
    versions.get(key).targets.add(use.targetId);
  }
  const patterns = [];
  for (const {reason, question, kind, targets} of versions.values()) {
    const targetIds = [...targets];
    const contexts = distinctContexts(targetIds.map(id => byId.get(id)));
    if (contexts) {
      const text = contexts.label + '에서 같은 ' + selectionKinds[kind] + '의 적용 결과를 기록했어요. ' +
        quote(reason) + (question ? ' 당시 질문은 ' + quote(question) + '였어요.' : '');
      patterns.push({text, sourceIds:[sourceId], targetIds, count:contexts.count});
    } else {
      for (const id of targets) otherTargets.add(id);
    }
  }
  const targetIds = [...otherTargets];
  const contexts = distinctContexts(targetIds.map(id => byId.get(id)));
  if (contexts) {
    patterns.push({text:contexts.label + '에서 같은 원본을 참고한 결과를 기록했어요.',
      sourceIds:[sourceId], targetIds, count:contexts.count});
  }
  return patterns;
}

export function perspectivePatterns(records, evidence, applications) {
  if (!evidence.length) return [];
  const byId = new Map(records.map(item => [item.id, item]));
  const uses = new Map();
  for (const use of applications) {
    const {sourceId, targetId, effect} = use;
    if (sourceId === targetId || !byId.has(targetId) || !clean(effect)) continue;
    if (!uses.has(sourceId)) uses.set(sourceId, []);
    uses.get(sourceId).push(use);
  }

  const patterns = [];
  const exactNotes = new Map();
  for (const note of evidence) {
    if (!byId.has(note.recordId) || !clean(note.reason)) continue;
    if (uses.has(note.recordId)) patterns.push(...applicationPatterns(byId, note.recordId, uses.get(note.recordId)));
    // Only treat material as the same judgement/question when the author has
    // actually used the same wording. Related keywords alone are insufficient.
    for (const field of ['reason', 'question']) {
      const original = clean(note[field]);
      if (!original) continue;
      const key = field + '/' + folded(original).replace(/\s+/g, ' ').replace(/[.?!。？！]+$/, '');
      if (!exactNotes.has(key)) exactNotes.set(key, {field, original, notes:[]});
      exactNotes.get(key).notes.push(note);
    }
  }
  for (const {field, original, notes} of exactNotes.values()) {
    if (notes.length < 2) continue;
    const sourceIds = [...new Set(notes.map(note => note.recordId))];
    const contexts = distinctContexts(sourceIds.map(id => byId.get(id)));
    if (!contexts) continue;
    const kinds = new Set(notes.map(note => note.kind));
    const asBoth = kinds.has('criterion') && kinds.has('counterexample');
    const text = contexts.label + '에서 같은 ' + (field === 'question' ? '질문을' : '선별 이유를') + ' 남겼어요. ' +
      quote(original) + (asBoth ? ' 판단 기준으로 고른 자료와 반례로 고른 자료가 함께 있어요.' : '');
    patterns.push({text, sourceIds, targetIds:[], count:contexts.count});
  }
  return patterns.sort((a, b) => b.count - a.count || a.text.localeCompare(b.text, 'ko'))
    .slice(0, 6).map(({text, sourceIds, targetIds}) => ({text, sourceIds, targetIds}));
}
