import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
const root=()=>process.env.DATA_DIR||join(process.cwd(),'.pronosticos-data');
export const madridDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date());
export async function read<T>(name:string):Promise<T|null>{try{return JSON.parse(await readFile(join(root(),name+'.json'),'utf8')) as T;}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}}
export async function save(name:string,value:unknown){const path=join(root(),name+'.json');await mkdir(root(),{recursive:true});const tmp=path+'.'+randomUUID()+'.tmp';await writeFile(tmp,JSON.stringify(value),{mode:0o600});await rename(tmp,path);}
export const cacheName=(url:string)=>'api-'+createHash('sha256').update(url).digest('hex');
let queue=Promise.resolve();
export async function reserveCall(scope:'scan'|'evaluation'='scan'){let unlock!:()=>void;const previous=queue;queue=new Promise<void>(r=>{unlock=r;});await previous;try{const key='budget-'+madridDay();const current=await read<{used:number}>(key)||{used:0};const n=Number(process.env.API_DAILY_BUDGET||300);const limit=Number.isFinite(n)&&n>0?Math.floor(n):300;if(scope==='evaluation'){const evalKey='evaluation-budget-'+madridDay();const used=await read<{used:number}>(evalKey)||{used:0};const n=Number(process.env.EVALUATION_DAILY_BUDGET||30);const cap=Math.min(Math.floor(limit*.20),Number.isFinite(n)&&n>=0?Math.floor(n):30);if(used.used>=cap)throw Error('Presupuesto diario de evaluación agotado');if(current.used>=limit)throw Error('Presupuesto diario agotado');await save(evalKey,{used:used.used+1});}if(current.used>=limit)throw Error('Presupuesto diario agotado');await save(key,{used:current.used+1});}finally{unlock();}}
