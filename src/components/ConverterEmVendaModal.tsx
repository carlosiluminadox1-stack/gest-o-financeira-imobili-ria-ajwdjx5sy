import React, { useState, useEffect, useMemo } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'
import {
  Transacao,
  Corretor,
  Configuracoes,
  TipoVenda,
  FormaPagamento,
  SituacaoRecebimento,
  VendaStatus,
} from '@/types'
import {
  VendaService,
  CorretorService,
  ConfigService,
  TransacaoService,
} from '@/services/imobService'
import { calcularDivisaoComissao, round2 } from '@/lib/comissaoCalculator'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import {
  Building2,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Plus,
  Trash2,
  X,
  Split,
  Percent,
  DollarSign,
  ArrowRight,
} from 'lucide-react'

export interface ConverterEmVendaModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  transacao: Transacao | null
  userId: string
  onSuccess: () => void
}

interface VendaPartForm {
  id: string
  titulo: string
  cliente: string
  tipo: TipoVenda
  competencia: string // YYYY-MM
  dataRecebimento: string // YYYY-MM-DD
  formaPagamento: FormaPagamento
  modoCalculo: '%_vgv' | 'valor_fixo'
  vgv: number | ''
  pctNegociacao: number | ''
  valorComissao: number
  situacaoRecebimento: SituacaoRecebimento
  valorRecebido: number | ''
  status: VendaStatus
  corretorPrincipal: string
  corretorSecundario: string
  showSecondCorretor: boolean
  captadores: string[]
  showSecondCaptador: boolean
  pctImobiliaria: number
  pctCorretor: number
  pctCaptador: number
  observacoes: string
}

