import type {Market} from './markets';
import type {MatchContext} from './context';
import type {LineProfile} from './model';
export type Selection={fixtureId:number;match:string;league:string;kickoff:string;market:Market;odd:number;bookmaker:string;bookmakerId:number;probability:number;conservativeP:number;fairOdd:number;ev:number;confidence:number;sample:number;updated:string;bestOdd:number;context?:MatchContext;leaguePriority?:number;lineProfile?:LineProfile;marketReference?:number;riskVersion?:number};
export type Combo={items:Selection[];odd:number;probability:number;conservativeP:number;ev:number;confidence:number;robustEv:number;bookmaker:string};
export type Mode='normal'|'btts'|'special';
// Experimental thresholds: target range, not a promise of return.
export const rules={minOdd:7,preferredMaxOdd:10,maxOdd:20,maxLegs:5,maxLegOdd:20,minLegOdd:1.20,minP:0.58,minConservativeP:.48,minRobustEv:.02,minComboP:.10,probabilityTolerance:.95};
export function combine(items:Selection[]):Combo {const odd=items.reduce((a,b)=>a*b.odd,1);const probability=items.reduce((a,b)=>a*b.probability,1);const conservativeP=items.reduce((a,b)=>a*b.conservativeP,1);return {items,odd,probability,conservativeP,ev:odd*probability-1,robustEv:odd*conservativeP-1,confidence:Math.min(...items.map(x=>x.confidence)),bookmaker:items[0].bookmaker};}
type State={items:Selection[];odd:number;p:number};
const priority=(items:Selection[])=>items.reduce((sum,p)=>sum+(p.leaguePriority??0),0)/Math.max(1,items.length);
// The preference is bounded by the probability tolerance, not a probability boost.
const compare=(a:Combo,b:Combo)=>priority(b.items)-priority(a.items)||b.conservativeP-a.conservativeP||b.robustEv-a.robustEv||a.items.length-b.items.length;
export function saferLines(g:Selection[]):Selection[]{return g.filter(risky=>!g.some(safe=>{const a=safe.market,b=risky.market;if(a.id===b.id||a.min===undefined||a.max===undefined||b.min===undefined||b.max===undefined)return false;return a.metric===b.metric&&a.period===b.period&&a.side===b.side&&a.min<=b.min&&a.max>=b.max&&safe.conservativeP>=risky.conservativeP+.06&&safe.odd>=risky.odd*.80&&hasValue(safe);}));}
const bucket=(odd:number)=>Math.floor(Math.log(odd)/.10);
// Bounded, diverse search over every eligible fixture. One market per fixture,
// one bookmaker per combination. Approximate, not a proof of global optimality.
export function matchesMode(p:Selection,mode:Mode){return mode==='normal'||(mode==='btts'&&p.market.family==='btts'&&p.market.result==='yes')||(mode==='special'&&p.market.family==='special');}
export function hasValue(p:Selection){return Number.isFinite(p.odd)&&p.odd>=rules.minLegOdd&&p.odd<=rules.maxLegOdd&&p.probability>=rules.minP&&p.conservativeP>=rules.minConservativeP&&p.conservativeP*p.odd-1>=rules.minRobustEv;}
export function optimize(picks:Selection[],mode:Mode):Combo|null{
 const byBook=new Map<number,Selection[]>();for(const p of picks){if(!matchesMode(p,mode)||!hasValue(p))continue;const arr=byBook.get(p.bookmakerId)||[];arr.push(p);byBook.set(p.bookmakerId,arr);}
 const targets:Combo[]=[];const higher:Combo[]=[];const fallback:Combo[]=[];
 for(const list of byBook.values()){
  const groups=new Map<number,Selection[]>();for(const p of list){const g=groups.get(p.fixtureId)||[];g.push(p);groups.set(p.fixtureId,g);}
  const states=new Map<string,State[]>([['0:0',[{items:[],odd:1,p:1}]]]);
  for(const g of groups.values()){
   const options=new Map<number,Selection>();for(const p of saferLines(g)){const k=bucket(p.odd),old=options.get(k);if(!old||p.conservativeP>old.conservativeP||(p.conservativeP===old.conservativeP&&p.odd>old.odd))options.set(k,p);}
   // Snapshot before extending so a fixture cannot be selected twice.
   const prior=[...states.values()].flat().filter(s=>s.items.length<rules.maxLegs);
   for(const s of prior)for(const p of options.values()){
    const odd=s.odd*p.odd,cp=s.p*p.conservativeP;if(odd>rules.maxOdd||cp<rules.minComboP)continue;
    const k=`${s.items.length+1}:${bucket(odd)}`;const arr=states.get(k)||[];
    if(arr.length>=4&&arr[arr.length-1].p>cp)continue;
    arr.push({items:[...s.items,p],odd,p:cp});arr.sort((a,b)=>b.p-a.p||b.odd-a.odd);if(arr.length>4)arr.pop();states.set(k,arr);
   }
  }
  for(const s of [...states.values()].flat()){
   if(s.items.length<2)continue;
   const c=combine(s.items);if(c.robustEv<rules.minRobustEv)continue;
   if(c.odd<rules.minOdd)fallback.push(c);else if(c.odd<=rules.preferredMaxOdd)targets.push(c);else higher.push(c);
  }
 }
 const choose=(pool:Combo[])=>{const best=pool.reduce((max,c)=>Math.max(max,c.conservativeP),0);return pool.filter(c=>c.conservativeP>=best*rules.probabilityTolerance).sort(compare)[0]??null;};
 // A higher target is not automatically preferred over a safer lower total.
 const target=choose(targets),high=choose(higher),low=choose(fallback);
 return target??(high&&(!low||high.conservativeP>=low.conservativeP*.90)?high:low)??high;
}

// Individual estimates are not a combined bet. Prefer qualifying estimates,
// then show explicitly labelled statistical alternatives with no value claim.
export function alternatives(picks:Selection[],mode:Mode):Selection[]{
 const ranked=picks.filter(p=>matchesMode(p,mode)&&Number.isFinite(p.odd)&&p.odd>=rules.minLegOdd&&p.probability>=.35).sort((a,b)=>Number(hasValue(b))-Number(hasValue(a))||b.conservativeP-a.conservativeP||(b.leaguePriority??0)-(a.leaguePriority??0)||b.ev-a.ev||b.odd-a.odd);
 const seen=new Set<number>();return ranked.filter(p=>{if(seen.has(p.fixtureId))return false;seen.add(p.fixtureId);return true;}).slice(0,3);
}
