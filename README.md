# Comparativo de Ofertas

Aplicativo web para comparar ofertas de mercados e economizar na lista de compras.
A comparação é feita por **produto + quantidade/unidade, independentemente da marca**:
o mesmo arroz de 5 kg entra no mesmo grupo, seja qual for a marca.

> **Dados de exemplo:** o app abre com mercados e ofertas totalmente fictícios
> (Mercado A, B e C), só para demonstrar o funcionamento. Nenhum dado real
> acompanha este repositório. Cadastre seus mercados e ofertas e, se quiser,
> use o botão "Restaurar dados de exemplo" para voltar ao estado inicial.

## Funcionalidades

- **Dashboard** com cards de resumo, economia potencial, gráfico de maiores
  economias por produto e mercados que mais vencem no preço.
- **Melhores ofertas**: ranking por produto + quantidade, com preço por unidade
  e comparação entre mercados.
- **Ofertas**: busca e filtro por mercado, exclusão e envio para a lista.
- **Folhetos**: anexo de imagem do folheto como referência visual, associado a
  um mercado e a uma validade. As ofertas são cadastradas manualmente.
- **Mercados**: cadastro e exclusão de mercados.
- **Lista de compras**: quantidade por item, alternativa mais barata em outro
  mercado com troca em um clique, economia total e estratégias
  "dividir entre mercados" x "mercado único mais barato". Copia a lista em texto.
- **Cadastro**: formulário manual de oferta (produto, marca opcional,
  quantidade, unidade, preço, mercado e validade).
- **Ceia e receitas**: receitas de exemplo com ajuste por número de pessoas,
  cruzadas com a melhor oferta vigente de cada ingrediente.
- **Desejos**: lista de produtos monitorados, com alerta quando uma oferta
  cadastrada combina com o desejo.

Os dados ficam salvos no navegador, em `localStorage`. Não há backend nesta versão.

## Como rodar

Pré-requisito: Node.js 18 ou superior.

```bash
npm install
npm run dev      # ambiente de desenvolvimento (Vite)
npm run build    # build de produção em dist/
npm run preview  # prévia do build
```

## Estrutura

```
index.html            página de entrada
src/
  main.js             bootstrap do Vue
  App.vue             layout, navegação lateral e troca de telas
  style.css           tema (preto predominante, amarelo em destaque,
                      laranja como acento, vermelho só em preço/alerta)
  store.js            estado global, persistência em localStorage,
                      dados de exemplo e regras de comparação
  views/
    Dashboard.vue     cards, insights e gráfico de economia
    BestOffers.vue    melhores ofertas agrupadas
    Offers.vue        lista completa de ofertas
    Flyers.vue        anexo/preview de folhetos
    Markets.vue       cadastro de mercados
    ShoppingList.vue  lista de compras e estratégias de economia
    Register.vue      cadastro manual de oferta
    Recipes.vue       ceia e receitas cruzadas com ofertas
    Wishes.vue        lista de desejos com alerta
```

## Próximos passos sugeridos

1. **Backend e sincronização**: trocar o `localStorage` por uma API
   (por exemplo, Laravel ou Supabase) para acessar os dados de vários aparelhos
   e compartilhar a lista. O `store.js` concentra o estado, então a troca fica
   localizada nele.
2. **Leitura de folheto por IA**: hoje a imagem do folheto é só anexo/preview.
   Para extrair ofertas automaticamente, plugue uma API de visão/OCR no fluxo
   de `Flyers.vue`: envie a imagem, receba uma lista de ofertas candidatas,
   mostre uma tela de conferência e só então salve via `addOffer` do
   `store.js`. A chave da API deve ficar no backend, nunca no código do front
   nem em arquivo versionado; use variáveis de ambiente do servidor.
3. **GPS e aviso por proximidade**: cadastrar latitude/longitude de cada
   mercado e usar a Geolocation API do navegador para avisar quando estiver
   perto de um mercado com ofertas da lista.
4. **Validade e histórico de preços**: esconder ofertas vencidas e registrar a
   evolução do preço de cada produto ao longo do tempo.
5. **PWA**: instalar no celular e funcionar offline na hora da compra.

## Licença

Uso pessoal. Ajuste conforme a sua necessidade.
