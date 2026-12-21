# Treino Hipertrofia

Acompanhamento de musculação (PPL 2×) com web app para anotar cargas e reps durante o treino.

Conta GitHub: [desendevelop](https://github.com/desendevelop) (Design Develop).

## O que tem aqui

- **Web app** (`index.html`) — uso no celular na academia, com histórico local
- Prescrição A1–F1 e regras de progressão dupla
- Sessão A1 de 21/12/2026 já seedada
- Exportação CSV/JSON no formato do diário (para Google Sheets / Excel)

## Como usar no celular

1. Abra o GitHub Pages do repositório (depois do deploy) **ou** abra `index.html` no navegador
2. Em **Início**, comece o próximo treino da sequência (hoje: **B1 — Pull**)
3. Ajuste carga e reps com os botões +/−
4. Salve a sessão
5. Em **Exportar**, baixe ou copie o CSV para colar no Sheets

Os dados ficam no `localStorage` do aparelho. Faça export periódico.

## Google Sheets

Quando o link da planilha no Drive (`felipe.denis`) estiver disponível e o conector Google Sheets estiver ativo nesta conversa do Cursor, o histórico pode ser espelhado na planilha.

Enquanto isso: use **Exportar → CSV**.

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

Arquivos principais:

- `index.html` — shell
- `css/app.css` — UI mobile-first
- `js/data.js` — perfil, ficha e seed do A1
- `js/app.js` — sessão, histórico e export

Não aumentar volume sem justificativa de evolução e recuperação.
