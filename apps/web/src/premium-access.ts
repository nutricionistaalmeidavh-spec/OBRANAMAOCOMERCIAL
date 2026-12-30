// Áreas de permissão que cada tela consulta ao abrir. O servidor confere de novo cada operação.
const SCREEN_DOMAINS:Record<string,string[]>={
 '/':['finance'],'/dre':['finance'],'/financeiro':['finance'],'/financeiro/bancos':['finance'],'/financeiro/fluxo-caixa':['finance'],'/estoque':['finance'],'/compras':['finance'],'/contratos':['finance'],
 '/orcamento':['planning'],'/medicoes':['planning'],'/planejamento':['planning'],
 '/obras':['core'],'/importacao':['core'],'/importacao/universal':['core'],
 '/frentes':['operation'],'/rdo':['operation'],'/tarefas':['operation'],
 '/rh/funcionarios':['rh'],'/rh/admissoes':['rh'],'/rh/remuneracao':['rh'],'/rh/ponto':['rh'],'/rh/folha':['rh'],'/rh/modelos':['rh','documents'],
 '/documentos':['documents']
};
/** Sem a lista de permissões (servidor anterior), nada é escondido. */
export function canOpenScreen(path:string,permissions?:Record<string,string[]>|null){
 return !permissions||(SCREEN_DOMAINS[path]||[]).every(domain=>permissions[domain]?.includes('view'));
}
