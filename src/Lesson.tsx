import { useState } from "react";
import { marked } from "./flow";
import type { TrainingItem } from "./types";

export const lessons=[
  ["先挡住气流，再松开一点，让气流从窄缝挤出。先练平舌，再轻轻抬起舌尖。","早找早","换到「找」时，舌尖有没有离开上齿背？读这两个音都不用用力送气。"],
  ["把手掌放在嘴前，先读平舌，再抬起舌尖。两个音都要让一股气冲出来。","擦插擦","手心能感觉到两次送气吗？如果第二个听起来像 zh，再多送一点气。"],
  ["先持续发 s 的摩擦声，慢慢抬起舌尖过渡到 sh，再接上韵母。","三山三","摩擦声能保持一小会儿吗？留意有没有先堵住再突然放气。"],
  ["保持舌尖位置，先轻轻哼出 n，感受鼻翼振动。换到 l 时，让气流从舌头两侧出来。","南蓝南","换到 l 后鼻翼振动有没有减弱？试着保持后面的 an 和二声不变。"],
  ["从 a 开始，放慢收尾。先让舌尖向上收，再换成抬起舌根，舌尖保持放松。","班帮班","留意收尾的位置，最后有没有多出一声「格」？"],
  ["把韵母稍微拉长，分别体会舌尖和舌根收尾。再把声母加回去。","真争真","读「争」时，舌尖有没有跟着向上顶？再听一次两个字的后半段。"],
  ["先发 i，保持嘴角自然展开。读 in 时用舌尖收尾，读 ing 时换成舌根。","金京金","把速度放慢，两次收尾的位置有区别吗？避免在 ing 后加一个元音。"],
  ["用手指跟着音高画线。先把「妈、麻、马、骂」分开读，再挑两种声调交替读。","妈麻马骂","二声从中间往上走，三声单念时先压低再回升。回听时能分出转折吗？"],
];
export function Lesson({index,disabled,listen}:{index:number;disabled:boolean;listen:(items:TrainingItem[],speed:number)=>Promise<void>}) {
  const [step,setStep]=useState(0);
  const [action,line,check]=lessons[index];
  const sound=["zao3 zhao3 zao3","ca1 cha1 ca1","san1 shan1 san1","nan2 lan2 nan2",
    "ban1 bang1 ban1","zhen1 zheng1 zhen1","jin1 jing1 jin1","ma1 ma2 ma3 ma4"][index].split(" ");
  const items=[...line].map((text,i)=>({text,pinyin:sound[i],id:"sample-"+text}));
  return <div className="vocal-lesson">
    <div className="lesson-steps" role="group" aria-label="发音教学步骤">
      {["找位置","慢读一组","回听自查"].map((s,i)=><button key={s} disabled={disabled}
        aria-pressed={step===i} onClick={()=>setStep(i)}><b>{i+1}</b>{s}</button>)}
    </div>
    <div className="lesson-detail">
      {step===1?<div className="vocal-sequence">
        {items.map((item,i)=><span key={i}><small>{marked(item.pinyin)}</small>{item.text}</span>)}
        <button className="text-link" disabled={disabled} onClick={()=>void listen(items,0.75)}>▶ 慢速示范</button>
      </div>:<p>{step===0?action:check}</p>}
      <button className="text-link" disabled={disabled} onClick={()=>setStep((step+1)%3)}>{step===2?"重新学":"下一步 →"}</button>
    </div>
  </div>;
}