export const ConverterEmVendaModal: React.FC<ConverterEmVendaModalProps> = ({
  open,
  onOpenChange,
  transacao,
  userId,
  onSuccess,
}) => {
  const [corretores, setCorretores] = useState<Corretor[]>([])
  const [config, setConfig] = useState<Configuracoes | null>(null)
  const [saving, setSaving] = useState(false)
  const [loadingInitial, setLoadingInitial] = useState(false)

  // Múltiplas partes (se o usuário quiser dividir a transação em 2 ou mais vendas)
  const [activePartIndex, setActivePartIndex] = useState(0)
  const [partes, setPartes] = useState<VendaPartForm[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})

  // Carregar dados de corretores e configuração de comissões
  useEffect(() => {
    if (!open) return
    let isMounted = true

    const fetchDeps = async () => {
      setLoadingInitial(true)
      try {
        const [cList, conf] = await Promise.all([
          CorretorService.getAll().catch(() => []),
          userId ? ConfigService.getForUser(userId).catch(() => null) : null,
        ])
        if (isMounted) {
          setCorretores(cList)
          setConfig(conf)
        }
      } catch (e) {
        console.error('Erro ao carregar dados auxiliares:', e)
      } finally {
        if (isMounted) setLoadingInitial(false)
      }
    }

    fetchDeps()
    return () => {
      isMounted = false
    }
  }, [open, userId])

  // Inicializar o formulário a partir da transação recebida
  useEffect(() => {
    if (!open || !transacao) return

    const valorTransacao = Number(transacao.valor) || 0

    // Data de competência da transação (ou da data da transação)
    let compStr = ''
    if (transacao.data_competencia) {
      const dt = new Date(transacao.data_competencia)
      if (!isNaN(dt.getTime())) {
        compStr = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
      }
    }
    if (!compStr) {
      const dt = new Date(transacao.data)
      if (!isNaN(dt.getTime())) {
        compStr = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
      } else {
        const now = new Date()
        compStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
      }
    }

    // Data de recebimento
    let dataRecStr = ''
    if (transacao.data) {
      try {
        dataRecStr = new Date(transacao.data).toISOString().split('T')[0]
      } catch {
        dataRecStr = new Date().toISOString().split('T')[0]
      }
    } else {
      dataRecStr = new Date().toISOString().split('T')[0]
    }

    const defaultPctImob = config?.percentual_imobiliaria ?? 50
    const defaultPctCorr = config?.percentual_corretor ?? 40
    const defaultPctCapt = config?.percentual_captador ?? 10
    const defaultPctComissaoPadrao = config?.percentual_comissao_padrao ?? 6

    const initialPart: VendaPartForm = {
      id: 'part_1',
      titulo: transacao.descricao || 'Comissão de Venda',
      cliente: '',
      tipo: 'venda',
      competencia: compStr,
      dataRecebimento: dataRecStr,
      formaPagamento: 'Centralizada',
      modoCalculo: '%_vgv',
      vgv: '',
      pctNegociacao: defaultPctComissaoPadrao,
      valorComissao: valorTransacao,
      situacaoRecebimento: 'Recebido',
      valorRecebido: valorTransacao,
      status: 'realizada',
      corretorPrincipal: '',
      corretorSecundario: '',
      showSecondCorretor: false,
      captadores: [],
      showSecondCaptador: false,
      pctImobiliaria: defaultPctImob,
      pctCorretor: defaultPctCorr,
      pctCaptador: defaultPctCapt,
      observacoes: transacao.observacoes || `Convertido da transação: ${transacao.descricao}`,
    }

    setPartes([initialPart])
    setActivePartIndex(0)
    setErrors({})
  }, [open, transacao, config])

  const currentPart = partes[activePartIndex] || partes[0]

  const totalTransacao = transacao ? Number(transacao.valor) || 0 : 0

  // Helper para obter o valor efetivamente recebido de uma parte
  const getValorRecebidoParte = (p: VendaPartForm): number => {
    if (p.situacaoRecebimento === 'Parcial') {
      return typeof p.valorRecebido === 'number' && !isNaN(p.valorRecebido) ? p.valorRecebido : 0
    }
    return Number(p.valorComissao) || 0
  }

  // Soma dos valores efetivamente recebidos de todas as partes (deve bater com a transação do extrato)
  const somaRecebidosPartes = useMemo(() => {
    return partes.reduce((acc, p) => acc + getValorRecebidoParte(p), 0)
  }, [partes])

  // Soma das comissões totais informadas (para exibição informativa)
  const somaComissoesPartes = useMemo(() => {
    return partes.reduce((acc, p) => acc + (Number(p.valorComissao) || 0), 0)
  }, [partes])

  // Diferença entre o que entrou no extrato e o que foi marcado como recebido
  const diferencaDivisao = Math.round((totalTransacao - somaRecebidosPartes) * 100) / 100
  const valorBate = Math.abs(diferencaDivisao) < 0.01

  // Atualizador de campo da parte atual
  const updateCurrentPart = (updates: Partial<VendaPartForm>) => {
    setPartes((prev) => {
      const next = [...prev]
      const current = next[activePartIndex]
      if (!current) return prev

      const merged = { ...current, ...updates }

      // Se a comissão foi alterada ou a situação de recebimento mudou:
      // Quando for 'Parcial', o valor recebido desta parte é registrado com o valor do extrato (ou valorRecebido manual).
      if (prev.length === 1 && updates.valorComissao !== undefined) {
        const novaComissao = Number(updates.valorComissao) || 0
        if (novaComissao > totalTransacao) {
          if (
            updates.situacaoRecebimento === undefined &&
            current.situacaoRecebimento !== 'Recebido'
          ) {
            merged.situacaoRecebimento = 'Parcial'
            if (
              merged.valorRecebido === '' ||
              merged.valorRecebido === current.valorComissao ||
              Number(merged.valorRecebido) > novaComissao
            ) {
              merged.valorRecebido = totalTransacao
            }
          }
        }
      }

      next[activePartIndex] = merged
      return next
    })
    // Limpar erros da parte ao editar
    setErrors((prev) => {
      const prefix = `p${activePartIndex}_`
      const nextErrs = { ...prev }
      Object.keys(updates).forEach((k) => {
        delete nextErrs[`${prefix}${k}`]
      })
      delete nextErrs.divisao
      return nextErrs
    })
  }

  // Divisão da comissão total (valores integrais sobre a comissão total acordada)
  const divisaoTotal = useMemo(() => {
    if (!currentPart) {
      return calcularDivisaoComissao({
        valorBase: 0,
        formaPagamento: 'Centralizada',
      })
    }

    const valorTotalComissao = Number(currentPart.valorComissao) || 0

    return calcularDivisaoComissao({
      valorBase: valorTotalComissao,
      formaPagamento: currentPart.formaPagamento,
      temCaptador: currentPart.pctCaptador > 0,
      numCaptadores: currentPart.captadores.length || (currentPart.pctCaptador > 0 ? 1 : 0),
      pctImobConfig: currentPart.pctImobiliaria,
      pctCorrConfig: currentPart.pctCorretor,
      pctCaptConfig: currentPart.pctCaptador,
      aliquotaImposto: 6,
    })
  }, [currentPart])

  // Divisão ao vivo da parte ativa:
  // Se for recebimento total (ou comissão total <= 0), calcula diretamente sobre o recebido/comissão.
  // Se for recebimento parcial (ou valorComissao > valorRecebido), TODAS as linhas da prévia
  // usam a MESMA base proporcional (fração = valorRecebido / valorComissao), escalando
  // exatamente os valores da divisão total para garantir consistência perfeita entre
  // Imobiliária, Corretor, Captador e Imposto 6%:
  // Centralizada: soma(imob + corretor + captador + imposto) = valorRecebido
  // Separada: soma(imobLiquido + corretor + captador + imposto) = valorRecebido
  const divisaoAoVivo = useMemo(() => {
    if (!currentPart) {
      return calcularDivisaoComissao({
        valorBase: 0,
        formaPagamento: 'Centralizada',
      })
    }

    const valorRecebidoEfetivo =
      currentPart.situacaoRecebimento === 'Recebido'
        ? currentPart.valorComissao
        : typeof currentPart.valorRecebido === 'number'
          ? currentPart.valorRecebido
          : 0

    const valorTotalComissao = Number(currentPart.valorComissao) || 0
    const ehParcial =
      currentPart.situacaoRecebimento === 'Parcial' ||
      (valorTotalComissao > 0 && valorRecebidoEfetivo < valorTotalComissao)

    // Se não for parcial ou comissão total inválida, calcula direto sobre a base recebida
    if (!ehParcial || valorTotalComissao <= 0) {
      return calcularDivisaoComissao({
        valorBase: valorRecebidoEfetivo,
        formaPagamento: currentPart.formaPagamento,
        temCaptador: currentPart.pctCaptador > 0,
        numCaptadores: currentPart.captadores.length || (currentPart.pctCaptador > 0 ? 1 : 0),
        pctImobConfig: currentPart.pctImobiliaria,
        pctCorrConfig: currentPart.pctCorretor,
        pctCaptConfig: currentPart.pctCaptador,
        aliquotaImposto: 6,
      })
    }

    // Proporção de recebimento nesta etapa (fração recebida da comissão total)
    const frac = valorRecebidoEfetivo / valorTotalComissao
    const tot = divisaoTotal

    return {
      ...tot,
      valorBase: valorRecebidoEfetivo,
      baseCalculoPartes: tot.baseCalculoPartes * frac,
      valorImposto: tot.valorImposto * frac,
      baseImposto: tot.baseImposto * frac,
      valorImobiliariaLiquido: tot.valorImobiliariaLiquido * frac,
      valorImobiliariaBruto: tot.valorImobiliariaBruto * frac,
      valorCorretor: tot.valorCorretor * frac,
      valorCaptadorTotal: tot.valorCaptadorTotal * frac,
      valorPorCaptador: tot.valorPorCaptador * frac,
    }
  }, [currentPart, divisaoTotal])

  const formatCurrency = (val: number) => {
    return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  }

  // Adicionar nova parte
  const handleAdicionarParte = () => {
    if (!currentPart) return
    const sobra = Math.max(0, diferencaDivisao)
    const valorSugerido =
      sobra > 0
        ? sobra
        : Math.max(0, (Number(currentPart.valorRecebido) || currentPart.valorComissao) / 2)

    const novaParte: VendaPartForm = {
      id: `part_${Date.now()}_${partes.length + 1}`,
      titulo: `${transacao?.descricao || 'Comissão de Venda'} (Parte ${partes.length + 1})`,
      cliente: '',
      tipo: currentPart.tipo,
      competencia: currentPart.competencia,
      dataRecebimento: currentPart.dataRecebimento,
      formaPagamento: currentPart.formaPagamento,
      modoCalculo: '%_vgv',
      vgv: '',
      pctNegociacao: currentPart.pctNegociacao,
      valorComissao: valorSugerido,
      situacaoRecebimento: 'Recebido',
      valorRecebido: valorSugerido,
      status: 'realizada',
      corretorPrincipal: '',
      corretorSecundario: '',
      showSecondCorretor: false,
      captadores: [],
      showSecondCaptador: false,
      pctImobiliaria: currentPart.pctImobiliaria,
      pctCorretor: currentPart.pctCorretor,
      pctCaptador: currentPart.pctCaptador,
      observacoes: currentPart.observacoes,
    }

    setPartes((prev) => [...prev, novaParte])
    setActivePartIndex(partes.length)
  }

  // Remover uma parte
  const handleRemoverParte = (idx: number) => {
    if (partes.length <= 1) return
    setPartes((prev) => prev.filter((_, i) => i !== idx))
    setActivePartIndex((prev) => (prev >= idx ? Math.max(0, prev - 1) : prev))
  }

  // Validação completa antes do salvamento
  const validateAll = (): boolean => {
    const errs: Record<string, string> = {}
    let firstPartWithError = -1

    if (!valorBate) {
      errs.divisao = `A soma dos valores recebidos (${formatCurrency(somaRecebidosPartes)}) deve ser igual ao valor da transação do extrato (${formatCurrency(totalTransacao)}). Diferença: ${formatCurrency(diferencaDivisao)}`
    }

    partes.forEach((p, idx) => {
      const prefix = `p${idx}_`
      let hasPartError = false

      if (!p.titulo || !p.titulo.trim()) {
        errs[`${prefix}titulo`] = 'Descrição do imóvel é obrigatória'
        hasPartError = true
      }
      if (!p.corretorPrincipal || !p.corretorPrincipal.trim()) {
        errs[`${prefix}corretorPrincipal`] = 'Selecione o corretor responsável'
        hasPartError = true
      }
      if (!p.competencia || !p.competencia.trim()) {
        errs[`${prefix}competencia`] = 'Informe o mês de competência'
        hasPartError = true
      }
      if (typeof p.valorComissao !== 'number' || isNaN(p.valorComissao) || p.valorComissao <= 0) {
        errs[`${prefix}valorComissao`] = 'Valor da comissão deve ser maior que zero'
        hasPartError = true
      }

      // Se modo % sobre VGV, exigir VGV > 0 e % > 0
      if (p.modoCalculo === '%_vgv') {
        const vgvNum = Number(p.vgv)
        const pctNum = Number(p.pctNegociacao)
        if (!p.vgv || isNaN(vgvNum) || vgvNum <= 0) {
          errs[`${prefix}vgv`] = 'No cálculo por %, informe o VGV maior que zero'
          hasPartError = true
        }
        if (!p.pctNegociacao || isNaN(pctNum) || pctNum <= 0) {
          errs[`${prefix}pctNegociacao`] = 'Informe a % da negociação maior que zero'
          hasPartError = true
        }
      }

      // Se situação Parcial, validar 0 < valorRecebido <= valorComissao
      if (p.situacaoRecebimento === 'Parcial') {
        const recNum = Number(p.valorRecebido)
        if (p.valorRecebido === '' || isNaN(recNum) || recNum <= 0) {
          errs[`${prefix}valorRecebido`] = 'Informe o valor recebido maior que zero'
          hasPartError = true
        } else if (recNum > p.valorComissao) {
          errs[`${prefix}valorRecebido`] =
            'Valor recebido não pode ser maior que o valor da comissão'
          hasPartError = true
        }
      }

      if (hasPartError && firstPartWithError === -1) {
        firstPartWithError = idx
      }
    })

    setErrors(errs)
    if (Object.keys(errs).length > 0) {
      if (firstPartWithError !== -1 && firstPartWithError !== activePartIndex) {
        setActivePartIndex(firstPartWithError)
      }
      const firstMsg = Object.values(errs)[0]
      toast.error(firstMsg)
      return false
    }
    return true
  }

  // Confirmação e Execução da Conversão com Proteção de Atomicidade
  const handleConfirmarConversao = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validateAll() || !transacao) return

    setSaving(true)
    const criadasIds: string[] = []

    try {
      // 1. Criar cada uma das vendas e seus lançamentos financeiros
      for (const p of partes) {
        const [anoComp, mesComp] = p.competencia.split('-')
        const dataCompetenciaIso = new Date(
          Date.UTC(Number(anoComp), Number(mesComp) - 1, 1, 12, 0, 0),
        ).toISOString()

        const dataRecebimentoIso = p.dataRecebimento
          ? new Date(p.dataRecebimento + 'T12:00:00.000Z').toISOString()
          : dataCompetenciaIso

        const finalVgv = round2(
          p.modoCalculo === '%_vgv' ? Number(p.vgv) : p.vgv ? Number(p.vgv) : 0,
        )
        const finalPct = p.modoCalculo === '%_vgv' ? Number(p.pctNegociacao) : 0
        const finalComissao = round2(Number(p.valorComissao))

        // Se o valor da comissão for maior que o valor recebido, ou se foi selecionado 'Parcial', definir como Parcial
        const situacaoFinal: SituacaoRecebimento =
          p.situacaoRecebimento === 'Parcial' ||
          (p.valorRecebido !== '' && Number(p.valorRecebido) < finalComissao)
            ? 'Parcial'
            : 'Recebido'

        const finalRecebido = round2(
          situacaoFinal === 'Parcial'
            ? Number(p.valorRecebido !== '' ? p.valorRecebido : totalTransacao)
            : finalComissao,
        )

        const finalCaptadores = p.captadores.filter((c) => Boolean(c && c.trim()))

        const createdVenda = await VendaService.create({
          titulo_imovel: p.titulo.trim(),
          cliente: p.cliente.trim(),
          corretor: p.corretorPrincipal.trim(),
          captador: finalCaptadores.length > 0 ? finalCaptadores[0] : undefined,
          captadores: finalCaptadores.length > 0 ? finalCaptadores : undefined,
          valor_vgv: finalVgv,
          percentual_comissao: finalPct,
          valor_comissao: finalComissao,
          tipo_venda: p.tipo,
          data_recebimento: dataRecebimentoIso,
          is_valor_fixo: p.modoCalculo === 'valor_fixo',
          pct_imobiliaria: p.pctImobiliaria,
          pct_corretor: p.pctCorretor,
          pct_captador: p.pctCaptador,
          forma_pagamento: p.formaPagamento,
          situacao_recebimento: situacaoFinal,
          valor_recebido: finalRecebido,
          data_venda: dataCompetenciaIso,
          status: p.status || 'realizada',
          userId: userId || transacao.user,
        })

        criadasIds.push(createdVenda.id)
      }

      // 2. Agora que todas as vendas foram criadas com sucesso, excluir a transação bruta de extrato
      // Desta forma, a transação original nunca é perdida se a criação de alguma venda falhar
      await TransacaoService.delete(transacao.id)

      toast.success(
        partes.length === 1
          ? 'Transação convertida em Venda com sucesso! A transação original foi substituída.'
          : `${partes.length} vendas criadas com sucesso! A transação original foi substituída.`,
      )

      onOpenChange(false)
      onSuccess()
    } catch (err: unknown) {
      console.error('Erro na conversão em venda:', err)
      const userMessage =
        getErrorMessage(err) ||
        'Erro ao converter transação em venda. Verifique os dados informados.'

      // Se criou alguma venda parcial antes de falhar, alertar o usuário
      if (criadasIds.length > 0) {
        toast.error(
          `Erro durante a conversão: ${userMessage}. Atenção: algumas partes foram criadas antes da falha. A transação original foi preservada.`,
        )
      } else {
        toast.error(userMessage)
      }
    } finally {
      setSaving(false)
    }
  }

  if (!transacao) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[#121722] border-[#232A3B] text-slate-100 w-[calc(100vw-1.5rem)] sm:w-[94vw] max-w-3xl max-h-[92vh] flex flex-col p-0 shadow-2xl rounded-2xl overflow-hidden">
        {/* Header Fixo */}
        <DialogHeader className="p-4 sm:p-5 pb-3 sm:pb-4 border-b border-[#232A3B]/80 bg-[#121722] shrink-0 text-left">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <Building2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-sm sm:text-base font-black text-white tracking-wider uppercase truncate">
                  CONVERTER EM VENDA
                </DialogTitle>
              </div>
            </div>
            <span className="text-xs sm:text-sm font-extrabold text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-full border border-emerald-500/25 shrink-0 tabular-nums">
              {formatCurrency(totalTransacao)}
            </span>
          </div>
          <DialogDescription className="text-[11px] sm:text-xs text-slate-400 mt-1 leading-relaxed">
            Transforme esta transação de entrada em uma venda completa com VGV, corretores,
            captadores e repasses automáticos. A transação bruta original será substituída.
          </DialogDescription>
        </DialogHeader>

        {loadingInitial ? (
          <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#E63946]" />
            <span className="text-xs">Carregando dados...</span>
          </div>
        ) : (
          <form
            onSubmit={handleConfirmarConversao}
            className="flex-1 min-h-0 flex flex-col overflow-hidden"
          >
            {/* Corpo Rolável */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
              {/* Bloco de Contexto da Transação Original */}
              <div className="p-3.5 rounded-xl bg-[#0B0E14] border border-[#232A3B] text-xs space-y-1.5 overflow-hidden">
                <div className="flex items-center justify-between text-slate-400 gap-2">
                  <span className="font-semibold text-slate-300 shrink-0">
                    Transação Bruta do Extrato:
                  </span>
                  <span className="font-bold text-emerald-400 tabular-nums shrink-0">
                    {formatCurrency(totalTransacao)}
                  </span>
                </div>
                <p
                  className="text-slate-200 text-xs leading-relaxed break-words font-medium"
                  title={transacao.descricao}
                >
                  {transacao.descricao}
                </p>
                <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 border-t border-[#232A3B]/50">
                  <span className="shrink-0">
                    Data: {new Date(transacao.data).toLocaleDateString('pt-BR')}
                  </span>
                  {transacao.observacoes && (
                    <span className="break-words min-w-0">Obs: {transacao.observacoes}</span>
                  )}
                </div>
              </div>

              {/* Controle de Divisão em Múltiplas Vendas */}
              <div className="p-3 rounded-xl bg-[#171C28] border border-[#232A3B] space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Split className="w-4 h-4 text-amber-400 shrink-0" />
                    <div>
                      <span className="text-xs font-bold text-white block">
                        Dividir em múltiplas vendas?
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Útil quando o banco soma mais de uma comissão na mesma linha do extrato.
                      </span>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAdicionarParte}
                    className="bg-[#0B0E14] border-[#232A3B] hover:bg-[#1A2234] text-xs text-amber-300 hover:text-white h-8 px-2.5 gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar Outra Venda</span>
                  </Button>
                </div>

                {/* Abas/Pílulas de Partes quando houver mais de 1 */}
                {partes.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#232A3B]/60">
                    {partes.map((p, idx) => {
                      const isActive = idx === activePartIndex
                      const partHasError = Object.keys(errors).some((k) => k.startsWith(`p${idx}_`))
                      const valRec = getValorRecebidoParte(p)
                      return (
                        <div
                          key={p.id}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all border ${
                            isActive
                              ? 'bg-[#E63946] text-white border-[#E63946]'
                              : partHasError
                                ? 'bg-[#0B0E14] text-red-300 border-red-500/70 hover:border-red-400'
                                : 'bg-[#0B0E14] text-slate-300 border-[#232A3B] hover:border-slate-500'
                          }`}
                          onClick={() => setActivePartIndex(idx)}
                        >
                          {partHasError && !isActive && (
                            <AlertCircle className="w-3 h-3 text-red-400 inline" />
                          )}
                          <span>Venda {idx + 1}</span>
                          <span className="opacity-80 tabular-nums">
                            (Rec: {formatCurrency(valRec)})
                          </span>
                          {partes.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleRemoverParte(idx)
                              }}
                              className="ml-1 text-slate-400 hover:text-white hover:bg-black/20 rounded p-0.5"
                              title="Remover esta parte"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Indicador de Balanço do Valor Recebido vs Transação do Extrato */}
                <div
                  className={`flex flex-col sm:flex-row sm:items-center justify-between text-xs px-2.5 py-1.5 rounded-lg border gap-1 sm:gap-2 ${
                    valorBate
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-red-500/10 border-red-500/30 text-red-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {valorBate ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    )}
                    <span className="truncate">
                      {partes.length > 1 ? 'Soma dos recebimentos: ' : 'Valor recebido: '}
                      <strong>{formatCurrency(somaRecebidosPartes)}</strong> de{' '}
                      <strong>{formatCurrency(totalTransacao)}</strong>
                      {somaComissoesPartes > totalTransacao && (
                        <span className="text-slate-400 font-normal ml-1">
                          (Comissão total: {formatCurrency(somaComissoesPartes)})
                        </span>
                      )}
                    </span>
                  </div>
                  {!valorBate && (
                    <span className="font-bold tabular-nums shrink-0">
                      {diferencaDivisao > 0
                        ? `Falta receber: ${formatCurrency(diferencaDivisao)}`
                        : `Passou do extrato: ${formatCurrency(Math.abs(diferencaDivisao))}`}
                    </span>
                  )}
                </div>
              </div>

              {/* FORMULÁRIO DA PARTE SELECIONADA */}
              {currentPart && (
                <div className="space-y-4 pt-1">
                  {partes.length > 1 && (
                    <div className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                      <span>Editando Dados da Venda {activePartIndex + 1}:</span>
                    </div>
                  )}

                  {/* Linha 1: TIPO e COMPETÊNCIA */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                        TIPO *
                      </label>
                      <select
                        value={currentPart.tipo}
                        onChange={(e) => updateCurrentPart({ tipo: e.target.value as TipoVenda })}
                        className="w-full bg-[#0B0E14] border border-[#232A3B] text-slate-100 text-xs rounded-lg h-10 px-3 outline-none focus:border-[#E63946]"
                      >
                        <option value="venda">Comissão de Venda</option>
                        <option value="locacao">Comissão de locação</option>
                        <option value="administracao">Comissão de Administração</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                        COMPETÊNCIA *
                      </label>
                      <div className="relative">
                        <Input
                          type="month"
                          value={currentPart.competencia}
                          onChange={(e) => updateCurrentPart({ competencia: e.target.value })}
                          className={`w-full bg-[#0B0E14] text-slate-100 text-xs rounded-lg h-10 px-3 pr-8 outline-none focus:border-[#E63946] ${
                            errors[`p${activePartIndex}_competencia`]
                              ? 'border-red-500'
                              : 'border-[#232A3B]'
                          }`}
                        />
                        <Calendar className="w-4 h-4 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                      {errors[`p${activePartIndex}_competencia`] && (
                        <p className="text-[10px] text-red-400 mt-1">
                          {errors[`p${activePartIndex}_competencia`]}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Linha 2: DATA DE RECEBIMENTO e CLIENTE */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                        DATA DE RECEBIMENTO
                      </label>
                      <div className="relative">
                        <Input
                          type="date"
                          value={currentPart.dataRecebimento}
                          onChange={(e) => updateCurrentPart({ dataRecebimento: e.target.value })}
                          className="w-full bg-[#0B0E14] border-[#232A3B] text-slate-100 text-xs rounded-lg h-10 px-3 pr-8 outline-none focus:border-[#E63946]"
                        />
                        <Calendar className="w-4 h-4 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                        CLIENTE COMPRADOR
                      </label>
                      <Input
                        type="text"
                        placeholder="Nome do cliente"
                        value={currentPart.cliente}
                        onChange={(e) => updateCurrentPart({ cliente: e.target.value })}
                        className="bg-[#0B0E14] border-[#232A3B] text-xs h-10 text-slate-100 placeholder:text-slate-600"
                      />
                    </div>
                  </div>

                  {/* Linha 3: DESCRIÇÃO (IMÓVEL) */}
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                      DESCRIÇÃO (IMÓVEL) *
                    </label>
                    <Input
                      type="text"
                      placeholder="Ex: Apartamento Bela Vista ou descrição da venda"
                      value={currentPart.titulo}
                      onChange={(e) => updateCurrentPart({ titulo: e.target.value })}
                      className={`bg-[#0B0E14] text-xs h-10 text-slate-100 placeholder:text-slate-600 ${
                        errors[`p${activePartIndex}_titulo`] ? 'border-red-500' : 'border-[#232A3B]'
                      }`}
                    />
                    {errors[`p${activePartIndex}_titulo`] && (
                      <p className="text-[10px] text-red-400 mt-1">
                        {errors[`p${activePartIndex}_titulo`]}
                      </p>
                    )}
                  </div>

                  {/* Bloco: O VALOR RECEBIDO É INTEGRAL OU PARCIAL? */}
                  <div className="p-3.5 rounded-xl bg-[#0B0E14]/70 border border-[#232A3B] space-y-2">
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      O VALOR RECEBIDO NO EXTRATO É:
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {/* Integral */}
                      <div
                        onClick={() => {
                          const parteRec =
                            partes.length === 1
                              ? totalTransacao
                              : currentPart.valorRecebido || totalTransacao
                          updateCurrentPart({
                            situacaoRecebimento: 'Recebido',
                            valorRecebido: parteRec,
                            valorComissao:
                              currentPart.situacaoRecebimento === 'Parcial' &&
                              currentPart.valorComissao > parteRec &&
                              currentPart.vgv
                                ? currentPart.valorComissao
                                : parteRec,
                          })
                        }}
                        className={`option-card p-3 rounded-xl cursor-pointer transition-all flex items-start gap-2.5 ${
                          currentPart.situacaoRecebimento === 'Recebido'
                            ? 'option-card-selected'
                            : ''
                        }`}
                      >
                        <input
                          type="radio"
                          name={`tipo_recebimento_${currentPart.id}`}
                          checked={currentPart.situacaoRecebimento === 'Recebido'}
                          onChange={() => {
                            const parteRec =
                              partes.length === 1
                                ? totalTransacao
                                : currentPart.valorRecebido || totalTransacao
                            updateCurrentPart({
                              situacaoRecebimento: 'Recebido',
                              valorRecebido: parteRec,
                              valorComissao:
                                currentPart.situacaoRecebimento === 'Parcial' &&
                                currentPart.valorComissao > parteRec &&
                                currentPart.vgv
                                  ? currentPart.valorComissao
                                  : parteRec,
                            })
                          }}
                          className="mt-0.5 accent-[#E63946] cursor-pointer"
                        />
                        <div>
                          <span className="option-card-title text-xs font-bold block">
                            Integral
                          </span>
                          <span className="option-card-desc text-[10px] leading-tight block mt-0.5">
                            O extrato quitou toda a comissão desta venda (
                            {formatCurrency(
                              partes.length === 1
                                ? totalTransacao
                                : Number(currentPart.valorRecebido) || totalTransacao,
                            )}
                            ).
                          </span>
                        </div>
                      </div>

                      {/* Parcial */}
                      <div
                        onClick={() => {
                          const vgvVal = Number(currentPart.vgv) || 0
                          const pctVal = Number(currentPart.pctNegociacao) || 6
                          const calcFromVgv = vgvVal > 0 ? (vgvVal * pctVal) / 100 : 0
                          const parteRec =
                            partes.length === 1
                              ? totalTransacao
                              : currentPart.valorRecebido || totalTransacao
                          const novaComissao =
                            currentPart.valorComissao > parteRec
                              ? currentPart.valorComissao
                              : calcFromVgv > 0
                                ? calcFromVgv
                                : ''

                          updateCurrentPart({
                            situacaoRecebimento: 'Parcial',
                            valorRecebido: parteRec,
                            valorComissao: novaComissao as any,
                          })
                        }}
                        className={`option-card p-3 rounded-xl cursor-pointer transition-all flex items-start gap-2.5 ${
                          currentPart.situacaoRecebimento === 'Parcial'
                            ? 'option-card-selected'
                            : ''
                        }`}
                      >
                        <input
                          type="radio"
                          name={`tipo_recebimento_${currentPart.id}`}
                          checked={currentPart.situacaoRecebimento === 'Parcial'}
                          onChange={() => {
                            const vgvVal = Number(currentPart.vgv) || 0
                            const pctVal = Number(currentPart.pctNegociacao) || 6
                            const calcFromVgv = vgvVal > 0 ? (vgvVal * pctVal) / 100 : 0
                            const parteRec =
                              partes.length === 1
                                ? totalTransacao
                                : currentPart.valorRecebido || totalTransacao
                            const novaComissao =
                              currentPart.valorComissao > parteRec
                                ? currentPart.valorComissao
                                : calcFromVgv > 0
                                  ? calcFromVgv
                                  : ''

                            updateCurrentPart({
                              situacaoRecebimento: 'Parcial',
                              valorRecebido: parteRec,
                              valorComissao: novaComissao as any,
                            })
                          }}
                          className="mt-0.5 accent-amber-500 cursor-pointer"
                        />
                        <div>
                          <span className="option-card-title option-card-title-amber text-xs font-bold block">
                            Parcial
                          </span>
                          <span className="option-card-desc text-[10px] leading-tight block mt-0.5">
                            O extrato (
                            {formatCurrency(
                              partes.length === 1
                                ? totalTransacao
                                : Number(currentPart.valorRecebido) || totalTransacao,
                            )}
                            ) é apenas parte da comissão total.
                          </span>
                        </div>
                      </div>
                    </div>

                    {currentPart.situacaoRecebimento === 'Parcial' && (
                      <div className="mt-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-center justify-between">
                        <span>
                          Valor recebido registrado:{' '}
                          <strong className="text-white font-bold">
                            {formatCurrency(totalTransacao)}
                          </strong>
                        </span>
                        {Number(currentPart.valorComissao) > totalTransacao && (
                          <span>
                            Saldo pendente a receber:{' '}
                            <strong className="text-amber-400 font-bold">
                              {formatCurrency(Number(currentPart.valorComissao) - totalTransacao)}
                            </strong>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Bloco: FORMA DE PAGAMENTO DA COMISSÃO */}
                  <div className="p-3.5 rounded-xl bg-[#0B0E14]/70 border border-[#232A3B] space-y-2">
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      FORMA DE PAGAMENTO DA COMISSÃO
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {/* Opção Centralizada */}
                      <div
                        role="radio"
                        aria-checked={currentPart.formaPagamento === 'Centralizada'}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            updateCurrentPart({ formaPagamento: 'Centralizada' })
                          }
                        }}
                        onClick={() => updateCurrentPart({ formaPagamento: 'Centralizada' })}
                        className={`option-card p-3 rounded-xl cursor-pointer transition-all flex items-start gap-2.5 ${
                          currentPart.formaPagamento === 'Centralizada'
                            ? 'option-card-selected'
                            : ''
                        }`}
                      >
                        <input
                          type="radio"
                          name={`forma_pagamento_${currentPart.id}`}
                          checked={currentPart.formaPagamento === 'Centralizada'}
                          onChange={() => updateCurrentPart({ formaPagamento: 'Centralizada' })}
                          className="mt-0.5 accent-[#E63946] cursor-pointer"
                        />
                        <div>
                          <span className="option-card-title text-xs font-bold block">
                            Centralizada
                          </span>
                          <span className="option-card-desc text-[10px] leading-tight block mt-0.5">
                            Imobiliária recebe tudo (imposto 6% só sobre a parte imob; repasses
                            integrais)
                          </span>
                        </div>
                      </div>

                      {/* Opção Separada */}
                      <div
                        role="radio"
                        aria-checked={currentPart.formaPagamento === 'Separada'}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            updateCurrentPart({ formaPagamento: 'Separada' })
                          }
                        }}
                        onClick={() => updateCurrentPart({ formaPagamento: 'Separada' })}
                        className={`option-card p-3 rounded-xl cursor-pointer transition-all flex items-start gap-2.5 ${
                          currentPart.formaPagamento === 'Separada' ? 'option-card-selected' : ''
                        }`}
                      >
                        <input
                          type="radio"
                          name={`forma_pagamento_${currentPart.id}`}
                          checked={currentPart.formaPagamento === 'Separada'}
                          onChange={() => updateCurrentPart({ formaPagamento: 'Separada' })}
                          className="mt-0.5 accent-[#E63946] cursor-pointer"
                        />
                        <div>
                          <span className="option-card-title text-xs font-bold block">
                            Separada
                          </span>
                          <span className="option-card-desc text-[10px] leading-tight block mt-0.5">
                            Cada um recebe direto (6% só sobre parte da imobiliária)
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Seletor: % sobre VGV vs Valor Fixo */}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const vgvVal = Number(currentPart.vgv) || 0
                        const pctVal = Number(currentPart.pctNegociacao) || 6
                        const calcComissao =
                          vgvVal > 0 ? (vgvVal * pctVal) / 100 : currentPart.valorComissao
                        updateCurrentPart({
                          modoCalculo: '%_vgv',
                          valorComissao: calcComissao,
                        })
                      }}
                      className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${
                        currentPart.modoCalculo === '%_vgv'
                          ? 'bg-[#E63946] text-white shadow-md'
                          : 'bg-[#0B0E14] border border-[#232A3B] text-slate-400 hover:text-white'
                      }`}
                    >
                      <Percent className="w-3.5 h-3.5" />
                      <span>% sobre VGV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateCurrentPart({ modoCalculo: 'valor_fixo' })}
                      className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${
                        currentPart.modoCalculo === 'valor_fixo'
                          ? 'bg-[#E63946] text-white shadow-md'
                          : 'bg-[#0B0E14] border border-[#232A3B] text-slate-400 hover:text-white'
                      }`}
                    >
                      <DollarSign className="w-3.5 h-3.5" />
                      <span>Valor Fixo</span>
                    </button>
                  </div>

                  {/* VGV e Comissão Total */}
                  {currentPart.modoCalculo === '%_vgv' ? (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                          VALOR DO IMÓVEL (VGV) *
                        </label>
                        <Input
                          type="number"
                          step="0.01"
                          placeholder="Ex: 125000"
                          value={currentPart.vgv}
                          onChange={(e) => {
                            const vgvVal = e.target.value !== '' ? Number(e.target.value) : ''
                            const pctVal = Number(currentPart.pctNegociacao) || 0
                            const calculated =
                              typeof vgvVal === 'number' ? (vgvVal * pctVal) / 100 : 0
                            updateCurrentPart({
                              vgv: vgvVal,
                              valorComissao: calculated,
                              valorRecebido:
                                currentPart.situacaoRecebimento === 'Recebido'
                                  ? calculated
                                  : currentPart.valorRecebido !== ''
                                    ? currentPart.valorRecebido
                                    : totalTransacao,
                            })
                          }}
                          className={`bg-[#E9EEF9] text-[#0B0E14] font-bold text-sm h-10 ${
                            errors[`p${activePartIndex}_vgv`]
                              ? 'border-2 border-red-500'
                              : 'border-0'
                          } focus:ring-2 focus:ring-[#E63946]`}
                        />
                        {errors[`p${activePartIndex}_vgv`] ? (
                          <p className="text-[10px] text-red-400 mt-1">
                            {errors[`p${activePartIndex}_vgv`]}
                          </p>
                        ) : (
                          <p className="text-[10px] text-slate-400 mt-1">
                            Valor total do negócio / imóvel
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                            % DA NEGOCIAÇÃO *
                          </label>
                          <Input
                            type="number"
                            step="0.1"
                            placeholder="6"
                            value={currentPart.pctNegociacao}
                            onChange={(e) => {
                              const pctVal = e.target.value !== '' ? Number(e.target.value) : ''
                              const vgvVal = Number(currentPart.vgv) || 0
                              const calculated =
                                typeof pctVal === 'number' ? (vgvVal * pctVal) / 100 : 0
                              updateCurrentPart({
                                pctNegociacao: pctVal,
                                valorComissao: calculated,
                                valorRecebido:
                                  currentPart.situacaoRecebimento === 'Recebido'
                                    ? calculated
                                    : currentPart.valorRecebido !== ''
                                      ? currentPart.valorRecebido
                                      : totalTransacao,
                              })
                            }}
                            className={`bg-[#0B0E14] text-slate-100 font-bold text-xs h-10 ${
                              errors[`p${activePartIndex}_pctNegociacao`]
                                ? 'border-red-500'
                                : 'border-[#232A3B]'
                            }`}
                          />
                          {errors[`p${activePartIndex}_pctNegociacao`] && (
                            <p className="text-[10px] text-red-400 mt-1">
                              {errors[`p${activePartIndex}_pctNegociacao`]}
                            </p>
                          )}
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                            COMISSÃO TOTAL REAL (CALCULADA) *
                          </label>
                          <div className="bg-[#0B0E14] border border-[#232A3B] text-slate-100 font-black text-sm h-10 px-3 flex items-center justify-between rounded-lg">
                            <span>{formatCurrency(Number(currentPart.valorComissao) || 0)}</span>
                            {currentPart.situacaoRecebimento === 'Parcial' && (
                              <span className="text-[10px] font-semibold text-amber-400">
                                Total acordado
                              </span>
                            )}
                          </div>
                          {errors[`p${activePartIndex}_valorComissao`] && (
                            <p className="text-[10px] text-red-400 mt-1">
                              {errors[`p${activePartIndex}_valorComissao`]}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                            VALOR DO IMÓVEL (VGV - OPCIONAL)
                          </label>
                          <Input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={currentPart.vgv}
                            onChange={(e) =>
                              updateCurrentPart({
                                vgv: e.target.value ? Number(e.target.value) : '',
                              })
                            }
                            className="bg-[#0B0E14] text-slate-100 text-xs h-10 border-[#232A3B]"
                          />
                          <p className="text-[10px] text-slate-400 mt-1">Usado para metas</p>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                            COMISSÃO TOTAL REAL (VALOR FIXO) *
                          </label>
                          <Input
                            type="number"
                            step="0.01"
                            placeholder="Ex: 7500"
                            value={currentPart.valorComissao}
                            onChange={(e) => {
                              const val = e.target.value !== '' ? Number(e.target.value) : 0
                              updateCurrentPart({
                                valorComissao: val,
                                valorRecebido:
                                  currentPart.situacaoRecebimento === 'Recebido'
                                    ? val
                                    : currentPart.valorRecebido !== ''
                                      ? currentPart.valorRecebido
                                      : totalTransacao,
                              })
                            }}
                            className={`bg-[#E9EEF9] text-[#0B0E14] font-bold text-sm h-10 ${
                              errors[`p${activePartIndex}_valorComissao`]
                                ? 'border-2 border-red-500'
                                : 'border-0'
                            } focus:ring-2 focus:ring-[#E63946]`}
                          />
                          {errors[`p${activePartIndex}_valorComissao`] && (
                            <p className="text-[10px] text-red-400 mt-1">
                              {errors[`p${activePartIndex}_valorComissao`]}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* SEÇÃO DIVISÃO DA COMISSÃO */}
                  <div className="p-4 rounded-xl bg-[#0B0E14]/80 border border-[#232A3B] space-y-3">
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      DIVISÃO DA COMISSÃO
                    </label>

                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                          % IMOBILIÁRIA
                        </label>
                        <Input
                          type="number"
                          value={currentPart.pctImobiliaria}
                          onChange={(e) =>
                            updateCurrentPart({ pctImobiliaria: Number(e.target.value) })
                          }
                          className="bg-[#0B0E14] border-[#232A3B] text-slate-100 font-bold text-xs h-10 text-center"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                          % CORRETOR
                        </label>
                        <Input
                          type="number"
                          value={currentPart.pctCorretor}
                          onChange={(e) =>
                            updateCurrentPart({ pctCorretor: Number(e.target.value) })
                          }
                          className="bg-[#0B0E14] border-[#232A3B] text-slate-100 font-bold text-xs h-10 text-center"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                          % CAPTADOR
                        </label>
                        <Input
                          type="number"
                          value={currentPart.pctCaptador}
                          onChange={(e) =>
                            updateCurrentPart({ pctCaptador: Number(e.target.value) })
                          }
                          className="bg-[#0B0E14] border-[#232A3B] text-slate-100 font-bold text-xs h-10 text-center"
                        />
                      </div>
                    </div>

                    {/* Resumo da divisão em R$ (Calculada sobre a comissão total) */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          Divisão sobre a comissão TOTAL (
                          {formatCurrency(Number(currentPart.valorComissao) || 0)}):
                        </span>
                        <span className="text-[10px] text-slate-500">Imposto 6% só s/ Imob</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-[#232A3B]/60 text-xs">
                        <div>
                          <span className="text-[10px] text-slate-400 block font-medium">
                            Imobiliária Bruta:
                          </span>
                          <span className="font-bold text-emerald-300 block tabular-nums">
                            {formatCurrency(divisaoAoVivo.valorImobiliariaBruto)}
                          </span>
                          <span className="text-[9px] text-slate-500 block">
                            Líq: {formatCurrency(divisaoAoVivo.valorImobiliariaLiquido)}
                          </span>
                        </div>

                        <div>
                          <span className="text-[10px] text-slate-400 block font-medium">
                            Corretor ({currentPart.pctCorretor}%):
                          </span>
                          <span className="font-bold text-white block tabular-nums">
                            {formatCurrency(divisaoAoVivo.valorCorretor)}
                          </span>
                          <span className="text-[9px] text-emerald-400/80 block">Integral</span>
                        </div>

                        <div>
                          <span className="text-[10px] text-slate-400 block font-medium">
                            Captador ({currentPart.pctCaptador}%):
                          </span>
                          <span className="font-bold text-white block tabular-nums">
                            {formatCurrency(divisaoAoVivo.valorCaptadorTotal)}
                          </span>
                          <span className="text-[9px] text-emerald-400/80 block">Integral</span>
                        </div>

                        <div>
                          <span className="text-[10px] text-slate-400 block font-medium">
                            Imposto (6% Imob):
                          </span>
                          <span className="font-bold text-red-400 block tabular-nums">
                            {formatCurrency(divisaoAoVivo.valorImposto)}
                          </span>
                          <span className="text-[9px] text-slate-500 block">
                            6% de {formatCurrency(divisaoAoVivo.valorImobiliariaBruto)}
                          </span>
                        </div>
                      </div>

                      {/* Se for parcial, mostrar também a fatia desta etapa proporcional ao recebido */}
                      {currentPart.situacaoRecebimento === 'Parcial' &&
                        (() => {
                          const comissaoTotalNum = Number(currentPart.valorComissao) || 0
                          const recNum = Number(currentPart.valorRecebido) || 0
                          const fracao = comissaoTotalNum > 0 ? recNum / comissaoTotalNum : 0
                          return (
                            <div className="mt-2 pt-2 border-t border-amber-500/20 bg-amber-500/5 p-2 rounded-lg space-y-1.5">
                              <div className="flex items-center justify-between text-[10px] text-amber-300 font-bold uppercase">
                                <span>
                                  Repasses Desta Etapa ({formatCurrency(recNum)} ·{' '}
                                  {(fracao * 100).toFixed(1)}%):
                                </span>
                                <span>Proporcional ao recebido</span>
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                                <div>
                                  <span className="text-[10px] text-slate-400 block">
                                    Imob Líq:
                                  </span>
                                  <span className="font-bold text-emerald-400 tabular-nums">
                                    {formatCurrency(
                                      round2(divisaoAoVivo.valorImobiliariaLiquido * fracao),
                                    )}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[10px] text-slate-400 block">
                                    Corretor:
                                  </span>
                                  <span className="font-bold text-white tabular-nums">
                                    {currentPart.formaPagamento === 'Separada'
                                      ? 'Direto (sem fluxo)'
                                      : formatCurrency(
                                          round2(divisaoAoVivo.valorCorretor * fracao),
                                        )}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[10px] text-slate-400 block">
                                    Captador:
                                  </span>
                                  <span className="font-bold text-white tabular-nums">
                                    {currentPart.formaPagamento === 'Separada'
                                      ? 'Direto (sem fluxo)'
                                      : formatCurrency(
                                          round2(divisaoAoVivo.valorCaptadorTotal * fracao),
                                        )}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[10px] text-slate-400 block">Imposto:</span>
                                  <span className="font-bold text-red-400 tabular-nums">
                                    {formatCurrency(round2(divisaoAoVivo.valorImposto * fracao))}
                                  </span>
                                </div>
                              </div>
                            </div>
                          )
                        })()}
                    </div>

                    <div className="pt-2 border-t border-[#232A3B]/40 flex items-center justify-between">
                      <span className="text-xs text-slate-400">Líquido total imobiliária:</span>
                      <span className="text-sm font-black text-emerald-400 tabular-nums">
                        {formatCurrency(divisaoAoVivo.valorImobiliariaLiquido)}
                      </span>
                    </div>
                  </div>

                  {/* SELEÇÃO DE CORRETOR E CAPTADOR */}
                  <div className="p-3.5 rounded-xl bg-[#0B0E14]/60 border border-[#232A3B] space-y-3">
                    {/* Corretor Principal */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                          CORRETOR RESPONSÁVEL *
                        </label>
                        {!currentPart.showSecondCorretor && (
                          <button
                            type="button"
                            onClick={() => updateCurrentPart({ showSecondCorretor: true })}
                            className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#121722] border border-[#232A3B] text-slate-300 hover:text-white"
                          >
                            + 2º Corretor
                          </button>
                        )}
                      </div>
                      <select
                        value={currentPart.corretorPrincipal}
                        onChange={(e) => updateCurrentPart({ corretorPrincipal: e.target.value })}
                        className={`w-full bg-[#121722] text-slate-100 text-xs rounded-lg h-9 px-2.5 outline-none focus:border-[#E63946] ${
                          errors[`p${activePartIndex}_corretorPrincipal`]
                            ? 'border-red-500'
                            : 'border-[#232A3B]'
                        }`}
                      >
                        <option value="">Selecione o corretor...</option>
                        {corretores
                          .filter((c) => c.ativo)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nome} {c.creci ? `(CRECI ${c.creci})` : ''}
                            </option>
                          ))}
                      </select>
                      {errors[`p${activePartIndex}_corretorPrincipal`] && (
                        <p className="text-[10px] text-red-400 mt-1">
                          {errors[`p${activePartIndex}_corretorPrincipal`]}
                        </p>
                      )}
                    </div>

                    {/* 2º Corretor */}
                    {currentPart.showSecondCorretor && (
                      <div className="pt-2 border-t border-[#232A3B]/50 flex items-center gap-2">
                        <select
                          value={currentPart.corretorSecundario}
                          onChange={(e) =>
                            updateCurrentPart({ corretorSecundario: e.target.value })
                          }
                          className="flex-1 bg-[#121722] border border-[#232A3B] text-slate-100 text-xs rounded-lg h-9 px-2.5 outline-none focus:border-[#E63946]"
                        >
                          <option value="">Selecione 2º corretor...</option>
                          {corretores
                            .filter((c) => c.ativo && c.id !== currentPart.corretorPrincipal)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.nome} {c.creci ? `(CRECI ${c.creci})` : ''}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            updateCurrentPart({
                              showSecondCorretor: false,
                              corretorSecundario: '',
                            })
                          }
                          className="text-slate-400 hover:text-red-400 p-1.5"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    {/* Captador(es) */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                          CAPTADOR
                        </label>
                        {!currentPart.showSecondCaptador && (
                          <button
                            type="button"
                            onClick={() => updateCurrentPart({ showSecondCaptador: true })}
                            className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#121722] border border-[#232A3B] text-slate-300 hover:text-white"
                          >
                            + 2º Captador
                          </button>
                        )}
                      </div>
                      <select
                        value={currentPart.captadores[0] || ''}
                        onChange={(e) => {
                          const id = e.target.value
                          if (id) {
                            updateCurrentPart({
                              captadores: [id, ...currentPart.captadores.slice(1)],
                            })
                          } else {
                            updateCurrentPart({
                              captadores: currentPart.captadores.slice(1),
                            })
                          }
                        }}
                        className="w-full bg-[#121722] border border-[#232A3B] text-slate-100 text-xs rounded-lg h-9 px-2.5 outline-none focus:border-amber-400"
                      >
                        <option value="">Selecione o captador...</option>
                        {corretores
                          .filter((c) => c.ativo)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nome} {c.creci ? `(CRECI ${c.creci})` : ''}
                            </option>
                          ))}
                      </select>
                    </div>

                    {/* 2º Captador */}
                    {currentPart.showSecondCaptador && (
                      <div className="pt-2 border-t border-[#232A3B]/50 flex items-center gap-2">
                        <select
                          value={currentPart.captadores[1] || ''}
                          onChange={(e) => {
                            const id = e.target.value
                            const first = currentPart.captadores[0] || ''
                            if (id) {
                              updateCurrentPart({
                                captadores: first ? [first, id] : [id],
                              })
                            } else {
                              updateCurrentPart({
                                captadores: first ? [first] : [],
                              })
                            }
                          }}
                          className="flex-1 bg-[#121722] border border-[#232A3B] text-slate-100 text-xs rounded-lg h-9 px-2.5 outline-none focus:border-amber-400"
                        >
                          <option value="">Selecione 2º captador...</option>
                          {corretores
                            .filter((c) => c.ativo && c.id !== currentPart.captadores[0])
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.nome} {c.creci ? `(CRECI ${c.creci})` : ''}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            updateCurrentPart({
                              showSecondCaptador: false,
                              captadores: currentPart.captadores.slice(0, 1),
                            })
                          }}
                          className="text-slate-400 hover:text-red-400 p-1.5"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Situação do Recebimento & Status */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                          SITUAÇÃO DO RECEBIMENTO
                        </label>
                        {currentPart.situacaoRecebimento === 'Parcial' && (
                          <span className="text-[10px] font-bold text-amber-400 bg-amber-400/10 px-1.5 py-0.5 rounded border border-amber-400/20">
                            Parcial
                          </span>
                        )}
                      </div>
                      <select
                        value={currentPart.situacaoRecebimento}
                        onChange={(e) => {
                          const sit = e.target.value as SituacaoRecebimento
                          updateCurrentPart({
                            situacaoRecebimento: sit,
                            valorRecebido:
                              sit === 'Recebido'
                                ? currentPart.valorComissao
                                : currentPart.valorRecebido ||
                                  (partes.length === 1
                                    ? totalTransacao
                                    : currentPart.valorComissao),
                          })
                        }}
                        className="w-full bg-[#0B0E14] border border-[#232A3B] text-slate-100 text-xs rounded-lg h-9 px-2.5 outline-none focus:border-[#E63946]"
                      >
                        <option value="Recebido">Recebido Total</option>
                        <option value="Parcial">Parcial (Recebeu parte do extrato)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                        STATUS DA VENDA
                      </label>
                      <select
                        value={currentPart.status}
                        onChange={(e) =>
                          updateCurrentPart({ status: e.target.value as VendaStatus })
                        }
                        className="w-full bg-[#0B0E14] border border-[#232A3B] text-slate-100 text-xs rounded-lg h-9 px-2.5 outline-none focus:border-[#E63946]"
                      >
                        <option value="realizada">Realizada</option>
                        <option value="pendente">Pendente</option>
                        <option value="cancelada">Cancelada</option>
                      </select>
                    </div>
                  </div>

                  {currentPart.situacaoRecebimento === 'Parcial' && (
                    <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-amber-400">
                          VALOR RECEBIDO NESTA ETAPA (R$) *
                        </label>
                        {typeof currentPart.valorRecebido === 'number' &&
                          currentPart.valorComissao > currentPart.valorRecebido && (
                            <span className="text-[10px] text-slate-400">
                              Saldo a receber:{' '}
                              <strong className="text-amber-300">
                                {formatCurrency(
                                  currentPart.valorComissao - currentPart.valorRecebido,
                                )}
                              </strong>
                            </span>
                          )}
                      </div>
                      <Input
                        type="number"
                        placeholder="Ex: 10000"
                        value={currentPart.valorRecebido}
                        onChange={(e) =>
                          updateCurrentPart({
                            valorRecebido: e.target.value !== '' ? Number(e.target.value) : '',
                          })
                        }
                        className={`bg-[#0B0E14] text-xs h-9 text-white font-bold ${
                          errors[`p${activePartIndex}_valorRecebido`]
                            ? 'border-red-500'
                            : 'border-amber-500/50'
                        }`}
                      />
                      {errors[`p${activePartIndex}_valorRecebido`] && (
                        <p className="text-[10px] text-red-400 mt-1">
                          {errors[`p${activePartIndex}_valorRecebido`]}
                        </p>
                      )}
                      <p className="text-[10px] text-slate-400 leading-tight">
                        Os repasses, comissões e impostos desta etapa serão gerados
                        proporcionalmente ao valor recebido (
                        {formatCurrency(Number(currentPart.valorRecebido) || 0)}). O saldo restante
                        de{' '}
                        {formatCurrency(
                          Math.max(
                            0,
                            currentPart.valorComissao - (Number(currentPart.valorRecebido) || 0),
                          ),
                        )}{' '}
                        poderá ter suas saídas complementares geradas ao receber depois.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Rodapé Fixo */}
            <DialogFooter className="p-3.5 sm:p-4 px-4 sm:px-6 border-t border-[#232A3B]/80 bg-[#0E121B] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
              <div className="text-[11px] text-slate-400">
                A transação original será <strong className="text-red-400">substituída</strong> pela
                venda.
              </div>

              <div className="flex items-center gap-2 justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  disabled={saving}
                  className="bg-transparent border-[#232A3B] text-slate-300 hover:bg-[#1A2234] text-xs h-9"
                >
                  Cancelar
                </Button>

                <Button
                  type="submit"
                  disabled={saving || !valorBate || Object.keys(errors).length > 0}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-1.5 text-xs h-9 shadow-md shadow-emerald-900/20"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Convertendo...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {partes.length > 1
                          ? `Criar ${partes.length} Vendas & Substituir`
                          : 'Converter em Venda'}
                      </span>
                    </>
                  )}
                </Button>
              </div>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
