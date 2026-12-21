# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pricelens (pricelens.ai@gmail.com, a principal)
- **Quando:** 2026-12-21 de manhã (quinta entrega)
- **O que mudou:** prompt do Estúdio Instagram refeito para fidelidade
  ao molde. Jackson relatou que o Gemini cortou informações, alterou o
  mascote (Olívia ganhou capelo de formatura) e o horário não teve o
  destaque esperado. Diagnóstico no código: o prompt mandava "linha
  extra do critério" em cada card (frase repetida da cesta), o selo de
  alguns critérios era o próprio preço (etiqueta laranja duplicada nos
  itens sem de/por) e não havia trava de identidade nem de molde.
  Novo prompt: duas imagens anexadas (1 = arte aprovada como template
  travado, só trocam título/subtítulo com data+HORÁRIO/selo/mascote/
  ofertas; 2 = folha turnaround oficial do mascote, vista de frente),
  identidade travada com traços oficiais e proibições explícitas por
  mascote, texto entre aspas verbatim, padrão único de card com/sem
  desconto, selo IA sempre no canto superior direito da imagem, frase
  repetida fora dos cards e checklist final de conferência dentro do
  prompt. Tela do Estúdio instrui anexar as duas imagens nesta ordem,
  com botão "Baixar kit de referências" (public/studio-ref-layout.jpg +
  public/studio-mascote-{lupi,faro,olivia}.jpg, assets/*.b64) e atalho
  de Gem com referências fixas (reanexar se divergir).
  Novidade audiência admin.
- **Arquivos tocados:** `src/instagram-studio.js`, `src/changelog.js`,
  `STATUS.md`, `assets/studio-*.b64.part*`
- **Teste pendente de Jackson:** gerar o próximo Top no Gemini com os
  dois anexos e conferir horário, mascote sem acessório novo e cards
  no padrão. Validação aqui: prompt gerado em teste local + build;
  sem aparelho real. Prompt reduz variação, não garante pixel a pixel.
- **Vercel conectada ao GitHub** desde 2026-12-20: push na `main`
  publica sozinho. Deploy manual não é o caminho.
- **Espaço PriceLens.AI no Muse excluído** na conta principal em
  2026-12-20 por decisão de Jackson: foco total no site.
- **Pendências conhecidas:** validade das 38 ofertas do Mirante no
  sistema (folheto até 20/12, sem validade registrada); webhooks do
  Mercado Pago (Planos e assinaturas + Pagamentos) e teste de
  assinatura de R$ 1/mês; SMTP do Gmail no Supabase para templates em
  português (ponte até domínio próprio + Resend); seguir manualmente
  Paranaíba e Serve Mais no Instagram; vigia agora com 12 mercados
  (entraram Paranaíba, Serve Mais, Mercadão do Sheik e Camargos em
  2026-12-20).
