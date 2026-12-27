-- Estorno de baixas: a baixa sai da conta e fica guardada aqui, inteira, com motivo e autor.
CREATE TABLE IF NOT EXISTS pagamento_conta_estornos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conta_id INTEGER NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  valor_centavos INTEGER NOT NULL CHECK(valor_centavos > 0),
  data TEXT NOT NULL,
  forma_pagamento TEXT,
  observacoes TEXT,
  lancada_em TEXT,
  motivo TEXT NOT NULL,
  operador TEXT NOT NULL,
  conciliacoes_json TEXT,
  request_id TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_pagamento_conta_estornos_conta ON pagamento_conta_estornos(conta_id,id);
