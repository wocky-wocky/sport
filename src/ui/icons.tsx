import type { ReactNode, SVGProps } from 'react'
import type { Group } from '../data/exercises'

/** Єдиний набір ліній: 24×24, штрих 1.8, круглі кінці. Малюється currentColor, тож іконки слухають колір тексту. */
function Svg({ children, size = 24, fill = 'none', ...rest }: { children: ReactNode; size?: number; fill?: string } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>{children}</svg>
  )
}
type P = { size?: number }

export const IconToday = (p: P) => <Svg {...p}><path d="M4 11.2 12 4.5l8 6.7V19a1 1 0 0 1-1 1h-4.2v-5.2H9.2V20H5a1 1 0 0 1-1-1z" /></Svg>
export const IconList = (p: P) => <Svg {...p}><path d="M9 7h11M9 12h11M9 17h11" /><circle cx="4.7" cy="7" r=".6" /><circle cx="4.7" cy="12" r=".6" /><circle cx="4.7" cy="17" r=".6" /></Svg>
export const IconChart = (p: P) => <Svg {...p}><path d="M5 19v-6M12 19V5M19 19v-9" /></Svg>
export const IconPlay = (p: P) => <Svg {...p} fill="currentColor" strokeWidth={1.2}><path d="M8.5 5.8v12.4a.5.5 0 0 0 .76.43l10.1-6.2a.5.5 0 0 0 0-.86L9.26 5.37a.5.5 0 0 0-.76.43z" /></Svg>
export const IconCheck = (p: P) => <Svg {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>
export const IconPlus = (p: P) => <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>
export const IconMinus = (p: P) => <Svg {...p}><path d="M5 12h14" /></Svg>
export const IconClose = (p: P) => <Svg {...p}><path d="m6 6 12 12M18 6 6 18" /></Svg>
export const IconBack = (p: P) => <Svg {...p}><path d="m14.5 6-6 6 6 6" /></Svg>
export const IconNext = (p: P) => <Svg {...p}><path d="m9.5 6 6 6-6 6" /></Svg>
export const IconTimer = (p: P) => <Svg {...p}><circle cx="12" cy="13.2" r="7.2" /><path d="M12 9.4v4l2.6 1.5M9.6 3.5h4.8" /></Svg>
export const IconBolt = (p: P) => <Svg {...p}><path d="M13 3.5 5.5 13.2H11L10.2 20.5 18.5 10.4H13z" /></Svg>
export const IconInfo = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.6" /><path d="M12 11v5.2" /><circle cx="12" cy="7.9" r=".5" fill="currentColor" /></Svg>
export const IconDownload = (p: P) => <Svg {...p}><path d="M12 4.5v10M7.5 10.5 12 15l4.5-4.5M5 19.5h14" /></Svg>
export const IconUpload = (p: P) => <Svg {...p}><path d="M12 15.5v-10M7.5 9.5 12 5l4.5 4.5M5 19.5h14" /></Svg>
export const IconTarget = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.2" /><circle cx="12" cy="12" r="4.2" /><circle cx="12" cy="12" r=".6" fill="currentColor" /></Svg>

/** Піктограми груп м'язів: жим (від стіни), тяга (до тіла), ноги, кор. */
const GROUP_ICON: Record<Group, (p: P) => ReactNode> = {
  push: (p) => <Svg {...p}><path d="M4.5 12H15M11 7.2l4.8 4.8-4.8 4.8M19.5 5v14" /></Svg>,
  pull: (p) => <Svg {...p}><path d="M19.5 12H9M13 7.2 8.2 12l4.8 4.8M4.5 5v14" /></Svg>,
  legs: (p) => <Svg {...p}><path d="M10 4v7.5L8 20M14 4v7.5l2 8.5M7.5 4h9" /></Svg>,
  core: (p) => <Svg {...p}><circle cx="12" cy="12" r="8.2" /><path d="M8.5 12h7M12 8.5v7" /></Svg>,
}
export const GroupIcon = ({ group, size }: { group: Group; size?: number }) => GROUP_ICON[group]({ size })
