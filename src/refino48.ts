/** Refino 48 — verificação Refino 47.
 * Causas: pouso de enterable usava enquadramento de marco
 * (ideal ~30 m, veto <11 m) e nascia longe da porta; medidor
 * FPS exigia 10 quadros em 2 s e descartava quadro >1 s, logo
 * cena lenta ficava "medindo…" para sempre; câmera do interior
 * fazia lerp de fora p/ dentro atravessando a fachada (tela
 * marrom); busca dedup só por nome exato; ETA do guia usava
 * velocidade instantânea e divergia do painel. */
export function doorLanding48(a:{
  doorDistM:number; inBuilding:boolean; inLotOrGreen:boolean;
  inWater:boolean; clearanceM:number; cameraInBuilding:boolean;
  cameraClearM:number; paved:boolean;
}) {
  const reasons:string[]=[];
  if(a.inBuilding)reasons.push("dentro-de-planta");
  if(a.inLotOrGreen)reasons.push("lote-ou-verde");
  if(a.inWater)reasons.push("dentro-da-agua");
  if(!a.paved)reasons.push("sem-pavimento-provado");
  if(a.clearanceM<0.9)reasons.push("encostado-em-parede");
  if(a.cameraInBuilding)reasons.push("camera-dentro-de-parede");
  if(a.cameraClearM<2.2)reasons.push("camera-sem-distancia-livre");
  if(a.doorDistM>6.5)reasons.push("longe-da-porta-sem-entrar");
  const accept=reasons.length===0;
  const score=accept?200-Math.abs(a.doorDistM-3.8)*14
    +Math.min(10,a.clearanceM*2)+Math.min(8,a.cameraClearM):-Infinity;
  return{accept,score,reasons,actionable:a.doorDistM<=6.5};
}
/** FPS honesto em cena lenta: qualquer janela com >=3 quadros
 * reais entrega número; pausa de aba é filtrada por visibilidade
 * no chamador, não descartando quadro lento legítimo. */
export function fpsFromSamples48(deltasMs:number[]):number|null{
  const rows=deltasMs.filter(d=>Number.isFinite(d)&&d>0&&d<=60000);
  if(rows.length<3)return null;
  const sum=rows.reduce((a,b)=>a+b,0);
  return sum>0?(rows.length/sum)*1000:null;
}
export const PERF48={minFrames:3,maxFrameMs:60000,
  pillMaxWidthPx:150,note:"FPS numérico com >=3 quadros reais; "+
  "aba oculta não conta; nenhum número inventado."} as const;
/** Busca: mesmo lugar com nomes variantes (Marco/Ponto/Igreja…)
 * a poucos metros é um resultado só, o primeiro do ranking. */
export function dedupeSearch48<T extends{name:string;x:number;z:number}>(
  entries:T[],normalize:(s:string)=>string):T[]{
  const stem=(name:string)=>normalize(name)
    .replace(/\b(marco|ponto|igreja|capela|convento|mosteiro|mercado|prefeitura|de|da|do|das|dos)\b/g," ")
    .replace(/\s+/g," ").trim();
  const out:T[]=[];
  for(const e of entries){
    const dup=out.some(o=>{
      const d=Math.hypot(o.x-e.x,o.z-e.z);
      return normalize(o.name)===normalize(e.name)||
        (d<=45&&stem(o.name)&&stem(o.name)===stem(e.name))||
        (d<=12&&stem(o.name).length>=4&&
          (stem(o.name).includes(stem(e.name))||
           stem(e.name).includes(stem(o.name))));
    });
    if(!dup)out.push(e);
  }
  return out;
}
/** ETA único painel×guia: mesma velocidade declarada da rota. */
export function routeEtaMin48(distanceM:number,mode:"pe"|"carro",
  speedScale=1):number{
  const kmh=(mode==="carro"?18:4.6)*Math.max(0.35,Math.min(1.2,speedScale));
  return Math.max(1,Math.round(distanceM/(kmh*1000/60)));
}
/** Carro no pouso: pose só vale alinhada à via, fora de
 * cruzamento/calçada e sem inclinação forte do terreno. */
export function carPose48(a:{safe:boolean;distM:number;
  slopeM:number;nearCrossing:boolean;onSidewalk:boolean}){
  const reasons:string[]=[];
  if(!a.safe)reasons.push("pose-nao-segura");
  if(a.nearCrossing)reasons.push("cruzamento");
  if(a.onSidewalk)reasons.push("calcada");
  if(a.slopeM>0.55)reasons.push("inclinado");
  if(a.distM>650)reasons.push("longe-demais");
  return{accept:reasons.length===0,reasons};
}
export function perfBudget48(touch:boolean,aerial:boolean,step:number){
  const s=Math.max(0,Math.min(3,Math.round(step)));
  return{
    pixelRatioMax:aerial?(touch?[0.68,0.62,0.55,0.5][s]:[1,0.9,0.8,0.7][s])
      :(touch?[1.05,0.95,0.85,0.75][s]:[1.35,1.2,1.05,0.9][s]),
    fullRadiusM:aerial?[130,115,95,80][s]:[260,225,185,150][s],
    detailRadiusM:aerial?[165,145,120,100][s]:[285,250,205,165][s],
    labelCap:aerial?8:touch?10:12,pinCap:aerial?0:touch?28:56,
    streamMs:touch?1.6:2.6,backgroundMs:touch?1.2:2,
    shadow:!aerial,
    note:"Carga inicial contida; FPS/heap só medidos no aparelho.",
  };
}
export const SHORE48={calcadaoWidthM:5.2,enrocamentoRows:3,
  blockTint:0x8d8578,
  note:"Calçadão largo + enrocamento em 3 fileiras só onde "+
  "beach OSM comprova; bloco de orla com cor de pedra gasta, "+
  "sem faixa de areia flutuante sobre o mar."} as const;
export const INTERIOR48={camDistM:4.4,camPitch:0.14,
  note:"Câmera nasce dentro, atrás do avatar olhando p/ o "+
  "balcão; presença desativada sem aceite, demo desligada."} as const;
