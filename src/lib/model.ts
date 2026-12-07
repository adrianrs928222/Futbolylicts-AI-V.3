import type {Market,Metric,Period} from './markets';
export type Observation={id:number;goals:{FT:number; '1H':number;'2H':number};against:{FT:number;'1H':number;'2H':number};stats?:any;opponentStats?:any};
export function number(v:unknown):number|null{return typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;}
export function observations(rows:any[],team:number,venue:'home'|'away',before:number):Observation[]{
 return rows.filter(f=>f.fixture?.status?.short==='FT'&&f.fixture?.timestamp<before&&f.teams?.[venue]?.id===team).flatMap(f=>{const other=venue==='home'?'away':'home';const ft=number(f.score?.fulltime?.[venue]),ht=number(f.score?.halftime?.[venue]),aft=number(f.score?.fulltime?.[other]),aht=number(f.score?.halftime?.[other]);if(ft===null||ht===null||aft===null||aht===null||ft<ht||aft<aht)return [];return [{id:f.fixture.id,goals:{FT:ft,'1H':ht,'2H':ft-ht},against:{FT:aft,'1H':aht,'2H':aft-aht}}];}).slice(0,20);
}
export function poisson(k:number,lambda:number){if(lambda===0)return k===0?1:0;let p=Math.exp(-lambda);for(let i=1;i<=k;i++)p*=lambda/i;return p;}
export function interval(lambda:number,min:number,max:number){let p=0;for(let i=min;i<=Math.min(max,Math.max(80,min+80));i++)p+=poisson(i,lambda);return Math.min(1,p);}
// Modest recent-form weighting, without letting one match dominate.
const mean=(a:number[])=>{const weights=a.map((_,i)=>Math.pow(.97,i));return a.reduce((s,x,i)=>s+x*weights[i],0)/weights.reduce((s,x)=>s+x,0);};
const stat=(o:Observation,against:boolean,period:Period,metric:Metric):number|null=>{if(metric==='goals')return (against?o.against:o.goals)[period];const r=against?o.opponentStats:o.stats;const key=period==='FT'?'statistics':period==='1H'?'statistics_1h':'statistics_2h';const name=metric==='corners'?'Corner Kicks':'Shots on Goal';return number(r?.[key]?.find((x:any)=>x.type===name)?.value);};
function estimate(a:Observation[],b:Observation[],period:Period,metric:Metric){const own=a.map(x=>stat(x,false,period,metric)).filter((x):x is number=>x!==null);const opp=b.map(x=>stat(x,true,period,metric)).filter((x):x is number=>x!==null);const sample=Math.min(own.length,opp.length);if(sample<8)return null;return {lambda:Math.max(.05,(mean(own)+mean(opp))/2),sample};}
function poissonPredict(m:Market,h:Observation[],a:Observation[]):{p:number;sample:number}|null{
 const metric=m.metric??'goals';const home=estimate(h,a,m.period,metric),away=estimate(a,h,m.period,metric);
 if(m.side==='home'&&home)return {p:interval(home.lambda,m.min!,m.max!),sample:home.sample};
 if(m.side==='away'&&away)return {p:interval(away.lambda,m.min!,m.max!),sample:away.sample};
 if(!home||!away)return null;const sample=Math.min(home.sample,away.sample);
 if(m.family==='btts'){const p=(1-Math.exp(-home.lambda))*(1-Math.exp(-away.lambda));return {p:m.result==='yes'?p:1-p,sample};}
 if(m.family==='result'){let p=0;for(let i=0;i<35;i++)for(let j=0;j<35;j++){const r=i>j?'1':i<j?'2':'X';if(m.result!.includes(r))p+=poisson(i,home.lambda)*poisson(j,away.lambda);}return {p,sample};}
 return {p:interval(home.lambda+away.lambda,m.min!,m.max!),sample};
}

// Compare the count model against observed outcomes in the two venue samples.
// This reduces reliance on Poisson independence/dispersion assumptions but is
// deliberately not described as calibrated until evaluated out of sample.
export function predict(m:Market,h:Observation[],a:Observation[]):{p:number;sample:number}|null{
 const base=poissonPredict(m,h,a);if(!base)return null;
 const metric=m.metric??'goals';const event=(o:Observation,home:boolean):number|null=>{
  const x=stat(o,!home,m.period,metric),y=stat(o,home,m.period,metric);
  if(m.family==='btts'){if(x===null||y===null)return null;return Number((x>0&&y>0)===(m.result==='yes'));}
  if(m.family==='result'){if(x===null||y===null)return null;return Number(m.result!.includes(x>y?'1':x<y?'2':'X'));}
  const v=m.side==='home'?x:m.side==='away'?y:x===null||y===null?null:x+y;
  return v===null?null:Number(v>=m.min!&&v<=m.max!);
 };
 const hv=h.map(o=>event(o,true)).filter((v):v is number=>v!==null),av=a.map(o=>event(o,false)).filter((v):v is number=>v!==null);
 if(Math.min(hv.length,av.length)<8)return base;
 const empirical=(mean(hv)+mean(av))/2;
 const weight=Math.min(.35,Math.min(hv.length,av.length)/60);
 return {p:Math.max(.001,Math.min(.999,base.p*(1-weight)+empirical*weight)),sample:base.sample};
}

// A line is assessed against observed scores, not just against a mean.
// Each team's venue sample is used separately; missing stats are not zeros.
export type LineProfile={typical:number;frequency:number;sample:number;aboveTypical:boolean;spread:number};
export function lineProfile(m:Market,h:Observation[],a:Observation[]):LineProfile|null{
 if(m.min===undefined||m.max===undefined||!m.metric)return null;
 const metric=m.metric;const values=(rows:Observation[],home:boolean)=>rows.flatMap(o=>{const x=stat(o,!home,m.period,metric),y=stat(o,home,m.period,metric);const v=m.side==='home'?x:m.side==='away'?y:x===null||y===null?null:x+y;return v===null?[]:[v];});
 const hv=values(h,true),av=values(a,false),sample=Math.min(hv.length,av.length);if(sample<8)return null;
 const typical=(mean(hv)+mean(av))/2;
 const frequency=(mean(hv.map(v=>Number(v>=m.min!&&v<=m.max!)))+mean(av.map(v=>Number(v>=m.min!&&v<=m.max!))))/2;
 const spread=Math.sqrt((mean(hv.map(v=>(v-typical)**2))+mean(av.map(v=>(v-typical)**2)))/2);
 return {typical,frequency,sample,aboveTypical:m.min>typical||m.max<typical,spread};
}
