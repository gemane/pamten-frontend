/** What a company states once a year, as the panel and the graph's tooltip write
 *  it: the figure in the page's language, and the year it is of. */
import type { Entity } from '../types'

const ofYear = (figure: string, year?: number | null) => year ? `${figure} (${year})` : figure

/** "₩333.6T (2025)": the revenue in the currency its source states. Nothing
 *  without the currency, since a number alone is taken for dollars: until
 *  backend findings item 477 every amount had a "$" before it, Samsung's won
 *  and Sony's yen as well. */
export function revenueText(
  { revenue, revenue_currency, revenue_as_of }: Pick<Entity, 'revenue' | 'revenue_currency' | 'revenue_as_of'>,
  language: string,
): string | null {
  if (revenue == null || !revenue_currency) return null
  const amount = new Intl.NumberFormat(language, {
    style: 'currency', currency: revenue_currency, notation: 'compact',
    minimumFractionDigits: 0, maximumFractionDigits: 1,
  }).format(revenue)
  return ofYear(amount, revenue_as_of)
}

/** "228,000 (2024)" */
export function employeesText(
  { employees, employees_as_of }: Pick<Entity, 'employees' | 'employees_as_of'>,
  language: string,
): string | null {
  return employees == null ? null : ofYear(employees.toLocaleString(language), employees_as_of)
}
