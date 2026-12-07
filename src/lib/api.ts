import {read,save,cacheName,reserveCall} from './storage';
const ROOT='https://v3.football.api-sports.io';
export type Params=Record<string,string|number>;
export type Page={response:any; paging?:{current:number;total:number}};
export class FootballClient {
  calls=0;
  externalCalls=0;
  private cache=new Map<string,Promise<Page>>();
  constructor(public limit=300,private scope:'scan'|'evaluation'='scan'){}
  async page(path:string,params:Params={},ttl=600):Promise<Page>{
    const key=process.env.API_FOOTBALL_KEY;
    if(!key||key==='replace_with_your_api_sports_key')throw Error('Configura API_FOOTBALL_KEY');
    const u=new URL(ROOT+path); for(const k of Object.keys(params).sort())u.searchParams.set(k,String(params[k]));
    const id=u.toString(); const prev=this.cache.get(id); if(prev)return prev;
    const p=(async()=>{const name=cacheName(id);const saved=await read<{at:number;data:Page}>(name);if(saved&&Date.now()-saved.at<ttl*1000)return saved.data;if(this.calls>=this.limit)throw Error('Presupuesto de consultas agotado');this.calls++;try{await reserveCall(this.scope);}catch(e){this.calls=this.limit;throw e;}this.externalCalls++;const r=await fetch(id,{headers:{'x-apisports-key':key},cache:'no-store',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('API-Football HTTP '+r.status);const j=await r.json();if(j.errors&&Object.keys(j.errors).length)throw Error('API-Football: '+JSON.stringify(j.errors));if(!('response' in j))throw Error('Respuesta inválida');await save(name,{at:Date.now(),data:j});return j as Page;})();
    this.cache.set(id,p);p.catch(()=>{this.cache.delete(id);});return p;
  }
  async array(path:string,params:Params={},ttl=600):Promise<any[]>{const p=await this.page(path,params,ttl);if(!Array.isArray(p.response))throw Error('Respuesta no es una lista: '+path);return p.response;}
}
