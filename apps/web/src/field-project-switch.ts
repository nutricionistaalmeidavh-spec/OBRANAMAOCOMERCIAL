import { api, setSelectedProject } from './cloudflare-client';

export type FieldProject={id:string;name:string;company?:string;current:boolean};
type Options={beforeSwitch:()=>Promise<boolean>;reload?:()=>void};

/** Obra360: quem acessa mais de uma obra troca aqui dentro, em qualquer tela do aplicativo. */
export async function mountFieldProjectSwitch(options:Options){
  let projects:FieldProject[]=[];
  try{projects=(await api.get<{projects:FieldProject[]}>('/api/projects/mine')).data.projects||[]}catch{}
  renderFieldProjectSwitch(projects,options);
}

export function renderFieldProjectSwitch(projects:FieldProject[],{beforeSwitch,reload=()=>location.reload()}:Options){
  document.getElementById('fieldProjectSwitch')?.remove();
  const main=document.getElementById('content'),current=projects.find(project=>project.current);
  if(!main||!current||projects.length<2)return;
  const label=document.createElement('label'),select=document.createElement('select'),text=document.createElement('span');
  label.id='fieldProjectSwitch';label.className='field-project-switch';text.textContent='Obra';
  // Obras de empresas diferentes ficam separadas no seletor.
  const companies=[...new Set(projects.map(project=>project.company||''))];
  for(const company of companies){
    const target=companies.length>1?Object.assign(document.createElement('optgroup'),{label:company||'Outra empresa'}):select;
    for(const project of projects)if((project.company||'')===company)target.append(Object.assign(document.createElement('option'),{value:project.id,textContent:project.name,selected:project.current}));
    if(target!==select)select.append(target);
  }
  select.addEventListener('change',async()=>{
    const id=select.value;select.disabled=true;
    if(await beforeSwitch()){setSelectedProject(id);reload();return}
    select.value=current.id;select.disabled=false;
  });
  select.value=current.id;label.append(text,select);main.before(label);
}
