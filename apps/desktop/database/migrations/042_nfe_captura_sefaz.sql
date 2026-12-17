-- Captura automática de notas emitidas contra o CNPJ da empresa (SEFAZ / NFeDistribuicaoDFe).
-- O certificado A1 não fica no banco: é guardado cifrado pelo sistema operacional, fora do SQLite.
CREATE TABLE IF NOT EXISTS nfe_captura_config (
  empresa_id INTEGER PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
  cnpj TEXT NOT NULL,
  uf TEXT NOT NULL,
  ambiente INTEGER NOT NULL DEFAULT 1 CHECK (ambiente IN (1,2)),
  ult_nsu TEXT NOT NULL DEFAULT '000000000000000',
  max_nsu TEXT,
  proxima_consulta_em TEXT,
  ultima_consulta_em TEXT,
  ultimo_cstat TEXT,
  ultimo_motivo TEXT,
  certificado_titular TEXT,
  certificado_validade TEXT,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Registro bruto de cada documento distribuído (um por NSU), para auditoria e reprocessamento.
CREATE TABLE IF NOT EXISTS nfe_captura_documentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  empresa_id INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nsu TEXT NOT NULL,
  schema TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('resumo','completa','evento','outro')),
  chave TEXT,
  tipo_evento TEXT,
  xml TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (empresa_id, nsu)
);
CREATE INDEX IF NOT EXISTS idx_nfe_captura_documentos_chave ON nfe_captura_documentos(empresa_id, chave);

-- Situação atual de cada nota encontrada (uma linha por chave de acesso).
CREATE TABLE IF NOT EXISTS nfe_captura_notas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  empresa_id INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  chave TEXT NOT NULL,
  emitente_documento TEXT,
  emitente_nome TEXT,
  emissao TEXT,
  valor_centavos INTEGER,
  situacao TEXT NOT NULL DEFAULT 'autorizada' CHECK (situacao IN ('autorizada','denegada','cancelada')),
  xml_completo TEXT,
  ciencia_status TEXT NOT NULL DEFAULT 'pendente' CHECK (ciencia_status IN ('pendente','registrada','falhou')),
  ciencia_em TEXT,
  ciencia_erro TEXT,
  tentativas_download INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (empresa_id, chave)
);
CREATE INDEX IF NOT EXISTS idx_nfe_captura_notas_emissao ON nfe_captura_notas(empresa_id, emissao);
