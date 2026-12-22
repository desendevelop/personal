# Personal — Treino Hipertrofia

Acompanhamento de musculação (PPL 2×) com web app para anotar e acompanhar a progressão.

Site: [https://desendevelop.github.io/personal/](https://desendevelop.github.io/personal/)

Conta GitHub: [desendevelop](https://github.com/desendevelop) (Design Develop).

## O que tem aqui

- **Web app** (`index.html`) — uso no celular
- **Base local** no próprio app (IndexedDB)
- Abas: Início, Sessão, Histórico e Desempenho
- Gráficos de volume, esforço, carga e repetições por treino
- Critério de permanência no bloco: mínimo 6 semanas, revisão na 8, teto 10
- Sessão A1 de 21/12/2026 já seedada
- Backup JSON no Histórico

## Como usar

1. Abra [https://desendevelop.github.io/personal/](https://desendevelop.github.io/personal/) no celular
2. Em **Início**, comece o próximo treino da sequência
3. Em **Sessão**, registre carga e reps
4. Em **Histórico**, revise o que já foi feito e faça backup
5. Em **Desempenho**, veja os gráficos de cada treino e o status do bloco

Os dados ficam no aparelho. Não há sincronização com Drive.

## Divisão

| Dia | Treino |
| --- | --- |
| Segunda | A1 — Push |
| Terça | B1 — Pull |
| Quarta | C1 — Legs |
| Quinta | D1 — Push |
| Sexta | E1 — Pull |
| Sábado | F1 — Legs |
| Domingo | Descanso |

## Desenvolvimento

- `index.html` — shell
- `css/app.css` — UI mobile-first
- `js/data.js` — perfil, ficha, bloco e seed do A1
- `js/db.js` — base local IndexedDB
- `js/charts.js` — gráficos
- `js/app.js` — telas e fluxo
