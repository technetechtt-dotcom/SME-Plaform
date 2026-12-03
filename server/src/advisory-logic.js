const areas={market:'Validate customer demand through interviews and paid trials.',finance:'Build a cash-flow forecast and review cost and revenue evidence with a mentor.',operations:'Document operating processes, capacity and quality controls.',compliance:'Identify applicable requirements and obtain qualified review.',team:'Identify capability gaps and assign accountable owners.',digital:'Assess practical digital tools against business needs.'};
export function recommendations(diagnostic){
 if(!diagnostic)return [{area:'assessment',action:'Complete the Business Development Studio diagnostic first.'}];
 return Object.entries(areas).filter(([key])=>Number.isFinite(diagnostic[key])&&diagnostic[key]<=2).sort(([a],[b])=>diagnostic[a]-diagnostic[b]).map(([area,action])=>({area,action}));
}
const tokens=s=>new Set(String(s||'').toLowerCase().match(/[a-z0-9]{3,}/g)||[]);
export function rankOpportunities(rows,query){
 const terms=tokens(query);
 return rows.map(row=>{const haystack=tokens([row.title,row.sector,row.requirements].join(' '));const matched=[...terms].filter(t=>haystack.has(t));return {...row,matched,score:matched.length};}).filter(row=>row.score>0).sort((a,b)=>b.score-a.score||String(a.id).localeCompare(String(b.id))).slice(0,15);
}
