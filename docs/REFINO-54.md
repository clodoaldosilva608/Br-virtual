# Refino 54 — defeitos da validação do preview 53

Aprovado por Clodoaldo em 30/12/2026 ("Corrigir os defeitos
(Refino 54)"), após validação completa do preview em
29/12/2026. Entregue na `develop`; produção só com aprovação
dele após revalidação no preview.

## Item a item

1. **Árvore na sala da Prefeitura** — causa: rejeição só do
   tronco, copa alcançava ~6,9 m e atravessava a fachada; e a
   planta de vaso do interior público era um cubo verde de
   0,62 m. Correção: `distanceToBuilding` exige 3,2 m de folga
   da planta para árvore de área; vaso reduzido a 0,34 m.
2. **Bloco marrom flutuante (Ribeira) + porta cortando tela** —
   overlay do Refino 46 em cota única: bases de caixa/cilindro
   enterradas 1,4 m (topo preservado). Marcador de porta
   centrado 0,02 m fora da fachada atravessava para dentro:
   agora 0,14 m, inteiro fora.
3. **Lajes flutuantes (Alto da Sé) / retalho (Carmo)** — saia
   de calçada de 0,7 m não fechava em ladeira: até 1,9 m com os
   mesmos vetos de planta/via. Fita de via vetada também pelo
   meio do segmento em planta, não só pelos vértices.
4. **Manchas brancas na areia (Milagres)** — espuma/areia
   molhada nasciam em todas as arestas da praia, inclusive
   fundo do calçadão, em cota única. Agora só aresta de linha
   d'água (fora é terreno bem mais baixo) e cota pelo mínimo.
5. **Telhados sobrepostos / janela gigante** — bug real de
   streaming: downgrade em lotes nunca fechava e full+impostor
   coexistiam para sempre (telhado duplo). Agora fecha
   removendo o full. Portal institucional de vidro até 10,5 m
   reduzido a no máximo 3,8 m. Restante honesto: triangulação
   em leque de planta côncava continua (invasivo, fica para
   incremento próprio com auditoria de triângulos).
6. **Tronco gigante (Encruzilhada) / árvore na tela
   (Salgadinho)** — teto de escala por contexto (calçada 1,0,
   parque 1,28) somado à folga de fachada do item 1.
7. **Carro inclinado (Alto da Sé)** — roll/pitch sem clamp
   transformava degrau rua×grama em 13–21°. Clamp de
   inclinação (roll ~8°, pitch ~11°). Restante: validar
   superfície sob cada roda na escolha da vaga.
8. **Cidade viva fraca** — quatro causas: teto histórico de
   11 carros, bandas largas, reseed movendo agente inativo
   (invisível) e dispersão sem manutenção. Correções: teto
   18/20 carros de dia (8 à noite), bandas iniciais/respawn
   apertadas, reseed só em agente ativo com banda 14–48 m
   (pedestre) e 22–70 m (carro), e presence keeper a cada
   ~4 s reciclando até 2 agentes distantes se o entorno
   visível esvaziar. LIFE_CAPS e draw calls intactos.
9. **Card cortado com sidebar aberta / placas sobre HUD** —
   HUD e rodapé recuam a largura da gaveta, card do local
   some em largura intermediária, rótulos somem com a gaveta
   aberta e vidro do card firme a 82% para leitura.
10. **Saída de interior com E** — raio assimétrico 3,0 m sem
    sinalização vira 4,5 m com prompt permanente de distância
    ("Saída pela porta: faltam N m", botão "Sair · Nm").

## Validação

Build verde. Auditorias: refino52 8/8 (expectativas de banda
atualizadas para os valores apertados deste refino),
refino53 21/21, refino54 14/14. Não provado: conferência
visual no preview (publicação é do agente principal) e FPS/
sensação no aparelho dele. Vista aérea segue sem verificação
visual por saturação do navegador da validação anterior.
