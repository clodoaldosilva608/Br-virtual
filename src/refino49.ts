/** Refino 49 — verificação Refino 48.
 * Causas: câmera interior recalculada atrás do avatar encostava
 * na parede da porta (Mercado marrom/Misericórdia cinza); carro
 * integrava quadro inteiro antes de colidir (túnel em FPS baixo)
 * e mantinha aceleração após impacto. */
export function interiorCamScore49(a:{distM:number;clearM:number;
  behind01:number;side01:number;blocked:boolean}){
  if(a.blocked||a.clearM<0.55||a.distM<2.4)return -Infinity;
  return Math.min(a.distM,5)*22+Math.min(a.clearM,3)*14
    +a.behind01*26+a.side01*18-Math.abs(a.distM-4.2)*7;
}
export const INTERIOR49={minCamDistM:3.2,idealCamDistM:4.4,
  minWallClearM:0.8,avatarMaxScreen01:0.42,
  note:"Câmera interior provada dentro da planta, longe da parede, avatar não tampa balcão; presença desativada sem aceite."} as const;
/** Subpassos: nenhum passo move mais que 0,28 m (anti-túnel). */
export function carSubsteps49(speedMps:number,dtS:number){
  const move=Math.abs(speedMps)*Math.max(0,dtS);
  return Math.max(1,Math.min(24,Math.ceil(move/0.28)));
}
/** Impacto: zera componente normal E aceleração; tangencial
 * contida — sem acelerar sozinho depois de bater. */
export function carImpact49(vx:number,vz:number,nx:number,nz:number,
  depthM:number){
  const into=-(vx*nx+vz*nz);
  if(into<=0)return{vx,vz,into:0,accel:0,hard:false};
  const keep=into>3?0.35:0.65;
  const tx=(vx+nx*into)*keep,tz=(vz+nz*into)*keep;
  return{vx:tx,vz:tz,into,accel:0,hard:into>2.2||depthM>0.35};
}
export function shoreLanding49(a:{distM:number;dry:boolean;
  seaVisible:boolean;clearM:number;cameraClearM:number}){
  const reasons:string[]=[];
  if(!a.dry)reasons.push("sem-areia-seca");
  if(!a.seaVisible)reasons.push("mar-nao-visivel");
  if(a.clearM<1.2)reasons.push("beco-ou-parede");
  if(a.cameraClearM<3)reasons.push("camera-espremida");
  if(a.distM>90)reasons.push("longe-do-ponto");
  return{accept:reasons.length===0,reasons,
    score:reasons.length?-Infinity:300-a.distM*2+a.clearM*8};
}
export function perfBudget49(touch:boolean,aerial:boolean,
  rain:boolean,step:number){
  const s=Math.max(0,Math.min(3,Math.round(step)));
  const heavy=aerial||rain;
  return{pixelRatioMax:heavy?(touch?[0.6,0.55,0.5,0.45][s]:[0.9,0.8,0.7,0.6][s])
      :(touch?[1,0.9,0.8,0.7][s]:[1.25,1.1,0.95,0.85][s]),
    fullRadiusM:aerial?[110,95,80,65][s]:rain?[200,175,150,125][s]:[240,210,175,145][s],
    detailRadiusM:aerial?[140,120,100,85][s]:rain?[220,195,165,140][s]:[265,235,195,160][s],
    labelCap:aerial?7:10,pinCap:aerial?0:touch?20:40,
    streamMs:touch?1.3:2.2,shadow:!aerial&&!rain,
    note:"Aérea/chuva contidas; FPS só medido no aparelho."};
}
export const HUD49={perfTopPx:104,promptTopPx:142,guideTopPx:188,
  note:"Pill FPS, aviso e guia em faixas próprias, sem sobrepor."} as const;
export const MAP49={peakClampM:42,
  note:"Picos do apron/mapa clampados; relevo jogável intacto."} as const;
