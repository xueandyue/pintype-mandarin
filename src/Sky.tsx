import { paints } from "./growth";

export function Sky({paint,progress,storm,leg}:{paint:number;progress:number;storm:boolean;leg:number}){
  const colors=paints[paint]??paints[0];
  const night=storm||leg%3===0;
  const sunset=!storm&&leg%3===2;
  const x=110+progress*119;
  const wave=(i:number)=>174-30*Math.sin(i*0.82)-i*4;
  const route=Array.from({length:7},(_,i)=>[110+i*119,wave(i)]);
  return <svg className="sky-art" viewBox="0 0 940 265" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="air" x1="0" y1="0" x2="0" y2="1">
        <stop stopColor={storm?"#343159":night?"#343b76":sunset?"#935591":"#326ca2"}/>
        <stop offset="1" stopColor={storm?"#8b86c3":night?"#ad91ce":sunset?"#ffbc83":"#a8e6e3"}/>
      </linearGradient>
      <linearGradient id="hill" x1="0" y1="0" x2="0" y2="1">
        <stop stopColor={night?"#615a97":sunset?"#bc7186":"#5798b5"}/>
        <stop offset="1" stopColor={night?"#28284e":sunset?"#653b69":"#244575"}/>
      </linearGradient>
      <g id="cloud" fill="#fff">
        <path d="M0 0Q3-17 26-14Q34-42 65-33Q84-58 110-39Q122-33 124-20Q149-26 166 0Z"/>
        <rect x="34" y="6" width="88" height="4" rx="2"/>
      </g>
    </defs>
    <rect width="940" height="265" fill="url(#air)"/>
    <circle cx="722" cy="87" r="65" fill="#fff9dc" opacity=".14"/>
    <circle cx="722" cy="87" r="45" fill="#fff6cf" opacity=".93"/>
    {night&&Array.from({length:38},(_,i)=><circle key={i} cx={i*197%940} cy={i*83%145} r={i%3===0?1.6:0.8} fill="#fff" opacity=".7"/>)}
    <g opacity=".42" className="cloud-bank">
      <use href="#cloud" transform="translate(42 75) scale(.64)"/>
      <use href="#cloud" transform="translate(328 106) scale(.78)"/>
      <use href="#cloud" transform="translate(676 115) scale(.9)"/>
      <use href="#cloud" transform="translate(860 50) scale(.54)"/>
    </g>
    <path d="M0 205L93 130L195 215L317 164L395 196L567 138L695 197L808 121L940 190V265H0Z" fill="url(#hill)" opacity=".5"/>
    <path d="M0 170L85 215L142 185L247 238L452 189L617 223L747 166L821 212L940 149V265H0Z" fill="url(#hill)"/>
    <path d="M0 220Q169 197 281 231T522 227T814 224L940 197V265H0Z" fill="#142957" opacity=".45"/>
    <g opacity=".45"><use href="#cloud" transform="translate(-25 250) scale(1.4)"/><use href="#cloud" transform="translate(760 259) scale(1.3)"/></g>
    {storm && <g fill="#ffe996"><path d="M387 11l-29 45h20l-11 32 37-48h-23Z"/><path d="M889 85l-19 35h15l-9 23 28-38h-18Z"/></g>}
    <polyline points={route.map(p=>p.join(",")).join(" ")} fill="none" stroke="#fff" strokeWidth="3" strokeDasharray="5 8" opacity=".84"/>
    {route.map(([cx,cy],i)=><circle key={cx} cx={cx} cy={cy} r="6" stroke="#fff" strokeWidth="3" fill={i<=progress?"#ffad4a":"#5378a3"}/>)}
    <path d="M824 180V126l37 12-37 13" fill="#ffc764" stroke="#fff" strokeWidth="3" strokeLinejoin="round"/>
    <g className="balloon-path" style={{transform:"translate("+x+"px,"+(wave(progress)-14)+"px)"}}>
      <g className="balloon">
        <path d="M-12-28L-7-7H7L12-28" fill="none" stroke="#413659" strokeWidth="2"/>
        <path d="M-10-26C-19-40-39-48-34-74C-27-110 27-110 34-74C39-48 19-40 10-26Z" fill={colors.shade} stroke="#fff" strokeWidth="2"/>
        <path d="M-7-26C-22-49-36-91 0-100C36-91 22-49 7-26Z" fill={colors.main}/>
        <path d="M-3-26C-9-48-12-89 0-100C12-89 9-48 3-26Z" fill={colors.light}/>
        <path d="M-11-10H11L8 2H-8Z" fill="#734535" stroke="#ffe0a8" strokeWidth="2"/>
        <path d="M-11-26H11" stroke="#ffe9a9" strokeWidth="5" strokeLinecap="round"/>
      </g>
    </g>
  </svg>;
}
