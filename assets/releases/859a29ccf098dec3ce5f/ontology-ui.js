import {listOntologyGraphs,loadOntologyGraph} from './api.js';
import {classes, fields, findDecisionPaths, indexGraph} from './ontology-graph.js';

const basisLabels = {recorded:'기록에서 확인',curated:'근거를 검토해 연결',derived:'규칙으로 연결'};
const orderedRules = ['based_on','supported_by','considered','challenged_by','bounded_by','revised_by','belongs_to'];

export function ontologyPage({e,button,box,section,pageHeader,byId,openSource,expire,date}) {
  const pane=box('ontology-pane');
  const status=e('p','ontology-status','프로젝트를 불러오는 중…');
  status.setAttribute('role','status');
  const target=box('ontology-content');
  pane.append(status,target);
  let attempt=0;

  async function loadProjects() {
    try {
      const rows=await listOntologyGraphs();
      if (!pane.isConnected) return;
      if (!rows.length) {status.textContent='결정 기록이 연결된 프로젝트가 없습니다.';return;}
      if (rows.length>1) {
        const picker=e('select','filter-select');picker.setAttribute('aria-label','온톨로지 프로젝트');
        for (const row of rows) {
          const option=e('option','',row.project);option.value=row.id;picker.append(option);
        }
        picker.addEventListener('change',()=>openGraph(picker.value));
        status.before(picker);
      }
      openGraph(rows[0].id);
    } catch (error) {report(error,loadProjects);}
  }

  function report(error,retry) {
    if (!pane.isConnected) return;
    if (error.code==='AUTH_REQUIRED') {expire();return;}
    status.hidden=false;
    status.replaceChildren(e('span','',error.message||'온톨로지를 불러오지 못했습니다.'),
      button('text-button','다시 불러오기',retry));
  }

  async function openGraph(id) {
    const request=++attempt;
    target.replaceChildren();
    status.hidden=false;status.textContent='결정과 근거를 불러오는 중…';
    try {
      const graph=await loadOntologyGraph(id);
      if (request!==attempt||!pane.isConnected) return;
      target.replaceChildren(renderGraph(graph));status.hidden=true;
    } catch (error) {if(request===attempt)report(error,()=>openGraph(id));}
  }

  function source(id,field,label='') {
    const record=byId().get(id);
    if (!record) return e('span','ontology-note','원본 기록을 보려면 서재를 새로고침하세요.');
    const action=button('ontology-source',label||((fields[field]||'기록')+' 열기'),()=>openSource(record,field));
    action.title=record.title;
    return action;
  }

  function renderGraph(graph) {
    const data=indexGraph(graph);
    const decisions=graph.nodes.filter(node=>node.type==='decision');
    const page=box('ontology-graph');
    const count=graph.edges.filter(edge=>edge.review==='checked'&&edge.rule!=='belongs_to').length;
    page.append(section('panel ontology-intro',e('span','ontology-note',graph.project),
      e('h2','',graph.title),e('p','',graph.summary),
      box('ontology-counts',e('span','','결정 '+decisions.length+'건'),e('span','','근거가 있는 연결 '+count+'건'))));
    const timeline=section('ontology-timeline',e('h2','','결정의 흐름'));

    function jump(node) {
      const entry=[...timeline.querySelectorAll('.ontology-decision')].find(item=>item.dataset.nodeId===node.id);
      if (!entry) return;
      const details=entry.querySelector('details');details.open=true;
      entry.querySelector('summary').focus({preventScroll:true});
      entry.scrollIntoView({block:'start'});
    }

    function linked(step) {
      const {edge,node,label}=step;
      const entry=box('ontology-edge '+(edge.rule==='challenged_by'?'counterexample':''),
        box('ontology-edge-title',e('span','ontology-relation',label),e('h4','',node.title)),
        e('p','ontology-edge-summary',node.summary),
        edge.reason!==node.summary?e('p','ontology-note',edge.reason):null,
        box('ontology-edge-tools',e('span','ontology-note',
          edge.review==='candidate'?'검토 대기':(basisLabels[edge.basis]||'')), source(edge.evidence_id,edge.evidence_field),
          node.type==='decision'?button('ontology-source','결정으로 이동',()=>jump(node)):null));
      if (node.type==='alternative') {
        for (const other of data.adjacency.get(node.id)||[]) {
          if (other.outward&&other.edge.rule==='alternative_test') entry.append(linked(other));
        }
      }
      return entry;
    }

    for (const node of decisions) {
      const when=e('time','ontology-date',date(node.observed_at,{year:'numeric',month:'short',day:'numeric'}));
      when.dateTime=node.observed_at;
      const entry=e('article','panel ontology-decision');entry.dataset.nodeId=node.id;
      const details=e('details','ontology-detail');details.open=node===decisions.at(-1);
      const summary=e('summary','');summary.append(e('span','','근거와 반례 보기'));
      const neighbors=(data.adjacency.get(node.id)||[]).filter(x=>x.edge.rule!=='belongs_to')
        .sort((a,b)=>orderedRules.indexOf(a.edge.rule)-orderedRules.indexOf(b.edge.rule));
      details.append(summary,...neighbors.map(linked));
      entry.append(when,e('h3','',node.title),e('p','',node.summary),
        source(node.source_id,node.source_field,'결정의 원본 카드 열기'),details);
      timeline.append(entry);
    }
    page.append(timeline);

    if (graph.nodes.length>1) {
      const options=graph.nodes.filter(node=>node.type!=='project');
      const form=e('form','ontology-route-form');
      function pick(label,initial) {
        const select=e('select','filter-select');const wrapper=e('label','ontology-route-choice');
        for(const node of options){
          const option=e('option','',node.title);option.value=node.id;select.append(option);
        }
        select.value=initial||options[0]?.id||'';
        wrapper.append(e('span','',label),select);form.append(wrapper);return select;
      }
      const from=pick('출발',decisions[0]?.id),to=pick('도착',decisions.at(-1)?.id);
      const submit=e('button','secondary-button','경로 찾기');submit.type='submit';form.append(submit);
      const output=box('ontology-paths');output.setAttribute('aria-live','polite');
      form.addEventListener('submit',event=>{
        event.preventDefault();
        const routes=findDecisionPaths(data,from.value,to.value);
        output.replaceChildren();
        if (!routes.length) {output.append(e('p','ontology-note',from.value===to.value?
          '서로 다른 항목을 골라주세요.':'세 단계 안에서 근거가 확인된 경로가 없습니다.'));return;}
        for(const route of routes){
          const line=e('ol','ontology-path');
          line.append(e('li','',data.nodes.get(from.value).title));
          for(const step of route) {
            const li=e('li','');li.append(e('span','ontology-relation',step.label),e('strong','',step.node.title),
              source(step.edge.evidence_id,step.edge.evidence_field,'연결 근거 열기'));line.append(li);
          }
          output.append(line);
        }
      });
      page.append(section('panel ontology-route',e('h2','','연결 경로 찾기'),form,output));
    }
    const rules=e('details','panel ontology-vocabulary');
    rules.append(e('summary','','관계 규칙 · 버전 '+graph.version));
    const definitions=e('ul','ontology-definitions');
    for (const rule of graph.rules) definitions.append(e('li','',
      classes[rule.domain]+' → '+classes[rule.range]+' · '+rule.label+' / '+rule.inverse_label));
    rules.append(definitions);page.append(rules);
    return page;
  }

  loadProjects();
  return [pageHeader('온톨로지','프로젝트에서 무엇을 결정했고, 어떤 근거가 그 결정을 바꿨는지 찾아보세요.'),pane];
}
