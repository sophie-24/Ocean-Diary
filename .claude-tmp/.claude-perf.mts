import { readFileSync } from "node:fs";
import { pickTodayFriend } from "/sessions/rcw-01cv6r7mphd3b2at6mz46zvi/mnt/Ocean Diary/apps/mobile/src/features/home/todayFriend.ts";
const raw = JSON.parse(readFileSync("/sessions/rcw-01cv6r7mphd3b2at6mz46zvi/mnt/Ocean Diary/data/species/species-v3.json","utf8")).species;
const cat = raw.map((s:any)=>({no:s.no,group:s.group,art:s.art==="Y"?s.art_key:null,regions:s.regions??[],season:""}));
let t=performance.now(); for(let i=0;i<10;i++) pickTodayFriend({catalog:cat,collected:new Set(),day:20788+3650,country:"필리핀"}); console.log("10y ms", (performance.now()-t)/10);
t=performance.now(); pickTodayFriend({catalog:cat,collected:new Set(),day:20788+365}); console.log("1y ms", performance.now()-t);
