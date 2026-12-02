import * as React from 'react'
import { cn } from '@/lib/utils'
import type { Tone } from '@/lib/tone'
import { motion } from 'framer-motion'

// Types
interface ChartDataPoint {
  label: string
  value: number
  color?: string
  tooltipLabel?: string
}

interface BaseChartProps {
  data: ChartDataPoint[]
  height?: number
  showLegend?: boolean
  showValues?: boolean
  animate?: boolean
  className?: string
  valueFormatter?: (value: number) => string
}

// Categorical palette — fixed order, theme-aware (see design.css --chart-*).
const chartColors = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
  'var(--chart-7)',
  'var(--chart-8)',
]

const defaultFormat = (value: number) => value.toLocaleString()

/** "Nice" axis scale: round steps (1/2/5 × 10ⁿ) covering [min, max]. */
const niceScale = (min: number, max: number, targetTicks = 4) => {
  const span = max - min || Math.abs(max) || 1
  const roughStep = span / targetTicks
  const magnitude = 10 ** Math.floor(Math.log10(roughStep))
  const residual = roughStep / magnitude
  const step =
    (residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10) * magnitude
  const lo = Math.floor(min / step) * step
  const hi = Math.max(Math.ceil(max / step) * step, lo + step)
  const ticks: number[] = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toPrecision(12)))
  return { lo, hi, ticks }
}

const compactNumber = (value: number) => {
  const abs = Math.abs(value)
  const trim = (n: number) => n.toFixed(1).replace(/\.0$/, '')
  if (abs >= 1_000_000_000) return trim(value / 1_000_000_000) + 'B'
  if (abs >= 1_000_000) return trim(value / 1_000_000) + 'M'
  if (abs >= 1_000) return trim(value / 1_000) + 'K'
  return trim(value)
}

