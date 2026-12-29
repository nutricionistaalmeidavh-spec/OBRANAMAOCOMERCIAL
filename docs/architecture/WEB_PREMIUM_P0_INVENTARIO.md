# P0 – Inventário da fundação Web premium

Base inspecionada: main c3dda49dd3a2b32cc30a378d8435e9bde9a57c54. Central: MercadoLivre, main 8b9d1ece6f753b3a357b9b350a9c845ca0c07c57.
Não constitui homologação: inventário estático por chamadas literais, não inclui rotas regex/dinâmicas, APIs indiretas, eventos do preload nem comparação semântica de todas as telas e migrações.

- 243 canais literais call no preload (o documento original citava 49 métodos; não são a mesma métrica).
- 243 handlers literais no main/updater.
- 94 caminhos literais /api/v1 no servidor LAN, além das rotas regex.
- 70 tabelas permitidas no CRUD Desktop; 67 campos de tabela detectados na declaração LAN (não é inventário completo de schemas).
- Divergência literal preload -> main/updater: nenhuma.

## Matriz inicial de paridade

| Domínio | Reuso | Pendente para Web operacional |
|---|---|---|
| Desktop, LAN, preferências | preload, storage/data-access, lan-data-client | adaptador HTTPS, credenciais, topologia e UX |
| Financeiro | FinanceSourceService, finance-service, bank-finance | portar transações e relatórios, paridade de cálculo |
| Estoque / compras / NF-e | procurement-service, domínio compartilhado | portar consultas, XML, regras e revisões |
| Obras / RDO | field-service, rdo-material-consumption, field-inbox | vínculos canônicos, paridade das operações |
| RH | payroll/time/catalog, domain-core | migrar cálculos e exportações, permissões |
| Documentos | explorer, scanner, files, document-service | R2 privado, metadados, verificação, restauração |
| Migração / sincronização | módulo local/central, outbox e revisão existentes | origem canônica Cloud, ensaio, rollback e conflitos |
| Identidade | D1, licenças, sessões, membro/obra, painel MercadoLivre | entitlement separado, acesso por sessão e dispositivos |
| Infra | Worker existente, DB e FILES | DO por empresa, quotas, backup consistente e observabilidade |

O Desktop usa better-sqlite3 (WAL, FK, VACUUM INTO, PRAGMA user_version); LAN usa node:sqlite. Cloud usa transactionSync e cursor SQL; não portar SQL de migração, acesso a FS ou transações sem análise. A prova de conceito usa apenas metadados do tenant, não as tabelas de negócio. O modo premium permanece indisponível fora de CI/piloto explicitamente configurado.

## Canais IPC por domínio
- **accounts** (4): add, list, payment, switch
- **app** (4): bootstrap, get-layout, retry-database, set-layout
- **backup** (3): create, open-data-folder, restore
- **bank** (25): assign-plan, audit, cash-flow, cash-report, confirm, forecast-capture, forecasts, imports, list, manual-balances, period-close, period-events, period-reopen, period-status, planned, preview, reconcile, reconciliations, record-balance, reverse, save, simulate-cash, suggestions, transactions, works
- **catalog** (6): deactivate, list, save-benefit, save-cargo, save-compensation-policy, save-link
- **contracts** (2): addendum, create
- **dashboard** (1): get
- **demo** (1): seed
- **documents** (8): choose-local-template, delete, generate, pending-files, recover-backup, save-template, set-default-template, templates
- **dre** (1): get
- **employees** (4): admission-commit, admission-preview, admission-template, export-report
- **entity** (4): get, list, remove, save
- **explorer** (12): context, create-folder, import, index, list, move, move-to-signed, open, pick-import, preview, remove, rename
- **field** (2): rdo-materials, save-rdo
- **files** (11): choose-root, copy-path, get-root, import-employee, import-measurement, import-work-document, open, open-folder, retry-root, reveal, root-status
- **imports** (2): commit, preview
- **lan** (21): admin-status, claim-host, create-backup, create-pairing, disconnect, host-start, host-state, host-stop, list-backups, list-devices, operations-status, pair, pre-upgrade-backup, reconnect, refresh-identity, restore-backup, set-device-status, set-start-at-login, start-at-login-state, status, test-backup
- **locais** (3): batch, counts, export-pdf
- **measurements** (1): save
- **online** (39): ai-analyze, company-devices, complete-storage, conflicts, disconnect, field-inbox-apply, field-inbox-dismiss, field-inbox-list, finance-read, finance-reference, finance-write, local-transfer, local-transfer-preview, member-save, member-status, members-list, mobile-summary, obra360-history, obra360-progress-list, obra360-progress-save, password-auth, password-setup, resolve-conflict, revoke-company-device, session, set-base-url, set-storage-topology, start, state, status, sync-add-project, sync-configure, sync-link-field-rdo, sync-now, sync-projects, sync-pull, sync-push, sync-resolve-local, sync-state
- **operational-sheet** (7): commit, export, load-note-items, p1-commit, p1-measurements, p1-time-commit, p1-time-matrix
- **payroll-import** (8): choose, commit, file-preview, history, preview, release, template, undo
- **payroll** (7): confirm, employee, export-overview, overview, pending, remove-variable, save-variable
- **planning** (1): overview
- **procurement** (19): catalog-aliases, catalog-confirm, catalog-page, catalog-save, create-order, move-stock, nfe-commit, nfe-details, nfe-receive, nfe-recognize, nfe-reverse, receive-many, receive-material, reclassification-confirm, reclassification-preview, stock-export, stock-page, stock-revision, summary
- **product** (2): get-edition, set-edition
- **received-notes** (6): attach, create, get, list, report, summary
- **scanner** (6): add-page, capabilities, discard, redo-page, save-signed, start
- **storage** (12): configure, connect-address, discover-servers, migrate-module, migration-preflight, migration-status, module-state, probe-address, refresh-module-capabilities, rollback-module-migration, state, test-connection
- **time** (7): auto-fill, generate, generate-all, get, receipt-policy, save, save-receipt-policy
- **universal-import** (7): choose, commit, dropped, export-issues, preview, save-mapping, template
- **updater** (4): check, download, install, state
- **works** (3): import-spreadsheets, overview, timeline

