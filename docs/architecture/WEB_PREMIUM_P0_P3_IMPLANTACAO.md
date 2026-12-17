# Fundação Web premium — P0–P3

PR Obra na Mão #315 e PR Central MercadoLivre #37. Não publicar nem ativar a produção antes de homologação e autorização.

## Licenciamento
A Central usa o PUT canônico de empresa com payload separado `{webAccess:{enabled,expiresAt}}` (data local AAAA-MM-DD ou null permanente). Licenças legadas começam sem autorização. O D1 aplica CAS e auditoria na mesma transação; somente o ator interno general-panel pode alterar a feature. Revogação não altera módulos, canais, plano, validade Desktop nem advancedServer. Não cobrar automaticamente.

## Persistência
O build gera o schema SQLite a partir da classe LAN e de todas as suas migrations em banco vazio, sem ler dados reais. A versão 51 gera 263 objetos SQL. O hash estrutural é estável entre builds. O repositório de CRUD foi extraído para uma classe pura compartilhada por LAN e pelo adaptador SQLite DO; as validações de vínculos continuam no mesmo código. Reaproveitamento de serviços especializados ainda não equivale a paridade operacional.

## Piloto
Binding e migration da classe SQLite preparados no código dos ambientes; WEB_PREMIUM_PILOT_ENABLED=false em produção, sandbox e CI padrão. O arquivo wrangler.premium-qa.jsonc é exclusivamente local, com D1/R2 descartáveis. O Worker resolve membro, empresa, obra e licença em cada operação e o próprio DO revalida a licença. Provisionar apenas após autorização explícita. O cliente Desktop usa a sessão existente, com uma capability versionada. operationalReady=false é obrigatório até migração/sincronização/paridade.

## Backups e segurança
Snapshots transacionais preservam tabelas e sequências; verificação SHA-256 dos arquivos R2 e do backup. Recuperação testada somente em objeto vazio e descartável; nunca sobrescreve empresa ativa. Alarm diário revalida autorização, registra saúde, reprograma em falha. Limites conservadores do piloto: 5.000 linhas, 2 MiB de snapshot, 24 arquivos, 12 MiB por arquivo, 24 MiB total de arquivos, 30 backups por empresa, sem exclusão automática. Se ultrapassados, falha explícita; ampliar apenas com backup paginado e política de retenção aprovada. BLOB/valores não representáveis são rejeitados, não omitidos. R2 usa caminhos privados por empresa e hash; os documentos legados exigem transformação controlada no P4/P11. Não habilitar para clientes com volumes reais até teste de capacidade e recuperação.

## Testes
- npm run qa:premium:schema: Node SQLite real compara schema e CRUD LAN.
- npm run qa:premium:runtime: workerd/Wrangler local, dois objetos, CRUD, isolamento, rollback, R2, restauração, D1 e auditoria; nenhuma credencial de produção.
- npm test: suíte Web existente; CI também valida Windows, LAN, F31 e QA de navegador.
- Core Desktop e LAN permanecem autônomos, sem serviços pagos adicionais.

## Gate restante
P0/P1: CI final da branch. P2: transporte operacional completo /api/v1, serviços especializados e ponte React para navegador ainda não entregues; os controles de licenciamento e armazenamento estão compatíveis, mas a versão Web completa não está pronta. P3: infra e backup do piloto implementados; teste com volume representativo e política de retenção, deploy controlado e monitoramento real permanecem pendentes. P4 (migração) não iniciado. Não declarar P0–P3 integralmente concluídos sem fechar esses itens e revisar os checks finais.
