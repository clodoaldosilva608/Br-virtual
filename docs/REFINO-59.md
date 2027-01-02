# Refino 59 — evento frevo/Carnaval (preview)

Escolhido por Clodoaldo em 02/01/2027 como próximo incremento da
Fase 4 (cidade viva), depois da promoção dos Refino 52–58.

## O que é

Bloco de frevo genérico no Sítio Histórico: 3 bonecos gigantes
sem personagem/marca real na frente, orquestra e foliões (36)
com sombrinha colorida girando atrás, desfilando ida e volta
por um trecho de ~108 m de via real perto dos Quatro Cantos
(percurso escolhido do dado OSM em runtime, `src/frevo.ts`).

## Regra de horário

Não é enfeite permanente: o bloco sai no fim de tarde, janela
declarada **16h–19h** do relógio do mundo, ou quando o jogador
aciona **"Bloco de frevo"** no painel (automático → ligado
agora → desligado). Fora da janela e sem acionamento, a cidade
é a normal de sempre.

## Som

Metais e percussão 100% sintetizados via WebAudio
(`ambience.ts`, frase melódica original de 16 colcheias a
152 bpm, surdo nos tempos, caixa nos contratempos), atrás do
botão **Som** como todo o resto — sem gesto, sem som. O nível
cresce ao aproximar do bloco e some a partir de ~180 m, com
pan pela direção; interior abafa como abafa a rua.

## Performance

Pools instanciados próprios com teto declarado
(`src/refino59.ts`): 36 foliões + 3 bonecos em **4 draw
calls**, desenhados só com o evento ativo e foco a menos de
420 m. `LIFE_CAPS` e o orçamento de cena intactos; na vista
aérea longe o bloco some junto com a vida.

## Prova

- `tools/refino59_probe.ts` sobre o dado real: percurso de
  108 m, centro a 49 m da âncora, desfilou 28,3 m em 30 s,
  janela/acionamento/dispensa corretos, nível de som
  monotônico e zero a 180 m+, foco longe não desenha.
- `tools/refino59_audit.py` trava janela, tetos, painel e som
  atrás do gesto no código-fonte.
- Build verde; auditorias 52–58 verdes.

## Restantes honestos

- Sensação do bloco (tamanho dos bonecos, densidade, volume)
  e FPS só no aparelho dele, após publicar no preview.
- O bloco não desvia de carro/pedestre do jogador nem fecha a
  rua: tráfego e foliões podem se cruzar no mesmo trecho.
- Um único percurso fixo perto dos Quatro Cantos; bloco em
  outros bairros/marcos é incremento futuro.
- Sem confete/serpentina nem multidão na calçada assistindo.
