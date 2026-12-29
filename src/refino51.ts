/** Refino 51 — teste A56 do Refino 50 (28/12/2026).
 * Aérea 8,6–14 FPS 1% 4–6 e placa clara ao sul; interior com
 * câmera na frente do avatar (clone aparente), NPC de camisa
 * clara, avatar gigante; chips cortados; cockpit pilar/braços. */
/** Orçamento real da aérea no toque: base/mid também têm teto
 * (antes só full/detail — tile base de 1,7 km seguia inteiro). */
export function perfBudget51(touch:boolean,aerial:boolean,
  rain:boolean,step:number){
  const s=Math.max(0,Math.min(3,Math.round(step)));
  const heavy=aerial||rain;
  return{pixelRatioMax:heavy?(touch?[0.42,0.38,0.34,0.30][s]:[0.7,0.62,0.55,0.48][s])
      :(touch?[0.9,0.8,0.7,0.6][s]:[1.1,0.95,0.85,0.75][s]),
    fullRadiusM:aerial?[55,45,38,30][s]:rain?[150,130,110,90][s]:[190,165,140,115][s],
    detailRadiusM:aerial?[70,58,48,40][s]:rain?[170,145,125,105][s]:[215,185,160,135][s],
    midRadiusM:aerial?[420,360,300,250][s]:[820,740,620,500][s],
    baseRadiusM:aerial?[950,820,700,580][s]:[1700,1550,1350,1150][s],
    labelCap:aerial?5:8,pinCap:aerial?0:touch?12:24,
    streamMs:aerial?0.6:touch?1.0:1.6,
    backgroundMs:aerial?0.5:touch?0.9:1.4,
    lifeDistM:aerial?520:950,shadow:!aerial&&!rain,
    note:"Aérea A56 contida; FPS novo só medido no aparelho."};
}
/** Fade do disco distante: destino é estuário escuro, nunca
 * névoa clara — placa branca ao sul não volta em nenhum horário. */
export const DISC51={hazeLuminanceCap:0.20,
  estuaryHex:0x24382f,alphaStartM:2600,alphaEndM:4200,
  note:"Sul desbota p/ estuário escuro, sem branco."} as const;
/** Câmera interior: atrás do avatar em relação ao foco (nunca
 * de frente — lia clone), recuada (avatar menor no quadro). */
export function interiorFrameScore51(a:{distM:number;clearM:number;
  focalAlign01:number;behindAlign01:number;focalDistM:number;
  blocked:boolean}){
  if(a.blocked||a.clearM<0.55||a.distM<4.0)return -Infinity;
  if(a.behindAlign01<0.45)return -Infinity; // câmera na frente
  if(a.focalAlign01<0.55)return -Infinity;
  return Math.min(a.distM,6)*20+Math.min(a.clearM,3)*10
    +a.focalAlign01*80+a.behindAlign01*70
    -Math.abs(a.distM-5.4)*10-Math.abs(a.focalDistM-8)*2;
}
export const INTERIOR51={minCamDistM:4.0,idealCamDistM:5.4,
  lookBlend01:0.55,
  note:"Avatar de costas menor, balcão/atendente no quadro; presença desativada sem aceite."} as const;
/** Atendente nunca clone do avatar: uniforme saturado distinto,
 * sem off-white/cordão/barba do personagem principal. */
export function attendantStyle51(kind:string){
  const styles:Record<string,{shirt:number;pants:number;skin:number;
    hair:number;shoes:number}> = {
    restaurante:{shirt:0x8c2f39,pants:0x2b2f36,skin:0x7a4a2b,hair:0x241a12,shoes:0x222222},
    loja:{shirt:0x1d4e89,pants:0x2c3138,skin:0xb07a4f,hair:0x3a2a1a,shoes:0x222222},
    mercado:{shirt:0x1e6b3a,pants:0x24344d,skin:0x8d5524,hair:0x17110d,shoes:0x2a2a2a},
    publico:{shirt:0x0f6f6a,pants:0x24344d,skin:0x9c6642,hair:0x2e2118,shoes:0x222222},
    igreja:{shirt:0x5b2a4a,pants:0x3a332a,skin:0xa06a42,hair:0x4a3a28,shoes:0x2a2118},
    generico:{shirt:0x44546e,pants:0x2c3138,skin:0x8d5524,hair:0x241a12,shoes:0x222222},
  };
  return styles[kind] ?? styles.generico;
}
/** Spawn/pouso: calçada provada, meio da via vetado. */
export function sidewalkSpawn51(a:{lateralM:number;halfM:number;
  walkM:number;pedestrian:boolean;inBuilding:boolean}){
  const reasons:string[]=[];
  if(a.inBuilding)reasons.push("dentro-de-planta");
  if(!a.pedestrian && Math.abs(a.lateralM)<a.halfM+0.35)
    reasons.push("meio-da-via");
  if(!a.pedestrian && Math.abs(a.lateralM)>a.halfM+a.walkM+0.6)
    reasons.push("fora-da-calcada");
  return{accept:reasons.length===0,reasons};
}
export const COCKPIT51={pillarWidthM:0.022,pillarXM:0.74,
  headerYM:1.66,armRadiusM:0.021,screenYM:0.98,
  note:"Pilar fino na borda, braços proporcionais, tela integrada ao painel."} as const;
export const CHIPS51={scrollHint:true,edgeFadePx:18,
  note:"Chips rolam com indicação de rolagem e respiro nas bordas."} as const;
