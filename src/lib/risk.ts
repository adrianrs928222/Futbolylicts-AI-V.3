import type {Market} from './markets';
import type {LineProfile} from './model';
export const RISK_VERSION=2;
type Price={market:Market;odd:number;bookmakerId:number;updated?:string};
export function complementary(a:Market,b:Market){
 if(a.period!==b.period)return false;
 if(a.family==='btts'||b.family==='btts')return a.family==='btts'&&b.family==='btts'&&a.result!==b.result;
 if(a.family==='result'||b.family==='result')return a.family==='result'&&b.family==='result'&&!!a.result&&!!b.result&&[...'1X2'].every(x=>Number(a.result!.includes(x))+Number(b.result!.includes(x))===1);
 return a.metric===b.metric&&a.side===b.side&&a.min!==undefined&&a.max!==undefined&&b.min!==undefined&&b.max!==undefined&&((a.min===0&&b.max===80&&a.max+1===b.min)||(b.min===0&&a.max===80&&b.max+1===a.min));
}
// De-vig only a genuinely complementary two-sided market from the same bookmaker.
export function marketReference(m:Market,prices:Price[]):number|undefined{
 const byBook=new Map<number,Price>();for(const q of prices){if(q.market.id!==m.id||q.odd<=1||!Number.isFinite(q.odd))continue;byBook.set(q.bookmakerId,q);}
 const values:number[]=[];for(const q of byBook.values()){
  if(m.family==='result'&&m.result){const same=prices.filter(x=>x.bookmakerId===q.bookmakerId&&x.market.family==='result'&&x.odd>1&&Number.isFinite(x.odd)&&(!q.updated||!x.updated||Math.abs(Date.parse(q.updated)-Date.parse(x.updated))<=60000));const legs=['1','X','2'].map(r=>same.find(x=>x.market.result===r));if(legs.every(x=>x!==undefined)){const sum=legs.reduce((s,x)=>s+1/x!.odd,0);if(sum>=.95&&sum<=1.25){values.push(legs.reduce((s,x)=>s+(m.result!.includes(x!.market.result!)?1/x!.odd:0),0)/sum);continue;}}}
  const other=prices.find(x=>x.bookmakerId===q.bookmakerId&&complementary(q.market,x.market)&&x.odd>1&&Number.isFinite(x.odd)&&(!q.updated||!x.updated||Math.abs(Date.parse(q.updated)-Date.parse(x.updated))<=60000));if(!other)continue;const sum=1/q.odd+1/other.odd;if(sum>=.95&&sum<=1.25)values.push((1/q.odd)/sum);}
 values.sort((a,b)=>a-b);const n=values.length;if(!n)return undefined;return (values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2;
}
// A heuristic stress estimate, not a statistical confidence interval or calibrated probability.
export function assessRisk(p:number,sample:number,profile:LineProfile|null,reference?:number){
 const samplePenalty=.035+.16/Math.sqrt(Math.max(1,sample));
 const historicalPenalty=profile?Math.max(0,p-profile.frequency)*.35+(profile.aboveTypical?.025:0):0;
 const pricePenalty=reference===undefined?0:Math.max(0,p-reference-.10)*.45;
 return Math.max(0,Math.min(p,p-samplePenalty-historicalPenalty-pricePenalty));
}
