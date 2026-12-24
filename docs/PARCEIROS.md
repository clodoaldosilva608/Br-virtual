# Pontos comerciais e públicos — registro e ativação

Todos os pontos comerciais e públicos do recorte (Sítio Histórico e
entorno) já estão no jogo e no registro
[`data/partners.json`](../data/partners.json): **239 pontos** extraídos
do OpenStreetMap (ODbL), cada um com id estável (`osm-node-…`,
`osm-way-…`), nome, categoria, grupo, latitude/longitude e — somente
quando constam publicamente no OSM — endereço, telefone, site,
horário de funcionamento, marca e operador. Contato ausente significa
"não consta no OSM"; nenhum contato é inventado.

| Grupo | Pontos | Exemplos |
| --- | ---: | --- |
| Alimentação | 66 | restaurantes, bares, cafés, padarias |
| Comércio | 40 | supermercados, lojas, lotéricas, postos |
| Cultura e turismo | 32 | museus, galerias, atrações |
| Público | 32 | Prefeitura, Câmara, polícia, Correios, fórum, CRAS/CREAS, escolas |
| Lazer | 21 | praças e parques nomeados |
| Religião | 21 | igrejas e templos |
| Hospedagem | 18 | hotéis, hostels, pousadas |
| Serviços | 8 | escritórios, oficinas, coworking |
| Saúde | 1 | Policlínica Barros Barreto |

28 pontos têm telefone público no OSM e 12 têm site. Outros 28 estão
sem nome no OSM (ex.: "Restaurante (sem nome no OSM)") — entram no
jogo e no registro, mas precisam ser identificados em campo antes do
contato.

No jogo, cada ponto tem pino por grupo (ligável/desligável no HUD),
aparece na busca e, ao entrar, mostra o interior com atendente
virtual e o painel do ponto com o status atual. Hoje todos estão
**"ainda não ativado"**: o botão "Quero ativar meu ponto" é um
placeholder documentado e não envia nada.

## Fluxo futuro de ativação

1. **Contatar** — a partir do registro: telefone/site públicos quando
   existirem; senão, visita ao local (o endereço e as coordenadas
   estão no registro). Atualizar o `status` do ponto no funil:
   `nao_contatado → contatado → em_negociacao → ativado`
   (ou `recusado` / `sem_contato`).
2. **Ativar o ponto** — o parceiro confirma que é o responsável pelo
   estabelecimento/órgão, escolhe o nome de exibição, a fachada/placa
   dentro do jogo e os horários.
3. **Catálogo e serviços** — o parceiro cadastra produtos/serviços,
   preços e formas de entrega (retirada, delivery, agendamento,
   ingresso). Os `servicosSugeridos` do registro são o ponto de
   partida por categoria.
4. **Atendente virtual** — quem atende dentro do ponto, atrás do
   balcão:
   - **Agente de IA**: responde dúvidas, mostra catálogo, monta o
     pedido e chama um humano quando não resolve. Bom para comércio,
     alimentação, hospedagem e turismo.
   - **Humano em home office**: a pessoa atende de casa, por texto
     (e depois voz), dentro do avatar do atendente, nos horários do
     ponto. Recomendado para órgãos públicos e saúde.
   - A escolha fica em `atendimento` (`ia` / `humano`); o registro já
     traz `atendimentoSugerido` por grupo.
5. **Pedidos e pagamento** — pedido fechado no jogo, pagamento por
   Pix (e cartão) por provedor de pagamento, com repasse ao parceiro
   e comissão da plataforma. Retirada no local ou delivery combinados
   com o ponto.

## Regras inegociáveis

- **Nunca pedir senha bancária dentro do jogo.** Banco e lotérica só
  entram via parceiro oficial, com fluxo do próprio banco; o jogo
  nunca coleta credencial financeira.
- **Álcool só com verificação de idade** (bares, adegas, mercados) e
  conforme a lei; jogos de loteria só pelo canal oficial.
- **LGPD**: dados do jogador e do parceiro só com consentimento,
  finalidade declarada e opção de exclusão. Telefone/site do registro
  são dados públicos do OSM sobre o estabelecimento, não de pessoas.
- **Sem marca de terceiros sem autorização**: placa/fachada real só
  depois da ativação pelo responsável; antes disso o ponto mostra
  apenas o nome público do OSM.
- **Órgão público não vende**: prefeitura, polícia, fórum, clínica
  pública etc. oferecem informação, agendamento e protocolo — nunca
  cobrança por serviço público gratuito.

## Como regenerar

```bash
python3 tools/fetch_osm.py      # baixa mundo + pontos do OSM
python3 tools/build_world.py    # gera public/data/olinda-sitio-historico.json
python3 tools/build_partners.py # gera data/partners.json
```

Regenerar o registro preserva `status` e `atendimento` já alterados
(por id), então o funil de contato não se perde quando o mapa é
atualizado. Pontos novos entram como `nao_contatado`.
