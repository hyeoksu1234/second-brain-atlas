export const classes = {
  project: '프로젝트', decision: '결정', criterion: '판단 기준',
  finding: '관찰 결과', alternative: '대안', limit: '검증 범위'
};

export const fields = {
  purpose: '작업 목적', decisions: '결정 · 근거', outcomes: '결과 · 배운 점',
  checks: '검증 · 한계', next_steps: '남은 일', document: '검증 문서'
};

export function indexGraph(graph) {
  const nodes = new Map(graph.nodes.map(node => [node.id,node]));
  const rules = new Map(graph.rules.map(rule => [rule.id,rule]));
  const adjacency = new Map();
  for (const edge of graph.edges) {
    const from = nodes.get(edge.from_id), to = nodes.get(edge.to_id), rule = rules.get(edge.rule);
    if (!from || !to || !rule || rule.domain !== from.type || rule.range !== to.type || from === to) continue;
    for (const [a,b,label] of [[from,to,rule.label],[to,from,rule.inverse_label]]) {
      if (!adjacency.has(a.id)) adjacency.set(a.id,[]);
      adjacency.get(a.id).push({node:b, label, edge, outward:a===from});
    }
  }
  return {nodes,rules,adjacency};
}

// Keep shortest, evidenced routes. A shared project alone cannot explain a decision.
export function findDecisionPaths(graph, start, end) {
  if (start === end || !graph.nodes.has(start) || !graph.nodes.has(end)) return [];
  const explicitProject = [start,end].some(id => graph.nodes.get(id).type === 'project');
  const distance = new Map([[start,0]]);
  const parents = new Map();
  const queue = [start];
  for (let i=0; i<queue.length; i++) {
    const id = queue[i], depth = distance.get(id);
    if (depth >= 3 || depth >= (distance.get(end) ?? Infinity)) continue;
    for (const step of graph.adjacency.get(id) || []) {
      const next = step.node.id;
      if (step.edge.review !== 'checked' || (!explicitProject && step.edge.rule === 'belongs_to')) continue;
      if (!distance.has(next)) {
        distance.set(next,depth+1);
        queue.push(next);
      }
      if (distance.get(next) !== depth+1) continue;
      if (!parents.has(next)) parents.set(next,[]);
      parents.get(next).push({id,step});
    }
  }
  const routes = [];
  function trace(id, steps) {
    if (routes.length >= 3) return;
    if (id === start) { routes.push(steps.slice().reverse()); return; }
    for (const parent of parents.get(id) || []) trace(parent.id,[...steps,parent.step]);
  }
  trace(end,[]);
  return routes;
}
