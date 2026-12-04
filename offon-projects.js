import { getDetail, loadRecordRelations } from './api.js';

const projectTag = 'Offon 프로젝트';
const channelTag = 'Offon 채널';
const idPrefix = 'offon-id/';
const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase('ko-KR');
const byTitle = (a, b) => a.title.localeCompare(b.title, 'ko-KR', {numeric:true});

export function renderOffonBody(node, text, linkEl) {
  let links = 0;
  let offset = 0;
  for (const match of text.matchAll(/^[^\S\r\n]*(https?:\/\/[^\s<>]+)[^\S\r\n]*$/gim)) {
    const link = linkEl('근거 원문 '+(links+1),match[1]);
    if (!link) continue;
    if (!links) node.replaceChildren();
    node.append(text.slice(offset,match.index),link);
    offset = match.index+match[0].length;
    links++;
  }
  if (links) node.append(text.slice(offset));
  else node.textContent = text;
}

export function offonRoute(hash) {
  const match = /^#offon(?:\/([^/]+))?$/.exec(hash);
  if (!match) return null;
  try { return decodeURIComponent(match[1] || ''); } catch { return null; }
}

export function offonCatalog(records) {
  const projects = new Map();
  const attached = [];
  const seenKeys = new Set();
  for (const record of records) {
    const tags = Array.isArray(record.tags) ? record.tags : [];
    const slugs = tags.filter(t => typeof t === 'string' && t.startsWith(idPrefix) && t.length > idPrefix.length)
      .map(t => t.slice(idPrefix.length));
    if (!slugs.length) continue;
    const key = tags.find(tag => typeof tag === 'string' && tag.startsWith('offon-key/'));
    if (key && seenKeys.has(key)) continue;
    if (key) seenKeys.add(key);
    if (record.kind === 'document' && tags.includes(projectTag)) {
      // The archive is newest first. Stable project keys keep links valid across snapshots.
      const slug = slugs[0];
      if (!projects.has(slug)) projects.set(slug, {slug, record, channels:[], related:[]});
    } else {
      attached.push({record, slugs:new Set(slugs), channel:record.kind === 'document' && tags.includes(channelTag)});
    }
  }
  const channels = new Set();
  for (const item of attached) {
    for (const slug of item.slugs) {
      const project = projects.get(slug);
      if (!project) continue;
      if (item.channel) {
        project.channels.push(item.record);
        channels.add(item.record.id);
      } else project.related.push(item.record);
    }
  }
  const entries = [...projects.values()].sort((a, b) => byTitle(a.record, b.record));
  for (const entry of entries) {
    entry.channels.sort(byTitle);
    entry.searchText = normalize([entry.record.title, entry.slug, ...(entry.record.tags || []),
      ...entry.channels.map(row => row.title), ...entry.related.map(row => row.title)].join(' '));
  }
  return {projects, entries, channelCount:channels.size};
}

