-- migration:foreign-keys-off
-- Atestado vira um tipo próprio do ponto, separado de falta e afastamento. O CHECK da coluna
-- só muda reconstruindo a tabela; ids, vínculos e marcações existentes são preservados.
CREATE TABLE ponto_marcacoes_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  empresa_id INTEGER NOT NULL REFERENCES empresas(id),
  ponto_mensal_id INTEGER NOT NULL REFERENCES pontos_mensais(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'trabalho' CHECK(tipo IN ('trabalho','falta','atestado','ferias','feriado','folga','afastado','sabado','domingo')),
  entrada TEXT,
  intervalo_saida TEXT,
  intervalo_entrada TEXT,
  saida TEXT,
  observacoes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(ponto_mensal_id, data)
);
INSERT INTO ponto_marcacoes_v2(id,empresa_id,ponto_mensal_id,data,tipo,entrada,intervalo_saida,intervalo_entrada,saida,observacoes,created_at,updated_at)
  SELECT id,empresa_id,ponto_mensal_id,data,tipo,entrada,intervalo_saida,intervalo_entrada,saida,observacoes,created_at,updated_at FROM ponto_marcacoes;
DROP TABLE ponto_marcacoes;
ALTER TABLE ponto_marcacoes_v2 RENAME TO ponto_marcacoes;
CREATE INDEX IF NOT EXISTS idx_rh_marcacoes_empresa_ponto ON ponto_marcacoes(empresa_id, ponto_mensal_id, data);
