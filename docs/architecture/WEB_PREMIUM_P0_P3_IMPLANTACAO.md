# Fundação Web premium — P0–P3

PR Obra na Mão #315 e PR Central MercadoLivre #37. Não publicar nem ativar a produção antes de homologação e autorização.

## Licenciamento
A Central usa o PUT canônico de empresa com payload separado `{webAccess:{enabled,expiresAt}}` (data local AAAA-MM-DD ou null permanente). Licenças legadas começam sem autorização. O D1 aplica CAS e auditoria na mesma transação; somente o ator interno general-panel pode alterar a feature. Revogação não altera módulos, canais, plano, validade Desktop nem advancedServer. Não cobrar automaticamente.

## Persistência
O build gera o schema SQLite a partir da classe LAN e de todas as suas migrations em banco vazio, sem ler dados reais. A versão 52 gera 264 objetos SQL, incluindo recibos transacionais de idempotência. O hash estrutural é estável entre builds. Repositório CRUD e regras especializadas de planejamento e financeiro compartilhados entre LAN e Durable Objects, sem cópia de regras. A leitura premium usa paginação limitada e parâmetros SQL preparados.

## Transporte e interface
A ponte HTTPS encaminha somente operações explicitamente autorizadas da API v1, por endpoint fixo da aplicação. Navegador usa sessão e obra; Desktop usa o token do dispositivo já existente. O Worker valida licença, membro, empresa, obra, administrador principal e permissões granulares; o DO revalida a licença. No piloto: 10 entidades de cadastro/operação/planejamento e três consultas especializadas (planejamento, DRE e dashboard). O cliente de contrato LAN é compartilhado por Electron e navegador. O adaptador transacional DO reutiliza serviços de compras, estoque, financeiro, bancos, contratos, medições, RH, ponto e RDO. O dispatcher valida operações, permissões, revisões e recibos de idempotência; upload, download, recuperação e exclusão lógica de documentos usam R2 privado com checksum. O React compartilha tabela e formulário de cadastros, com edição e exclusão versionadas, e uma ponte de contratos para outros módulos. Escrita operacional é exercitada exclusivamente em QA descartável; nenhuma troca de fonte ou escrita comercial é habilitada. A interface de produção continua no piloto de leitura até P4/P5 e paridade funcional.

## Piloto
Binding e migration da classe SQLite preparados no código; WEB_PREMIUM_PILOT_ENABLED=false em produção, sandbox e CI padrão. O arquivo wrangler.premium-qa.jsonc é exclusivamente local, com D1/R2 descartáveis. Provisionar apenas após autorização explícita. O cliente Desktop usa a sessão existente, com uma capability versionada. operationalReady=false permanece obrigatório até migração/sincronização/paridade.

## Backups e segurança
Snapshots transacionais preservam tabelas e sequências; verificação SHA-256 dos arquivos R2 e do manifesto recém gravado. Recuperação somente em objeto vazio e descartável; nunca sobrescreve empresa ativa. Alarm diário revalida autorização, registra saúde, reprograma em falha. Limites do piloto: 20.000 linhas, 8 MiB de snapshot, 40 arquivos, 16 MiB por arquivo, 64 MiB total de arquivos. Retenção de 30 manifestos por empresa, somente após verificação do novo backup e inventário reconhecido; não exclui os arquivos R2 vinculados. Falha de retenção é sinalizada. BLOB/valores não representáveis são rejeitados, não omitidos. R2 usa caminhos privados por empresa, hash e identidade imutável do arquivo; o formato legado por hash continua aceito. O transporte documental de QA limita payloads a 4 MiB; documentos legados exigem transformação controlada no P4/P11. Volumes superiores aos limites exigem processamento paginado e homologação adicional; limites não são garantias de quotas Cloudflare de produção.

## Testes
- npm run qa:premium:schema: Node SQLite real compara schema e CRUD LAN.
- npm run qa:premium:runtime: workerd/Wrangler local, dois objetos, CRUD, isolamento, rollback, R2, restauração, D1, auditoria, revogação e transporte autenticado; teste sintético com 10.000 clientes adicionais e 33 arquivos, sem credenciais de produção.
- npm test: suíte Web existente, incluindo testes de transporte e retenção. CI também valida Windows, LAN, F31 e QA de navegador.
- Core Desktop e LAN permanecem autônomos, sem serviços pagos adicionais.

## Gate restante
P0/P1 implementados. P2 núcleo de escrita e transporte compartilhado implementados e exercitados em QA real, inclusive CRUD, revisões, idempotência e serviços especializados. Cadastros React compartilhados. Não equivale à adaptação completa de todas as telas/IPC: exportação PDF, scanner, explorador, importações de desktop e fluxos específicos sem contrato Web ainda exigem adaptação; integração visual dos módulos restantes não está homologada. A produção permanece somente leitura. P3 infraestrutura e backup do piloto implementados com teste sintético; não equivale a homologação de produção ou garantia para bases acima dos limites. Não habilitar operação integral, publicar ou migrar clientes sem P4/P5 e paridade funcional; revisão final de CI obrigatória. Nenhum recurso de produção foi criado.