export function createOffonViews({state,e,box,section,button,icon,pageHeader,head,empty,linkEl,detail,expire}) {
  let source, catalog, query = '';
  let bodies = new WeakMap();
  function index() {
    if (source !== state.records) {
      source = state.records;
      catalog = offonCatalog(source);
    }
    return catalog;
  }
  function routeLink(label, slug, className) {
    const link = e('a', className, label);
    link.href = slug ? '#offon/' + encodeURIComponent(slug) : '#offon';
    return link;
  }
  function catalogPage(slug) {
    const {projects, entries, channelCount} = index();
    if (slug) {
      const selected = projects.get(slug);
      if (selected) return projectPage(selected);
      return [pageHeader('Offon 프로젝트'), empty(state.pending ? '연결된 프로젝트를 확인하는 중…' : '이 계정에서 프로젝트를 찾을 수 없습니다.', routeLink('프로젝트 목록', '', 'text-button'))];
    }
    const header = pageHeader('Offon 프로젝트', '프로젝트 '+entries.length+'개 · 연결 채널 '+channelCount+'개');
    if (!entries.length) return [header, empty('연결된 Offon 프로젝트가 없습니다.')];
    const search = e('input', 'offon-search');
    search.type = 'search';
    search.placeholder = '프로젝트·채널 검색';
    search.setAttribute('aria-label', search.placeholder);
    search.value = query;
    const results = box('offon-grid');
    function filter() {
      query = search.value;
      const words = normalize(query).trim().split(/\s+/).filter(Boolean);
      const matches = entries.filter(entry => words.every(word => entry.searchText.includes(word)));
      results.replaceChildren();
      for (const entry of matches) {
        const link = routeLink('', entry.slug, 'project-card offon-card');
        link.append(e('h2', '', entry.record.title), box('offon-card-foot',
          e('span', 'project-count', '채널 '+entry.channels.length+'개'), icon('right')));
        results.append(link);
      }
      if (!matches.length) results.append(empty('일치하는 프로젝트가 없습니다.'));
    }
    search.addEventListener('input', filter);
    filter();
    return [header, box('offon-toolbar', icon('search'), search), results];
  }
  function projectPage({record, channels, related}) {
    const back = routeLink('전체 Offon 프로젝트', '', 'text-button offon-back');
    back.prepend(icon('left'));
    const header = pageHeader(record.title, '', linkEl('프로젝트 원문', record.url));
    const body = e('div', 'offon-body');
    body.setAttribute('aria-live','polite');
    function showBody() {
      body.replaceChildren(e('p','detail-loading','프로젝트 기록을 불러오는 중…'));
      if (!bodies.has(record)) {
        const task = record.body ? Promise.resolve(record) : getDetail(record.id, record.kind);
        bodies.set(record, task);
      }
      bodies.get(record).then(data => {
        if (body.isConnected) renderOffonBody(body,data.body || '저장된 프로젝트 본문이 없습니다.',linkEl);
      }).catch(error => {
        bodies.delete(record);
        if (!body.isConnected) return;
        if (error.code === 'AUTH_REQUIRED') expire();
        else body.replaceChildren(e('p','detail-loading',error.message || '기록을 불러오지 못했습니다.'), button('text-button','다시 시도',showBody));
      });
    }
    showBody();
    const summary = section('panel offon-section', head('프로젝트 기록',
      button('text-button','기록 상세',() => detail(record))), body);
    const list = box('offon-rows');
    for (const channel of channels) {
      list.append(box('offon-row', button('offon-record',channel.title,() => detail(channel)),
        linkEl('채널 원문',channel.url)));
    }
    if (!channels.length) list.append(e('p','offon-note','연결된 채널이 없습니다.'));
    const channelPanel = section('panel offon-section',head('연결 채널',e('span','section-meta',channels.length+'개')),list);

    const relatedRows = box('offon-rows');
    const relatedCount = e('span', 'section-meta');
    const known = new Map(related.map(row => [row.id,row]));
    let visible = 12;
    function paintRelated(focusIndex) {
      relatedCount.textContent = known.size+'건';
      relatedRows.replaceChildren();
      const ordered = [...known.values()].map(row => {
        const tag = row.tags?.find(t => /^기준일\/\d{4}-\d{2}(?:-\d{2})?$/.test(t));
        return {row, date:tag ? tag.slice(4) : ''};
      }).sort((a,b) => b.date.localeCompare(a.date) || byTitle(a.row,b.row));
      for (const {row,date} of ordered.slice(0,visible)) {
        const open = button('offon-record offon-related',row.title,() => detail(row));
        if (date) {
          const when = e('time','offon-record-date',date);
          when.dateTime = date;
          open.append(when);
        }
        relatedRows.append(open);
      }
      if (visible < ordered.length) {
        relatedRows.append(button('text-button offon-more','업무 기록 더 보기 ('+visible+'/'+ordered.length+')',() => {
          const next = visible;
          visible += 12;
          paintRelated(next);
        }));
      }
      if (!known.size) relatedRows.append(e('p','offon-note','연결된 업무 기록이 없습니다.'));
      if (Number.isInteger(focusIndex)) relatedRows.children[focusIndex]?.focus();
    }
    function showRelated() {
      if (known.size) paintRelated();
      else relatedRows.replaceChildren(e('p','offon-note','연결된 기록을 확인하는 중…'));
      loadRecordRelations(record.id).then(links => {
        if (!relatedRows.isConnected) return;
        const channelIds = new Set(channels.map(row => row.id));
        for (const row of links) {
          const id = row.fromId === record.id ? row.toId : row.fromId;
          const target = state.byId.get(id);
          if (target && !channelIds.has(id) && !target.tags?.includes(projectTag)) known.set(id,target);
        }
        paintRelated();
      }).catch(error => {
        if (!relatedRows.isConnected) return;
        if (error.code === 'AUTH_REQUIRED') {expire();return;}
        if (!known.size) relatedRows.replaceChildren();
        relatedRows.append(e('p','offon-note','기록 간 연결을 불러오지 못했습니다.'),button('text-button','다시 시도',showRelated));
      });
    }
    showRelated();
    return [back, header, summary, channelPanel, section('panel offon-section',head('관련 업무 기록',relatedCount),relatedRows)];
  }
  function reset() {source = catalog = undefined; query = ''; bodies = new WeakMap();}
  return {page:catalogPage, reset};
}
