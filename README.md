# PriceLens.AI (São Gotardo/MG)

App web (Vite + JS) publicado na Vercel no projeto `pricelens-ai`
(https://pricelens-ai-blue.vercel.app). Base começa vazia, sem dados de exemplo.

## Funcionalidades
- Dashboard de economia (gráficos, placar dos mercados, insights, vencendo em breve, categorias)
- Cadastro de ofertas por foto/PDF do folheto (OCR no navegador com Tesseract.js,
  PDF convertido em páginas com pdf.js, recortes por oferta, revisão antes de salvar),
  por áudio/texto e manual
- Folhetos com verificação de consistência; mercados com endereço, GPS (Nominatim)
  e aviso ao chegar; ofertas vigentes/vencidas em grade/lista; melhores ofertas
- Lista de compras (troca pelo menor preço, estratégias, copiar em texto) e
  desejos com quantidade/preço máximo; ceia e receitas dinâmicas cruzadas com ofertas

## Comunidade: beta, sugestões, apoio e indicação
- Selo **“Beta · Em construção”** junto à marca (sidebar e cabeçalho) e card
  acolhedor dispensável no Dashboard (lembrado via `localStorage`).
- **Sugerir funcionalidade**: sidebar, Dashboard, menu do perfil e Minha conta
  abrem formulário (categoria, título, descrição, nome e e-mail obrigatórios, pré-preenchidos se logado) que
  grava na tabela `feature_suggestions` do Supabase. RLS: INSERT para
  anon/authenticated (status forçado `nova`), SELECT/UPDATE/DELETE só admin —
  o admin vê e muda o status em Minha conta → “Sugestões recebidas”, com
  contador/destaque de sugestões novas na sidebar, no menu do perfil e no
  Dashboard. Decisão: sugestões ficam só no painel, sem notificação por e-mail.
- **Apoiar o projeto (Mercado Pago integrado)**: botão em destaque e tela com
  contador público (total arrecadado, apoiadores, mês), checklist de custos
  (`support_cost_items`, metas só quando Jackson definir valores reais) e Pix
  único por apoiador gerado na própria tela (`/api/support-pix` cria uma
  order Pix na **API de Orders** do Mercado Pago, `POST /v1/orders`, valores
  R$ 5/10/20/50 ou personalizado de R$ 1 a R$ 500, nome/e-mail obrigatórios,
  nome público só com autorização; o ID da order fica em
  `provider_payment_id`). O webhook `/api/mercadopago-webhook`
  valida a assinatura `x-signature` e confirma a order consultando
  `GET /v1/orders/{id}`;
  `/api/support-status` reconcilia pendentes e `/api/support-summary` alimenta
  o contador via RPC `support_summary()` (agregados, sem e-mail/nome completo).
  Registros em `support_contributions` (RLS fechado: escrita só service_role,
  leitura só admin). Para ativar, cadastrar na Vercel (Production, segredos só
  no servidor): `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET` e
  `SUPABASE_SERVICE_ROLE_KEY` e configurar o
  webhook da aplicação **PriceLens AI** no Mercado Pago para
  `https://pricelens-ai-blue.vercel.app/api/mercadopago-webhook` no ambiente
  **Produção**, selecionando os eventos **Order (Mercado Pago)**,
  **Planos e assinaturas** e **Pagamentos** (opcional: Chargebacks), e
  redeployar. A Orders API não expõe líquido/taxa do
  recebedor na order: `net_amount`/`fee_amount` só são preenchidos se a
  resposta real trouxer esses campos (ou via evento `payment` legado);
  sem isso ficam nulos e o contador usa o bruto — conferir no primeiro
  apoio real. Sem as chaves, a tela mostra “canal em
  configuração”. `VITE_SUPPORT_PIX_KEY`/`VITE_SUPPORT_URL` seguem como canal
  alternativo opcional. Nunca invente um destino de pagamento.
- **Assinatura mensal de apoio (Mercado Pago)**: `/api/support-subscription`
  cria uma assinatura sem plano (`POST /preapproval`, status `pending`,
  valor mensal de R$ 1 a R$ 500 escolhido pelo apoiador) e devolve o
  `init_point` para cadastrar o cartão na página do Mercado Pago — cartão
  nunca passa pelo site. Assinar exige conta no PriceLens.AI (é a conta que
  prova a posse); uma assinatura viva por conta. O apoiador gerencia e
  cancela na tela de apoiar ou em Minha conta (`PUT /preapproval/{id}`
  status `cancelled`, sem multa). Webhook trata
  `subscription_preapproval` (criação/autorização/cancelamento),
  `subscription_authorized_payment` (cobrança recorrente, inclusive falha/
  retentativa) e `payment` da cobrança; cada cobrança paga vira uma linha
  `kind='subscription'` em `support_contributions` com referência
  determinística e IDs únicos, então contador/barrinhas/ranking/selos
  somam a recorrência sem duplicar. Assinaturas em
  `support_subscriptions` (RLS: dono lê a própria, escrita só
  service_role/admin). Migração: `supabase/support-subscriptions.sql`
  (também no fim do `schema.sql`). Para o webhook de assinaturas chegar,
  no painel do Mercado Pago (Suas integrações → aplicação **PriceLens AI**
  → Webhooks → Configurar notificações, ambiente **Produção**, mesma URL
  `/api/mercadopago-webhook`) marcar também **Planos e assinaturas** e
  **Pagamentos**; sem isso, a reconciliação ao abrir Minha conta/apoio
  ainda atualiza o status, mas a cobrança mensal pode demorar a entrar no
  contador.
- **Indicar para um amigo**: texto pronto em pt-BR para WhatsApp
  (`wa.me`), compartilhamento nativo, copiar link, Telegram e Facebook,
  sempre com `https://tinyurl.com/pricelens-ai`. Usuário logado compartilha
  com `?ref=CODIGO` (código curto e estável derivado do usuário); quem chega
  com `?ref=` tem a origem guardada em `localStorage` para uso futuro.
  Benefícios de indicação/sugestão aprovada estão em desenho e são
  anunciados na UI sem promessa de valor/prazo.

## Analytics (GA4 + UTM) — aprovado por Jackson em 23/12/2026

- Código em `src/analytics.js`: tag do Google Analytics 4 carregada só
  se `VITE_GA_MEASUREMENT_ID` (formato `G-XXXXXXXXXX`) estiver cadastrada
  na Vercel (Production). Sem a variável, nenhuma medição sai do navegador.
- Eventos: `page_view` por tela, `sign_up` (cadastro por e-mail),
  `clique_cadastro_google`, `clique_oferta` (adicionar à lista / ver
  folheto, com produto/mercado/preço), `clique_apoiar` e
  `retorno_usuario`. Nenhum nome/e-mail é enviado ao GA4.
- UTM: legendas do Estúdio levam link direto
  `pricelens-ai-blue.vercel.app/?utm_source=instagram&utm_medium=organic&utm_campaign=<tema>-<mascote>-<data>`
  (carrossel: `carrossel-<temas>-<data>`). A arte mantém o tinyurl curto.
  Link da bio recomendado:
  `https://pricelens-ai-blue.vercel.app/?utm_source=instagram&utm_medium=bio&utm_campaign=perfil`
  (ou apontar o tinyurl da bio para esse endereço).
- Passo manual único (conta pricelens.ai@gmail.com): criar a propriedade
  em analytics.google.com (conta PriceLens.AI, propriedade PriceLens.AI,
  fluxo Web para pricelens-ai-blue.vercel.app, fuso America/Sao_Paulo,
  moeda BRL), copiar o ID de medição `G-...` e colar em Vercel >
  projeto pricelens-ai > Settings > Environment Variables >
  `VITE_GA_MEASUREMENT_ID` (Production), depois redeploy. Conferir em
  GA4 > Relatórios > Tempo real abrindo o site.

## Barra mobile + Estúdio Instagram (admin)
- A barra de navegação inferior do celular rola horizontalmente (snap, scrollbar
  oculta, fade na borda direita) e centraliza o item ativo ao navegar — nenhum
  item fica cortado, inclusive os do admin (Dashboard, Melhores, Ofertas,
  Folhetos, Merc., Lista, Ceia, Insta, Novo).
- **Estúdio Instagram** (só admin; sidebar, Dashboard, Minha conta, menu do
  perfil e item "Insta" na barra mobile): **só gera o prompt para o Gemini**
  (decisão de Jackson em 2026-12-19 — sem geração de imagem no sistema).
  Combobox de critérios de economia/identificação de ofertas fantasma
  (automático, maior desconto, maior diferença em R$, menor preço, vencendo
  primeiro, queda comprovada vs histórico, menor preço por quantidade,
  batalha dos mercados, novas mínimas, fora do radar, última oportunidade,
  cesta econômica, descontos sob investigação), seleção de mascote
  (Lupi/Faro/Olívia) e pose em texto, quantidade do Top, data-base
  hoje/amanhã, anti-repetição de 7 dias e selo de novos mercados quando há
  inclusão recente. O prompt editável manda manter o design da imagem de
  referência que Jackson anexa no Gemini e leva título do critério, data/hora,
  rodapé beta/apoio e os itens reais do Top; botão copiar registra os
  produtos no anti-repetição. Legenda do Top editável e relatório do dia
  com insights reais acompanham. Nada é publicado automaticamente.
- Deploy via conector Vercel (limite de tamanho): `node scripts/pack-src.mjs`
  gera `src-bundle.b64`; envie com `unpack.mjs` e buildCommand
  `node unpack.mjs && npm run build`.

## Login e papéis (Supabase Auth)
- **Administrador** (`pricelens.ai@gmail.com`): CRUD completo de mercados, ofertas e folhetos.
- **Usuário comum**: somente visualização dos dados públicos; monta a própria
  lista de compras e desejos (por usuário).
- Métodos: **Entrar com Google** (OAuth) e **e-mail/senha** (criar conta, entrar,
  recuperar senha). Conta nova entra como `viewer`; o e-mail administrador é
  promovido automaticamente no primeiro login (trigger) e pelo UPDATE idempotente
  no fim de `supabase/schema.sql`. Salvaguarda inicial: somente
  `pricelens.ai@gmail.com` pode ter `role='admin'` (trigger `profiles_admin_guard`;
  remova-o para liberar outros admins).
- Segurança no banco: RLS em tudo — SELECT público em markets/flyers/offers,
  escrita só para `is_admin()`; list_items/wishes só do dono; bucket `flyers`
  público para leitura e escrita só do admin.

## Configuração pendente (Jackson / quem administra)
1. Criar o projeto no Supabase e rodar `supabase/schema.sql` (SQL Editor ou Management API).
2. Authentication → Providers → **Email**: habilitar, com **confirmação de e-mail ligada**.
3. Authentication → Providers → **Google**: habilitar com Client ID/Secret de um
   OAuth client criado no Google Cloud Console. No Google Cloud, cadastrar como
   redirect URI o callback do Supabase:
   `https://SEU-PROJETO.supabase.co/auth/v1/callback`
4. Authentication → URL Configuration: Site URL = `https://pricelens-ai-blue.vercel.app`
   e Redirect URLs incluindo `https://pricelens-ai-blue.vercel.app/**`
   (e o domínio final quando houver).
5. Na Vercel (projeto `pricelens-ai`, Production), cadastrar as variáveis:
   - `VITE_SUPABASE_URL` = URL do projeto Supabase
   - `VITE_SUPABASE_ANON_KEY` = anon/publishable key (pública por desenho;
     **nunca** a service_role no cliente)
6. Redeployar. Sem as variáveis, o app mostra aviso de "Supabase não configurado"
   e funciona em modo local (dados só no navegador do visitante).

## Desenvolvimento
```bash
npm install
cp .env.example .env.local   # preencha URL e anon key
npm run dev
npm run build
```

## Leitura de folheto com IA

- Função serverless `api/extract-flyer.js`: recebe a imagem da página, valida que quem chama é o administrador (JWT do Supabase + papel admin em `profiles`) e chama o Google Gemini (`gemini-2.5-flash`, visão) pedindo JSON com mercado, endereço, validade e ofertas com caixa de recorte.
- Variável obrigatória na Vercel: `GEMINI_API_KEY`. Opcionais: `GEMINI_MODEL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` (sem elas usa `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`).
- Sem a chave, a função responde erro amigável de configuração pendente e o app cai para a leitura local (OCR no navegador). Áudio/texto e manual continuam disponíveis.
- Comparação por tipo de produto + quantidade canônica (g/ml/un), ignorando a marca: ver `src/normalize.js`.


## Totalizador da leitura + oferta divergente
- Ao terminar de ler o folheto (IA, OCR local ou texto/áudio), uma notificação
  no canto inferior direito fica aberta por 15 segundos (com X para fechar)
  resumindo: ofertas encontradas, com preço, com preço antigo/desconto, com
  recorte, sem imagem e sem preço legível. O mesmo totalizador fica fixo na
  tela de revisão e atualiza ao vivo enquanto o admin corrige as linhas,
  incluindo o desconto calculado de cada oferta.
- Oferta sem recorte de imagem não é problema: o importante é o valor (e o
  valor anterior quando o folheto mostra). Preço nunca é inventado.
- Aviso visível nas telas de ofertas: os valores são extraídos por IA e
  podem divergir. Usuário autenticado pode **Reportar erro** numa oferta
  (motivo, preço correto opcional e detalhes); o alerta vai para a tabela
  `offer_reports` no Supabase (RLS: insert só do próprio usuário logado,
  leitura/status só do admin, um alerta aberto por usuário/oferta) e aparece
  na fila **Ofertas reportadas** em Minha conta do admin, com contador de
  novos. Nada é corrigido automaticamente.

## Tela de novidades

- Ao logar, se houver novidade desde o último acesso, aparece um frame
  com Lupi e Faro listando o que entrou (data, horário e como funciona).
  "Entendi" marca como visto; fechar é "lembrar depois".
- O registro vive em `src/changelog.js`: quem publica uma melhoria
  adiciona um item no topo da lista junto do deploy — nada é cadastrado
  pela interface. `audience: 'todos'` aparece para usuário comum;
  `audience: 'admin'` é só do painel do administrador e nunca aparece
  para usuário comum ou visitante (no admin vem com selo "Painel admin").
- O marcador de visto fica em `profiles.news_seen_at` (migração
  `supabase/news-seen.sql`) + localStorage por usuário. Rever quando
  quiser: Minha conta → Novidades (ou menu do perfil).
