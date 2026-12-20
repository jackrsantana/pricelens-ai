# PriceLens.AI — protocolo de trabalho entre contas

Jackson usa duas contas do Muse neste projeto: a do PriceLens.AI
(pricelens.ai@gmail.com, a principal, onde as alterações se concentram)
e a pessoal (jack.rsantana@gmail.com, reserva para quando a principal
atingir o limite de créditos)
por limitação de créditos. As contas não enxergam a memória nem os arquivos
uma da outra. A única ponte confiável entre elas é este repositório.

## Regras obrigatórias

1. **GitHub `main` é a fonte oficial do código.** O que não está na `main`
   não existe para a outra conta.
2. **Antes de qualquer alteração**, confira o último commit da `main` em
   `jackrsantana/pricelens-ai` e compare com o código local. Se a outra
   conta subiu algo, baixe e atualize o local primeiro (o equivalente ao
   pull), reconciliando qualquer diferença antes de editar. Nunca edite
   por cima de uma base desatualizada. O critério é o commit (SHA) e a
   comparação de conteúdo, nunca só o horário do commit: horário diz
   quando algo foi enviado, não sobre qual versão o trabalho foi feito,
   e um envio mais recente pode carregar código mais antigo por cima de
   um conserto novo. Horário serve como alarme de atividade recente,
   não como prova de quem está na frente.
3. **Uma conta por vez** na mesma área do código. Se houver sinal de
   trabalho recente da outra conta nos mesmos arquivos, pare e avise o
   Jackson em vez de sobrescrever.
4. **Ao terminar, suba para o GitHub na hora.** Não deixe alteração só no
   local esperando a sincronia das 5h. Só faça deploy depois do push, e
   prefira o deploy automático da Vercel a partir da `main`.
5. **Identifique a conta no commit**: prefixo `[pricelens]` para a conta
   pricelens.ai@gmail.com e `[pessoal]` para a conta
   jack.rsantana@gmail.com, para rastrear quem fez o quê. Atenção:
   os commits de 2026-12-20 de manhã saíram com `[pessoal]` por engano,
   mas foram feitos pela conta pricelens.
6. Nunca suba segredos, `node_modules`, `dist` nem `src-bundle*.b64`.
   Assets binários de `public/` vão em base64 em `assets/*.b64` e são
   restaurados no build. Nunca apague a pasta `arquivo/` com a base Vue
   antiga.
7. O espaço PriceLens.AI no Muse é uma implementação separada, não
   sincroniza sozinho e existe por conta. O site é o produto oficial;
   não trate o espaço como fonte de verdade.

8. **Turno único de código.** Só uma conta edita código por vez. Enquanto
   uma edita, a outra faz pesquisa, arte, texto ou planejamento, sem
   tocar nos arquivos do site. Jackson não resolve conflito: se houver
   risco de conflito, a conta para e avisa, nunca empurra a decisão
   para ele.
9. **Tarefas curtas, push frequente.** Nada de edição longa acumulada
   sem subir. Terminou uma parte que funciona, sobe.
10. **Quadro de status.** Antes de editar, leia `STATUS.md` na raiz.
    Ao subir, atualize o `STATUS.md` no mesmo push: qual conta trabalhou,
    o que mudou, quais arquivos foram tocados e qual é o próximo passo.
11. **Áreas separadas quando der.** Evite as duas contas nos mesmos
    arquivos grandes (principalmente `src/main.js` e `src/style.css`) no
    mesmo dia. Assets e animações ficam com uma conta só por vez.
12. A sincronia das 5h é só auditoria: ela confere e avisa, mas não
    escreve por cima de divergência. Conferência de verdade é antes e
    depois de cada tarefa, não no relógio.

Definido por Jackson em 2026-12-20.
