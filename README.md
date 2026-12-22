# Personal — Treino Hipertrofia

Acompanhamento de musculação (PPL 2×) com web app para anotar e acompanhar a progressão.

Site: [https://desendevelop.github.io/personal/](https://desendevelop.github.io/personal/)

Conta GitHub: [desendevelop](https://github.com/desendevelop) (Design Develop).

## O que tem aqui

- **Web app** (`index.html`) — uso no celular
- **Base local** no próprio app (IndexedDB)
- **Sincronização** por código, para o mesmo histórico em qualquer aparelho
- Abas: Início, Sessão, Histórico e Desempenho
- Gráficos de volume, esforço, carga e repetições por treino
- Critério de permanência no bloco: mínimo 6 semanas, revisão na 8, teto 10
- Sessão A1 de 21/12/2026 já seedada
- Backup JSON no Histórico

## Como usar

1. Abra [https://desendevelop.github.io/personal/](https://desendevelop.github.io/personal/) no celular
2. Escolha o perfil **DENES** ou **Marília**
3. No perfil do DENES, em **Início**, comece o próximo treino da sequência
4. A Marília fica em **Aguardando treino** até a ficha dela ser montada
5. Em **Sessão**, registre uma série por vez: carga, reps e confirmar. Abaixo aparecem os próximos exercícios. Se o aparelho estiver ocupado, use as sugestões de troca
6. Em **Histórico**, revise o que já foi feito e faça backup
7. Em **Desempenho**, veja os gráficos de cada treino e o status do bloco

A ligação é feita uma vez em cada aparelho: no primeiro, **Criar código**; nos outros, **Entrar com código**. Depois disso a sincronização acontece sozinha ao abrir o app e ao salvar um treino. O código e o botão de atualizar ficam no Histórico.

O código é a chave do histórico. Não publique e não compartilhe.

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
- `js/sync.js` — sincronização entre aparelhos
- `js/charts.js` — gráficos
- `js/app.js` — telas e fluxo
