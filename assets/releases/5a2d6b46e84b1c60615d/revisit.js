import { suggestPerspectives } from './perspectives.js';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function action(label, onClick) {
  const button = element('button', 'text-button', label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function recordLink(caption, record, onOpen) {
  const button = element('button', 'revisit-record');
  button.type = 'button';
  button.append(element('span', 'revisit-caption', caption), element('strong', '', record.title));
  button.addEventListener('click', () => onOpen(record));
  return button;
}

// The archive arrives newest first. Offer a small starting point even before
// the first perspective exists, using only information visible on the cards.
function startingRecords(records) {
  const withDecisions = records.find(r => r.kind === 'decision' || r.decisions?.length);
  const withNotes = records.find(r => ['link', 'note', 'document'].includes(r.kind) && r.id !== withDecisions?.id);
  const choices = [];
  if (withDecisions) choices.push(['결정이 담긴 기록', withDecisions]);
  if (withNotes) choices.push(['저장해 둔 자료', withNotes]);
  if (!choices.length && records[0]) choices.push(['최근 기록', records[0]]);
  return choices;
}

export function renderRevisitPanel({records, evidence, applications, onOpen, onBrowse}) {
  if (!records.length) return null;
  const panel = element('section', 'panel revisit-panel');
  const heading = element('div', 'revisit-heading');
  const title = element('h2', 'section-title');
  heading.append(title, action('나의 관점 열기', onBrowse));
  panel.append(heading);
  const links = element('div', 'revisit-links');

  if (!evidence.length) {
    title.textContent = '다시 꺼내 쓸 첫 기록';
    panel.append(element('p', 'revisit-intro', '다음 작업에서도 떠올리고 싶은 기록을 열고, 왜 골랐는지 한 줄 남겨 보세요.'));
    for (const [caption, record] of startingRecords(records)) links.append(recordLink(caption, record, onOpen));
  } else {
    // A prompt is actionable only when the source can be used on another card.
    // Take the most recent eligible task. Suggestions within it share the
    // same ranking, explanation and exclusions as its detail view.
    const work = records.filter(r => r.kind === 'codex' || r.kind === 'decision');
    const selected = new Set(evidence.map(item => item.recordId));
    const applied = new Map();
    for (const use of applications) {
      if (!selected.has(use.sourceId)) continue;
      if (!applied.has(use.targetId)) applied.set(use.targetId, new Set());
      applied.get(use.targetId).add(use.sourceId);
    }
    const target = work.find(r => (applied.get(r.id)?.size || 0) + Number(selected.has(r.id)) < selected.size);
    const suggestions = target ? suggestPerspectives(target, records, evidence, applications) : [];
    const suggestion = suggestions.find(item => item.evidence.question) || suggestions[0];
    if (!suggestion) {
      title.textContent = '다시 꺼내 볼 관점';
      const note = evidence[0];
      const source = records.find(r => r.id === note.recordId);
      if (!source) return null;
      panel.append(element('p', 'revisit-question', note.question || note.reason));
      links.append(recordLink('내가 선별한 원본', source, onOpen));
    } else {
      const note = suggestion.evidence;
      const source = records.find(r => r.id === note.recordId);
      title.textContent = note.question ? '최근 작업에 던질 질문' : '최근 작업에서 다시 볼 관점';
      panel.append(element('p', 'revisit-question', note.question || note.reason));
      panel.append(element('p', 'revisit-intro', suggestion.explanation));
      links.append(recordLink(note.question ? '질문을 꺼낸 기록' : '관점을 꺼낸 기록', source, onOpen),
        recordLink('함께 볼 작업', target, onOpen));
    }
  }
  panel.append(links);
  return panel;
}
