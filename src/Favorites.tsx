import {createContext,useContext} from "react";
import type {Snapshot,TrainingItem} from "./types";
import type {Change} from "./storage";
import {favorite,wordKey} from "./library";

export const Collection=createContext<{
  snapshot:Snapshot;update:(change:Change)=>Promise<number>;busy:boolean;notify:(s:string)=>void;
}>(null!);

export function Star({item,article}:{item?:Pick<TrainingItem,"text"|"pinyin"|"context">;article?:number}){
  const {snapshot,update,busy,notify}=useContext(Collection);
  const value=item?favorite(item):undefined;
  const on=value?snapshot.favorites.some(w=>wordKey(w)===wordKey(value)):snapshot.favorite_articles.includes(article!);
  const label=(on?"取消收藏":"收藏")+(item?.text??"文章");
  return <button className="star-mark" type="button" disabled={busy} title={label} aria-label={label} aria-pressed={on}
    onClick={()=>void update(value?{action:"Star",items:[value],value:!on}:{action:"Mark",id:article!,value:!on})
      .then(()=>notify(on?"已取消收藏":value?"已加入词库收藏":"已加入文章收藏")).catch(e=>notify(String(e)))}>
    {on?"★":"☆"}</button>;
}
