export function riskSignals(rows){
 if(rows.length<2)return {level:'insufficient_data',signals:[],method:'At least two reviewed observations are required.'};
 const [latest,previous]=rows;
 const signals=[];
 if(Number(latest.expenses_cents)>Number(latest.revenue_cents))signals.push('Latest reviewed expenses exceed revenue.');
 if(Number(previous.revenue_cents)>0&&Number(latest.revenue_cents)<Number(previous.revenue_cents)*0.8)signals.push('Revenue fell by more than 20% between reviewed observations.');
 if(Number(latest.employees)<Number(previous.employees))signals.push('Reported employment decreased.');
 return {level:signals.length>=2?'priority_review':signals.length?'review':'no_flags',signals,method:'Transparent historical warning rules; not a validated prediction or credit score.'};
}
