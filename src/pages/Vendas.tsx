import React, { useState, useEffect, useMemo } from 'react'
import {
  Plus,
  Search,
  ArrowUpDown,
  Trash2,
  Edit2,
  Building,
  User,
  AlertCircle,
  CheckCircle2,
  Clock,
  XCircle,
  Loader2,
  X,
  Calendar,
  CheckSquare,
} from 'lucide-react'
import {
  VendaService,
  CorretorService,
  ConfigService,
  TransacaoService,
} from '@/services/imobService'
import {
  Venda,
  Corretor,
  VendaStatus,
  Configuracoes,
  SituacaoRecebimento,
  Transacao,
  FormaPagamento,
  TipoVenda,
} from '@/types'
import { calcularDivisaoComissao, round2 } from '@/lib/comissaoCalculator'
import { useAuth } from '@/context/AuthContext'
import { usePeriodo } from '@/context/PeriodoContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog'
import { toast } from 'sonner'

export default function Vendas() {
  const { user } = useAuth()
  const { periodo, getPeriodoDates } = usePeriodo()
  const [vendas, setVendas] = useState<Venda[]>([])
  const [corretores, setCorretores] = useState<Corretor[]>([])
  const [config, setConfig] = useState<Configuracoes | null>(null)
  const [loading, setLoading] = useState(true)

  // Seleção múltipla (checkboxes)
  const [selectedVendasIds, setSelectedVendasIds] = useState<string[]>([])
  const [isBulkDeleteModalOpen, setIsBulkDeleteModalOpen] = useState(false)
  const [isDeletingBulk, setIsDeletingBulk] = useState(false)

  // Filtros & Busca
  const [searchTerm, setSearchTerm] = useState('')
  const [tipoFilter, setTipoFilter] = useState<string>('todos')
  const [statusFilter, setStatusFilter] = useState<string>('todos')
  const [recebimentoFilter, setRecebimentoFilter] = useState<string>('todos')
  const [formaFilter, setFormaFilter] = useState<string>('todos')
  const [sortField, setSortField] = useState<'data_venda' | 'valor_vgv'>('data_venda')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc')

  // Modal Nova Entrada / Edição
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingVenda, setEditingVenda] = useState<Venda | null>(null)
  const [saving, setSaving] = useState(false)

  // Campos do formulário (correspondentes aos prints)
  const [formTipo, setFormTipo] = useState<TipoVenda>('venda')
  const [formCompetencia, setFormCompetencia] = useState<string>(() => {
    const d = new Date()
    const year = d.getFullYear()
    const month = String(d.getMonth() + 1).padStart(2, '0')
    return `${year}-${month}`
  })
  const [formDataRecebimento, setFormDataRecebimento] = useState<string>(
    new Date().toISOString().split('T')[0],
  )
  const [formCliente, setFormCliente] = useState('')
  const [formTitulo, setFormTitulo] = useState('')
  const [formFormaPagamento, setFormFormaPagamento] = useState<FormaPagamento>('Centralizada')
  const [modoCalculo, setModoCalculo] = useState<'%_vgv' | 'valor_fixo'>('%_vgv')

  // VGV e Comissão
  const [formVgv, setFormVgv] = useState<number | ''>('')
  const [formPctNegociacao, setFormPctNegociacao] = useState<number | ''>(6)
  const [formValorFixoComissao, setFormValorFixoComissao] = useState<number | ''>('')

  // Divisão da Comissão (%)
  const [pctImobiliaria, setPctImobiliaria] = useState<number>(50)
  const [pctCorretor, setPctCorretor] = useState<number>(40)
  const [pctCaptador, setPctCaptador] = useState<number>(10)

  // Seleção de Corretores (Fechador + até 2º fechador, Captadores + 2º captador)
  const [formCorretorPrincipal, setFormCorretorPrincipal] = useState('')
  const [formCorretorSecundario, setFormCorretorSecundario] = useState('')
  const [formCaptadores, setFormCaptadores] = useState<string[]>([])
  const [showSecondCorretor, setShowSecondCorretor] = useState(false)
  const [showSecondCaptador, setShowSecondCaptador] = useState(false)

  const [temRecebimentoInicial, setTemRecebimentoInicial] = useState(false)
  const [formValorRecebidoInicial, setFormValorRecebidoInicial] = useState<number | ''>('')
  const [formDataRecebimentoInicial, setFormDataRecebimentoInicial] = useState<string>(
    new Date().toISOString().split('T')[0],
  )
  const [formStatus, setFormStatus] = useState<VendaStatus>('realizada')
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})

  // Modal Registrar Recebimento Complementar
  const [isRecebimentoModalOpen, setIsRecebimentoModalOpen] = useState(false)
  const [selectedVendaParaRecebimento, setSelectedVendaParaRecebimento] = useState<Venda | null>(
    null,
  )
  const [recComplementarValor, setRecComplementarValor] = useState<number | ''>('')
  const [recComplementarData, setRecComplementarData] = useState<string>(
    new Date().toISOString().split('T')[0],
  )
  const [savingRecebimento, setSavingRecebimento] = useState(false)

  // Modal Detalhes da Venda
  const [isDetalhesModalOpen, setIsDetalhesModalOpen] = useState(false)
  const [detalhesVenda, setDetalhesVenda] = useState<Venda | null>(null)
  const [detalhesTransacoes, setDetalhesTransacoes] = useState<Transacao[]>([])
  const [loadingDetalhes, setLoadingDetalhes] = useState(false)

  // Modal Exclusão Individual
  const [deletingVenda, setDeletingVenda] = useState<Venda | null>(null)
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const loadData = async () => {
    setLoading(true)
    try {
      const [vList, cList, userConfig] = await Promise.all([
        VendaService.getAll(),
        CorretorService.getAll(),
        user ? ConfigService.getForUser(user.id) : null,
      ])
      setVendas(vList)
      setCorretores(cList)
      setConfig(userConfig)
    } catch (err) {
      console.error(err)
      toast.error('Erro ao carregar vendas.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [user])

  const { start, end } = useMemo(() => getPeriodoDates(periodo), [periodo, getPeriodoDates])

  // Helpers de formatação e cálculo
  const vgvNumber = typeof formVgv === 'number' ? formVgv : 0
  const pctNegNumber = typeof formPctNegociacao === 'number' ? formPctNegociacao : 0

  const comissaoTotalCalculada = useMemo(() => {
    if (modoCalculo === 'valor_fixo') {
      return typeof formValorFixoComissao === 'number' ? formValorFixoComissao : 0
    }
    return (vgvNumber * pctNegNumber) / 100
  }, [modoCalculo, formValorFixoComissao, vgvNumber, pctNegNumber])

  // Divisão prevista total da venda
  const divisaoAoVivo = useMemo(() => {
    return calcularDivisaoComissao({
      valorBase: comissaoTotalCalculada,
      formaPagamento: formFormaPagamento,
      temCaptador: pctCaptador > 0,
      numCaptadores: formCaptadores.length || (pctCaptador > 0 ? 1 : 0),
      pctImobConfig: pctImobiliaria,
      pctCorrConfig: pctCorretor,
      pctCaptConfig: pctCaptador,
      aliquotaImposto: 6,
    })
  }, [
    comissaoTotalCalculada,
    formFormaPagamento,
    pctImobiliaria,
    pctCorretor,
    pctCaptador,
    formCaptadores.length,
  ])

  // Filtragem e ordenação
  const filteredVendas = useMemo(() => {
    return vendas
      .filter((v) => {
        // Período
        const d = new Date(v.data_venda)
        if (d < start || d > end) return false

        // Tipo de Venda
        if (tipoFilter !== 'todos' && (v.tipo_venda || 'venda') !== tipoFilter) return false

        // Status
        if (statusFilter !== 'todos' && v.status !== statusFilter) return false

        // Situação do Recebimento (derivada ou do banco)
        if (recebimentoFilter !== 'todos') {
          const prev = round2(v.valor_previsto_imobiliaria ?? v.valor_comissao)
          const rec = round2(v.valor_recebido || 0)
          const sit = rec >= prev && prev > 0 ? 'Recebida' : rec > 0 ? 'Parcial' : 'A Receber'
          if (sit !== recebimentoFilter) return false
        }

        // Forma de Pagamento
        if (formaFilter !== 'todos') {
          const forma = v.forma_pagamento || 'Centralizada'
          if (forma !== formaFilter) return false
        }

        // Busca
        if (searchTerm.trim()) {
          const term = searchTerm.toLowerCase()
          const matchTitulo = v.titulo_imovel.toLowerCase().includes(term)
          const matchCliente = v.cliente?.toLowerCase().includes(term)
          const matchCorretor = v.expand?.corretor?.nome?.toLowerCase().includes(term)
          const matchCodigo = v.codigo_referencia?.toLowerCase().includes(term)
          return matchTitulo || matchCliente || matchCorretor || matchCodigo
        }
        return true
      })
      .sort((a, b) => {
        if (sortField === 'data_venda') {
          const da = new Date(a.data_venda).getTime()
          const db = new Date(b.data_venda).getTime()
          return sortDirection === 'asc' ? da - db : db - da
        } else {
          return sortDirection === 'asc' ? a.valor_vgv - b.valor_vgv : b.valor_vgv - a.valor_vgv
        }
      })
  }, [
    vendas,
    start,
    end,
    tipoFilter,
    statusFilter,
    recebimentoFilter,
    formaFilter,
    searchTerm,
    sortField,
    sortDirection,
  ])

  // Conferência Rápida do período selecionado
  const resumoPeriodo = useMemo(() => {
    let previstoTotal = 0
    let recebidoTotal = 0
    let vgvTotal = 0

    filteredVendas.forEach((v) => {
      if (v.status !== 'cancelada') {
        const prev = round2(v.valor_previsto_imobiliaria ?? v.valor_comissao)
        const rec = round2(v.valor_recebido || 0)
        previstoTotal += prev
        recebidoTotal += rec
        vgvTotal += v.valor_vgv || 0
      }
    })

    const saldoTotal = Math.max(0, round2(previstoTotal - recebidoTotal))

    return {
      previstoTotal: round2(previstoTotal),
      recebidoTotal: round2(recebidoTotal),
      saldoTotal,
      vgvTotal: round2(vgvTotal),
      qtd: filteredVendas.length,
    }
  }, [filteredVendas])

  const formatCurrency = (val: number) => {
    return (
      'R$ ' +
      val.toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    )
  }

  const formatNumberBR = (val: number) => {
    return val.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  }

  // Ações de seleção múltipla para Vendas
  const handleSelectAllVendas = (checked: boolean) => {
    if (checked) {
      setSelectedVendasIds(filteredVendas.map((v) => v.id))
    } else {
      setSelectedVendasIds([])
    }
  }

  const handleToggleSelectVenda = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    setSelectedVendasIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  // Exclusão em lote (Bulk Delete)
  const handleOpenBulkDelete = () => {
    setIsBulkDeleteModalOpen(true)
  }

  const handleConfirmBulkDelete = async () => {
    setIsDeletingBulk(true)
    const idsToDelete = [...selectedVendasIds]
    try {
      await Promise.all(idsToDelete.map((id) => VendaService.delete(id)))
      setVendas((prev) => prev.filter((v) => !idsToDelete.includes(v.id)))
      setSelectedVendasIds([])
      setIsBulkDeleteModalOpen(false)
      toast.success(
        `${idsToDelete.length} ${idsToDelete.length > 1 ? 'vendas excluídas' : 'venda excluída'} com sucesso!`,
      )
    } catch (err: any) {
      console.error(err)
      toast.error(err?.message || 'Erro ao excluir vendas selecionadas.')
    } finally {
      setIsDeletingBulk(false)
    }
  }

  // Auxiliar para obter a lista de captadores
  const getCaptadoresVenda = (v: Venda): Corretor[] => {
    if (
      v.expand?.captadores &&
      Array.isArray(v.expand.captadores) &&
      v.expand.captadores.length > 0
    ) {
      return v.expand.captadores
    }
    if (v.captadores && v.captadores.length > 0) {
      return v.captadores
        .map((id) => corretores.find((c) => c.id === id))
        .filter((c): c is Corretor => Boolean(c))
    }
    if (v.expand?.captador) {
      return [v.expand.captador]
    }
    if (v.captador) {
      const found = corretores.find((c) => c.id === v.captador)
      return found ? [found] : []
    }
    return []
  }

  const handleOpenCreateModal = () => {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, '0')
    const todayIso = now.toISOString().split('T')[0]

    setEditingVenda(null)
    setFormTipo('venda')
    setFormCompetencia(`${year}-${month}`)
    setFormDataRecebimento(todayIso)
    setFormCliente('')
    setFormTitulo('')
    setFormFormaPagamento('Centralizada')
    setModoCalculo('%_vgv')
    setFormVgv('')
    setFormPctNegociacao(config?.percentual_comissao_padrao ?? 6)
    setFormValorFixoComissao('')

    setPctImobiliaria(config?.percentual_imobiliaria ?? 50)
    setPctCorretor(config?.percentual_corretor ?? 40)
    setPctCaptador(config?.percentual_captador ?? 10)

    setFormCorretorPrincipal('')
    setFormCorretorSecundario('')
    setFormCaptadores([])
    setShowSecondCorretor(false)
    setShowSecondCaptador(false)

    setTemRecebimentoInicial(false)
    setFormValorRecebidoInicial('')
    setFormDataRecebimentoInicial(todayIso)
    setFormStatus('realizada')
    setFormErrors({})
    setIsModalOpen(true)
  }

  const handleOpenEditModal = (venda: Venda) => {
    setEditingVenda(venda)
    setFormTipo(venda.tipo_venda || 'venda')

    // Competência
    const dVenda = new Date(venda.data_venda)
    const year = dVenda.getUTCFullYear()
    const month = String(dVenda.getUTCMonth() + 1).padStart(2, '0')
    setFormCompetencia(`${year}-${month}`)

    // Data recebimento
    if (venda.data_recebimento) {
      setFormDataRecebimento(new Date(venda.data_recebimento).toISOString().split('T')[0])
    } else {
      setFormDataRecebimento(new Date(venda.data_venda).toISOString().split('T')[0])
    }

    setFormCliente(venda.cliente || '')
    setFormTitulo(venda.titulo_imovel || '')
    setFormFormaPagamento(venda.forma_pagamento || 'Centralizada')

    const isFixo = Boolean(venda.is_valor_fixo)
    setModoCalculo(isFixo ? 'valor_fixo' : '%_vgv')
    setFormVgv(venda.valor_vgv)
    setFormPctNegociacao(venda.percentual_comissao)
    setFormValorFixoComissao(venda.valor_comissao)

    // Corretores
    setFormCorretorPrincipal(venda.corretor)
    setFormCorretorSecundario('')
    setShowSecondCorretor(false)

    // Captadores
    if (venda.captadores && venda.captadores.length > 0) {
      setFormCaptadores(venda.captadores)
      setShowSecondCaptador(venda.captadores.length > 1)
    } else if (venda.captador) {
      setFormCaptadores([venda.captador])
      setShowSecondCaptador(false)
    } else {
      setFormCaptadores([])
      setShowSecondCaptador(false)
    }

    setPctImobiliaria(50)
    setPctCorretor(40)
    setPctCaptador(10)

    setTemRecebimentoInicial(false)
    setFormValorRecebidoInicial('')
    setFormDataRecebimentoInicial(new Date().toISOString().split('T')[0])
    setFormStatus(venda.status)
    setFormErrors({})
    setIsModalOpen(true)
  }

  // Abrir Modal de Registrar Recebimento
  const handleOpenRecebimentoModal = (venda: Venda) => {
    setSelectedVendaParaRecebimento(venda)
    const previsto = round2(venda.valor_previsto_imobiliaria ?? venda.valor_comissao)
    const saldo = Math.max(0, round2(previsto - (venda.valor_recebido || 0)))
    setRecComplementarValor(saldo > 0 ? saldo : '')
    setRecComplementarData(new Date().toISOString().split('T')[0])
    setIsRecebimentoModalOpen(true)
  }

  // Salvar Recebimento Complementar
  const handleConfirmRecebimentoComplementar = async () => {
    if (
      !selectedVendaParaRecebimento ||
      !recComplementarValor ||
      Number(recComplementarValor) <= 0 ||
      !user
    ) {
      toast.error('Informe um valor válido de recebimento.')
      return
    }

    setSavingRecebimento(true)
    try {
      await VendaService.registrarRecebimentoVenda({
        vendaId: selectedVendaParaRecebimento.id,
        valor: Number(recComplementarValor),
        dataRecebimento: recComplementarData,
        userId: user.id,
        origem: 'manual',
      })

      toast.success('Recebimento registrado com sucesso! Saldo e fluxo atualizados.')
      setIsRecebimentoModalOpen(false)
      loadData()
    } catch (err: any) {
      console.error(err)
      toast.error(err?.message || 'Erro ao registrar recebimento.')
    } finally {
      setSavingRecebimento(false)
    }
  }

  // Abrir Detalhes da Venda
  const handleOpenDetalhesModal = async (venda: Venda) => {
    setDetalhesVenda(venda)
    setIsDetalhesModalOpen(true)
    setLoadingDetalhes(true)
    try {
      const trans = await TransacaoService.getAll(`venda = "${venda.id}"`)
      setDetalhesTransacoes(trans)
    } catch (e) {
      console.warn('Erro ao carregar transações da venda:', e)
    } finally {
      setLoadingDetalhes(false)
    }
  }

  const validateForm = () => {
    const errs: Record<string, string> = {}
    if (!formTitulo.trim()) errs.titulo = 'Descrição (imóvel) é obrigatória'
    if (!formCorretorPrincipal) errs.corretor = 'Selecione o corretor responsável'
    if (!formCompetencia) errs.competencia = 'Selecione o mês/ano de competência'

    if (modoCalculo === '%_vgv') {
      if (!formVgv || Number(formVgv) <= 0) errs.vgv = 'Informe o valor do imóvel (VGV)'
      if (formPctNegociacao === '' || Number(formPctNegociacao) <= 0) {
        errs.pctNeg = 'Informe o % da negociação'
      }
    } else {
      if (!formValorFixoComissao || Number(formValorFixoComissao) <= 0) {
        errs.comissaoFixa = 'Informe o valor fixo da comissão'
      }
    }

    if (
      temRecebimentoInicial &&
      (!formValorRecebidoInicial || Number(formValorRecebidoInicial) <= 0)
    ) {
      errs.valorRecebidoInicial = 'Informe o valor do recebimento inicial'
    }

    setFormErrors(errs)
    return Object.keys(errs).length === 0
  }

  const handleSaveVenda = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validateForm() || !user) return

    setSaving(true)
    try {
      // Competência salva no primeiro dia do mês correspondente: YYYY-MM-01T12:00:00.000Z
      const [anoComp, mesComp] = formCompetencia.split('-')
      const dataCompetenciaIso = new Date(
        Date.UTC(Number(anoComp), Number(mesComp) - 1, 1, 12, 0, 0),
      ).toISOString()

      const dataRecebimentoIso = formDataRecebimento
        ? new Date(formDataRecebimento + 'T12:00:00.000Z').toISOString()
        : dataCompetenciaIso

      const finalVgv = modoCalculo === '%_vgv' ? Number(formVgv) : Number(formVgv || 0)
      const finalPct = modoCalculo === '%_vgv' ? Number(formPctNegociacao) : 0
      const finalValorComissao = comissaoTotalCalculada

      // Montar lista de captadores
      const finalCaptadores = formCaptadores.filter(Boolean)

      if (editingVenda) {
        const novoValorRecebidoAdicional =
          temRecebimentoInicial && Number(formValorRecebidoInicial) > 0
            ? Number(formValorRecebidoInicial)
            : 0

        const valorRecebidoFinal = round2(
          (editingVenda.valor_recebido || 0) + novoValorRecebidoAdicional,
        )

        const updated = await VendaService.update(
          editingVenda.id,
          {
            titulo_imovel: formTitulo,
            cliente: formCliente,
            corretor: formCorretorPrincipal,
            captador: finalCaptadores.length > 0 ? finalCaptadores[0] : undefined,
            captadores: finalCaptadores,
            valor_vgv: finalVgv,
            percentual_comissao: finalPct,
            valor_comissao: finalValorComissao,
            tipo_venda: formTipo,
            data_recebimento: dataRecebimentoIso,
            is_valor_fixo: modoCalculo === 'valor_fixo',
            forma_pagamento: formFormaPagamento,
            data_venda: dataCompetenciaIso,
            status: formStatus,
            pct_imobiliaria: pctImobiliaria,
            pct_corretor: pctCorretor,
            pct_captador: pctCaptador,
            valor_recebido: valorRecebidoFinal,
          },
          user.id,
        )

        if (novoValorRecebidoAdicional > 0) {
          const tagForma = formFormaPagamento === 'Separada' ? ' [Separada]' : ' [Centralizada]'
          const codRef = updated.codigo_referencia ? ` [${updated.codigo_referencia}]` : ''
          await TransacaoService.create({
            tipo: 'entrada',
            descricao: `Recebimento de venda${codRef} - ${formTitulo}${tagForma}`,
            categoria: 'comissao',
            valor: round2(novoValorRecebidoAdicional),
            data: formDataRecebimentoInicial
              ? new Date(formDataRecebimentoInicial + 'T12:00:00.000Z').toISOString()
              : dataRecebimentoIso,
            data_competencia: dataCompetenciaIso,
            data_vencimento: formDataRecebimentoInicial
              ? new Date(formDataRecebimentoInicial + 'T12:00:00.000Z').toISOString()
              : dataRecebimentoIso,
            status: 'Pago',
            consolidado: true,
            venda: editingVenda.id,
            user: user.id,
          })
        }

        const corretorObj = corretores.find((c) => c.id === formCorretorPrincipal)
        const captadoresObjs = finalCaptadores
          .map((cid) => corretores.find((c) => c.id === cid))
          .filter((c): c is Corretor => Boolean(c))

        setVendas((prev) =>
          prev.map((item) =>
            item.id === editingVenda.id
              ? {
                  ...item,
                  ...updated,
                  expand: {
                    ...item.expand,
                    corretor: corretorObj,
                    captadores: captadoresObjs,
                    captador: captadoresObjs[0],
                  },
                }
              : item,
          ),
        )

        toast.success('Venda atualizada com sucesso!')
      } else {
        const recebimentoInicialPayload =
          temRecebimentoInicial && Number(formValorRecebidoInicial) > 0
            ? {
                valor: Number(formValorRecebidoInicial),
                data: formDataRecebimentoInicial
                  ? new Date(formDataRecebimentoInicial + 'T12:00:00.000Z').toISOString()
                  : dataRecebimentoIso,
              }
            : undefined

        const created = await VendaService.create({
          titulo_imovel: formTitulo,
          cliente: formCliente,
          corretor: formCorretorPrincipal,
          captador: finalCaptadores.length > 0 ? finalCaptadores[0] : undefined,
          captadores: finalCaptadores,
          valor_vgv: finalVgv,
          percentual_comissao: finalPct,
          valor_comissao: finalValorComissao,
          tipo_venda: formTipo,
          data_recebimento: dataRecebimentoIso,
          is_valor_fixo: modoCalculo === 'valor_fixo',
          pct_imobiliaria: pctImobiliaria,
          pct_corretor: pctCorretor,
          pct_captador: pctCaptador,
          forma_pagamento: formFormaPagamento,
          data_venda: dataCompetenciaIso,
          status: formStatus,
          userId: user.id,
          recebimento_inicial: recebimentoInicialPayload,
        })

        const corretorObj = corretores.find((c) => c.id === formCorretorPrincipal)
        const captadoresObjs = finalCaptadores
          .map((cid) => corretores.find((c) => c.id === cid))
          .filter((c): c is Corretor => Boolean(c))

        setVendas((prev) => [
          {
            ...created,
            expand: {
              ...created.expand,
              corretor: corretorObj,
              captadores: captadoresObjs,
              captador: captadoresObjs[0],
            },
          },
          ...prev,
        ])

        toast.success('Venda cadastrada com sucesso! Previsões e comissões registradas.')
      }
      setIsModalOpen(false)
      setEditingVenda(null)
      loadData()
    } catch (err: any) {
      console.error(err)
      toast.error(err?.message || 'Não foi possível salvar a venda. Tente novamente.')
    } finally {
      setSaving(false)
    }
  }

  // Abrir Modal de Exclusão Individual
  const handleOpenDeleteModal = (venda: Venda) => {
    setDeletingVenda(venda)
    setIsDeleteModalOpen(true)
  }

  // Confirmar Exclusão Individual
  const handleConfirmDelete = async () => {
    if (!deletingVenda) return
    const idToDelete = deletingVenda.id
    setDeleting(true)
    try {
      await VendaService.delete(idToDelete)
      // Atualização otimista imediata no estado local
      setVendas((prev) => prev.filter((v) => v.id !== idToDelete))
      setSelectedVendasIds((prev) => prev.filter((id) => id !== idToDelete))
      toast.success('Venda e transações vinculadas excluídas com sucesso!')
      setIsDeleteModalOpen(false)
      setDeletingVenda(null)
    } catch (err: any) {
      console.error(err)
      toast.error(err?.message || 'Erro ao excluir venda.')
    } finally {
      setDeleting(false)
    }
  }

  const getTipoLabel = (tipo?: TipoVenda) => {
    switch (tipo) {
      case 'locacao':
        return 'Locação'
      case 'administracao':
        return 'Administração'
      default:
        return 'Venda'
    }
  }

  const getStatusBadge = (st: VendaStatus) => {
    switch (st) {
      case 'realizada':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
            <CheckCircle2 className="w-3 h-3" /> Realizada
          </span>
        )
      case 'pendente':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/20">
            <Clock className="w-3 h-3" /> Pendente
          </span>
        )
      case 'cancelada':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-500/15 text-red-400 border border-red-500/20">
            <XCircle className="w-3 h-3" /> Cancelada
          </span>
        )
    }
  }

  const getSituacaoBadge = (situacao: SituacaoRecebimento) => {
    switch (situacao) {
      case 'Recebida':
      case 'Recebido':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
            <CheckCircle2 className="w-3 h-3" /> Recebida
          </span>
        )
      case 'Parcial':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/25">
            <Clock className="w-3 h-3" /> Parcial
          </span>
        )
      case 'A Receber':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-500/15 text-blue-300 border border-blue-500/25">
            <Clock className="w-3 h-3" /> A Receber
          </span>
        )
    }
  }

  const getFormaBadge = (forma?: FormaPagamento) => {
    if (forma === 'Separada') {
      return (
        <span
          className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
          title="Separada: Cada um recebe direto (6% só sobre parte da imobiliária)"
        >
          Separada
        </span>
      )
    }
    return (
      <span
        className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-blue-500/15 text-blue-300 border border-blue-500/30"
        title="Centralizada: Imobiliária recebe tudo (6% imposto sobre o total)"
      >
        Centralizada
      </span>
    )
  }

  return (
    <div className="space-y-6 w-full min-w-0 max-w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 w-full">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold text-white tracking-tight truncate">
            Gestão de Vendas & Entradas
          </h2>
          <p className="text-xs text-slate-400">
            Registro de negociações, divisões proporcionais e geração automática de entradas e
            saídas
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
          <span className="inline-flex px-3 py-2 rounded-xl bg-[#121722] border border-[#232A3B] text-xs font-semibold text-red-400 shrink-0">
            {getPeriodoDates(periodo).label}
          </span>
          <Button
            onClick={handleOpenCreateModal}
            className="bg-[#E63946] hover:bg-[#D62839] text-white font-bold text-xs h-10 px-4 rounded-xl shadow-lg shadow-[#E63946]/20 flex items-center gap-2 whitespace-nowrap shrink-0 transition-all hover:scale-[1.02]"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Entrada</span>
          </Button>
        </div>
      </div>

      {/* Card de Resumo do Período: Previsto total · Recebido total · Saldo a receber */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 w-full">
        <div className="bg-[#121722] border border-[#232A3B] rounded-2xl p-4 shadow-md flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Previsto Total (Imob)
            </span>
            <span className="text-xl font-black text-white block mt-1 tabular-nums">
              {formatCurrency(resumoPeriodo.previstoTotal)}
            </span>
            <span className="text-[10px] text-slate-500 block mt-0.5">
              Parte líquida/bruta imobiliária
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shrink-0">
            <Building className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-[#121722] border border-[#232A3B] rounded-2xl p-4 shadow-md flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Recebido Total
            </span>
            <span className="text-xl font-black text-emerald-400 block mt-1 tabular-nums">
              {formatCurrency(resumoPeriodo.recebidoTotal)}
            </span>
            <span className="text-[10px] text-slate-500 block mt-0.5">
              Entradas consolidadas no caixa
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-[#121722] border border-[#232A3B] rounded-2xl p-4 shadow-md flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Saldo a Receber
            </span>
            <span
              className={`text-xl font-black block mt-1 tabular-nums ${
                resumoPeriodo.saldoTotal > 0 ? 'text-amber-400' : 'text-slate-400'
              }`}
            >
              {formatCurrency(resumoPeriodo.saldoTotal)}
            </span>
            <span className="text-[10px] text-slate-500 block mt-0.5">
              Ainda pendente de entrada
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-[#121722] border border-[#232A3B] rounded-2xl p-4 shadow-md flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              VGV Total ({resumoPeriodo.qtd} {resumoPeriodo.qtd === 1 ? 'venda' : 'vendas'})
            </span>
            <span className="text-xl font-black text-slate-200 block mt-1 tabular-nums">
              {formatCurrency(resumoPeriodo.vgvTotal)}
            </span>
            <span className="text-[10px] text-slate-500 block mt-0.5">Volume total negociado</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#E63946]/10 border border-[#E63946]/20 flex items-center justify-center text-[#E63946] shrink-0">
            <ArrowUpDown className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Bulk Actions Bar (Barra de Ações em Lote) */}
      {selectedVendasIds.length > 0 && (
        <div className="sticky top-2 z-20 bg-[#171C28] border-2 border-[#E63946]/40 shadow-2xl shadow-[#E63946]/10 rounded-2xl p-3 sm:px-5 flex flex-col sm:flex-row items-center justify-between gap-3 animate-in fade-in slide-in-from-top duration-200">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="w-8 h-8 rounded-lg bg-[#E63946]/15 border border-[#E63946]/30 flex items-center justify-center text-[#E63946] shrink-0">
              <CheckSquare className="w-4 h-4" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-white">
                {selectedVendasIds.length}{' '}
                {selectedVendasIds.length === 1 ? 'venda selecionada' : 'vendas selecionadas'}
              </span>
              <span className="text-xs text-slate-400 hidden md:inline">
                • VGV:{' '}
                <strong className="text-slate-200">
                  {formatCurrency(
                    vendas
                      .filter((v) => selectedVendasIds.includes(v.id))
                      .reduce((acc, curr) => acc + (curr.valor_vgv || 0), 0),
                  )}
                </strong>{' '}
                | Comissão:{' '}
                <strong className="text-emerald-400">
                  {formatCurrency(
                    vendas
                      .filter((v) => selectedVendasIds.includes(v.id))
                      .reduce((acc, curr) => acc + (curr.valor_comissao || 0), 0),
                  )}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedVendasIds([])}
              className="bg-[#0B0E14] border-[#232A3B] hover:bg-[#1A2234] text-slate-300 text-xs h-9 px-3 rounded-xl gap-1.5"
            >
              <X className="w-3.5 h-3.5" />
              <span>Desmarcar</span>
            </Button>

            <Button
              type="button"
              onClick={handleOpenBulkDelete}
              className="bg-red-600 hover:bg-red-700 text-white font-bold text-xs h-9 px-4 rounded-xl shadow-lg shadow-red-600/20 flex items-center gap-1.5 transition-all"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Excluir Selecionados ({selectedVendasIds.length})</span>
            </Button>
          </div>
        </div>
      )}

      {/* Filters & Search Toolbar */}
      <div className="bg-[#121722] border border-[#232A3B] rounded-2xl p-4 flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3 shadow-md w-full min-w-0">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            type="text"
            placeholder="Buscar por imóvel, cliente ou corretor..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="bg-[#0B0E14] border-[#232A3B] pl-9 text-xs text-slate-100 placeholder:text-slate-500 h-9 w-full"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Filtro Tipo */}
          <div className="flex flex-wrap items-center bg-[#0B0E14] border border-[#232A3B] rounded-lg p-1 text-xs">
            {[
              { id: 'todos', label: 'Todos Tipos' },
              { id: 'venda', label: 'Venda' },
              { id: 'locacao', label: 'Locação' },
              { id: 'administracao', label: 'Admin' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTipoFilter(t.id)}
                className={`px-2.5 py-1 rounded-md font-medium transition-all ${
                  tipoFilter === t.id
                    ? 'bg-[#E63946] text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Filtro Situação de Recebimento */}
          <div className="flex flex-wrap items-center bg-[#0B0E14] border border-[#232A3B] rounded-lg p-1 text-xs">
            {[
              { id: 'todos', label: 'Situação' },
              { id: 'A Receber', label: 'A Receber' },
              { id: 'Parcial', label: 'Parcial' },
              { id: 'Recebida', label: 'Recebida' },
            ].map((s) => (
              <button
                key={s.id}
                onClick={() => setRecebimentoFilter(s.id)}
                className={`px-2.5 py-1 rounded-md font-medium transition-all ${
                  recebimentoFilter === s.id
                    ? 'bg-[#1A2234] text-white border border-[#232A3B]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Filtro Status */}
          <div className="flex flex-wrap items-center bg-[#0B0E14] border border-[#232A3B] rounded-lg p-1 text-xs">
            {['todos', 'realizada', 'pendente', 'cancelada'].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-md capitalize font-medium transition-all ${
                  statusFilter === st
                    ? 'bg-[#1A2234] text-white border border-[#232A3B]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {st === 'todos' ? 'Status' : st}
              </button>
            ))}
          </div>

          {/* Filtro Forma de Pagamento */}
          <div className="flex flex-wrap items-center bg-[#0B0E14] border border-[#232A3B] rounded-lg p-1 text-xs">
            {[
              { id: 'todos', label: 'Formas' },
              { id: 'Centralizada', label: 'Centralizada' },
              { id: 'Separada', label: 'Separada' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setFormaFilter(f.id)}
                className={`px-2 py-1 rounded-md font-medium transition-all ${
                  formaFilter === f.id
                    ? 'bg-[#1A2234] text-white border border-[#232A3B]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => {
              if (sortField === 'data_venda') {
                setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')
              } else {
                setSortField('data_venda')
                setSortDirection('desc')
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0E14] border border-[#232A3B] text-xs text-slate-300 hover:bg-[#1A2234] shrink-0"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
            <span>
              {sortField === 'data_venda'
                ? `Data (${sortDirection === 'desc' ? 'Recentes' : 'Antigas'})`
                : 'Data'}
            </span>
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-[#121722] border border-[#232A3B] rounded-2xl shadow-lg overflow-hidden w-full min-w-0">
        <div className="w-full overflow-x-auto scrollbar-thin scrollbar-thumb-[#232A3B]">
          <table className="w-full min-w-[1150px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#232A3B] bg-[#0E121B] text-slate-400 font-semibold uppercase tracking-wider">
                <th className="py-3.5 px-4 w-10 text-center">
                  <Checkbox
                    checked={
                      filteredVendas.length > 0 &&
                      selectedVendasIds.length === filteredVendas.length
                        ? true
                        : selectedVendasIds.length > 0
                          ? 'indeterminate'
                          : false
                    }
                    onCheckedChange={(checked) => handleSelectAllVendas(Boolean(checked))}
                    aria-label="Selecionar todas as vendas"
                    className="data-[state=checked]:bg-[#E63946] data-[state=checked]:border-[#E63946] border-[#343D52]"
                  />
                </th>
                <th className="py-3.5 px-4 min-w-[200px]">Código · Imóvel · Cliente</th>
                <th className="py-3.5 px-4 min-w-[130px]">Corretor / Captador</th>
                <th className="py-3.5 px-4 text-right min-w-[100px]">VGV</th>
                <th className="py-3.5 px-4 text-right min-w-[105px]">Comissão Total</th>
                <th className="py-3.5 px-4 text-center min-w-[95px]">Forma</th>
                <th className="py-3.5 px-4 text-right min-w-[105px]">Previsto (Imob)</th>
                <th className="py-3.5 px-4 text-right min-w-[100px]">Recebido</th>
                <th className="py-3.5 px-4 text-right min-w-[105px]">Saldo a Receber</th>
                <th className="py-3.5 px-4 text-center min-w-[105px]">Situação</th>
                <th className="py-3.5 px-4 text-right min-w-[130px]">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232A3B]">
              {filteredVendas.map((v) => {
                const isSelected = selectedVendasIds.includes(v.id)
                const valorPrevisto = round2(v.valor_previsto_imobiliaria ?? v.valor_comissao)
                const valorRecebido = round2(v.valor_recebido || 0)
                const saldoAReceber = Math.max(0, round2(valorPrevisto - valorRecebido))
                const situacaoDerivada: SituacaoRecebimento =
                  valorRecebido >= valorPrevisto && valorPrevisto > 0
                    ? 'Recebida'
                    : valorRecebido > 0
                      ? 'Parcial'
                      : 'A Receber'

                return (
                  <tr
                    key={v.id}
                    onClick={() => handleToggleSelectVenda(v.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#E63946]/10 hover:bg-[#E63946]/15' : 'hover:bg-[#1A2234]/50'
                    }`}
                  >
                    <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => handleToggleSelectVenda(v.id)}
                        aria-label={`Selecionar venda ${v.titulo_imovel}`}
                        className="data-[state=checked]:bg-[#E63946] data-[state=checked]:border-[#E63946] border-[#343D52]"
                      />
                    </td>
                    <td className="py-3.5 px-4 max-w-[240px]">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/25">
                          {v.codigo_referencia || `VENDA-${v.id.substring(0, 8)}`}
                        </span>
                        <span
                          className="font-semibold text-slate-100 truncate"
                          title={v.titulo_imovel}
                        >
                          {v.titulo_imovel}
                        </span>
                      </div>
                      <div
                        className="text-[11px] text-slate-400 truncate flex items-center gap-1 mt-0.5"
                        title={v.cliente || 'Cliente não informado'}
                      >
                        <User className="w-3 h-3 text-slate-500 shrink-0" />
                        <span>{v.cliente || 'Cliente não informado'}</span>
                        <span className="text-[10px] text-slate-500 ml-1">
                          • {getTipoLabel(v.tipo_venda)}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-slate-200 truncate">
                        {v.expand?.corretor?.nome || 'Corretor'}
                      </div>
                      {(() => {
                        const capts = getCaptadoresVenda(v)
                        if (capts.length === 0) return null
                        if (capts.length === 1) {
                          return (
                            <div className="text-[11px] text-amber-400/90 font-medium mt-0.5 truncate">
                              Captador: {capts[0].nome} (10%)
                            </div>
                          )
                        }
                        return (
                          <div className="text-[11px] text-amber-400/90 font-medium mt-0.5 truncate">
                            <span className="text-amber-300 font-semibold">Captadores: </span>
                            {capts.map((c) => c.nome).join(' + ')}
                          </div>
                        )
                      })()}
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-white tabular-nums">
                      {v.is_valor_fixo && v.valor_vgv === 0 ? '-' : formatCurrency(v.valor_vgv)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-slate-200 tabular-nums">
                      {formatCurrency(v.valor_comissao)}
                      {!v.is_valor_fixo && (
                        <span className="block text-[10px] text-slate-400 font-normal">
                          ({v.percentual_comissao}%)
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-center">{getFormaBadge(v.forma_pagamento)}</td>
                    <td className="py-3.5 px-4 text-right font-bold text-blue-300 tabular-nums">
                      {formatCurrency(valorPrevisto)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-emerald-400 tabular-nums">
                      {formatCurrency(valorRecebido)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold tabular-nums">
                      <span className={saldoAReceber > 0 ? 'text-amber-400' : 'text-slate-500'}>
                        {formatCurrency(saldoAReceber)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <div className="flex flex-col items-center gap-1">
                        {getSituacaoBadge(situacaoDerivada)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1 flex-wrap">
                        {saldoAReceber > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenRecebimentoModal(v)}
                            title="Registrar recebimento de valor no caixa"
                            className="h-7 px-2 text-[11px] font-bold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30 gap-1 rounded-lg"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Receber</span>
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleOpenDetalhesModal(v)}
                          title="Ver detalhes e recebimentos vinculados"
                          className="h-7 w-7 text-slate-400 hover:text-white hover:bg-slate-700/50"
                        >
                          <Building className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleOpenEditModal(v)}
                          title="Editar venda"
                          className="h-7 w-7 text-slate-400 hover:text-white hover:bg-slate-700/50"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleOpenDeleteModal(v)}
                          title="Excluir venda"
                          className="h-7 w-7 text-slate-400 hover:text-red-400 hover:bg-red-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                )
              })}

              {filteredVendas.length === 0 && (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Building className="w-8 h-8 text-slate-600" />
                      <p className="font-medium">Nenhuma entrada encontrada para os filtros.</p>
                      <p className="text-[11px] text-slate-600">
                        Clique no botão "+ Nova Entrada" para registrar uma comissão.
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal NOVA ENTRADA / EDITAR ENTRADA exatamente conforme os prints */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="bg-[#121722] border-[#232A3B] text-slate-100 w-[calc(100vw-1.5rem)] sm:w-[94vw] max-w-2xl max-h-[92vh] flex flex-col p-0 shadow-2xl rounded-2xl overflow-hidden">
          {/* Header Fixo */}
          <DialogHeader className="p-4 sm:p-5 pb-3 sm:pb-4 border-b border-[#232A3B]/80 bg-[#121722] shrink-0 text-left">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <DialogTitle className="text-sm sm:text-base font-black text-[#E63946] tracking-wider uppercase">
                  {editingVenda ? 'EDITAR ENTRADA' : 'NOVA ENTRADA'}
                </DialogTitle>
                {editingVenda?.codigo_referencia && (
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-300 border border-red-500/30">
                    {editingVenda.codigo_referencia}
                  </span>
                )}
              </div>
            </div>
            <DialogDescription className="text-[11px] sm:text-xs text-slate-400 mt-1 leading-relaxed">
              Preencha os dados da negociação para calcular e dividir a comissão automaticamente.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveVenda} className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Corpo Rolável */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
              {/* Linha 1: TIPO e COMPETÊNCIA */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                    TIPO *
                  </label>
                  <select
                    value={formTipo}
                    onChange={(e) => setFormTipo(e.target.value as TipoVenda)}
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
                      value={formCompetencia}
                      onChange={(e) => setFormCompetencia(e.target.value)}
                      className="w-full bg-[#0B0E14] border-[#232A3B] text-slate-100 text-xs rounded-lg h-10 px-3 pr-8 outline-none focus:border-[#E63946]"
                    />
                    <Calendar className="w-4 h-4 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  {formErrors.competencia && (
                    <p className="text-[10px] text-red-400 mt-0.5">{formErrors.competencia}</p>
                  )}
                </div>
              </div>

              {/* Linha 2: DATA DE RECEBIMENTO e CLIENTE COMPRADOR */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                    DATA DE RECEBIMENTO
                  </label>
                  <div className="relative">
                    <Input
                      type="date"
                      value={formDataRecebimento}
                      onChange={(e) => setFormDataRecebimento(e.target.value)}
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
                    value={formCliente}
                    onChange={(e) => setFormCliente(e.target.value)}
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
                  placeholder="Ex: Apartamento Bela Vista"
                  value={formTitulo}
                  onChange={(e) => setFormTitulo(e.target.value)}
                  className="bg-[#0B0E14] border-[#232A3B] text-xs h-10 text-slate-100 placeholder:text-slate-600"
                />
                {formErrors.titulo && (
                  <p className="text-[10px] text-red-400 mt-0.5">{formErrors.titulo}</p>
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
                    aria-checked={formFormaPagamento === 'Centralizada'}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setFormFormaPagamento('Centralizada')
                      }
                    }}
                    onClick={() => setFormFormaPagamento('Centralizada')}
                    className={`option-card p-3 rounded-xl cursor-pointer transition-all flex items-start gap-2.5 ${
                      formFormaPagamento === 'Centralizada' ? 'option-card-selected' : ''
                    }`}
                  >
                    <input
                      type="radio"
                      name="forma_pagamento"
                      checked={formFormaPagamento === 'Centralizada'}
                      onChange={() => setFormFormaPagamento('Centralizada')}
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
                    aria-checked={formFormaPagamento === 'Separada'}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setFormFormaPagamento('Separada')
                      }
                    }}
                    onClick={() => setFormFormaPagamento('Separada')}
                    className={`option-card p-3 rounded-xl cursor-pointer transition-all flex items-start gap-2.5 ${
                      formFormaPagamento === 'Separada' ? 'option-card-selected' : ''
                    }`}
                  >
                    <input
                      type="radio"
                      name="forma_pagamento"
                      checked={formFormaPagamento === 'Separada'}
                      onChange={() => setFormFormaPagamento('Separada')}
                      className="mt-0.5 accent-[#E63946] cursor-pointer"
                    />
                    <div>
                      <span className="option-card-title text-xs font-bold block">Separada</span>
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
                  onClick={() => setModoCalculo('%_vgv')}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-bold transition-all ${
                    modoCalculo === '%_vgv'
                      ? 'bg-[#E63946] text-white shadow-md'
                      : 'bg-[#0B0E14] border border-[#232A3B] text-slate-400 hover:text-white'
                  }`}
                >
                  % sobre VGV
                </button>
                <button
                  type="button"
                  onClick={() => setModoCalculo('valor_fixo')}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-bold transition-all ${
                    modoCalculo === 'valor_fixo'
                      ? 'bg-[#E63946] text-white shadow-md'
                      : 'bg-[#0B0E14] border border-[#232A3B] text-slate-400 hover:text-white'
                  }`}
                >
                  Valor Fixo
                </button>
              </div>

              {/* Campos de VGV e % Negociação OU Valor Fixo */}
              {modoCalculo === '%_vgv' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                      VALOR DO IMÓVEL (VGV) *
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Ex: 250000"
                      value={formVgv}
                      onChange={(e) =>
                        setFormVgv(e.target.value !== '' ? Number(e.target.value) : '')
                      }
                      className="bg-[#E9EEF9] text-[#0B0E14] font-bold text-sm h-10 border-0 focus:ring-2 focus:ring-[#E63946]"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">Usado para cálculo de metas</p>
                    {formErrors.vgv && (
                      <p className="text-[10px] text-red-400 mt-0.5">{formErrors.vgv}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                      % DA NEGOCIAÇÃO *
                    </label>
                    <Input
                      type="number"
                      step="0.1"
                      placeholder="6"
                      value={formPctNegociacao}
                      onChange={(e) =>
                        setFormPctNegociacao(e.target.value !== '' ? Number(e.target.value) : '')
                      }
                      className="bg-[#0B0E14] border-[#232A3B] text-slate-100 font-bold text-xs h-10"
                    />
                    {formErrors.pctNeg && (
                      <p className="text-[10px] text-red-400 mt-0.5">{formErrors.pctNeg}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                      COMISSÃO TOTAL (CALCULADO)
                    </label>
                    <div className="bg-[#0B0E14] border border-[#232A3B] text-slate-100 font-black text-sm h-10 px-3 flex items-center rounded-lg">
                      {formatNumberBR(comissaoTotalCalculada)}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                      VALOR DO IMÓVEL (VGV - OPCIONAL P/ METAS)
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="0"
                      value={formVgv}
                      onChange={(e) => setFormVgv(e.target.value ? Number(e.target.value) : '')}
                      className="bg-[#0B0E14] text-slate-100 text-xs h-10 border-[#232A3B]"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">Usado para cálculo de metas</p>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                      COMISSÃO TOTAL (VALOR FIXO) *
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Ex: 15000"
                      value={formValorFixoComissao}
                      onChange={(e) =>
                        setFormValorFixoComissao(
                          e.target.value !== '' ? Number(e.target.value) : '',
                        )
                      }
                      className="bg-[#E9EEF9] text-[#0B0E14] font-bold text-sm h-10 border-0 focus:ring-2 focus:ring-[#E63946]"
                    />
                    {formErrors.comissaoFixa && (
                      <p className="text-[10px] text-red-400 mt-0.5">{formErrors.comissaoFixa}</p>
                    )}
                  </div>
                </div>
              )}

              {/* SEÇÃO DIVISÃO DA COMISSÃO EXATAMENTE CONFORME OS PRINTS */}
              <div className="p-4 rounded-xl bg-[#0B0E14]/80 border border-[#232A3B] space-y-3">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  DIVISÃO DA COMISSÃO
                </label>

                {/* 3 Inputs de %: % IMOBILIÁRIA, % CORRETOR, % CAPTADOR */}
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                      % IMOBILIÁRIA
                    </label>
                    <Input
                      type="number"
                      value={pctImobiliaria}
                      onChange={(e) => setPctImobiliaria(Number(e.target.value))}
                      className="bg-[#0B0E14] border-[#232A3B] text-slate-100 font-bold text-xs h-10 text-center"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                      % CORRETOR
                    </label>
                    <Input
                      type="number"
                      value={pctCorretor}
                      onChange={(e) => setPctCorretor(Number(e.target.value))}
                      className="bg-[#0B0E14] border-[#232A3B] text-slate-100 font-bold text-xs h-10 text-center"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                      % CAPTADOR
                    </label>
                    <Input
                      type="number"
                      value={pctCaptador}
                      onChange={(e) => setPctCaptador(Number(e.target.value))}
                      className="bg-[#0B0E14] border-[#232A3B] text-slate-100 font-bold text-xs h-10 text-center"
                    />
                  </div>
                </div>

                {/* Linha de Resumo dos Valores em R$ (Calculados sobre a comissão total) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      Divisão sobre a comissão TOTAL ({formatCurrency(divisaoAoVivo.valorBase)}):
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
                        Corretor ({pctCorretor}%):
                      </span>
                      <span className="font-bold text-white block tabular-nums">
                        {formatCurrency(divisaoAoVivo.valorCorretor)}
                      </span>
                      <span className="text-[9px] text-emerald-400/80 block">Integral</span>
                    </div>

                    <div>
                      <span className="text-[10px] text-slate-400 block font-medium">
                        Captador ({pctCaptador}%):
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

                  {/* Se houver recebimento inicial informado, exibir resumo proporcional */}
                  {temRecebimentoInicial &&
                    Number(formValorRecebidoInicial) > 0 &&
                    (() => {
                      const totalC = divisaoAoVivo.valorBase
                      const recC = Number(formValorRecebidoInicial) || 0
                      const fracao = totalC > 0 ? Math.min(1, recC / totalC) : 0
                      return (
                        <div className="mt-2 pt-2 border-t border-amber-500/20 bg-amber-500/5 p-2 rounded-lg space-y-1.5">
                          <div className="flex items-center justify-between text-[10px] text-amber-300 font-bold uppercase">
                            <span>
                              Recebimento Inicial ({formatCurrency(recC)} ·{' '}
                              {(fracao * 100).toFixed(1)}%):
                            </span>
                            <span>Situação calculada automaticamente</span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                            <div>
                              <span className="text-[10px] text-slate-400 block">
                                Entrada no Caixa:
                              </span>
                              <span className="font-bold text-emerald-400 tabular-nums">
                                {formatCurrency(recC)}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-400 block">Corretor:</span>
                              <span className="font-bold text-white tabular-nums">
                                {formFormaPagamento === 'Separada'
                                  ? 'Direto (sem saída no caixa)'
                                  : formatCurrency(round2(divisaoAoVivo.valorCorretor * fracao))}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-400 block">Captador:</span>
                              <span className="font-bold text-white tabular-nums">
                                {formFormaPagamento === 'Separada'
                                  ? 'Direto (sem saída no caixa)'
                                  : formatCurrency(
                                      round2(divisaoAoVivo.valorCaptadorTotal * fracao),
                                    )}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-400 block">
                                Imposto Previsto:
                              </span>
                              <span className="font-bold text-red-400 tabular-nums">
                                {formatCurrency(divisaoAoVivo.valorImposto)}
                              </span>
                            </div>
                          </div>
                        </div>
                      )
                    })()}
                </div>

                {/* Destaque Líquido para Imobiliária */}
                <div className="pt-2 border-t border-[#232A3B]/40 flex items-center justify-between">
                  <span className="text-xs text-slate-400">Líquido total imobiliária:</span>
                  <span className="text-sm font-black text-emerald-400 tabular-nums">
                    {formatCurrency(divisaoAoVivo.valorImobiliariaLiquido)}
                  </span>
                </div>
              </div>

              {/* SELEÇÃO DE CORRETOR E CAPTADOR COM BOTÕES + 2º */}
              <div className="p-3.5 rounded-xl bg-[#0B0E14]/60 border border-[#232A3B] space-y-3">
                {/* Corretor Principal */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                      CORRETOR RESPONSÁVEL *
                    </label>
                    {!showSecondCorretor && (
                      <button
                        type="button"
                        onClick={() => setShowSecondCorretor(true)}
                        className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#121722] border border-[#232A3B] text-slate-300 hover:text-white"
                      >
                        + 2º
                      </button>
                    )}
                  </div>
                  <select
                    value={formCorretorPrincipal}
                    onChange={(e) => setFormCorretorPrincipal(e.target.value)}
                    className="w-full bg-[#121722] border border-[#232A3B] text-slate-100 text-xs rounded-lg h-9 px-2.5 outline-none focus:border-[#E63946]"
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
                  {formErrors.corretor && (
                    <p className="text-[10px] text-red-400 mt-0.5">{formErrors.corretor}</p>
                  )}
                </div>

                {/* 2º Corretor (Opcional) */}
                {showSecondCorretor && (
                  <div className="pt-2 border-t border-[#232A3B]/50 flex items-center gap-2">
                    <select
                      value={formCorretorSecundario}
                      onChange={(e) => setFormCorretorSecundario(e.target.value)}
                      className="flex-1 bg-[#121722] border border-[#232A3B] text-slate-100 text-xs rounded-lg h-9 px-2.5 outline-none focus:border-[#E63946]"
                    >
                      <option value="">Selecione 2º corretor...</option>
                      {corretores
                        .filter((c) => c.ativo && c.id !== formCorretorPrincipal)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nome} {c.creci ? `(CRECI ${c.creci})` : ''}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSecondCorretor(false)
                        setFormCorretorSecundario('')
                      }}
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
                    {!showSecondCaptador && (
                      <button
                        type="button"
                        onClick={() => setShowSecondCaptador(true)}
                        className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#121722] border border-[#232A3B] text-slate-300 hover:text-white"
                      >
                        + 2º
                      </button>
                    )}
                  </div>
                  <select
                    value={formCaptadores[0] || ''}
                    onChange={(e) => {
                      const id = e.target.value
                      if (id) {
                        setFormCaptadores([id, ...formCaptadores.slice(1)])
                      } else {
                        setFormCaptadores(formCaptadores.slice(1))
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

                {/* 2º Captador (Opcional) */}
                {showSecondCaptador && (
                  <div className="pt-2 border-t border-[#232A3B]/50 flex items-center gap-2">
                    <select
                      value={formCaptadores[1] || ''}
                      onChange={(e) => {
                        const id = e.target.value
                        const first = formCaptadores[0] || ''
                        if (id) {
                          setFormCaptadores(first ? [first, id] : [id])
                        } else {
                          setFormCaptadores(first ? [first] : [])
                        }
                      }}
                      className="flex-1 bg-[#121722] border border-[#232A3B] text-slate-100 text-xs rounded-lg h-9 px-2.5 outline-none focus:border-amber-400"
                    >
                      <option value="">Selecione 2º captador...</option>
                      {corretores
                        .filter((c) => c.ativo && c.id !== formCaptadores[0])
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nome} {c.creci ? `(CRECI ${c.creci})` : ''}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSecondCaptador(false)
                        if (formCaptadores.length > 1) {
                          setFormCaptadores([formCaptadores[0]])
                        }
                      }}
                      className="text-slate-400 hover:text-red-400 p-1.5"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Status da Venda */}
              <div className="pt-1">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                  STATUS DA NEGOCIAÇÃO
                </label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as VendaStatus)}
                  className="w-full bg-[#0B0E14] border border-[#232A3B] text-slate-100 text-xs rounded-lg h-9 px-2.5 outline-none focus:border-[#E63946]"
                >
                  <option value="realizada">Realizada</option>
                  <option value="pendente">Pendente</option>
                  <option value="cancelada">Cancelada</option>
                </select>
              </div>

              {/* Recebimento Inicial (Opcional - Estilo UAU/Imoview) */}
              <div className="p-3.5 rounded-xl bg-[#0B0E14] border border-[#232A3B] space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-white block">
                      {editingVenda
                        ? 'Registrar Novo Recebimento nesta Edição?'
                        : 'Esta venda já tem um recebimento inicial?'}
                    </span>
                    <span className="text-[11px] text-slate-400 block">
                      {editingVenda
                        ? `Já recebido: ${formatCurrency(editingVenda.valor_recebido || 0)} • Saldo: ${formatCurrency(Math.max(0, round2((editingVenda.valor_previsto_imobiliaria ?? editingVenda.valor_comissao) - (editingVenda.valor_recebido || 0))))}`
                        : 'Se preenchida, cria e consolida a entrada vinculada no caixa e calcula o saldo a receber.'}
                    </span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={temRecebimentoInicial}
                      onChange={(e) => {
                        const checked = e.target.checked
                        setTemRecebimentoInicial(checked)
                        if (checked && formValorRecebidoInicial === '') {
                          if (editingVenda) {
                            const saldo = Math.max(
                              0,
                              round2(
                                (editingVenda.valor_previsto_imobiliaria ??
                                  editingVenda.valor_comissao) - (editingVenda.valor_recebido || 0),
                              ),
                            )
                            setFormValorRecebidoInicial(saldo > 0 ? saldo : '')
                          } else {
                            // Sugerir previsto da imobiliária líquido
                            setFormValorRecebidoInicial(divisaoAoVivo.valorImobiliariaLiquido || '')
                          }
                        }
                      }}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-[#232A3B] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-500"></div>
                  </label>
                </div>

                {temRecebimentoInicial && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#232A3B]/60">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-emerald-400 mb-1">
                        VALOR RECEBIDO (R$) *
                      </label>
                      <Input
                        type="number"
                        placeholder="Ex: 3525.00"
                        value={formValorRecebidoInicial}
                        onChange={(e) =>
                          setFormValorRecebidoInicial(e.target.value ? Number(e.target.value) : '')
                        }
                        className="bg-[#121722] border-emerald-500/50 text-xs h-9 text-white font-bold"
                      />
                      {formErrors.valorRecebidoInicial && (
                        <p className="text-[10px] text-red-400 mt-0.5">
                          {formErrors.valorRecebidoInicial}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                        DATA DO RECEBIMENTO
                      </label>
                      <Input
                        type="date"
                        value={formDataRecebimentoInicial}
                        onChange={(e) => setFormDataRecebimentoInicial(e.target.value)}
                        className="bg-[#121722] border-[#232A3B] text-xs h-9 text-slate-100"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Rodapé Fixo */}
            <DialogFooter className="p-3.5 sm:p-4 px-4 sm:px-6 border-t border-[#232A3B]/80 bg-[#0E121B] flex flex-row items-center justify-end gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsModalOpen(false)}
                className="bg-transparent border-[#232A3B] text-slate-300 hover:bg-[#1A2234] text-xs h-9"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={saving}
                className="bg-[#E63946] hover:bg-[#D62839] text-white font-bold text-xs h-9 shadow-md shadow-red-900/20"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> Salvando...
                  </>
                ) : editingVenda ? (
                  'Salvar Alterações'
                ) : (
                  'Salvar Entrada'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Confirmação de Exclusão Individual */}
      <Dialog open={isDeleteModalOpen} onOpenChange={setIsDeleteModalOpen}>
        <DialogContent className="bg-[#121722] border-[#232A3B] text-slate-100 max-w-sm p-6 rounded-2xl shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-red-500" />
              Excluir Venda
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-300 mt-2">
              Tem certeza que deseja remover permanentemente esta venda e todas as transações
              financeiras e comissões vinculadas?
            </DialogDescription>
          </DialogHeader>

          {deletingVenda && (
            <div className="my-3 p-3 rounded-xl bg-[#0B0E14] border border-[#232A3B] text-xs space-y-1.5">
              <p className="font-semibold text-slate-100">{deletingVenda.titulo_imovel}</p>
              {deletingVenda.cliente && (
                <p className="text-[11px] text-slate-400">Cliente: {deletingVenda.cliente}</p>
              )}
              <div className="flex items-center justify-between text-slate-400 pt-1 border-t border-[#232A3B]">
                <span>Comissão:</span>
                <span className="font-bold text-emerald-400">
                  {formatCurrency(deletingVenda.valor_comissao)}
                </span>
              </div>
            </div>
          )}

          <DialogFooter className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={() => setIsDeleteModalOpen(false)}
              className="bg-transparent border-[#232A3B] text-slate-300 hover:bg-[#1A2234]"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="bg-red-600 hover:bg-red-700 text-white font-bold"
            >
              {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Excluir Definitivamente'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Confirmação de Exclusão em Lote (Bulk Delete) */}
      <Dialog open={isBulkDeleteModalOpen} onOpenChange={setIsBulkDeleteModalOpen}>
        <DialogContent className="bg-[#121722] border-[#232A3B] text-slate-100 max-w-sm p-6 rounded-2xl shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-red-500" />
              Excluir Vendas Selecionadas
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-300 mt-2">
              Tem certeza que deseja excluir permanentemente{' '}
              <strong className="text-white">
                {selectedVendasIds.length}{' '}
                {selectedVendasIds.length > 1 ? 'vendas selecionadas' : 'venda selecionada'}
              </strong>{' '}
              e seus respectivos lançamentos financeiros? Esta ação não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>

          <div className="my-3 p-3.5 rounded-xl bg-[#0B0E14] border border-[#232A3B] text-xs space-y-2">
            <div className="flex items-center justify-between text-slate-400">
              <span>Quantidade de vendas:</span>
              <span className="font-bold text-white">{selectedVendasIds.length}</span>
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>VGV total acumulado:</span>
              <span className="font-bold text-white">
                {formatCurrency(
                  vendas
                    .filter((v) => selectedVendasIds.includes(v.id))
                    .reduce((acc, curr) => acc + (curr.valor_vgv || 0), 0),
                )}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>Comissão total acumulada:</span>
              <span className="font-bold text-emerald-400">
                {formatCurrency(
                  vendas
                    .filter((v) => selectedVendasIds.includes(v.id))
                    .reduce((acc, curr) => acc + (curr.valor_comissao || 0), 0),
                )}
              </span>
            </div>
          </div>

          <DialogFooter className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDeletingBulk}
              onClick={() => setIsBulkDeleteModalOpen(false)}
              className="bg-transparent border-[#232A3B] text-slate-300 hover:bg-[#1A2234]"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={isDeletingBulk}
              onClick={handleConfirmBulkDelete}
              className="bg-red-600 hover:bg-red-700 text-white font-bold"
            >
              {isDeletingBulk ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                `Excluir ${selectedVendasIds.length} ${
                  selectedVendasIds.length > 1 ? 'Vendas' : 'Venda'
                }`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Registrar Recebimento */}
      <Dialog open={isRecebimentoModalOpen} onOpenChange={setIsRecebimentoModalOpen}>
        <DialogContent className="bg-[#121722] border-[#232A3B] text-slate-100 max-w-md p-0 shadow-2xl rounded-2xl overflow-hidden">
          <DialogHeader className="p-5 pb-3 border-b border-[#232A3B]/80 bg-[#121722] text-left">
            <div className="flex items-center gap-2">
              <DialogTitle className="text-sm font-black text-emerald-400 tracking-wider uppercase">
                REGISTRAR RECEBIMENTO
              </DialogTitle>
              {selectedVendaParaRecebimento?.codigo_referencia && (
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-300 border border-red-500/30">
                  {selectedVendaParaRecebimento.codigo_referencia}
                </span>
              )}
            </div>
            <DialogDescription className="text-xs text-slate-400 mt-1">
              {selectedVendaParaRecebimento?.titulo_imovel} • Previsto:{' '}
              <strong className="text-slate-200">
                {formatCurrency(
                  selectedVendaParaRecebimento
                    ? round2(
                        selectedVendaParaRecebimento.valor_previsto_imobiliaria ??
                          selectedVendaParaRecebimento.valor_comissao,
                      )
                    : 0,
                )}
              </strong>
            </DialogDescription>
          </DialogHeader>

          <div className="p-5 space-y-4">
            <div className="p-3 rounded-xl bg-[#0B0E14] border border-[#232A3B] text-xs space-y-1.5">
              <div className="flex items-center justify-between text-slate-400">
                <span>Já Recebido Anteriormente:</span>
                <span className="font-bold text-slate-200">
                  {formatCurrency(selectedVendaParaRecebimento?.valor_recebido || 0)}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-400">
                <span>Saldo Pendente Atual:</span>
                <span className="font-bold text-amber-400">
                  {formatCurrency(
                    selectedVendaParaRecebimento
                      ? Math.max(
                          0,
                          round2(
                            (selectedVendaParaRecebimento.valor_previsto_imobiliaria ??
                              selectedVendaParaRecebimento.valor_comissao) -
                              (selectedVendaParaRecebimento.valor_recebido || 0),
                          ),
                        )
                      : 0,
                  )}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-emerald-400 mb-1.5">
                VALOR RECEBIDO (R$) *
              </label>
              <Input
                type="number"
                step="0.01"
                placeholder="Ex: 3525.00"
                value={recComplementarValor}
                onChange={(e) =>
                  setRecComplementarValor(e.target.value !== '' ? Number(e.target.value) : '')
                }
                className="bg-[#0B0E14] border-emerald-500/50 text-white font-black text-sm h-11"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Gera automaticamente uma transação de entrada vinculada no fluxo de caixa.
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                DATA DO RECEBIMENTO *
              </label>
              <div className="relative">
                <Input
                  type="date"
                  value={recComplementarData}
                  onChange={(e) => setRecComplementarData(e.target.value)}
                  className="bg-[#0B0E14] border-[#232A3B] text-slate-100 text-xs h-10 pr-8"
                />
                <Calendar className="w-4 h-4 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>

          <DialogFooter className="p-4 border-t border-[#232A3B]/80 bg-[#0E121B] flex flex-row items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={savingRecebimento}
              onClick={() => setIsRecebimentoModalOpen(false)}
              className="bg-transparent border-[#232A3B] text-slate-300 hover:bg-[#1A2234] text-xs h-9"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={savingRecebimento}
              onClick={handleConfirmRecebimentoComplementar}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-9 shadow-md"
            >
              {savingRecebimento ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> Registrando...
                </>
              ) : (
                'Confirmar Recebimento'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Detalhes da Venda & Recebimentos Vinculados */}
      <Dialog open={isDetalhesModalOpen} onOpenChange={setIsDetalhesModalOpen}>
        <DialogContent className="bg-[#121722] border-[#232A3B] text-slate-100 max-w-2xl p-0 shadow-2xl rounded-2xl overflow-hidden max-h-[90vh] flex flex-col">
          <DialogHeader className="p-5 pb-3 border-b border-[#232A3B]/80 bg-[#121722] shrink-0 text-left">
            <div className="flex items-center gap-2">
              <DialogTitle className="text-sm sm:text-base font-black text-white tracking-wider uppercase">
                DETALHES DA VENDA
              </DialogTitle>
              {detalhesVenda?.codigo_referencia && (
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-300 border border-red-500/30">
                  {detalhesVenda.codigo_referencia}
                </span>
              )}
            </div>
            <DialogDescription className="text-xs text-slate-400 mt-1">
              {detalhesVenda?.titulo_imovel} • Cliente: {detalhesVenda?.cliente || 'Não informado'}
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Cards com resumo financeiro da venda */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-[#0B0E14] border border-[#232A3B]">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">VGV</span>
                <span className="text-sm font-bold text-white block mt-0.5 tabular-nums">
                  {formatCurrency(detalhesVenda?.valor_vgv || 0)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#0B0E14] border border-[#232A3B]">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  Comissão Total
                </span>
                <span className="text-sm font-bold text-slate-200 block mt-0.5 tabular-nums">
                  {formatCurrency(detalhesVenda?.valor_comissao || 0)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#0B0E14] border border-[#232A3B]">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  Previsto Imob
                </span>
                <span className="text-sm font-bold text-blue-300 block mt-0.5 tabular-nums">
                  {formatCurrency(
                    detalhesVenda
                      ? round2(
                          detalhesVenda.valor_previsto_imobiliaria ?? detalhesVenda.valor_comissao,
                        )
                      : 0,
                  )}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#0B0E14] border border-[#232A3B]">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  Saldo a Receber
                </span>
                <span className="text-sm font-bold text-amber-400 block mt-0.5 tabular-nums">
                  {formatCurrency(
                    detalhesVenda
                      ? Math.max(
                          0,
                          round2(
                            (detalhesVenda.valor_previsto_imobiliaria ??
                              detalhesVenda.valor_comissao) - (detalhesVenda.valor_recebido || 0),
                          ),
                        )
                      : 0,
                  )}
                </span>
              </div>
            </div>

            {/* Listagem de Recebimentos / Entradas Vinculadas */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Recebimentos Vinculados (Entradas no Caixa)
                </h4>
                <span className="text-[11px] text-slate-500">
                  {detalhesTransacoes.filter((t) => t.tipo === 'entrada').length} registro(s)
                </span>
              </div>

              {loadingDetalhes ? (
                <div className="py-8 flex items-center justify-center text-slate-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span className="text-xs">Carregando recebimentos...</span>
                </div>
              ) : (
                <div className="border border-[#232A3B] rounded-xl overflow-hidden bg-[#0B0E14]">
                  {detalhesTransacoes.filter((t) => t.tipo === 'entrada').length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Nenhum recebimento vinculado a esta venda ainda.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#232A3B] bg-[#0E121B] text-slate-400 text-[10px] font-bold uppercase">
                          <th className="py-2.5 px-3">Data</th>
                          <th className="py-2.5 px-3">Descrição / Origem</th>
                          <th className="py-2.5 px-3 text-center">Origem</th>
                          <th className="py-2.5 px-3 text-right">Valor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#232A3B]">
                        {detalhesTransacoes
                          .filter((t) => t.tipo === 'entrada')
                          .map((t) => {
                            const isExtrato =
                              t.descricao?.toLowerCase().includes('extrato') ||
                              t.descricao?.toLowerCase().includes('import') ||
                              t.observacoes?.toLowerCase().includes('extrato')
                            const dtStr = new Date(t.data).toLocaleDateString('pt-BR')
                            return (
                              <tr key={t.id} className="hover:bg-[#1A2234]/30">
                                <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                                  {dtStr}
                                </td>
                                <td className="py-2.5 px-3 text-slate-200">
                                  <span>{t.descricao}</span>
                                </td>
                                <td className="py-2.5 px-3 text-center">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                      isExtrato
                                        ? 'bg-purple-500/15 text-purple-300 border border-purple-500/30'
                                        : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                    }`}
                                  >
                                    {isExtrato ? 'Extrato' : 'Manual'}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right font-bold text-emerald-400 tabular-nums">
                                  {formatCurrency(t.valor)}
                                </td>
                              </tr>
                            )
                          })}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>

            {/* Demais lançamentos vinculados (repasses ou impostos) */}
            {detalhesTransacoes.filter((t) => t.tipo === 'saida').length > 0 && (
              <div className="space-y-2 pt-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Saídas e Repasses Vinculados no Caixa
                </h4>
                <div className="border border-[#232A3B] rounded-xl overflow-hidden bg-[#0B0E14]">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#232A3B] bg-[#0E121B] text-slate-400 text-[10px] font-bold uppercase">
                        <th className="py-2 px-3">Data</th>
                        <th className="py-2 px-3">Descrição</th>
                        <th className="py-2 px-3 text-center">Status</th>
                        <th className="py-2 px-3 text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#232A3B]">
                      {detalhesTransacoes
                        .filter((t) => t.tipo === 'saida')
                        .map((t) => (
                          <tr key={t.id} className="hover:bg-[#1A2234]/30">
                            <td className="py-2 px-3 text-slate-400 whitespace-nowrap">
                              {new Date(t.data).toLocaleDateString('pt-BR')}
                            </td>
                            <td className="py-2 px-3 text-slate-300">{t.descricao}</td>
                            <td className="py-2 px-3 text-center">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                  t.status === 'Pago'
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : 'bg-amber-500/15 text-amber-400'
                                }`}
                              >
                                {t.status || 'Pendente'}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-red-400 tabular-nums">
                              {formatCurrency(t.valor)}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="p-4 border-t border-[#232A3B]/80 bg-[#0E121B] flex flex-row items-center justify-between shrink-0">
            {detalhesVenda &&
              Math.max(
                0,
                round2(
                  (detalhesVenda.valor_previsto_imobiliaria ?? detalhesVenda.valor_comissao) -
                    (detalhesVenda.valor_recebido || 0),
                ),
              ) > 0 && (
                <Button
                  size="sm"
                  onClick={() => {
                    setIsDetalhesModalOpen(false)
                    handleOpenRecebimentoModal(detalhesVenda)
                  }}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-8 gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Registrar Recebimento</span>
                </Button>
              )}
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsDetalhesModalOpen(false)}
              className="bg-transparent border-[#232A3B] text-slate-300 hover:bg-[#1A2234] text-xs h-8 ml-auto"
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
