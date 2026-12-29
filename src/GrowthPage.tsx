import { paints, type Growth } from "./growth";
import type { PageKey } from "./types";
import "./growth.css";

export function GrowthStrip({data,open,play}:{data:Growth;open:()=>void;play:()=>void}){
  return <div className="panel growth-strip">
    <button onClick={open}><b>Lv.{data.level}</b><span><strong>{data.title}</strong>
      <small>{data.earned} / {data.need} 经验</small></span></button>
    <button onClick={open}><span><strong>每日任务　{data.done} / 3</strong>
      <small>{data.tasks.find(q=>!q.done)?.tip??"今日奖励已全部获得"}</small></span>
      <i>查看成长 →</i></button>
    <button className="launch-link" onClick={play}>∞　无尽挑战 →</button>
  </div>;
}

export function GrowthPage({data,play,navigate}:{data:Growth;play:()=>void;navigate:(key:PageKey)=>void}){
  const next=paints.find(p=>p.level>data.level);
  return <div className="content-page growth-page">
    <div className="page-intro"><div><span className="section-kicker">练习足迹</span><h1>我的成长</h1>
      <p>首答正确获得 5 点经验。任务与成就自动发放奖励，重试不重复计算。</p></div>
      <button className="secondary-button" onClick={()=>navigate("stats")}>学习统计 →</button></div>
    <section className="rank-panel">
      <div className="rank-medal"><small>等级</small><b>{data.level}</b></div>
      <div className="rank-detail"><div><strong>{data.title}</strong><span>距下一级还差 {data.need-data.earned} 经验</span></div>
        <div className="rank-track"><i style={{width:100*data.earned/data.need+"%"}}/></div>
        <div><span>{data.earned} / {data.need}</span><span>累计 {data.xp} 经验</span></div>
      </div>
      <div className="rank-total"><b>+{data.dailyXP}</b><small>今日首答与任务</small></div>
    </section>
    <section className="panel quest-panel">
      <div className="section-head"><h3>每日任务 · {data.done} / 3</h3><small>本机零点更新 · 今日最多 +60 经验</small></div>
      {data.tasks.map((q,i)=><div className={"quest-row"+(q.done?" earned":"")} key={q.name}>
        <b>{q.done?"✓":"0"+(i+1)}</b>
        <div><strong>{q.name}</strong><small>{q.tip}</small></div>
        <div className="quest-track"><i style={{width:100*Math.min(1,q.value/q.target)+"%"}}/></div>
        <span>{Math.min(q.target,q.value)} / {q.target}</span>
        <strong>+{q.xp}</strong>
        {q.done?<span>已获得</span>:<button className="text-link" onClick={()=>i===2?play():navigate(i===1&&data.usedWords?"pinyin":"words")}>{["练词语",data.usedWords?"练单字":"练词语","去远航"][i]} →</button>}
      </div>)}
      <p>同一训练的带调和无声调合并计算。每日计划按实际题型统计，游戏答对也计入热身。</p>
    </section>
    <section className="panel paint-rewards">
      <div className="section-head"><div><h3>远航涂装</h3><small>{next?"升至 Lv."+next.level+" 可解锁「"+next.name+"」":"已解锁全部涂装"}</small></div>
        <button className="text-link" onClick={play}>前往无尽挑战 →</button></div>
      <div>{paints.map(p=><div key={p.name} className={data.level<p.level?"locked":""}>
        <i style={{background:"linear-gradient(110deg,"+p.light+","+p.main+" 45%,"+p.shade+")"}}/>
        <strong>{p.name}</strong><small>{data.level>=p.level?"已解锁":"Lv."+p.level}</small></div>)}</div>
    </section>
    <div className="section-head"><h3>成就图鉴 · {data.unlocked.length} / {data.badges.length}</h3><small>每枚成就奖励 30 经验</small></div>
    <section className="badges">{data.badges.map(b=><div key={b.name} className={"panel badge"+(b.done?" unlocked":"")}>
      <b>{b.icon}</b><div><strong>{b.name}</strong><small>{b.tip} {b.target} {b.unit}</small>
      <small>{b.done?"已获得 · +30":b.value+" / "+b.target}</small></div>
    </div>)}</section>
    <div className="rank-note">累计经验来自首答 {data.baseXP} 点、任务 {data.taskXP} 点、成就 {data.badgeXP} 点。历史记录已计入，连续练习成就取历史最长天数。</div>
  </div>;
}
