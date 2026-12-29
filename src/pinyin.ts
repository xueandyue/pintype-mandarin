import { wordReading } from "./data";
import { canonicalPinyin, normalizeMarked, validateReading } from "./pinyinCore";
export * from "./pinyinCore";

function neutralKnown(text:string, index:number, syllable:string) {
  return wordReading(text,"").split(" ")[index]===syllable;
}
export function needsToneReview(text:string, input:string) {
  if(!/[05]/.test(input)) return false;
  const tokens=canonicalPinyin(input).split(" ");
  return tokens.every(t=>t.endsWith("5")) ||
    tokens.some((t,i)=>t.endsWith("5") && !neutralKnown(text,i,t));
}

// Check the original spelling before canonicalPinyin supplies the neutral tone.
export function validateEntry(text:string, input:string) {
  const error=validateReading(text,input);
  if(error) return error;
  const tokens=input.trim().split(/\s+/);
  const explicit=tokens.map(t=>/[0-5]$/.test(normalizeMarked(t)));
  if(!explicit.every(Boolean)) {
    const sounds=canonicalPinyin(input).split(" ");
    if(!explicit.some(Boolean) || /[0-5]/.test(input) ||
      explicit.some((marked,i)=>!marked && !neutralKnown(text,i,sounds[i]!)))
      return "请标明声调，轻声写 0 或 5。";
  }
  return null;
}
