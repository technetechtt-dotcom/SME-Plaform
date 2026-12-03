import { PageHeader } from '../../common/PageHeader';
import { Button } from '../../common/Button';
import { ProgressBar } from '../../common/ProgressBar';
type Plan={id:string;smeName:string;programmeName:string;progress:number;risk:string;milestonesDone:number;jobsCreated:number;revenueGrowth:number};
export function ViewDevelopmentPlanPage({plan,onBack}:{plan?:Plan;planId?:number;onBack?:()=>void}){
return <div className="space-y-5">{onBack&&<Button variant="secondary" onClick={onBack}>Back to plans</Button>}
<PageHeader title={plan?.smeName||'Development plan'} description={plan?.programmeName||'Select an assigned enrolment to view its plan.'}/>
{plan?<section className="rounded-lg border bg-white p-5 space-y-4"><p className="font-semibold">Progress: {plan.progress}%</p><ProgressBar value={plan.progress} tone="green" label="Plan progress"/><dl className="grid grid-cols-2 gap-4">{[['Risk',plan.risk],['Milestones completed',plan.milestonesDone],['Jobs created',plan.jobsCreated],['Revenue growth',plan.revenueGrowth+'%']].map(([label,value])=><div key={label}><dt className="text-gray-500 text-sm">{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl><p className="text-sm text-gray-500">Demonstration enrolment summary. Detailed development plan editing requires a persistent API.</p></section>:<p>No plan selected.</p>}</div>;
}
