// Prefer established competitions; never exclude other competitions by name.
const preferred:Record<string,string[]>={Spain:['la liga','laliga','segunda division','la liga 2','copa del rey'],England:['premier league','championship','fa cup'],Germany:['bundesliga','2. bundesliga','dfb pokal'],Italy:['serie a','serie b','coppa italia'],France:['ligue 1','ligue 2','coupe de france'],Netherlands:['eredivisie','eerste divisie','knvb beker'],Portugal:['primeira liga','liga portugal','taca de portugal'],Belgium:['jupiler pro league','pro league','first division a'],Scotland:['premiership'],World:['uefa champions league','uefa europa league','uefa europa conference league','uefa conference league','copa libertadores','copa sudamericana']};
const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
export function leaguePriority(league:{country?:string;name?:string}):number{
 const country=Object.keys(preferred).find(x=>norm(x)===norm(league.country??''));const name=norm(league.name??'');return country&&preferred[country].some(x=>norm(x)===name)?1:0;
}
// Reserve a share of the examination order for other leagues so a limited
// request budget does not automatically exclude them when major leagues are busy.
export function preferredOrder<T>(items:T[],league:(x:T)=>{country?:string;name?:string}):T[]{
 const first=items.filter(x=>leaguePriority(league(x))>0),other=items.filter(x=>leaguePriority(league(x))===0);const out:T[]=[];let i=0,j=0;
 while(i<first.length||j<other.length){for(let n=0;n<3&&i<first.length;n++)out.push(first[i++]);if(j<other.length)out.push(other[j++]);}return out;
}
