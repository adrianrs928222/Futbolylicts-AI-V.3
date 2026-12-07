export type Side='home'|'away'|'total';
export type Period='FT'|'1H'|'2H';
export type Metric='goals'|'corners'|'shots';
export type Market={id:string;label:string;family:'result'|'btts'|'goals'|'special';period:Period;metric?:Metric;side?:Side;min?:number;max?:number;result?:string};
const norm=(s:string)=>s.toLowerCase().replace(/[–—]/g,'-').replace(/\s+/g,' ').trim();
const periodOf=(s:string):Period=>/\b(2nd half|second half|2nd|2h|half 2)\b/.test(s)?'2H':/\b(1st half|first half|1st|1h|half 1|half time|halftime)\b/.test(s)?'1H':'FT';
const sideOf=(s:string):Side=>/\b(home|team 1|team a)\b/.test(s)?'home':/\b(away|team 2|team b)\b/.test(s)?'away':'total';
export function parseMarket(name:string,value:string):Market|null{
  const n=norm(name),v=norm(value), all=n+' '+v;
  if(/\b(player|handicap|asian|race|first to|last to|most|odd\/even|exact|both halves|each half|extra time|penalt|winner and|win and|or|and)\b/.test(n))return null;
  const period=periodOf(n); const pLabel=period==='FT'?'partido':period==='1H'?'1ª mitad':'2ª mitad';
  if(n==='match winner'||n==='double chance'){
    const r:Record<string,string>={'home':'1','draw':'X','away':'2','home/draw':'1X','draw/away':'X2','home/away':'12','1x':'1X','x2':'X2','12':'12'}; const result=r[v];return result?{id:'result:'+result,label:result,family:'result',period:'FT',result}:null;
  }
  if(n==='both teams score'||n==='both teams to score'||n==='both teams score - yes/no')return ['yes','no'].includes(v)?{id:'btts:'+v,label:'Ambos anotan: '+(v==='yes'?'Sí':'No'),family:'btts',period:'FT',result:v}:null;
  const metric:Metric|null=/shots (on target|on goal)/.test(n)?'shots':/\bcorners?\b/.test(n)?'corners':/\bgoals?\b/.test(n)?'goals':null;
  if(!metric)return null;
  const side=sideOf(all);if(/\bteam\b/.test(n)&&side==='total'&&!/both teams/.test(n))return null;
  if(/\b(home|team 1|team a)\b/.test(all)&&/\b(away|team 2|team b)\b/.test(all))return null;
  // Only explicit O/U or inclusive ranges; never silently equate Asian or exact markets.
  const clean=v.replace(/^(home|away|team 1|team 2)\s*[: -]?\s*/,'');
  const ou=clean.match(/^(over|under)\s+(\d+\.5)$/); const range=clean.match(/^(\d+)\s*-\s*(\d+)$/);
  let min=0,max=80;
  if(ou&&(/over\/under|over under|total|goals|corners|shots/.test(n))){const k=Number(ou[2]);if(k>25)return null;if(ou[1]==='over')min=Math.ceil(k);else max=Math.floor(k);}
  else if(range&&metric==='goals'&&/range|interval|band/.test(n)){min=Number(range[1]);max=Number(range[2]);if(min>max||max>12)return null;}
  else return null;
  // For a half market the period must be explicit in market name, not inferred from a price.
  if(periodOf(v)!=='FT')return null;
  const family=metric==='goals'&&period==='FT'&&side==='total'&&!range?'goals':'special';
  const unit=metric==='goals'?'goles':metric==='corners'?'córners':'tiros a puerta';
  const sLabel=side==='home'?'Local':side==='away'?'Visitante':'Total';
  const line=range?`${min}–${max}`:ou![1]==='over'?`Más de ${ou![2]}`:`Menos de ${ou![2]}`;
  return {id:`${metric}:${period}:${side}:${min}:${max}`,label:`${sLabel} · ${line} ${unit} · ${pLabel}`,family,period,metric,side,min,max};
}
