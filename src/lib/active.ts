import {optimize,alternatives,hasValue,type Selection} from './engine';
export function stillActive(p:Selection,now=Date.now()){const start=Date.parse(p.kickoff),quote=Date.parse(p.updated);return Number.isFinite(start)&&start>now&&Number.isFinite(quote)&&quote<=now+60000&&now-quote<6*3600000;}
export function activeCombos(picks:Selection[],now=Date.now()) {const active=picks.filter(p=>stillActive(p,now));return {normal:optimize(active,'normal'),btts:optimize(active,'btts'),special:optimize(active,'special')};}

// Counts are distinct fixtures, not individual quotes. No network access.
export function bttsActiveCoverage(picks:Selection[],now=Date.now()){
 const active=picks.filter(p=>stillActive(p,now)&&p.market.id==='btts:yes'&&hasValue(p));
 const groups=new Map<number,Set<number>>();
 for(const p of active){const g=groups.get(p.bookmakerId)||new Set<number>();g.add(p.fixtureId);groups.set(p.bookmakerId,g);}
 return {active:new Set(active.map(p=>p.fixtureId)).size,sameBook:Math.max(0,...Array.from(groups.values(),g=>g.size))};
}

export function activeAlternatives(picks:Selection[],now=Date.now()){const active=picks.filter(p=>stillActive(p,now));return {normal:alternatives(active,'normal'),btts:alternatives(active,'btts'),special:alternatives(active,'special')};}
