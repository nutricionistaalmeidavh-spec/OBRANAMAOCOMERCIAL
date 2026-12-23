-- Subetapa na conta (a etapa já existia) e histórico das edições de notas documentais.
ALTER TABLE contas ADD COLUMN subfrente_id INTEGER REFERENCES subfrentes_obra(id);
CREATE INDEX IF NOT EXISTS idx_contas_obra_etapa ON contas(obra_id,frente_id,subfrente_id);
-- Versões anteriores ficam na própria nota: um Desktop antigo ignoraria uma tabela nova na sincronização.
ALTER TABLE notas_recebidas ADD COLUMN revisoes_json TEXT;

-- Mesmas projeções da NF-e, agora com a subetapa da conta quando não há rateio fiscal.
DROP VIEW v_financeiro_apropriacoes;
CREATE VIEW v_financeiro_apropriacoes AS
 WITH payments AS (SELECT conta_id,SUM(valor_centavos) paid FROM pagamentos_conta GROUP BY conta_id),
 allocated AS (
 SELECT r.*,COALESCE(SUM(r.valor_centavos) OVER(PARTITION BY r.conta_id ORDER BY r.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) prior
 FROM nota_recebida_rateios r
 )
 SELECT c.id,c.empresa_id,c.obra_id,c.frente_id,c.subfrente_id,c.tipo,c.categoria_id,c.competencia,c.vencimento,c.status,c.deleted_at,c.valor_centavos,COALESCE(p.paid,0) paid_cents
 FROM contas c LEFT JOIN payments p ON p.conta_id=c.id WHERE NOT EXISTS(SELECT 1 FROM nota_recebida_rateios r WHERE r.conta_id=c.id)
 UNION ALL
 SELECT c.id,c.empresa_id,r.obra_id,r.frente_id,r.subfrente_id,c.tipo,c.categoria_id,c.competencia,c.vencimento,c.status,c.deleted_at,r.valor_centavos,
 MAX(0,MIN(r.valor_centavos,COALESCE(p.paid,0)-r.prior)) paid_cents
 FROM allocated r JOIN contas c ON c.id=r.conta_id LEFT JOIN payments p ON p.conta_id=c.id;
DROP VIEW v_financeiro_pagamentos_apropriados;
CREATE VIEW v_financeiro_pagamentos_apropriados AS
 WITH pay AS (
 SELECT p.*,COALESCE(SUM(p.valor_centavos) OVER(PARTITION BY p.conta_id ORDER BY p.data,p.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) prior
 FROM pagamentos_conta p
 ), allocation AS (
 SELECT r.*,COALESCE(SUM(r.valor_centavos) OVER(PARTITION BY r.conta_id ORDER BY r.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) prior
 FROM nota_recebida_rateios r
 )
 SELECT p.id pagamento_id,p.conta_id,p.data,c.empresa_id,c.obra_id,c.frente_id,c.subfrente_id,0 rateio_id,p.valor_centavos
 FROM pagamentos_conta p JOIN contas c ON c.id=p.conta_id WHERE NOT EXISTS(SELECT 1 FROM nota_recebida_rateios r WHERE r.conta_id=c.id)
 UNION ALL
 SELECT p.id,p.conta_id,p.data,c.empresa_id,r.obra_id,r.frente_id,r.subfrente_id,r.id,
 MIN(p.prior+p.valor_centavos,r.prior+r.valor_centavos)-MAX(p.prior,r.prior)
 FROM pay p JOIN allocation r ON r.conta_id=p.conta_id JOIN contas c ON c.id=p.conta_id
 WHERE MIN(p.prior+p.valor_centavos,r.prior+r.valor_centavos)>MAX(p.prior,r.prior);

-- Quem pôs a etapa em cada despesa. Fica só nesta base e sem vínculo, para sobreviver à exclusão da conta.
CREATE TABLE IF NOT EXISTS conta_classificacoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conta_id INTEGER NOT NULL,
  obra_id INTEGER NOT NULL,
  frente_id INTEGER NOT NULL,
  subfrente_id INTEGER,
  ator TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_conta_classificacoes_conta ON conta_classificacoes(conta_id,id);
