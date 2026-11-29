import type { ReactNode, SVGProps } from 'react'

/** Єдиний набір ліній: 24×24, штрих 1.8. Малюється currentColor. */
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
export const IconGear = (p: P) => <Svg {...p}><path d="M5 7h9M18 7h1M5 17h1M10 17h9" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></Svg>
export const IconPlay = (p: P) => <Svg {...p} fill="currentColor" strokeWidth={1.2}><path d="M8.5 5.8v12.4a.5.5 0 0 0 .76.43l10.1-6.2a.5.5 0 0 0 0-.86L9.26 5.37a.5.5 0 0 0-.76.43z" /></Svg>
export const IconPause = (p: P) => <Svg {...p}><path d="M9 6v12M15 6v12" /></Svg>
export const IconCheck = (p: P) => <Svg {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>
export const IconPlus = (p: P) => <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>
export const IconMinus = (p: P) => <Svg {...p}><path d="M5 12h14" /></Svg>
export const IconClose = (p: P) => <Svg {...p}><path d="m6 6 12 12M18 6 6 18" /></Svg>
export const IconBack = (p: P) => <Svg {...p}><path d="m14.5 6-6 6 6 6" /></Svg>
export const IconNext = (p: P) => <Svg {...p}><path d="m9.5 6 6 6-6 6" /></Svg>
export const IconUp = (p: P) => <Svg {...p}><path d="m6 14.5 6-6 6 6" /></Svg>
export const IconDown = (p: P) => <Svg {...p}><path d="m6 9.5 6 6 6-6" /></Svg>
export const IconAlert = (p: P) => <Svg {...p}><path d="M12 4.5 21 19.5H3z" /><path d="M12 10v4" /><circle cx="12" cy="16.8" r=".5" fill="currentColor" /></Svg>
export const IconDownload = (p: P) => <Svg {...p}><path d="M12 4.5v10M7.5 10.5 12 15l4.5-4.5M5 19.5h14" /></Svg>
export const IconUpload = (p: P) => <Svg {...p}><path d="M12 15.5v-10M7.5 9.5 12 5l4.5 4.5M5 19.5h14" /></Svg>
export const IconTarget = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.2" /><circle cx="12" cy="12" r="4.2" /><circle cx="12" cy="12" r=".6" fill="currentColor" /></Svg>
export const IconDumbbell = (p: P) => <Svg {...p}><ellipse cx="12" cy="12" rx="9" ry="4.6" /><ellipse cx="12" cy="12" rx="6" ry="2.2" /></Svg>
