import { findRoute } from './dialogue-engine.js';
import { getLocation, getStalkerById, travelTo } from './world.js';

export function setNavigationTarget(game, targetId, options={}) {
  const target=getLocation(targetId);
  if (!game?.player || !target) return {ok:false,message:'Не удалось отметить эту точку на карте.'};
  game.player.navigationTargetId=target.id;
  game.player.navigationNpcId=options.npcId||null;
  game.player.navigationTalkAfterArrival=!!options.talkAfterArrival;
  return {ok:true,target};
}

export function clearNavigationTarget(game) {
  if (!game?.player) return;
  game.player.navigationTargetId=null;
  game.player.navigationNpcId=null;
  game.player.navigationTalkAfterArrival=false;
}

export function getNavigationPlan(game) {
  const targetId=game?.player?.navigationTargetId;
  const current=getLocation(game?.locationId);
  const target=getLocation(targetId);
  if (!current || !target) return null;
  const route=findRoute(current.id,target.id,game.player?.faction||null);
  if (!route.length) return {current,target,route:[],next:null,remaining:0};
  return {current,target,route,next:route[1] ? getLocation(route[1]) : null,remaining:Math.max(0,route.length-1)};
}

export function advanceNavigation(game) {
  if (!game?.player) return {ok:false,message:'Персонаж ещё не загружен.'};
  if (game.activeEncounter) return {ok:false,message:'Сначала заверши текущее столкновение.'};

  // NPC targets are refreshed before every route leg because characters can move.
  const npcId=game.player.navigationNpcId;
  const npc=npcId ? getStalkerById(game,npcId) : null;
  if (npc) game.player.navigationTargetId=npc.location;

  const targetId=game.player.navigationTargetId;
  const current=getLocation(game.locationId);
  const target=getLocation(targetId);
  if (!targetId || !target) return {ok:false,message:'Сначала выбери точку на карте КПК или напиши, куда направляешься.'};

  if (current?.id===target.id) {
    if (npc) game.currentAreaId=npc.areaId??null;
    const talk=!!game.player.navigationTalkAfterArrival && !!npc;
    clearNavigationTarget(game);
    return {ok:true,completed:true,npcId:talk?npc.id:null,message:npc?`Ты добрался до ${npc.name}${npc.areaId?' и нашёл его в нужном месте':''}.`: `Ты уже на месте — «${target.name}».`};
  }

  const route=findRoute(game.locationId,target.id,game.player.faction||null);
  if (route.length<2) return {ok:false,message:`Не удалось проложить пеший маршрут от «${current?.name||'текущей точки'}» до «${target.name}».`};
  const next=getLocation(route[1]);
  const result=travelTo(game,next.id);
  if (!result.ok) return {ok:false,message:result.message};

  const finalNpc=npcId ? getStalkerById(game,npcId) : null;
  // A roaming NPC may change location while the player travels. Retarget them
  // instead of clearing the route at the NPC's old location.
  if (finalNpc && finalNpc.location && finalNpc.location!==target.id) {
    game.player.navigationTargetId=finalNpc.location;
  }
  const activeTarget=getLocation(game.player.navigationTargetId);
  const arrived=!!activeTarget && game.locationId===activeTarget.id;
  let npcIdOnArrival=null;
  if (arrived) {
    if (finalNpc && finalNpc.location===game.locationId) {
      game.currentAreaId=finalNpc.areaId??null;
      if (game.player.navigationTalkAfterArrival) npcIdOnArrival=finalNpc.id;
    }
    clearNavigationTarget(game);
  }
  const afterPlan=arrived?null:getNavigationPlan(game);
  const progress=arrived
    ? `Маршрут завершён: ты прибыл в «${activeTarget.name}».`
    : `Следующий ориентир: «${afterPlan?.next?.name||next.name}». Осталось участков пути: ${afterPlan?.remaining??Math.max(0,route.length-2)}. Напиши «иду туда» или нажми «Идти дальше» в КПК.`;
  return {
    ok:true,completed:arrived,targetId:activeTarget?.id||target.id,nextLocationId:next.id,
    npcId:npcIdOnArrival,encounter:!!result.encounter,
    message:`${result.message} ${progress}`.trim()
  };
}

export function navigateTo(game,targetId,options={}) {
  const selected=setNavigationTarget(game,targetId,options);
  if (!selected.ok) return selected;
  return advanceNavigation(game);
}
