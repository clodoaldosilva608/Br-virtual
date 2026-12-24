# Refino 1 — referência visual, marcos hero e lista de conferência

Regra do dono (24/12/2026): Google Maps/Street View pode ser usado
como **referência visual pixel-perfect** — olhar rua por rua e fachada
por fachada para conferir cor, forma, altura aparente, marcos,
vegetação e o que falta. Limite inalterado: referência sim; extrair
imagem/geometria/textura do Google para dentro do produto, não. O que
entra no jogo é modelado de OSM/PE3D/Mapillary/fotos livres, guiado
por essa referência. Pixel-perfect é meta direcional, não promessa.

Nesta rodada o agente não operou navegador ao vivo: a conferência foi
feita com fonte livre (Wikimedia/busca) + ortoimagem PE3D como
consulta de cor média. **Nenhuma visita ao Street View é afirmada.**
A lista exata do que conferir visualmente ao vivo está no fim.

## Conferido por fonte livre nesta rodada (o que mudou)

| Imóvel/trecho | Fonte livre | Conferido | Aplicado |
|---|---|---|---|
| Igreja do Carmo (Praça do Carmo) | Wikimedia Commons, Category:Igreja do Carmo (Olinda) — 93 arquivos, incl. "Fachada da Igreja de Nossa Senhora do Carmo"; descrição pública: fachada branca, torre voltada para o mar, detalhes amarelo-mostarda | Branco + amarelo-mostarda, torres sineiras | Já era o render de igreja (branco + amarelo arenito, `CHURCH_FRONT` a oeste); mantido, sem mudança — conferência registrada, não correção |
| Quatro Cantos (Amparo × Prudente de Morais × Bernardo Vieira de Melo × Ladeira da Misericórdia) | Fotos públicas do cruzamento: casarão de esquina azul-vivo com moldura branca e portas/esquadrias vermelhas numa esquina; casa rosa com portas vermelhas em outra; entorno rosa/azul/vermelho/branco, balcões de ferro, murais | Paleta viva por esquina, vizinho nunca igual | Paleta do piloto (raio 240 m, maioria fresca) já cobre; cor por imóvel específico **não** aplicada: identificar qual planta OSM é qual esquina exige conferência visual ao vivo (lista abaixo), não chute |
| Telhados do eixo 4.1 + derivados | Ortoimagem PE3D (consulta de cor média, folhas NE-A-II/NE-A-III/NE-C-I/NO-B-IV/NO-D-II) | Cor média real por planta | Campo `roof` medido aplicado no render (ver `REFINO-1-DERIVADOS.md`); parede segue paleta |
| Peixinhos/Jardim Brasil, Salgadinho/Varadouro, Casa Caiada/Bairro Novo/Rio Doce sul | nDSM PE3D × planta OSM (auditoria em `REFINO-1-DERIVADOS.md`) | Edificação real onde o OSM não tinha planta | Prédios derivados do LiDAR, marcados `src=pe3d-ndsm` |

## Não conferido (não fingir)

- Cor/forma de fachada casa a casa fora do núcleo histórico: paleta
  moderna genérica. Mapillary CC BY-SA pode cobrir parte das vias —
  cobertura por trecho não verificada nesta rodada.
- Placas comerciais: nenhuma marca entra; placa genérica só onde a
  referência confirmar existência, sem copiar nome/logo.
- Vegetação por imóvel: árvores seguem áreas OSM + procedimento
  existente; copa individual do LiDAR não virou árvore nesta rodada.

## Lista exata para conferência visual ao vivo (Street View/Mapillary/foto do dono)

Ordem sugerida, trecho a trecho, registrando por imóvel o que mudar:

1. **Quatro Cantos, 4 esquinas**: identificar a planta OSM de cada
   esquina e a cor real (azul/vermelho, rosa/vermelho e as outras
   duas) → aplicar `wall`/`trim` por id com fonte registrada.
2. **Rua do Amparo e Prudente de Morais** (piloto 240 m): cor por
   casarão, altura aparente (1–2 pavimentos), balcão/mural onde houver.
3. **Praça do Carmo → Varadouro → Salgadinho** (eixo novo): marcos,
   galpões, vegetação de margem, o que o derivado fundiu/dividiu errado.
4. **Av. Presidente Kennedy / Peixinhos e Jardim Brasil**: ritmo de
   fachada das casas derivadas (cor predominante, telhado cerâmico ×
   laje), comércio de esquina sem marca.
5. **Orla Bairro Novo/Casa Caiada/Rio Doce sul**: torres residenciais
   (altura aparente × p90 LiDAR), barracas genéricas, coqueiral.
6. **Encruzilhada/Campo Grande/Arruda/Aflitos** (próximo eixo, folhas
   NO-B-IV já baixadas): marcos hero antes de abrir o recorte OSM.

Cada item conferido vira linha na tabela acima com fonte e mudança;
sem conferência, o render continua declarado como paleta/derivado.