## Caminhos LAN literais
- /api/v1/admin/devices
- /api/v1/admin/identity/refresh
- /api/v1/admin/operations
- /api/v1/admin/pairing
- /api/v1/admin/status
- /api/v1/admin/storage/backup
- /api/v1/admin/storage/backups
- /api/v1/admin/storage/health
- /api/v1/admin/storage/pre-upgrade
- /api/v1/admin/storage/restore
- /api/v1/admin/storage/restore-test
- /api/v1/admin/storage/verify
- /api/v1/contracts/addendum
- /api/v1/contracts/create
- /api/v1/documents/pending-files
- /api/v1/documents/upload
- /api/v1/field/obra360
- /api/v1/field/rdo
- /api/v1/field/rdo/catalog
- /api/v1/field/rdo/import-mobile
- /api/v1/field/rdo/link-manual
- /api/v1/field/rdo/materials
- /api/v1/field/rdo/retry-materials
- /api/v1/finance/bank-accounts
- /api/v1/finance/bank-balances
- /api/v1/finance/bank-imports
- /api/v1/finance/bank-imports/confirm
- /api/v1/finance/bank-imports/preview
- /api/v1/finance/bank-period/audit
- /api/v1/finance/bank-period/close
- /api/v1/finance/bank-period/events
- /api/v1/finance/bank-period/reopen
- /api/v1/finance/bank-period/status
- /api/v1/finance/bank-reconciliation
- /api/v1/finance/bank-reconciliation/confirm
- /api/v1/finance/bank-reconciliation/reverse
- /api/v1/finance/bank-reconciliation/suggestions
- /api/v1/finance/bank-transactions
- /api/v1/finance/cash-flow
- /api/v1/finance/cash-report
- /api/v1/finance/cash-simulate
- /api/v1/finance/dashboard
- /api/v1/finance/dre
- /api/v1/finance/forecast-snapshots
- /api/v1/finance/planned-banks
- /api/v1/finance/works
- /api/v1/locais/batch
- /api/v1/locais/counts
- /api/v1/measurements/save
- /api/v1/migrations/start
- /api/v1/pair/claim
- /api/v1/pair/enroll
- /api/v1/planning/overview
- /api/v1/procurement/material-aliases
- /api/v1/procurement/material-reclassification/confirm
- /api/v1/procurement/material-reclassification/preview
- /api/v1/procurement/materials
- /api/v1/procurement/nfe-commit
- /api/v1/procurement/nfe-details
- /api/v1/procurement/nfe-receive
- /api/v1/procurement/nfe-recognize
- /api/v1/procurement/nfe-reverse
- /api/v1/procurement/order
- /api/v1/procurement/receive
- /api/v1/procurement/stock
- /api/v1/procurement/stock-export
- /api/v1/procurement/stock-page
- /api/v1/procurement/stock-revision
- /api/v1/procurement/summary
- /api/v1/received-notes
- /api/v1/received-notes/report
- /api/v1/received-notes/summary
- /api/v1/rh/catalog/compensation-policy
- /api/v1/rh/payroll/confirm
- /api/v1/rh/payroll/confirm-receipt-credits
- /api/v1/rh/payroll/employee
- /api/v1/rh/payroll/generate
- /api/v1/rh/payroll/import/commit
- /api/v1/rh/payroll/import/history
- /api/v1/rh/payroll/import/preview
- /api/v1/rh/payroll/import/undo
- /api/v1/rh/payroll/overview
- /api/v1/rh/payroll/pending
- /api/v1/rh/payroll/remove-variable
- /api/v1/rh/payroll/save-variable
- /api/v1/rh/time/auto-fill
- /api/v1/rh/time/document-context
- /api/v1/rh/time/get
- /api/v1/rh/time/save
- /api/v1/session
- /api/v1/setup/claim
- /api/v1/setup/status
- /api/v1/sync-source/capabilities
- /api/v1/sync-source/obligations
- /api/v1/sync-source/summary

