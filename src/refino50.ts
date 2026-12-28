/** Refino 50 — verificação Refino 49.
 * Causas: chip do carro com pointer-events:none (clique morto);
 * câmera interior pontuava lateral/parede, não o balcão/atendente
 * (parede bege vazia); letreiro DoubleSide espelhado de trás;
 * praia caía p/ rua a 117 m quando areia provada estava >90 m. */
/** Enquadramento interior: bônus forte quando o foco
 * (balcão/atendente) está na frente da câmera, além do avatar. */
export function interiorFrameScore50(a:{distM:number;clearM:number;
  focalAlign01:number;focalDistM:number;blocked:boolean}){
  if(a.blocked||a.clearM<0.55||a.distM<2.6)return -Infinity;
  if(a.focalAlign01<0.35)return -Infinity; // foco fora do quadro
  return Math.min(a.distM,5)*18+Math.min(a.clearM,3)*12
    +a.focalAlign01*90-Math.abs(a.focalDistM-7)*3-(a.focalDistM<3.5?60:0)
    -Math.abs(a.distM-4.4)*6;
}
export const INTERIOR50={minFocalAlign01:0.35,lookBlend01:0.45,
  note:"Balcão/atendente no enquadramento inicial; presença desativada sem aceite."} as const;
/** Teleporte p/ o carro: só aceita pouso junto (dirigir alcançável). */
export function carTeleport50(a:{distToCarM:number;clearM:number;
  inBuilding:boolean}){
  const reasons:string[]=[];
  if(a.inBuilding)reasons.push("dentro-de-planta");
  if(a.distToCarM>5)reasons.push("longe-do-carro");
  if(a.clearM<0.55)reasons.push("sem-folga");
  return{accept:reasons.length===0,reasons,
    score:reasons.length?-Infinity:200-a.distToCarM*20+a.clearM*10};
}
/** Orla: areia seca provada pode estar longe do ponto do atalho;
 * mar visível + folga mandam, distância só penaliza. */
export function shoreLanding50(a:{distM:number;dry:boolean;
  seaVisible:boolean;clearM:number;cameraClearM:number}){
  const reasons:string[]=[];
  if(!a.dry)reasons.push("sem-areia-seca");
  if(!a.seaVisible)reasons.push("mar-nao-visivel");
  if(a.clearM<1.2)reasons.push("beco-ou-parede");
  if(a.cameraClearM<3)reasons.push("camera-espremida");
  return{accept:reasons.length===0,reasons,
    score:reasons.length?-Infinity:400-a.distM*1.2+a.clearM*8
      +a.cameraClearM*2};
}
/** Câmera colada no rosto/parede: gira p/ yaw livre em vez de
 * encurtar até 1,1 m. */
export function cameraEscape50(safeDistM:number,wantedM:number){
  return{escape:safeDistM<Math.min(2.4,wantedM*0.45),
    yawOffsetsRad:[0.6,-0.6,1.2,-1.2,1.9,-1.9,Math.PI],
    minDistM:2.4,
    note:"Câmera nunca colada no rosto: gira p/ distância livre."};
}
/** Heap/FPS contidos: menos rótulo/pino/stream que o 49. */
export function perfBudget50(touch:boolean,aerial:boolean,
  rain:boolean,step:number){
  const s=Math.max(0,Math.min(3,Math.round(step)));
  const heavy=aerial||rain;
  return{pixelRatioMax:heavy?(touch?[0.55,0.5,0.45,0.4][s]:[0.85,0.75,0.65,0.55][s])
      :(touch?[0.95,0.85,0.75,0.65][s]:[1.15,1,0.9,0.8][s]),
    fullRadiusM:aerial?[95,80,65,55][s]:rain?[175,150,125,105][s]:[210,180,150,125][s],
    detailRadiusM:aerial?[120,100,85,70][s]:rain?[195,170,145,120][s]:[235,205,175,145][s],
    labelCap:aerial?6:8,pinCap:aerial?0:touch?14:28,
    streamMs:touch?1.1:1.8,shadow:!aerial&&!rain,
    note:"Heap contido; FPS só medido no aparelho."};
}
/** Faixas HUD próprias: perf/prompt/chip/guia nunca se cobrem;
 * chip clicável acima de guia/prompt. */
export const HUD50={perfTopPx:104,promptTopPx:140,carChipTopPx:214,
  guideTopPx:262,carChipZ:14,
  note:"Chip do carro clicável, faixa própria, acima do guia."} as const;
