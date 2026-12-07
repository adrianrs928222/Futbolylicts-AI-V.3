import {RISK_VERSION} from '@/lib/risk';
import {NextRequest,NextResponse} from 'next/server';
import {today,type Snapshot} from '@/lib/scan';
import {read} from '@/lib/storage';
import {activeCombos,bttsActiveCoverage,activeAlternatives} from '@/lib/active';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest){const date=req.nextUrl.searchParams.get('date')||today();if(date!==today())return NextResponse.json({error:'Solo está disponible la jornada de hoy.'},{status:400});try{const saved=await read<Snapshot>('snapshot-'+date);if(!saved||saved.riskVersion!==RISK_VERSION)return NextResponse.json({pending:true,date},{status:202,headers:{'Cache-Control':'no-store'}});const {candidates,selections,requests,requestBudget,unmapped,rules,warnings,evaluatedFixtures,forecasts,pendingFixtureIds,...publicData}=saved;const status=await read<{at:number;ok:boolean}>('refresh-status');return NextResponse.json({...publicData,bttsActive:bttsActiveCoverage(candidates),refreshFailed:status?.ok===false,combos:activeCombos(candidates),alternatives:activeAlternatives(candidates),warnings:warnings.length?['Cobertura parcial de la jornada.']:[]},{headers:{'Cache-Control':'no-store'}});}catch{return NextResponse.json({error:'No se han podido leer los pronósticos guardados.'},{status:503});}}
