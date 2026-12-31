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
const companyOnly=new Set(['/financeiro/bancos','/financeiro/fluxo-caixa','/importacao','/importacao/universal','/configuracoes','/rh/folha','/rh/remuneracao','/rh/modelos','/rh/admissoes']);
export function canOpenScreen(path:string,permissions?:Record<string,string[]>|null,restricted=false){
 if(restricted&&(companyOnly.has(path)||!Object.hasOwn(SCREEN_DOMAINS,path)))return false;
 return !permissions||(SCREEN_DOMAINS[path]||[]).every(domain=>permissions[domain]?.includes('view'));
}
