import {flameSpeechOpacity} from './maskyma-flame-settings.mjs';
export const normalizeSyncGroup=value=>Math.max(0,Math.min(8,Math.floor(Number(value)||0)));
// Per portrait/preview clock. A membership change restarts all members together.
export function createAnimationSync(){
 const groups=new Map();let frameTime=0;
 return {
  begin(layers,now){
   frameTime=now;const members=new Map();
   for(const layer of layers){const id=normalizeSyncGroup(layer.syncGroup);if(!id||layer.enabled===false)continue;if(!members.has(id))members.set(id,[]);members.get(id).push(String(layer.id));}
   for(const id of groups.keys())if(!members.has(id))groups.delete(id);
   for(const [id,ids] of members){const signature=ids.sort().join(',');let group=groups.get(id);
    if(!group||group.signature!==signature){group={signature,start:now,previous:now,elapsed:0,fades:new Map(),frame:new Map()};groups.set(id,group);}
    group.elapsed=Math.max(0,Math.min(100,(now-group.previous)*1000));group.previous=now;group.frame.clear();
   }
  },
  sample(layer,speaking){
   const id=normalizeSyncGroup(layer.syncGroup),group=groups.get(id);if(!id||!group)return {layer,time:frameTime,key:String(layer.id)};
   const mode=layer.activation||'always',target=mode==='only'&&!speaking?0:1;
   if(!group.frame.has(mode)){
    const prior=group.fades.get(mode)??target;
    const alpha=mode==='only'?flameSpeechOpacity(prior,speaking,group.elapsed):1;
    group.fades.set(mode,alpha);group.frame.set(mode,alpha);
   }
   return {layer:{...layer,syncSeed:id*10007},time:frameTime-group.start,opacity:group.frame.get(mode),key:`${layer.id}:sync:${id}:${group.start}`};
  }
 };
}
