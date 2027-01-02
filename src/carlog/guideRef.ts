// הקישור בין ספר הרכב למדריך אורנע
/** כך רשומה בספר הרכב מצביעה על המדריך: מספר מכלול, צד ומספר חלק. לדוגמה DEMO-01/R#DEMO-02 */
export const GUIDE_REF = /^[A-Za-z0-9][A-Za-z0-9.-]{0,19}(\/[RL])?(#[A-Za-z0-9][A-Za-z0-9.-]{0,19})?$/
export const refOf = (no: string, side = '', part = '') => `${no}${side && `/${side}`}${part && `#${part}`}`
export function readRef(v: string | undefined) {
  if (!v || !GUIDE_REF.test(v)) return null
  const [head, part = ''] = v.split('#')
  const [no, side = ''] = head.split('/')
  return { no, side, part }
}
