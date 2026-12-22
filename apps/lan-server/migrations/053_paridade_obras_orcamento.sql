-- Campos que o Desktop já tinha e a base central não guardava.
ALTER TABLE obras ADD COLUMN tipo_obra TEXT;
ALTER TABLE obras ADD COLUMN engenheiro TEXT;
ALTER TABLE obras ADD COLUMN centro_custo TEXT;
ALTER TABLE obras ADD COLUMN status_operacional TEXT NOT NULL DEFAULT 'planejamento';
ALTER TABLE itens_orcamentarios ADD COLUMN local_id INTEGER REFERENCES locais_obra(id);
