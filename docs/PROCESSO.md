# Processo de desenvolvimento e organização

Este projeto **não tem fim**: ele cresce cidade a cidade, fase a fase, em
desenvolvimento constante. Para sustentar esse crescimento — e para poder
ser apresentado a **parceiros e investidores** a qualquer momento — o
repositório é mantido como um ambiente **extremamente organizado, bem
definido e sempre apresentável**.

## Princípios

1. **A `main` é a verdade aprovada.** É a versão estável, a que se mostra
   para parceiro/investidor e a que ganha tag e release.
2. **Nada experimental vai direto para a `main`.** Toda novidade é testada
   antes, fora da `main`.
3. **Cada avanço é registrado.** Versão, changelog, release e capturas —
   o histórico do repositório conta a evolução do projeto.
4. **Fidelidade se prova com imagem.** Mudança visual só é aprovada com
   comparativo antes/depois, desktop e celular.
5. **Limitação se declara.** O que ainda é estimado ou não existe fica
   escrito no README, sem maquiagem.

## Branches

| Branch | Papel | Quem recebe |
|---|---|---|
| `main` | Versão aprovada e estável | Somente pull request aprovado vindo da `develop` |
| `develop` | Testes e desenvolvimento contínuo | Novidades, correções e experimentos |
| `feat/...`, `fix/...` (quando necessário) | Funcionalidade ou correção isolada | Nasce da `develop` e volta para ela por pull request |

## Fluxo de uma novidade

```
ideia / fase do roadmap
        │
        ▼
develop ──► Netlify (teste) + build verde + conferência visual (antes/depois, desktop e celular)
        │
        ▼
aprovado pelo responsável do projeto?
        │ sim
        ▼
pull request develop → main
        │
        ▼
merge na main ──► nova versão (semver) ──► tag ──► release no GitHub
        │                                          + entrada no CHANGELOG.md
        ▼
produção publicada no Cloudflare Pages a partir da main (Direct Upload do build; projeto na Vercel pausado em 29/12/2026)
```

Se não for aprovado, a novidade é ajustada na `develop` — a `main` nunca
carrega trabalho pela metade.

## Ambientes

| Ambiente | Branch | Hospedagem | Endereço | Para quê |
|---|---|---|---|---|
| Teste | `develop` | Netlify | https://olinda-virtual-preview.netlify.app | validar cada novidade no celular antes de aprovar |
| Produção | `main` | Cloudflare Pages | https://br-virtual.pages.dev | versão oficial, só o que foi aprovado |

A produção migrou da Vercel para o Cloudflare Pages em 29/12/2026 e o
projeto na Vercel está pausado. Enquanto a integração Git do Cloudflare
não for refeita, publicar é manual: build da `main` + Direct Upload no
projeto `br-virtual`. A Netlify absorve os deploys de teste da `develop`.

## Versões e releases

- Versionamento semântico: `MAIOR.MENOR.CORREÇÃO`.
- `package.json`, tag do GitHub, release e `CHANGELOG.md` sempre na mesma
  versão.
- Release com notas claras: o que entrou, imagens quando for visual e
  limitações conhecidas.
- O README mostra a versão atual e o estado real do projeto.

## Organização do repositório

- `README.md` — visão, objetivos, parceiros, expansão, estado atual,
  galeria, arquitetura resumida, roadmap, versões e limitações.
- `docs/` — arquitetura, fontes de dados/licenças, roadmap, processo e
  imagens do mundo.
- `CHANGELOG.md` — histórico de versões.
- `CONTRIBUTING.md` — como contribuir sem quebrar o fluxo.
- Templates de issue e pull request em `.github/`.
- Descrição e tópicos do repositório sempre atualizados com a fase atual.

## Por que isso importa para investidores e parceiros

Quem avalia o projeto encontra, sem precisar perguntar:

- **o que é** e **onde quer chegar** (visão e expansão no README);
- **o que já existe de verdade** (estado atual, galeria e releases);
- **como evolui** (roadmap por fases, fluxo main/develop, changelog);
- **com que base legal** (fontes de dados e licenças documentadas);
- **o que ainda falta** (limitações declaradas, sem promessa vazia).

Organização aqui não é burocracia: é o ativo que permite ao projeto crescer
por anos, receber parceiros e investidores, e nunca perder o fio da própria
história.
