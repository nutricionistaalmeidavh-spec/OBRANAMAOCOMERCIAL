-- A folha de um mês vence no dia 5 do mês seguinte. Corrige só as contas da folha que ainda têm a data antiga.
UPDATE contas SET vencimento=date(competencia||'-05','+1 month'),updated_at=CURRENT_TIMESTAMP
 WHERE (origem_tipo='folha_pagamento' OR (origem_tipo='importacao_2026' AND descricao LIKE 'Folha %')) AND vencimento=competencia||'-05';
