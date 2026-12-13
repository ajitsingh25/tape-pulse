import { useState, useEffect } from 'react'
import { api } from '../api'
import type { DebtResponse } from '../types'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  CartesianGrid,
} from 'recharts'
import {
  DollarSign,
  ShieldAlert,
  HelpCircle,
  Calendar,
  ChevronDown,
} from 'lucide-react'

export function UsDebtPage() {
  const [data, setData] = useState<DebtResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [chartMode, setChartMode] = useState<'Debt' | 'Daily Change' | 'Monthly Deficit'>('Debt')
  const [elapsed, setElapsed] = useState(0)
  const [openFaq, setOpenFaq] = useState<number | null>(null)

  const fetchData = async () => {
    try {
      const res = await api.getUsDebt()
      setData(res)
      setError(null)
    } catch (e: any) {
      setError(e.message || 'Failed to load US Debt data')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
    const timer = setInterval(() => setElapsed((prev) => prev + 1), 1000)
    return () => clearInterval(timer)
  }, [])

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-96 text-[var(--text-muted)]">
        <DollarSign className="w-6 h-6 animate-spin mr-2" /> Loading US National Debt Tracker...
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="p-6 bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl text-[var(--danger)]">
        <ShieldAlert className="w-6 h-6 inline mr-2" /> {error}
      </div>
    )
  }

  const liveDebt = (data?.live_debt_usd || 0) + (data?.debt_per_second || 0) * elapsed
  const liveSpending = (data?.fy_spending_usd || 0) + (data?.spending_per_second || 0) * elapsed

  const formatFullDollars = (val: number) => `$${Math.floor(val).toLocaleString('en-US')}`
  const formatPerSec = (val: number) => `+$${Math.round(val).toLocaleString('en-US')}/s`

  const faqs = [
    {
      q: 'How are US National Debt live estimates calculated?',
      a: 'The counter starts from the latest official Treasury \'Debt to the Penny\' print and adds elapsed time at the rate implied by the last two daily statements. Fiscal-year outlays and monthly deficits come from the Monthly Treasury Statement, so every figure on this page is sourced from Treasury data.',
    },
    {
      q: 'What is the statutory Debt Ceiling and what happens when reached?',
      a: 'The debt ceiling is the statutory limit on the amount of national debt the US Treasury can incur. When reached, the Treasury employs "extraordinary measures" to prevent default until Congress votes to suspend or raise the limit.',
    },
    {
      q: 'How does the Treasury Daily Statement work?',
      a: 'The Daily Treasury Statement (DTS) summarizes the US Government\'s daily cash and debt operations, providing public accountability for federal receipts, outlays, and borrowing updates.',
    },
  ]

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6 shadow-sm relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-[var(--accent)] opacity-5 rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--accent)] mb-1">
              <DollarSign className="w-4 h-4" /> US Fiscal Monitor
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
              United States Debt Tracker Live
            </h1>
            <p className="text-sm text-[var(--text-muted)] mt-1">
              Real-time accrual tracking based on official Treasury Department reports & daily statements.
            </p>
          </div>
          <div className="flex items-center gap-2 bg-[var(--bg-elevated)] px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
            <span className="w-2 h-2 rounded-full bg-[var(--accent-bright)] animate-pulse" />
            Live Ticking Active
          </div>
        </div>
      </div>

      {/* Two Top KPI Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Debt KPI */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6 relative overflow-hidden">
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
            US National Debt
          </div>
          <div className="font-mono-num tabular-nums text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
            {formatFullDollars(liveDebt)}
          </div>
          <div className="flex items-center justify-between mt-4 text-xs text-[var(--text-muted)] border-t border-[var(--border-subtle)] pt-3">
            <span>Reported: <strong className="text-[var(--text-primary)]">{data?.reported_debt_t != null ? `$${data.reported_debt_t.toFixed(2)}T` : '--'}</strong></span>
            <span className="text-[var(--danger)] font-medium tabular-nums">{data?.debt_per_second != null ? formatPerSec(data.debt_per_second) : 'rate unavailable'}</span>
          </div>
        </div>

        {/* Spending KPI */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6 relative overflow-hidden">
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Gov Spending (Fiscal Year)
          </div>
          <div className="font-mono-num tabular-nums text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
            {formatFullDollars(liveSpending)}
          </div>
          <div className="flex items-center justify-between mt-4 text-xs text-[var(--text-muted)] border-t border-[var(--border-subtle)] pt-3">
            <span>Reported: <strong className="text-[var(--text-primary)]">{data?.reported_spending_b != null ? `$${data.reported_spending_b.toFixed(2)}B` : '--'}</strong></span>
            <span className="text-[var(--accent)] font-medium tabular-nums">{data?.spending_per_second != null ? formatPerSec(data.spending_per_second) : 'MTS total'}</span>
          </div>
        </div>
      </div>

      {/* Two-Column Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-6">
        {/* Left: Chart Card */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
              <div>
                <h2 className="text-lg font-bold text-[var(--text-primary)]">Historical Debt & Deficit Trajectory</h2>
                <div className="flex items-center gap-4 text-xs text-[var(--text-muted)] mt-1">
                  {data?.past_year_change_t != null && (
                    <span>Past year <strong className="text-[var(--text-primary)]">+${data.past_year_change_t}T</strong></span>
                  )}
                  <span>Latest reports <strong className="text-[var(--text-primary)]">{data?.reports?.length ?? 0}</strong></span>
                </div>
              </div>

              {/* Mode Pills */}
              <div className="flex items-center bg-[var(--bg-elevated)] p-1 rounded-xl border border-[var(--border-subtle)]">
                {(['Debt', 'Daily Change', 'Monthly Deficit'] as const).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => setChartMode(mode)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                      chartMode === mode
                        ? 'bg-[var(--accent)] text-[#09120d] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="h-[300px] w-full mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.history_series || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                <XAxis dataKey="year" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} />
                <Tooltip
                  contentStyle={{ background: 'var(--bg-card)', borderColor: 'var(--border-subtle)', borderRadius: 8 }}
                  labelStyle={{ color: 'var(--text-primary)' }}
                />
                {chartMode === 'Debt' && data?.debt_ceiling_t && (
                  <ReferenceLine
                    y={data.debt_ceiling_t}
                    stroke="var(--danger)"
                    strokeDasharray="4 4"
                    label={{ value: 'Debt Ceiling', fill: 'var(--danger)', fontSize: 11, position: 'top' }}
                  />
                )}
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey={
                    chartMode === 'Debt'
                      ? 'debt_t'
                      : chartMode === 'Daily Change'
                      ? 'daily_change_b'
                      : 'deficit_b'
                  }
                  stroke="var(--accent)"
                  fill="var(--accent-pill)"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right: Latest Treasury Reports Table */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Calendar className="w-5 h-5 text-[var(--accent)]" /> Latest Treasury Reports
            </h2>
            <span className="text-xs text-[var(--text-muted)]">Daily Statements</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Reported</th>
                  <th className="py-3 px-3">Estimate</th>
                  <th className="py-3 px-3 text-right">Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-xs font-mono">
                {data?.reports?.map((rep, idx) => {
                  const isPos = (rep.daily_change_b || 0) >= 0
                  return (
                    <tr key={idx} className="hover:bg-[var(--bg-elevated)] transition-colors">
                      <td className="py-3 px-3 font-medium text-[var(--text-primary)]">{rep.report_date}</td>
                      <td className="py-3 px-3 text-[var(--text-muted)]">
                        {rep.reported_debt_t ? `$${rep.reported_debt_t.toFixed(2)}T` : 'Pending'}
                      </td>
                      <td className="py-3 px-3 text-[var(--text-primary)]">${rep.estimate_debt_t.toFixed(2)}T</td>
                      <td
                        className={`py-3 px-3 text-right font-bold ${
                          isPos ? 'text-[var(--danger)]' : 'text-emerald-500'
                        }`}
                      >
                        {isPos ? '+' : ''}${rep.daily_change_b}B
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Bottom FAQ Accordion */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)] mb-4 flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-[var(--accent)]" /> Frequently Asked Questions
        </h2>
        <div className="space-y-3">
          {faqs.map((faq, idx) => {
            const isOpen = openFaq === idx
            return (
              <div
                key={idx}
                className="border border-[var(--border-subtle)] rounded-xl overflow-hidden transition-colors"
              >
                <button
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between p-4 text-left font-medium text-sm text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-[var(--text-muted)] transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-4 pb-4 text-xs text-[var(--text-muted)] leading-relaxed border-t border-[var(--border-subtle)] pt-3">
                    {faq.a}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
