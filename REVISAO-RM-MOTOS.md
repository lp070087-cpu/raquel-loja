# RM Motos · revisão local de 13/12/2026

Branch `feat/rm-motos-ux-mobile-performance`, base `6fe7120`. O checkout, o painel e o banco desta revisão funcionam somente na máquina local. Não houve publicação, push ou alteração de DNS ou Neon. Na conferência pública, a página inicial respondeu 200. A saúde da API e a rota Pix retornaram 404 com DEPLOYMENT_NOT_FOUND. A Vercel identificou o frontend em 6fe7120. Não foi possível confirmar o backend em produção.

## Como testar

Abra [a prévia](http://127.0.0.1:8020/) e escolha Desktop, Tablet ou Celular. O seletor mantém a página aberta durante a mudança de largura. Para comparar atendimento e compra simultaneamente, use uma janela privativa para [a loja](http://127.0.0.1:8000/). Cada perfil precisa de sessão própria. Use dados fictícios. Não pague o QR de demonstração.

As contas locais são admin@exemplo.test, staff@exemplo.test e customer@exemplo.test. A senha aleatória de teste fica em `%LOCALAPPDATA%\rm-preview\access`. O código de uma retirada pendente fica em `%LOCALAPPDATA%\rm-preview\retirada.txt`. Ambos estão fora do projeto e do servidor web. O código deixa de funcionar após concluir ou cancelar a retirada.

* Em Estoque, toque na quantidade, teste reposição, filtros e seleções. O saldo disponível já exclui reservas. O zeramento exige senha e confirmação. A recuperação verifica estoque e versão de todos os itens afetados e falha por inteiro se algum mudou.
* Em Atendimento, observe a fila do dia no fuso de Fortaleza e as notificações. Digite o código e abra o comprovante antes de receber. O som é opcional por perfil neste navegador. A consulta periódica roda com o atendimento visível.
* Em Configurações, a entrega local exige equipe disponível, prefixo do CEP e frete configurado em centavos. O recebimento da entrega é confirmado em Pedidos. Retirada permanece o padrão.
* Em Cupons, a fidelidade começa desligada. Os pontos são truncados sobre o valor líquido dos itens sem frete. Cada pedido conserva os valores aplicados. Créditos e reversões são disparados pelas transições de pagamento e cancelamento no PostgreSQL. A validade é considerada no cálculo do saldo.
* O visitante recebe um cookie HttpOnly para consulta no mesmo navegador. O checkout lista os últimos 20 pedidos desse navegador. A perda do cookie encerra o acesso. Não há associação automática de pedidos a uma conta criada depois.

## Medições locais

Chrome em Windows, Node 24 e PostgreSQL isolado. O ensaio comparativo usou o código da base e a branch no mesmo banco local, sem cache de Service Worker. Foram 12 alternâncias de Produtos e Estoque por versão. Cronometramos da ação até a lista estar no DOM, sem representar a latência real de usuários. A amostra é pequena e pode variar com o aquecimento do processo e a leitura em disco.

| Indicador | Base | Revisão |
| --- | ---: | ---: |
| Mediana das trocas | 22,5 ms | 20 ms |
| Mediana de requisições de estoque observadas | 16 ms (5) | 8 ms (7) |
| LCP na abertura de Estoque, uma amostra | 616 ms | 232 ms |
| CLS da mesma abertura | 0,0612 | 0,0621 |

A consulta de estoque usava várias esperas em série. Havia repetição de validação de sessão dentro de uma requisição e carregamento sequencial de catálogo e categorias. A revisão paraleliza leituras, compartilha GETs simultâneos, reaproveita a sessão só dentro da requisição e substitui atualizações por produto em lote por SQL transacional. O Service Worker já excluía API e administração. Não foram medidos INP de campo, cold starts, planos de consultas ou latências da infraestrutura remota.

A fila recebeu novos pedidos em 9,51 s, 10,05 s, 9,39 s e 9,52 s da confirmação HTTP ao cartão visível. Cada criação ocorreu pouco depois de uma consulta automática. A sondagem repete 10 s após a resposta. Não é garantia de prazo sob falha ou rede lenta.

## Verificações

* 63 verificações de sintaxe, 13 testes Node e 82 testes Vitest aprovados. 42 testes de integração com pré-requisitos de Neon não foram executados. TypeScript passou sem emitir arquivos.
* Chrome em 320, 360, 375, 390, 414, 430, 768, 1024, 1280 e 1920 px, sem largura de documento excedente nas amostras. Loja, catálogo, produto, carrinho, checkout, confirmação, conta, contato, localizador e login da equipe. Os detalhes de produto e confirmação foram repetidos com registros válidos.
* Administração em Atendimento, Dashboard, Pedidos, Retiradas, Produtos, Categorias, Estoque, Clientes, Funcionários, Cupons, Pagamentos, Relatórios, Configurações e Minha conta. Equipe em Atendimento, Dashboard, Pedidos, Retiradas, Clientes e Histórico.
* O teste `backend/scripts/preview-flows.mjs` usa exclusivamente a API de demonstração. Ele modifica dados fictícios, inclusive zeramento e recuperação. Validou permissões, edição rotineira, competição entre ajustes, bloqueio de restauração repetida, checkout de visitante e de conta, repetição do pedido, isolamento de consulta, código de retirada, QR pendente, bloqueio após pagamento, entrega e frete, fidelidade, cancelamento e logout.
* Testes de navegador adicionais cobriram menu, modais, reposição prevista, seleção dos 23 itens, voltar e avançar, atualização, ausência de sessão, resposta lenta, perda e recuperação de conexão com campo preservado, criação de visitante e QR visível. A prévia final foi conferida nas três larguras de revisão.

## Antes de liberar

A migração `backend/prisma/migrations/20261213000100_operations/migration.sql` foi aplicada apenas no PostgreSQL local. Ela permite pedidos sem usuário, restringe o tipo de titular, adiciona os índices e o histórico de pontos. A versão anterior da API pressupõe usuário em todo pedido. Não retornar a ela após uma venda de visitante sem verificar compatibilidade.

Pendentes a recuperação do serviço remoto, homologação em infraestrutura equivalente, teste em aparelhos físicos, impressão térmica e salvamento físico do PDF, validação de pagamento e estorno reais e os testes dependentes de Neon. A entrega é local por prefixo de CEP. Não existe integração de transportadora. O programa não foi ativado em produção. Nenhum print ou transcrição adicional acompanhou o comando mestre.

## Retomar a prévia neste computador

O cluster de teste está em `%LOCALAPPDATA%\rm-preview\pg` na porta 55481. Após reiniciar a máquina, inicie apenas esse cluster local. Na raiz do projeto, com Node 24, execute em terminais separados `node scripts/serve-frontend.mjs` e `node scripts/review-local.mjs`. Em `backend` execute `node --import tsx scripts/preview-server.mjs`. A API local usa o banco de loopback e recusa cadastros externos ao domínio de teste. Não execute os fluxos de alteração contra outros ambientes.
