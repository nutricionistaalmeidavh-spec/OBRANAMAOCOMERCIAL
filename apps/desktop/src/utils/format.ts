import {teamAccess,canAct} from './teamAccess'
export const brl = (value: number|null = 0, work?:unknown) => teamAccess()&&(value===null||Number.isNaN(value)||!canAct("finance","view",work))?"Sem acesso":new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value || 0) / 100)

const normalizeDateInput = (value?: string | number | Date) => {
  if (!value) return ''
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10)
  if (typeof value === 'number') {
    const excelEpoch = new Date(Date.UTC(1899, 11, 30))
    excelEpoch.setUTCDate(excelEpoch.getUTCDate() + value)
    return excelEpoch.toISOString().slice(0, 10)
  }
  return String(value).slice(0, 10)
}

export const brDate = (value?: string | number | Date) => {
  const normalized = normalizeDateInput(value)
  return normalized ? new Intl.DateTimeFormat('pt-BR').format(new Date(`${normalized}T12:00:00`)) : '-'
}

export const competenceLabel = (value: string | number | Date) => {
  if (!value) return '-'
  const [year, month] = normalizeDateInput(value).split('-').map(Number)
  if (!year || !month) return String(value)
  return new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric' }).format(new Date(year, month - 1, 1)).replace('.', '')
}

export const toCents = (value: string | number) => Math.round(Number(String(value || 0).replace(/\./g, '').replace(',', '.')) * 100)
/** Data do aparelho, no fuso dele. `toISOString` usa UTC e, no Brasil, já devolve o dia seguinte à noite. */
export const localDate = (date = new Date()) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
export const today = () => localDate()
export const currentCompetence = () => localDate().slice(0, 7)
/** Vencimento da folha: dia 5 do mês seguinte ao da competência. */
export const payrollDue = (competence: string) => {
  const [year, month] = String(competence).split('-').map(Number)
  return localDate(new Date(year, month, 5))
}
/** Nome do mês da competência, para títulos: "dezembro". Outro ano aparece junto: "dezembro de 2025". */
export const monthName = (competence: string) => {
  const [year, month] = String(competence).split('-').map(Number)
  if (!year || !month) return String(competence)
  const name = new Intl.DateTimeFormat('pt-BR', { month: 'long' }).format(new Date(year, month - 1, 1))
  return year === new Date().getFullYear() ? name : `${name} de ${year}`
}
