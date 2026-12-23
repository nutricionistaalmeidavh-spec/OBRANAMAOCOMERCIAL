/** Data de admissão do cadastro ou vazio. */
export const admissionOf = (employee: any) => /^\d{4}-\d{2}-\d{2}/.exec(String(employee?.admissao || ''))?.[0] || ''
/** A pessoa já estava admitida em algum dia da competência? */
export const admittedIn = (employee: any, competence: string) => admissionOf(employee).slice(0, 7) <= competence
export const beforeAdmission = (employee: any, date: string) => date < admissionOf(employee)
/** Último dia do contrato de experiência, contando o dia da admissão. */
export function trialEnd(admission: string, days: unknown) {
  if (!admission) return ''
  const date = new Date(`${admission}T12:00:00`)
  date.setDate(date.getDate() + Number(days || 45) - 1)
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}
/** Mudou a admissão: o fim da experiência acompanha, e a opção do FGTS também, se era a mesma data. */
export const withAdmission = (form: any, admission: string) => ({ ...form, admissao: admission, experiencia_fim: trialEnd(admission, form.experiencia_dias), fgts_opcao_em: !form.fgts_opcao_em || form.fgts_opcao_em === form.admissao ? admission : form.fgts_opcao_em })
