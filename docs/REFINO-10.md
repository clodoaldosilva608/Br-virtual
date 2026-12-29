# Refino 10 — vista aérea legível, sem placa branca ao sul

Base: 3 screenshots do dono no A56, preview do Refino 8
(`olinda-virtual-preview-gdmf5a9yj`, 26/12/2026 15:53 BRT), sobre o
Refino 9 já validado localmente. Trabalho local, sem
push/deploy/merge e sem tocar `main`/produção. Aguardando palavra
do dono para preview único (Refino 9+10).

## Rótulos por zoom (poluição visual)

- Antes: ~24 pílulas ao mesmo tempo na vista aérea, encostadas, e
  o ponto laranja de uma pílula deslocada pela colisão pousava
  sobre o texto de outra (Casa dos Bonecos Gigantes, Quatro
  Cantos, Santa Tereza, Jardim Brasil, Água Fria, Loteamento
  Companhia de Caridade).
- Agora três níveis: **0** marcos que orientam de longe (Quatro
  Cantos, Alto da Sé, Encruzilhada, Campo Grande, Arruda, Aflitos,
  Salgadinho, Peixinhos), **1** bairro/ponto conhecido, **2** nome
  longo/local. Longe (>3.000 m) só nível 0; nível 1 entra abaixo
  de 3.000 m; nível 2 só abaixo de 1.500 m.
- Teto de pílulas por faixa e largura de tela — celular estreito:
  7 (mapa inteiro) / 10 / 15 / 22 / 30 ao aproximar; tela larga:
  9 / 14 / 20 / 28 / 40. Dentro do nível ganha quem está perto do
  centro do enquadramento, não da borda.
- Ponto laranja **some na vista aérea** (pílula deslocada não
  aponta lugar nenhum); a pé ele entra na altura de colisão da
  pílula, então nunca pousa sobre texto alheio. Pílula aérea
  menor (10,5 px). Pinos POI só abaixo de 900 m na vista aérea.
- Colisão real contra HUD e entre pílulas, deslocar/ocultar
  inteiro sem corte: preservado dos Refinos 8/9.

## Placa branca ao sul, borda e fundo chapado

- Causa: a borda do bbox desbotava 94% para névoa clara
  (`#aec6c4`) em 780 m e a saia externa desbotava para a mesma
  névoa — a faixa sul/sudeste (nodata oceânico/estuário do PE3D
  preenchido por interpolação) virava slab branco-cinza listrado,
  e o disco distante entrava em névoa já a 1,3 km do centro,
  deixando o fundo verde-cinza chapado de maquete.
- Agora o fade da borda vai para o contexto da célula: leito/
  estuário escuro na cota baixa e na orla, urbano/morro gasto na
  terra alta, força 62% em 620 m. A saia desbota por lado —
  leste/norte mar/estuário escuro, sul estuário urbano gasto,
  oeste terra vegetada — com manchas fbm de quadra/mangue/canal
  quebrando as listras radiais. Luminância dos destinos:
  0,32–0,42 contra 0,76 da névoa antiga.
- Disco distante mais escuro e manchado (vegetação/quadra/canal
  em escalas largas), névoa só de 2,8–5,0 km e alpha até o
  horizonte sem arco. Mar mais profundo e menos ciano: raso/médio
  escurecidos, fresnel de céu 0,34→0,20, névoa 0,92→0,78.
- Limite declarado: fora do recorte não há dado — sul/oeste são
  entorno genérico gasto (estuário/urbano/vegetação), não
  geografia inventada rua a rua. O canto sudeste segue nodata
  oceânico do portal PE3D, agora lido como água/estuário escuro.

## Barra aérea compacta

- Mapa inteiro / Descer aqui / Norte / Voltar ao avatar em **uma
  fileira** de 44 px (antes duas fileiras, ~1/5 da altura da
  tela), margens seguras de 8 px, sem sobrepor os créditos.
  Largura por botão: 81,5 px em 360, 89 px em 390, 126,5 px em
  540; paisagem curta 40 px. Streaming aéreo reposicionado acima
  da barra.
- A toolbar cortada na direita dos screenshots é chrome do
  preview da Vercel, não do app — não corrigida como app; os
  controles próprios mantêm margem.

## Validação e arquivos

`npm run build` passou (aviso conhecido do vendor Three >500 kB).
Auditorias `eixo_validate`, `fix_audit` e `refino4`–`refino10_audit`
passaram. Medições da nova auditoria: mapa inteiro no celular no
máximo 7 pílulas nível 0; 15 a 2.000 m; botões aéreos acima;
luminância da saia/disco menos da metade da placa antiga.

Pacote exato Refino 9+10 para o próximo preview autorizado:
`index.html`, `src/main.ts`, `src/gameplay.ts`, `src/models.ts`,
`src/style.css`, `src/daylight.ts`, `src/buildings.ts`,
`src/streets.ts`, `src/signage.ts`, `tools/refino9_audit.py`,
`tools/refino10_audit.py`, `docs/REFINO-9.md`, `docs/REFINO-10.md`,
`docs/REALISMO-ROADMAP.md`.

## Limitações

Mundo completo/GLBs não abrem localmente neste ambiente;
densidade de rótulos, slab sul, fundo e barra só preview + A56
provam. FPS/heap não medidos nem inventados. Eixo denso e Refino 9
preservados; nenhum dado novo, base livre mantida.
