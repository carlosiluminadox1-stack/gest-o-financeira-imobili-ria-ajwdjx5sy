import React, { useEffect, useMemo, useState } from 'react'
import { FileText, History, RefreshCw, ChevronDown, ChevronUp, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { ImportacoesExtratoService, TransacaoService } from '@/services/imobService'
import { ImportacaoExtrato, Transacao } from '@/types'
import { formatMoedaPtBr } from '@/lib/extrato/types'

interface HistoricoImportacoesProps {
  itens?: ImportacaoExtrato[]
  loading?: boolean
  onRefresh?: () => void
  onOpenImportar?: () => void
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  Conciliado: {
    label: 'Conciliado',
    cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  },
  AguardandoConferencia: {
    label: 'Aguardando conferência',
    cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  },
  Divergente: {
    label: 'Divergente',
    cls: 'bg-red-500/15 text-red-400 border-red-500/30',
  },
}

const formatarData = (iso?: string) => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

const formatarPeriodo = (i: ImportacaoExtrato) => {
  if (!i.periodo_inicio && !i.periodo_fim) return i.meses_referencia || '—'
  const ini = i.periodo_inicio
    ? new Date(i.periodo_inicio + 'T12:00:00Z').toLocaleDateString('pt-BR')
    : '…'
  const fim = i.periodo_fim
    ? new Date(i.periodo_fim + 'T12:00:00Z').toLocaleDateString('pt-BR')
    : '…'
  return `${ini} — ${fim}`
}

const formatarValor = (v: number | null | undefined) => (v == null ? '—' : formatMoedaPtBr(v))

export const HistoricoImportacoes: React.FC<HistoricoImportacoesProps> = ({
  itens,
  loading: loadingProp,
  onRefresh,
  onOpenImportar,
}) => {
  const [importacoesInternas, setImportacoesInternas] = useState<ImportacaoExtrato[]>([])
  const [loadingInterno, setLoadingInterno] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [expandidaId, setExpandidaId] = useState<string | null>(null)
  const [lancamentos, setLancamentos] = useState<Record<string, Transacao[]>>({})
  const [carregandoLanc, setCarregandoLanc] = useState<string | null>(null)

  const controlado = Array.isArray(itens)
  const importacoes = controlado ? (itens as ImportacaoExtrato[]) : importacoesInternas
  const loading = controlado ? Boolean(loadingProp) : loadingInterno

  const carregar = async () => {
    if (controlado) {
      onRefresh?.()
      return
    }
    setLoadingInterno(true)
    try {
      setImportacoesInternas(await ImportacoesExtratoService.getAll())
    } catch (e) {
      console.error(e)
      toast.error('Erro ao carregar o histórico de importações.')
    } finally {
      setLoadingInterno(false)
    }
  }

  useEffect(() => {
    if (!controlado) carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filtradas = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    if (!term) return importacoes
    return importacoes.filter(
      (i) =>
        (i.nome_arquivo || '').toLowerCase().includes(term) ||
        (i.conta || '').toLowerCase().includes(term) ||
        (i.banco || '').toLowerCase().includes(term) ||
        (i.meses_referencia || '').toLowerCase().includes(term),
    )
  }, [importacoes, searchTerm])

  const alternarExpandir = async (imp: ImportacaoExtrato) => {
    if (expandidaId === imp.id) {
      setExpandidaId(null)
      return
    }
    setExpandidaId(imp.id)
    if (lancamentos[imp.id]) return
    setCarregandoLanc(imp.id)
    try {
      const todas = await Promise.all(
        (imp.transacoes_ids || []).map((id) => TransacaoService.getOne(id).catch(() => null)),
      )
      setLancamentos((prev) => ({
        ...prev,
        [imp.id]: todas.filter((t): t is Transacao => t != null),
      }))
    } finally {
      setCarregandoLanc(null)
    }
  }

  return (
    <div className="space-y-4" aria-label="Histórico de Importações">
      {/* Cabeçalho */}
      <div className="bg-[#121722] border border-[#232A3B] rounded-2xl p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 shadow-md">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#E63946]/15 border border-[#E63946]/30 flex items-center justify-center text-[#E63946] shrink-0">
            <History className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">Histórico de Importações</h3>
            <p className="text-xs text-slate-400">
              Cada importação de extrato com sua conciliação bancária e duplicidades tratadas.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Input
            type="text"
            placeholder="Buscar por arquivo, conta ou mês..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            aria-label="Buscar no histórico de importações"
            className="bg-[#0B0E14] border-[#232A3B] text-xs text-slate-100 placeholder:text-slate-500 h-9 w-full md:w-64"
          />
          {onOpenImportar && (
            <Button
              type="button"
              size="sm"
              onClick={onOpenImportar}
              className="bg-[#E63946] hover:bg-[#D62839] text-white font-bold text-xs h-9 px-3 rounded-xl gap-1.5"
            >
              <FileText className="w-3.5 h-3.5" />
              Importar Extrato
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={carregar}
            disabled={loading}
            aria-label="Atualizar histórico"
            className="bg-[#0B0E14] border-[#232A3B] text-slate-300 hover:text-white text-xs h-9 px-3 rounded-xl gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </div>
      </div>

      {/* Tabela */}
      <div className="bg-[#121722] border border-[#232A3B] rounded-2xl shadow-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#232A3B] bg-[#0E121B] text-slate-400 font-semibold uppercase tracking-wider">
                <th className="py-3.5 px-4">Arquivo</th>
                <th className="py-3.5 px-4">Conta / Banco</th>
                <th className="py-3.5 px-4">Período</th>
                <th className="py-3.5 px-4">Importado em</th>
                <th className="py-3.5 px-4 text-center">Movimentações</th>
                <th className="py-3.5 px-4 text-right">Entradas</th>
                <th className="py-3.5 px-4 text-right">Saídas</th>
                <th className="py-3.5 px-4 text-right">Diferença</th>
                <th className="py-3.5 px-4 text-center">Status</th>
                <th className="py-3.5 px-4 text-center">Lançamentos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232A3B]">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-500">
                    <Loader2 className="w-5 h-5 animate-spin inline-block mr-2" />
                    Carregando histórico...
                  </td>
                </tr>
              ) : filtradas.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-500">
                    Nenhuma importação registrada ainda. Importe um extrato para começar.
                  </td>
                </tr>
              ) : (
                filtradas.map((imp) => {
                  const badge = STATUS_BADGE[imp.status] || STATUS_BADGE.Divergente
                  const expandida = expandidaId === imp.id
                  const divAbs = imp.diferenca != null ? Math.abs(imp.diferenca) : null
                  return (
                    <React.Fragment key={imp.id}>
                      <tr
                        onClick={() => alternarExpandir(imp)}
                        className="cursor-pointer transition-colors hover:bg-[#1A2234]/50"
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            <span className="text-slate-200 font-medium" title={imp.nome_arquivo}>
                              {imp.nome_arquivo || '—'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-300">
                          {imp.conta || '—'}
                          {imp.banco ? (
                            <span className="text-slate-500"> · {imp.banco}</span>
                          ) : null}
                        </td>
                        <td className="py-3 px-4 text-slate-300">{formatarPeriodo(imp)}</td>
                        <td className="py-3 px-4 text-slate-300">{formatarData(imp.created)}</td>
                        <td className="py-3 px-4 text-center">
                          <span className="text-slate-200 font-bold">{imp.qtd_importadas}</span>
                          <span className="text-slate-500"> / {imp.qtd_movimentacoes}</span>
                          {imp.qtd_duplicados > 0 && (
                            <div className="text-[10px] text-amber-400">
                              {imp.qtd_duplicados} duplicada(s)
                            </div>
                          )}
                          {imp.qtd_conferencia > 0 && (
                            <div className="text-[10px] text-amber-400">
                              {imp.qtd_conferencia} em conferência
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right text-emerald-400">
                          {formatarValor(imp.total_entradas)}
                        </td>
                        <td className="py-3 px-4 text-right text-red-400">
                          {formatarValor(imp.total_saidas)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <span
                            className={
                              divAbs != null && divAbs >= 0.005
                                ? 'text-red-400 font-bold'
                                : 'text-emerald-400'
                            }
                          >
                            {formatarValor(imp.diferenca)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <Badge className={`${badge.cls} border text-[10px]`}>{badge.label}</Badge>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              alternarExpandir(imp)
                            }}
                            aria-label={`Visualizar lançamentos de ${imp.nome_arquivo || 'importação'}`}
                            aria-expanded={expandida}
                            className="text-slate-300 hover:text-white hover:bg-[#1A2234] text-xs h-8 px-2 gap-1"
                          >
                            {expandida ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                            Ver
                          </Button>
                        </td>
                      </tr>
                      {expandida && (
                        <tr>
                          <td colSpan={10} className="bg-[#0B0E14] px-4 py-4">
                            {carregandoLanc === imp.id ? (
                              <div className="text-slate-400 text-xs flex items-center gap-2">
                                <Loader2 className="w-4 h-4 animate-spin" /> Carregando lançamentos
                                vinculados...
                              </div>
                            ) : (lancamentos[imp.id] || []).length === 0 ? (
                              <div className="text-slate-500 text-xs">
                                Nenhum lançamento vinculado encontrado (podem ter sido excluídos).
                              </div>
                            ) : (
                              <>
                                {imp.divergencias ? (
                                  <p className="text-xs text-amber-300 mb-3">
                                    <strong>Divergências:</strong> {imp.divergencias}
                                  </p>
                                ) : null}
                                <div className="border border-[#232A3B] rounded-xl overflow-hidden">
                                  <table className="w-full text-left text-xs">
                                    <thead className="bg-[#0E121B] text-slate-400 uppercase tracking-wider">
                                      <tr>
                                        <th className="py-2 px-3">Data</th>
                                        <th className="py-2 px-3">Descrição</th>
                                        <th className="py-2 px-3">Categoria</th>
                                        <th className="py-2 px-3 text-center">Tipo</th>
                                        <th className="py-2 px-3 text-right">Valor</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[#232A3B]">
                                      {lancamentos[imp.id].map((t) => (
                                        <tr key={t.id}>
                                          <td className="py-2 px-3 text-slate-300">
                                            {t.data
                                              ? new Date(t.data).toLocaleDateString('pt-BR')
                                              : '—'}
                                          </td>
                                          <td className="py-2 px-3 text-slate-200">
                                            {t.descricao}
                                          </td>
                                          <td className="py-2 px-3 text-slate-400 capitalize">
                                            {t.categoria || '—'}
                                          </td>
                                          <td className="py-2 px-3 text-center">
                                            {t.tipo === 'entrada' ? (
                                              <span className="text-emerald-400">Entrada</span>
                                            ) : (
                                              <span className="text-red-400">Saída</span>
                                            )}
                                          </td>
                                          <td
                                            className={`py-2 px-3 text-right font-bold ${
                                              t.tipo === 'entrada'
                                                ? 'text-emerald-400'
                                                : 'text-red-400'
                                            }`}
                                          >
                                            {formatMoedaPtBr(t.valor)}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
