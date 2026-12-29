import { stations, size } from "./survival";

function Pine({x,y,h}:{x:number;y:number;h:number}) {
  return <path transform={`translate(${x} ${y}) scale(${h/60})`}
    d="M-2 0h4v-9h13L6-24h6L4-38h5L0-60l-9 22h5l-8 14h6l-9 15h13z"/>;
}

export function NightRail({progress,large=false}:{progress:number;large?:boolean}) {
  const x=85+progress*40;
  return <div className={"night-rail"+(large?" panoramic":"")} aria-hidden="true">
    <svg viewBox="0 0 1000 245" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">
      <defs>
        <linearGradient id="night-sky" x2="0" y2="1">
          <stop stopColor="#151a42"/><stop offset=".51" stopColor="#574f99"/><stop offset=".87" stopColor="#f79d86"/>
        </linearGradient>
        <linearGradient id="rail-snow" x2="0" y2="1">
          <stop stopColor="#f1b3a4"/><stop offset="1" stopColor="#7061aa"/>
        </linearGradient>
        <radialGradient id="moon-glow"><stop stopColor="#fffccc" stopOpacity=".52"/><stop offset="1" stopColor="#f9ebb6" stopOpacity="0"/></radialGradient>
        <linearGradient id="rail-light" x2="1" y2="0"><stop stopColor="#ffe794" stopOpacity=".75"/><stop offset="1" stopColor="#ffda87" stopOpacity="0"/></linearGradient>
      </defs>
      <path fill="url(#night-sky)" d="M0 0H1000V245H0Z"/>
      <circle fill="url(#moon-glow)" cx="768" cy="73" r="117"/>
      <circle fill="#fff0c5" cx="768" cy="73" r="37"/>
      {Array.from({length:84},(_,i)=><circle key={i} cx={i*383%995} cy={8+i*i*97%117} r={i%4===0?1.15:.65} opacity={.45+i%6*.1} fill="#fff3dc"/>)}
      {[95,191,482,639,856,961].map((sx,i)=><path key={sx} transform={`translate(${sx} ${22+i*41%73})`} fill="#ffefc8" d="M0-5 1-1 5 0 1 1 0 5-1 1-5 0-1-1Z"/>)}
      <path d="m360 67 102-45" stroke="url(#rail-light)" strokeWidth="2"/><circle cx="360" cy="67" r="2" fill="#fff"/>
      <path d="M0 149 88 86 154 132 213 93 285 124 382 72 470 140 572 93 660 143 722 119 753 132 842 76 950 139 1000 101V245H0Z" fill="#8272b4"/>
      <path fill="url(#rail-snow)" d="m318 107 64-35 69 53-54-26 2 8-24-16-8 14-8-8zM782 114l60-38 74 44-60-22 5 11-27-17-25 24 5-14zM42 119l46-33 50 35-40-14-14-11-10 12-4-4z"/>
      <path fill="#494680" d="M0 99 61 121 152 157 248 125 363 169 470 112 577 144 615 132 678 171 827 124 904 149 1000 101V245H0Z"/>
      <path fill="#302f60" d="M0 138 67 125 220 171 351 158 464 187 621 146 760 165 943 127 1000 159V245H0Z"/>
      <g fill="#292951">{Array.from({length:66},(_,i)=><Pine key={i} x={i*157%1009} y={176+i%8} h={16+i*179%32}/>)}</g>
      <g fill="#ffd582">{Array.from({length:64},(_,i)=><rect key={i} x={i*337%999} y={166+i*51%15} width={i%3+1} height="1.7"/>)}</g>
      <path d="M0 195H1000V245H0Z" fill="#3e3a68"/>
      <g fill="#141c39">{Array.from({length:12},(_,i)=><path key={i} transform={`translate(${i*90-30} 193)`} d="M0 52V0H91V52H82C82-4 9-4 9 52Z"/>)}</g>
      <path d="M0 192H1000" stroke="#11172f" strokeWidth="8"/>
      <path d="M0 187H1000" stroke="#ffc988" strokeWidth="2"/>
      {[285,485,685,885].map((sx,i)=><g key={i} transform={`translate(${sx} 187)`}>
        <path d="M0 0V-48h8" stroke="#111932" fill="none" strokeWidth="3"/>
        <circle cx="8" cy="-46" r="11" fill="url(#moon-glow)"/><circle cx="8" cy="-46" r="3.6" fill={x>=sx?"#78ffce":"#ffe3a1"}/>
      </g>)}
      <g className="rail-train" style={{transform:`translate(${x}px, 186px)`}}>
        <path d="M22-12 126-28V0L22-6Z" fill="url(#rail-light)"/>
        {[-131,-79,-27].map((dx,i)=><g key={i} transform={`translate(${dx} 0)`}>
          <path d="M2-25h44q4 0 4 5v16H0V-20q0-5 2-5" fill="#e65e54"/>
          <path d="M0-21h50v11H0z" fill="#ffe9bf"/>
          {[4,14,24,34].map(n=><rect key={n} x={n} y="-20" width="7" height="8" rx="1" fill="#ffb14c" stroke="#663e50" strokeWidth="1"/>)}
          <path d="M0-5H52M2-25H47" stroke="#17233c" strokeWidth="3"/>
          <circle cx="8" cy="-3" r="4" fill="#101832"/><circle cx="41" cy="-3" r="4" fill="#101832"/>
        </g>)}
        <path d="M13-24H19L30-12V-4H12Z" fill="#fa7762"/><path d="M15-21H19L25-14H15Z" fill="#ffe9b8"/>
        <circle cx="29" cy="-9" r="2.6" fill="#fff7c6"/>
      </g>
      <g fill="#10162f">{Array.from({length:42},(_,i)=><Pine key={i} x={i*173%1008} y={258} h={20+i*21%42}/>)}</g>
    </svg>
  </div>;
}

export function Stops({cursor}:{cursor:number}) {
  return <div className="rail-stops">{stations.map((name,i)=>
    <span className={cursor>=(i+1)*size?"cleared":cursor>=i*size?"here":""} key={name}>
      <i>{cursor>=(i+1)*size?"✓":i+1}</i>{name}
    </span>)}</div>;
}