## Tabelas CRUD
Desktop: arquivos, beneficios, cargo_beneficios, cargo_epi_kits, cargos, categorias_financeiras, checklist_frente_itens, clientes, configuracoes, contas, contrato_aditivos, contrato_anexos, contratos_obra, cotacoes_compra, cronograma_etapas, documentos, documentos_editaveis, empresa_documentos_admissionais, empresas, epis, etapas_obra, folha_lancamentos, folhas_pagamento, fontes_documentais, fornecedores, frentes_obra, funcionario_beneficios, funcionario_epis, funcionario_obras, funcionarios, importacao_linhas, importacoes, itens_orcamentarios, locais_obra, materiais_estoque, material_fornecedor_equivalencias, material_reclassificacoes, medicao_anexos, medicao_itens, medicao_mapa_itens, medicoes, modelos_documento_rh, movimentacoes_estoque, nota_recebida_contas, nota_recebida_estorno_movimentos, nota_recebida_estornos, nota_recebida_itens, nota_recebida_rateios, nota_recebida_recebimentos, nota_recebida_xml, notas_recebidas, obras, pagamentos_conta, pagamentos_funcionario, pastas_vinculadas, pedido_compra_anexos, pedido_compra_itens, pedidos_compra, perfis_importacao, ponto_marcacoes, pontos_mensais, rdo_anexos, rdo_equipamentos, rdo_equipe, rdo_ocorrencias, rdos, recebimentos_materiais, solicitacoes_compra, subfrentes_obra, tarefas_obra.
LAN: arquivos, beneficios, cargo_beneficios, cargo_epi_kits, cargos, categorias_financeiras, checklist_frente_itens, clientes, contas, contrato_aditivos, contrato_anexos, contratos_obra, cotacoes_compra, cronograma_etapas, documentos, documentos_editaveis, empresa_documentos_admissionais, empresas, epis, etapas_obra, folha_lancamentos, folhas_pagamento, fontes_documentais, fornecedores, frentes_obra, funcionario_beneficios, funcionario_epis, funcionario_obras, funcionarios, importacao_linhas, importacoes, itens_orcamentarios, locais_obra, materiais_estoque, material_fornecedor_equivalencias, material_reclassificacoes, medicao_anexos, medicao_itens, medicao_mapa_itens, medicoes, modelos_documento_rh, movimentacoes_estoque, nota_recebida_contas, nota_recebida_estorno_movimentos, nota_recebida_estornos, nota_recebida_itens, nota_recebida_rateios, nota_recebida_recebimentos, nota_recebida_xml, notas_recebidas, obras, pagamentos_conta, pagamentos_funcionario, pedido_compra_anexos, pedido_compra_itens, pedidos_compra, ponto_marcacoes, pontos_mensais, rdo_anexos, rdo_equipamentos, rdo_equipe, rdo_ocorrencias, rdos, recebimentos_materiais, solicitacoes_compra, subfrentes_obra, tarefas_obra.

## PRs abertas no momento da consulta
- #314 Captura automática de notas na SEFAZ (rascunho)
- #302 QA isolado: gravação completa da demo desktop em 1x e 2x
- #291 QA: gravar em vídeo os fluxos do cliente no Electron real + espaçamento do indicador de passos
- #250 Preparar catálogo de obras autorizadas para o desktop
- #249 Retirar Modelo 2026 da navegação padrão
- #248 P0–P2: Google Login de clientes com identidade canônica e QA multi-browser
- #247 fix(web): P0 vídeo mobile — login, transições, carregamento e RDO
- #240 feat(desktop): P2 planilha tarefas/pendências e equipe/equipamentos RDO
- #233 feat(obra): classificação de despesas importadas, custos consolidados e UX de notas
- #232 feat(P0): CRUD Web canônico, planejamento, empresas e vínculo automático de obras
- #225 release(desktop): v2.1.9 importador P0–P2 com E2E do instalador
- #219 feat(server): configurador visual self-hosted para Windows e Linux
- #178 QA LAN: 10 clientes simultâneos, edição concorrente e métricas de latência
- #165 feat: diagnóstico inicial de empresas pela Central ArtiSys
- #158 Expor direito de calendário usando origem da liberação já registrada
- #157 test(pwa): captura visual completa Obra360/Gestao desktop e mobile
- #156 test(qa): capturas visuais completas com dados ficticios e PDF
- #88 feat: completar paridade Desktop ↔ servidor local
- #75 feat: simplificar conexões LAN e pareamento de computadores
- #72 draft: F27-F30 backup ops, admin, setup wizard and assisted migration
- #71 draft: F25/F26 remote mode and secure transport
- #70 draft: F24 pairing, stable credentials and reconnect

Não incorporar PRs de terceiros nesta branch; revalidar a main antes de merge.

## Critérios restantes
- Executar suites reais, portar schemas e confirmar cobertura semântica por rota/módulo.
- Testar workerd real, migração de dados e documentos, backups e restauração integral.
- Não alterar secrets, recursos de produção, clientes reais ou ativar cobrança automaticamente.
