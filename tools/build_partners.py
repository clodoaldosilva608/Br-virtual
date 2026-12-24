#!/usr/bin/env python3
"""Gera data/partners.json a partir dos pontos do mundo.

Cada ponto comercial/público do recorte vira um registro de parceiro
potencial para o fluxo futuro (ver docs/PARCEIROS.md):

    contatar -> ativar o ponto -> catálogo/serviços ->
    atendente virtual (agente de IA ou humano em home office) ->
    pedidos e pagamento (Pix)

Regras:
  - Só entra dado público do OpenStreetMap (ODbL). Contato que não
    existe no OSM fica ausente — nunca inventado.
  - Status inicial de todos: "nao_contatado".
  - Atendimento inicial: "a_definir" (a sugestão por grupo vai em
    "atendimentoSugerido"; a escolha é do parceiro na ativação).
  - Regenerar preserva status/atendimento já alterados à mão:
    rode de novo após atualizar o mundo sem perder o funil.

Uso:
    python3 tools/build_world.py && python3 tools/build_partners.py
"""
from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORLD = ROOT / "public" / "data" / "olinda-sitio-historico.json"
OUTPUT = ROOT / "data" / "partners.json"

# Serviços que cada grupo pode oferecer dentro do jogo (sugestão
# inicial; o catálogo real é cadastrado pelo parceiro na ativação).
SERVICES = {
    "alimentacao": ["cardápio", "pedido para retirada", "delivery",
                    "reserva de mesa"],
    "comercio": ["catálogo de produtos", "pedido para retirada",
                 "delivery", "consulta de estoque"],
    "hospedagem": ["consulta de quartos", "reserva", "check-in"],
    "publico": ["informações e horários", "agendamento",
                "segunda via / protocolo", "atendimento ao cidadão"],
    "saude": ["agendamento de consulta", "informações de serviços",
              "resultado de exame (link oficial)"],
    "cultura_turismo": ["ingressos", "visita guiada", "agenda de eventos"],
    "lazer": ["agenda de eventos", "informações do espaço"],
    "religiao": ["horários de missa/culto", "visitas", "eventos"],
    "servicos": ["orçamento", "agendamento", "atendimento"],
}

CATEGORY_SERVICES = {
    "lottery": ["pagamento de boletos (via parceiro oficial)",
                "jogos (via parceiro oficial)"],
    "fuel": ["preços de combustível", "loja de conveniência"],
    "bicycle_rental": ["aluguel de bicicleta"],
    "post_office": ["rastreio de encomenda", "serviços postais"],
    "police": ["telefones úteis", "registro de ocorrência (link oficial)"],
    "clinic": ["agendamento de consulta", "vacinação"],
    "school": ["informações de matrícula", "calendário escolar"],
}

# Sugestão de quem atende no ponto; a decisão final é do parceiro.
SUGGESTED_ATTENDANT = {
    "alimentacao": "ia", "comercio": "ia", "hospedagem": "ia",
    "cultura_turismo": "ia", "lazer": "ia", "religiao": "ia",
    "servicos": "a_definir", "publico": "humano", "saude": "humano",
}

STATUSES = ["nao_contatado", "contatado", "em_negociacao",
            "ativado", "recusado", "sem_contato"]


def main() -> None:
    world = json.loads(WORLD.read_text(encoding="utf-8"))
    previous = {}
    if OUTPUT.exists():
        old = json.loads(OUTPUT.read_text(encoding="utf-8"))
        previous = {p["id"]: p for p in old.get("partners", [])}

    partners = []
    for poi in world["pois"]:
        old = previous.get(poi["id"], {})
        partner = {
            "id": poi["id"],
            "nome": None if poi.get("unnamed") else poi["name"],
            "nomeExibicao": poi["name"],
            "categoria": poi["category"],
            "grupo": poi["group"],
            "lat": poi["lat"],
            "lon": poi["lon"],
            "status": old.get("status", "nao_contatado"),
            "atendimento": old.get("atendimento", "a_definir"),
            "atendimentoSugerido": SUGGESTED_ATTENDANT.get(
                poi["group"], "a_definir"),
            "servicosSugeridos": CATEGORY_SERVICES.get(
                poi["category"], SERVICES.get(poi["group"], [])),
        }
        for source, target in (("address", "endereco"),
                               ("phone", "telefone"),
                               ("website", "site"),
                               ("openingHours", "horarioFuncionamento"),
                               ("brand", "marca"),
                               ("operator", "operador")):
            if poi.get(source):
                partner[target] = poi[source]
        if poi.get("unnamed"):
            partner["observacao"] = (
                "Sem nome no OpenStreetMap: identificar em campo "
                "antes de contatar."
            )
        partners.append(partner)

    partners.sort(key=lambda p: (p["grupo"], p["nomeExibicao"].lower()))
    registry = {
        "descricao": (
            "Registro de pontos comerciais e públicos do recorte "
            "para contato e ativação futura no jogo. Dados públicos "
            "do OpenStreetMap (ODbL 1.0); contato ausente = não "
            "consta no OSM. Fluxo em docs/PARCEIROS.md."
        ),
        "statusPossiveis": STATUSES,
        "atendimentoPossivel": ["ia", "humano", "a_definir"],
        "total": len(partners),
        "porGrupo": dict(Counter(p["grupo"] for p in partners)),
        "comTelefone": sum(1 for p in partners if p.get("telefone")),
        "comSite": sum(1 for p in partners if p.get("site")),
        "semNomeOsm": sum(1 for p in partners if p["nome"] is None),
        "partners": partners,
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(
        json.dumps(registry, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"{len(partners)} parceiros potenciais -> {OUTPUT}")
    print("Por grupo:", registry["porGrupo"])
    print(f"Com telefone público: {registry['comTelefone']} · "
          f"com site: {registry['comSite']} · "
          f"sem nome no OSM: {registry['semNomeOsm']}")


if __name__ == "__main__":
    main()