const useElementWidth = (fallback = 400) => {
  // Callback ref so the observer follows the element even when it is swapped
  // (e.g. empty placeholder -> real chart once data arrives).
  const [el, setEl] = React.useState<HTMLDivElement | null>(null)
  const [width, setWidth] = React.useState(fallback)

  React.useEffect(() => {
    if (!el) return
    const update = () => {
      if (el.clientWidth > 0) setWidth(el.clientWidth)
    }
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [el])

  return [setEl, width] as const
}

// Bar Chart
interface BarChartProps extends BaseChartProps {
  horizontal?: boolean
  barWidth?: number
  gap?: number
}

export const BarChart = ({
  data,
  height = 300,
  horizontal = false,
  showValues = true,
  showLegend = true,
  animate = true,
  className,
  valueFormatter,
}: BarChartProps) => {
  const maxValue = Math.max(...data.map((d) => d.value), 0)
  const safeMaxValue = maxValue > 0 ? maxValue : 1
  const total = data.reduce((sum, d) => sum + Math.max(d.value, 0), 0)
  const coloredData = data.map((d, i) => ({
    ...d,
    color: d.color || chartColors[i % chartColors.length],
  }))
  const formatValue = valueFormatter ?? defaultFormat

  if (horizontal) {
    return (
      <div className={cn('space-y-1', className)}>
        {coloredData.map((item, index) => {
          const share = total > 0 && !valueFormatter ? Math.round((item.value / total) * 100) : null
          return (
            <div
              key={item.label}
              className="group rounded-lg px-2 py-2 transition-colors hover:bg-muted/50"
              title={`${item.tooltipLabel || item.label}: ${formatValue(item.value)}`}
            >
              <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="chart-swatch" style={{ backgroundColor: item.color }} />
                  <span className="truncate font-medium text-foreground">{item.label}</span>
                </span>
                {showValues && (
                  <span className="shrink-0 tabular-nums">
                    <span className="font-semibold text-foreground">{formatValue(item.value)}</span>
                    {share !== null && (
                      <span className="ml-1.5 text-xs text-muted-foreground">{share}%</span>
                    )}
                  </span>
                )}
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <motion.div
                  className="h-full rounded-full"
                  style={{ backgroundColor: item.color }}
                  initial={animate ? { width: 0 } : undefined}
                  animate={{ width: `${Math.max((item.value / safeMaxValue) * 100, item.value > 0 ? 2 : 0)}%` }}
                  transition={{ duration: 0.8, delay: index * 0.06, ease: [0.22, 0.8, 0.24, 1] }}
                />
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  const { hi, ticks } = niceScale(0, safeMaxValue)

  return (
    <div className={cn('flex flex-col', className)} style={{ height }}>
      <div className="relative flex-1">
        <div className="pointer-events-none absolute inset-0 flex flex-col-reverse justify-between">
          {ticks.map((tick, i) => (
            <span
              key={tick}
              className={cn('block w-full border-t', i === 0 ? 'border-border' : 'border-border/50')}
            />
          ))}
        </div>
        <div className="absolute inset-0 flex items-end gap-2 px-1">
          {coloredData.map((item, index) => (
            <div
              key={item.label}
              className="group relative flex h-full flex-1 flex-col items-center justify-end"
              title={`${item.tooltipLabel || item.label}: ${formatValue(item.value)}`}
            >
              {showValues && (
                <span className="mb-1 text-xs font-semibold tabular-nums text-foreground">
                  {formatValue(item.value)}
                </span>
              )}
              <motion.div
                className="w-full max-w-12 min-h-[3px] rounded-t transition-[filter] group-hover:brightness-110"
                style={{ backgroundColor: item.color }}
                initial={animate ? { height: 0 } : undefined}
                animate={{ height: `${(item.value / hi) * 100}%` }}
                transition={{ duration: 0.8, delay: index * 0.06, ease: [0.22, 0.8, 0.24, 1] }}
              />
            </div>
          ))}
        </div>
      </div>
      {showLegend && (
        <div className="flex gap-2 px-1 pt-2">
          {coloredData.map((item) => (
            <div
              key={item.label}
              className="flex-1 truncate text-center text-xs text-muted-foreground"
              title={item.tooltipLabel || item.label}
            >
              {item.label}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

interface GroupedBarSeries {
  key: string
  label: string
  color: string
}

interface GroupedBarDatum {
  label: string
  tooltipLabel?: string
  values: Record<string, number>
}

interface GroupedBarChartProps {
  data: GroupedBarDatum[]
  series: GroupedBarSeries[]
  height?: number
  animate?: boolean
  className?: string
  valueFormatter?: (value: number) => string
  variant?: 'default' | 'analytics'
}

export const GroupedBarChart = ({
  data,
  series,
  height = 300,
  animate = true,
  className,
  valueFormatter,
  variant = 'default',
}: GroupedBarChartProps) => {
  const maxValue = Math.max(
    ...data.flatMap((d) => series.map((s) => d.values[s.key] ?? 0)),
    0
  )
  const safeMaxValue = maxValue > 0 ? maxValue : 1
  const formatValue = (value: number) =>
    valueFormatter ? valueFormatter(value) : value.toLocaleString()

  if (variant === 'analytics') {
    const roughStep = safeMaxValue / 4
    const magnitude = 10 ** Math.floor(Math.log10(roughStep))
    const residual = roughStep / magnitude
    const stepMultiplier = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10
    const step = stepMultiplier * magnitude
    const scaleMax = Math.ceil(safeMaxValue / step) * step
    const tickCount = Math.round(scaleMax / step) + 1
    const ticks = Array.from({ length: tickCount }, (_, index) => scaleMax - step * index)
    const chartMinWidth = Math.max(560, data.length * 52)

    return (
      <div className={cn('flex flex-col gap-4', className)}>
        <div className="flex flex-wrap items-center gap-2">
          {series.map((item) => (
            <div
              key={item.key}
              className="flex items-center gap-2 rounded-full border border-border/70 bg-muted/30 px-3 py-1.5 text-xs font-medium text-foreground"
            >
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              {item.label}
            </div>
          ))}
        </div>

        <div className="overflow-x-auto pb-1">
          <div
            className="flex flex-col"
            style={{ height, minWidth: chartMinWidth }}
          >
            <div className="flex min-h-0 flex-1">
              <div className="flex w-12 shrink-0 flex-col justify-between pb-px pr-3 text-right text-[10px] tabular-nums text-muted-foreground sm:text-xs">
                {ticks.map((tick) => (
                  <span key={tick}>{formatValue(tick)}</span>
                ))}
              </div>

              <div className="relative min-w-0 flex-1 border-b border-l border-border/80">
                <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                  {ticks.map((tick) => (
                    <span
                      key={tick}
                      className="block w-full border-t border-dashed border-border/60 first:border-solid"
                    />
                  ))}
                </div>

                <div className="absolute inset-0 flex items-end gap-1 px-2 sm:gap-2 sm:px-3">
                  {data.map((item, index) => (
                    <div
                      key={item.label}
                      tabIndex={0}
                      className="group relative flex h-full min-w-0 flex-1 items-end justify-center gap-0.5 rounded-t-md outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
                      aria-label={item.tooltipLabel || item.label}
                    >
                      <div
                        className={cn(
                          'pointer-events-none absolute top-3 z-30 w-max min-w-40 rounded-lg border border-border/80 bg-popover/95 p-3 text-popover-foreground opacity-0 shadow-xl backdrop-blur-sm transition-all duration-150 group-hover:-translate-y-1 group-hover:opacity-100 group-focus:-translate-y-1 group-focus:opacity-100',
                          index === 0
                            ? 'left-0'
                            : index === data.length - 1
                              ? 'right-0'
                              : 'left-1/2 -translate-x-1/2 group-hover:-translate-x-1/2 group-focus:-translate-x-1/2'
                        )}
                      >
                        <div className="mb-2 text-xs font-semibold">
                          {item.tooltipLabel || item.label}
                        </div>
                        <div className="space-y-1.5">
                          {series.map((entry) => (
                            <div
                              key={entry.key}
                              className="flex items-center justify-between gap-5 text-xs"
                            >
                              <span className="flex items-center gap-2 text-muted-foreground">
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{ backgroundColor: entry.color }}
                                />
                                {entry.label}
                              </span>
                              <span className="font-semibold tabular-nums">
                                {formatValue(item.values[entry.key] ?? 0)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {series.map((entry) => {
                        const value = item.values[entry.key] ?? 0
                        return (
                          <motion.div
                            key={entry.key}
                            className="relative min-h-[3px] w-full max-w-6 rounded-t transition-[filter] duration-200 group-hover:brightness-110"
                            style={{ backgroundColor: entry.color }}
                            initial={animate ? { height: 0, opacity: 0.5 } : undefined}
                            animate={{
                              height: `${(value / scaleMax) * 100}%`,
                              opacity: 1,
                            }}
                            transition={{
                              duration: 0.65,
                              delay: index * 0.04,
                              ease: 'easeOut',
                            }}
                          />
                        )
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 gap-1 pl-12 pt-2 sm:gap-2">
              {data.map((item) => (
                <div
                  key={item.label}
                  className="min-w-0 flex-1 truncate text-center text-[10px] font-medium text-muted-foreground sm:text-xs"
                  title={item.tooltipLabel || item.label}
                >
                  {item.label}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {series.map((s) => (
          <div key={s.key} className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span
              className="h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: s.color }}
            />
            {s.label}
          </div>
        ))}
      </div>

      <div className="flex flex-col" style={{ height }}>
        <div className="flex flex-1 items-end gap-1 border-b border-border pb-0 sm:gap-2">
          {data.map((item, index) => (
            <div
              key={item.label}
              className="flex flex-1 items-end justify-center gap-[2px] sm:gap-1"
            >
              {series.map((s) => {
                const value = item.values[s.key] ?? 0
                return (
                  <motion.div
                    key={s.key}
                    className="w-full min-h-[2px] rounded-t-sm"
                    style={{ backgroundColor: s.color }}
                    title={`${item.tooltipLabel || item.label} — ${s.label}: ${formatValue(value)}`}
                    initial={animate ? { height: 0 } : undefined}
                    animate={{ height: `${(value / safeMaxValue) * 100}%` }}
                    transition={{
                      duration: 0.6,
                      delay: index * 0.04,
                      ease: 'easeOut',
                    }}
                  />
                )
              })}
            </div>
          ))}
        </div>

        <div className="flex gap-1 pt-2 sm:gap-2">
          {data.map((item) => (
            <div
              key={item.label}
              className="flex-1 truncate text-center text-[10px] text-muted-foreground sm:text-xs"
              title={item.tooltipLabel || item.label}
            >
              {item.label}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// Donut/Pie Chart
interface DonutChartProps extends BaseChartProps {
  donut?: boolean
  strokeWidth?: number
  size?: number
  centerLabel?: string
  centerValue?: string | number
}

export const DonutChart = ({
  data,
  donut = true,
  strokeWidth,
  size = 200,
  centerLabel,
  centerValue,
  showLegend = true,
  animate = true,
  className,
  valueFormatter,
}: DonutChartProps) => {
  const [active, setActive] = React.useState<number | null>(null)
  const ring = strokeWidth ?? Math.round(size * 0.14)
  const total = data.reduce((sum, d) => sum + Math.max(d.value, 0), 0)
  const formatValue = valueFormatter ?? defaultFormat
  const coloredData = data.map((d, i) => ({
    ...d,
    color: d.color || chartColors[i % chartColors.length],
    share: total > 0 ? Math.max(d.value, 0) / total : 0,
  }))
  const nonZero = coloredData.filter((d) => d.share > 0).length

  const radius = (size - ring - 12) / 2
  const circumference = 2 * Math.PI * radius
  // 2px surface gap between neighbouring segments
  const gap = nonZero > 1 ? 3 : 0

  const percent = (share: number) => {
    const p = share * 100
    return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`
  }

  let cursor = 0
  const segments = coloredData.map((item, index) => {
    const length = item.share * circumference
    const start = cursor
    cursor += length
    return { ...item, index, start, length }
  })

  const activeItem = active !== null ? coloredData[active] : null
  const shownValue = activeItem
    ? formatValue(activeItem.value)
    : centerValue !== undefined
      ? typeof centerValue === 'number'
        ? centerValue.toLocaleString()
        : centerValue
      : undefined
  const shownLabel = activeItem ? `${activeItem.label} · ${percent(activeItem.share)}` : centerLabel

  return (
    <div
      className={cn(
        'flex w-full flex-col items-center gap-6 sm:flex-row sm:justify-center',
        className
      )}
    >
      <div
        className="relative shrink-0"
        style={{ width: size, height: size }}
        onPointerLeave={() => setActive(null)}
      >
        <svg width={size} height={size} className="-rotate-90 overflow-visible">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="hsl(var(--muted))"
            strokeWidth={ring}
            strokeDasharray={total > 0 ? undefined : '4 6'}
          />
          {total > 0 &&
            segments.map((seg) => {
              if (seg.length <= 0) return null
              const visible = Math.max(seg.length - gap, 1)
              const isActive = active === seg.index
              return (
                <motion.circle
                  key={seg.label}
                  className="donut-seg cursor-pointer"
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={isActive ? ring + 8 : ring}
                  strokeDasharray={`${visible} ${circumference}`}
                  strokeDashoffset={-(seg.start + gap / 2)}
                  opacity={active === null || isActive ? 1 : 0.35}
                  onPointerEnter={() => setActive(seg.index)}
                  onClick={() => setActive(isActive ? null : seg.index)}
                  initial={animate ? { strokeDasharray: `0 ${circumference}` } : undefined}
                  animate={{ strokeDasharray: `${visible} ${circumference}` }}
                  transition={{ duration: 0.9, delay: 0.15 + seg.index * 0.12, ease: [0.22, 0.8, 0.24, 1] }}
                >
                  <title>{`${seg.label}: ${formatValue(seg.value)} (${percent(seg.share)})`}</title>
                </motion.circle>
              )
            })}
        </svg>
        {donut && (shownValue !== undefined || shownLabel) && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
            {shownValue !== undefined && (
              <span className="max-w-full truncate text-xl font-bold tabular-nums text-foreground sm:text-2xl">
                {shownValue}
              </span>
            )}
            {shownLabel && (
              <span className="max-w-full truncate text-xs text-muted-foreground">{shownLabel}</span>
            )}
          </div>
        )}
      </div>
      {showLegend && (
        <div className="flex w-full min-w-0 max-w-xs flex-col gap-1 sm:w-auto sm:min-w-[180px]">
          {coloredData.map((item, index) => (
            <div
              key={item.label}
              className={cn(
                'donut-legend-row flex cursor-default items-center gap-2.5 rounded-lg px-2.5 py-1.5',
                active === index && 'bg-muted/70',
                active !== null && active !== index && 'opacity-50'
              )}
              onPointerEnter={() => setActive(index)}
              onPointerLeave={() => setActive(null)}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
              <span className="min-w-0 truncate text-sm text-muted-foreground">{item.label}</span>
              <span className="ml-auto pl-3 text-sm font-semibold tabular-nums text-foreground">
                {formatValue(item.value)}
              </span>
              <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">
                {total > 0 ? percent(item.share) : '–'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// Line Chart
interface LineChartProps extends BaseChartProps {
  curved?: boolean
  showDots?: boolean
  showArea?: boolean
  gridLines?: boolean
  startFromZero?: boolean
  /** Formatter for y-axis ticks; defaults to compact numbers (1.2M). */
  axisFormatter?: (value: number) => string
}

export const LineChart = ({
  data,
  height = 200,
  curved = true,
  showDots = true,
  showArea = true,
  showLegend = true,
  gridLines = true,
  startFromZero = false,
  animate = true,
  className,
  valueFormatter,
  axisFormatter = compactNumber,
}: LineChartProps) => {
  const [containerRef, width] = useElementWidth()
  const [hover, setHover] = React.useState<number | null>(null)
  const uid = React.useId().replace(/:/g, '')

  if (!data || data.length === 0) {
    return <div ref={containerRef} className={cn('w-full', className)} style={{ height }} />
  }

  const formatValue = valueFormatter ?? defaultFormat
  const values = data.map((d) => d.value)
  const rawMax = Math.max(...values, 0)
  const rawMin = startFromZero ? Math.min(0, ...values) : Math.min(...values)
  const { lo, hi, ticks } = niceScale(rawMin, rawMax)
  const range = hi - lo || 1

  const axisWidth = Math.max(...ticks.map((tk) => axisFormatter(tk).length)) * 7 + 14
  const left = axisWidth
  const right = 14
  const top = 16
  const labelHeight = showLegend ? 28 : 6
  const chartWidth = Math.max(width - left - right, 1)
  const chartHeight = Math.max(height - top - labelHeight, 1)
  const baselineY = top + chartHeight
  const yOf = (v: number) => top + chartHeight - ((v - lo) / range) * chartHeight

  const points = data.map((d, i) => ({
    ...d,
    x: left + (data.length === 1 ? chartWidth / 2 : (i / (data.length - 1)) * chartWidth),
    y: yOf(d.value),
  }))

  const pathD = points
    .map((p, i) => {
      if (i === 0) return `M ${p.x} ${p.y}`
      if (curved) {
        const prev = points[i - 1]
        const cpx = (prev.x + p.x) / 2
        return `C ${cpx} ${prev.y}, ${cpx} ${p.y}, ${p.x} ${p.y}`
      }
      return `L ${p.x} ${p.y}`
    })
    .join(' ')
  const areaD = `${pathD} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`

  // Thin x labels so they never collide: walk the labelled points and keep a
  // label only if it clears the previous one; the last label always wins.
  // First/last labels are anchored start/end so they stay inside the plot.
  const lastIndex = points.length - 1
  const anchorOf = (i: number): 'start' | 'middle' | 'end' =>
    points.length === 1 ? 'middle' : i === 0 ? 'start' : i === lastIndex ? 'end' : 'middle'
  const extent = (i: number) => {
    const w = points[i].label.length * 6.6
    const x = points[i].x
    const anchor = anchorOf(i)
    return anchor === 'start' ? [x, x + w] : anchor === 'end' ? [x - w, x] : [x - w / 2, x + w / 2]
  }
  const clears = (prev: number, next: number) => extent(next)[0] - extent(prev)[1] >= 10
  const visibleLabels = new Set<number>()
  let prevShown = -1
  points.forEach((point, i) => {
    if (!point.label) return
    if (prevShown === -1 || clears(prevShown, i)) {
      visibleLabels.add(i)
      prevShown = i
    } else if (i === lastIndex) {
      visibleLabels.delete(prevShown)
      visibleLabels.add(i)
    }
  })
  const showLabel = (i: number) => visibleLabels.has(i)

  const denseDots = data.length > 12
  const peakIndex = values.indexOf(Math.max(...values))

  const handlePointer = (event: React.PointerEvent<SVGRectElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - rect.left
    const step = data.length > 1 ? chartWidth / (data.length - 1) : chartWidth
    const index = Math.round((x - (data.length > 1 ? 0 : chartWidth / 2)) / step)
    setHover(Math.min(Math.max(index, 0), data.length - 1))
  }

  const hovered = hover !== null ? points[hover] : null
  const tipLeft = hovered ? Math.min(Math.max(hovered.x, 80), width - 80) : 0

  return (
    <div ref={containerRef} className={cn('relative w-full select-none', className)}>
      <svg width={width} height={height} className="block overflow-visible">
        <defs>
          <linearGradient id={`area-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.28} />
            <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
          </linearGradient>
        </defs>

        {gridLines &&
          ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={left}
                x2={width - right}
                y1={yOf(tick)}
                y2={yOf(tick)}
                stroke="var(--chart-grid)"
                strokeWidth={1}
                opacity={tick === lo ? 1 : 0.6}
              />
              <text
                x={left - 10}
                y={yOf(tick)}
                dy="0.35em"
                textAnchor="end"
                fontSize={11}
                className="fill-muted-foreground tabular-nums"
              >
                {axisFormatter(tick)}
              </text>
            </g>
          ))}

        {showArea && (
          <motion.path
            d={areaD}
            fill={`url(#area-${uid})`}
            initial={animate ? { opacity: 0 } : undefined}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.8, delay: 0.5 }}
          />
        )}

        <motion.path
          d={pathD}
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={animate ? { pathLength: 0 } : undefined}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.4, ease: 'easeInOut' }}
        />

        {hovered && (
          <line
            x1={hovered.x}
            x2={hovered.x}
            y1={top}
            y2={baselineY}
            stroke="hsl(var(--muted-foreground))"
            strokeWidth={1}
            strokeDasharray="3 3"
            opacity={0.6}
          />
        )}

        {showDots &&
          points.map((point, i) => {
            const isHover = hover === i
            const isPeak = i === peakIndex && rawMax > 0
            if (denseDots && !isHover && !isPeak) return null
            return (
              <motion.circle
                key={i}
                cx={point.x}
                cy={point.y}
                r={isHover ? 6 : isPeak ? 4.5 : 3.5}
                fill={isHover || isPeak ? 'hsl(var(--primary))' : 'var(--chart-surface)'}
                stroke={isHover || isPeak ? 'var(--chart-surface)' : 'hsl(var(--primary))'}
                strokeWidth={2}
                initial={animate ? { scale: 0 } : undefined}
                animate={{ scale: 1 }}
                transition={{ duration: 0.25, delay: animate ? 0.9 + i * 0.04 : 0 }}
                style={{ transformOrigin: `${point.x}px ${point.y}px` }}
              />
            )
          })}

        {showLegend &&
          points.map((point, index) =>
            showLabel(index) ? (
              <text
                key={`${point.label}-${index}`}
                x={point.x}
                y={height - 8}
                textAnchor={anchorOf(index)}
                fontSize={11}
                className={cn(hover === index ? 'fill-foreground font-semibold' : 'fill-muted-foreground')}
              >
                {point.label}
              </text>
            ) : null
          )}

        <rect
          x={left}
          y={top}
          width={chartWidth}
          height={chartHeight}
          fill="transparent"
          style={{ touchAction: 'pan-y' }}
          onPointerMove={handlePointer}
          onPointerDown={handlePointer}
          onPointerLeave={(event) => {
            // On touch the tooltip stays after the finger lifts.
            if (event.pointerType === 'mouse') setHover(null)
          }}
        />
      </svg>

      {hovered && (
        <div
          className="chart-tip -translate-x-1/2"
          style={{ left: tipLeft, top: Math.max(hovered.y - 64, -8) }}
        >
          <div className="chart-tip-title">{hovered.tooltipLabel || hovered.label}</div>
          <div className="chart-tip-row">
            <span className="flex items-center gap-1.5">
              <span className="chart-swatch" style={{ backgroundColor: 'hsl(var(--primary))' }} />
            </span>
            <b>{formatValue(hovered.value)}</b>
          </div>
        </div>
      )}
    </div>
  )
}

// Stats Card
interface StatsCardProps {
  title: string
  value: string | number
  change?: number
  changeLabel?: string
  icon?: React.ReactNode
  trend?: 'up' | 'down' | 'neutral'
  className?: string
  /** Side-line / icon colour. Without it, cards in a row cycle through tones. */
  tone?: Tone
}

export const StatsCard = ({
  title,
  value,
  change,
  changeLabel = 'from last period',
  icon,
  trend = 'neutral',
  className,
  tone,
}: StatsCardProps) => {
  const trendColors = {
    up: 'text-green-600 dark:text-green-400',
    down: 'text-red-600 dark:text-red-400',
    neutral: 'text-muted-foreground',
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      data-tone={tone ?? ''}
      className={cn(
        'stat-card side-line side-line-lift p-4 sm:p-6 rounded-xl border border-border bg-card shadow-sm',
        className
      )}
    >
      <div className="flex items-start justify-between">
        <div className="space-y-2 min-w-0 flex-1">
          <p className="text-sm font-medium text-muted-foreground">{title}</p>
          <p className="text-xl sm:text-2xl lg:text-3xl font-bold text-foreground break-words">
            {typeof value === 'number' ? value.toLocaleString() : value}
          </p>
          {change !== undefined && (
            <div className={cn('flex items-center gap-1 text-sm', trendColors[trend])}>
              {trend === 'up' && '↑'}
              {trend === 'down' && '↓'}
              <span className="font-medium">
                {change > 0 ? '+' : ''}
                {change}%
              </span>
              <span className="text-muted-foreground">{changeLabel}</span>
            </div>
          )}
        </div>
        {icon && (
          <div className="stat-icon p-3 rounded-xl">{icon}</div>
        )}
      </div>
    </motion.div>
  )
}

// Mini Sparkline
interface SparklineProps {
  data: number[]
  width?: number
  height?: number
  color?: string
  className?: string
}

export const Sparkline = ({
  data,
  width = 80,
  height = 24,
  color = 'hsl(var(--primary))',
  className,
}: SparklineProps) => {
  const max = Math.max(...data)
  const min = Math.min(...data)
  const range = max - min || 1

  const points = data
    .map((value, i) => {
      const x = (i / (data.length - 1)) * width
      const y = height - ((value - min) / range) * height
      return `${x},${y}`
    })
    .join(' ')

  return (
    <svg width={width} height={height} className={className}>
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
