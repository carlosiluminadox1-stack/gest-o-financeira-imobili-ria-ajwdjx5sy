import pb from '@/lib/pocketbase/client'
import {
  Venda,
  Corretor,
  Comissao,
  MetaVGV,
  Transacao,
  TransacaoTipo,
  TransacaoCategoria,
  Despesa,
  DespesaCategoria,
  NotaFiscal,
  Fechamento,
  Configuracoes,
  SystemUser,
  FormaPagamento,
  SituacaoRecebimento,
  CategoriaFinanceira,
  CategoriaTipo,
  ImportacaoExtrato,
} from '@/types'
import type { ExtratoCategoriasMap } from '@/types/extratoCategoriasMap'
import { calcularDivisaoComissao, round2 } from '@/lib/comissaoCalculator'
import { getSaveErrorMessage } from '@/lib/pocketbase/errors'

// Converte qualquer erro de gravação em mensagem amigável em português,
// indicando qual campo/validação falhou (ex.: "Não foi possível salvar a venda.
// Corretor responsável: campo obrigatório não preenchido.").
function erroAmigavel(e: unknown, contexto: string): Error {
  return new Error(getSaveErrorMessage(e, contexto))
}

// User Management Service
export const UserService = {
  async getAll(): Promise<SystemUser[]> {
    return await pb.collection('users').getFullList<SystemUser>({
      sort: '-created',
    })
  },
  async create(data: {
    name: string
    email: string
    password: string
    perfil: 'socio' | 'secretaria'
  }): Promise<SystemUser> {
    const user = await pb.collection('users').create<SystemUser>({
      name: data.name,
      email: data.email,
      password: data.password,
      passwordConfirm: data.password,
      perfil: data.perfil,
    })

    // Init default settings if socio
    try {
      await pb.collection('configuracoes').create({
        user: user.id,
        percentual_imobiliaria: 50,
        percentual_corretor: 40,
        percentual_captador: 10,
        percentual_comissao_padrao: 6,
      })
    } catch {
      /* intentionally ignored */
    }

    return user
  },
  async update(
    id: string,
    data: { name?: string; email?: string; perfil?: 'socio' | 'secretaria'; password?: string },
  ): Promise<SystemUser> {
    const payload: any = { ...data }
    if (data.password) {
      payload.password = data.password
      payload.passwordConfirm = data.password
    } else {
      delete payload.password
    }
    return await pb.collection('users').update<SystemUser>(id, payload)
  },
  async delete(id: string): Promise<boolean> {
    return await pb.collection('users').delete(id)
  },
}

// Corretor Service
export const CorretorService = {
  async getAll(): Promise<Corretor[]> {
    return await pb.collection('corretores').getFullList<Corretor>({
      sort: 'nome',
    })
  },
  async getActives(): Promise<Corretor[]> {
    return await pb.collection('corretores').getFullList<Corretor>({
      filter: 'ativo = true',
      sort: 'nome',
    })
  },
  async create(data: Partial<Corretor>): Promise<Corretor> {
    return await pb.collection('corretores').create<Corretor>(data)
  },
  async update(id: string, data: Partial<Corretor>): Promise<Corretor> {
    return await pb.collection('corretores').update<Corretor>(id, data)
  },
  async delete(id: string): Promise<boolean> {
    return await pb.collection('corretores').delete(id)
  },
}

// Configuracoes Service
export const ConfigService = {
  async getForUser(userId: string): Promise<Configuracoes | null> {
    try {
      return await pb
        .collection('configuracoes')
        .getFirstListItem<Configuracoes>(`user = "${userId}"`)
    } catch {
      return null
    }
  },
  async saveForUser(userId: string, data: Partial<Configuracoes>): Promise<Configuracoes> {
    const existing = await this.getForUser(userId)
    if (existing) {
      return await pb.collection('configuracoes').update<Configuracoes>(existing.id, data)
    } else {
      return await pb.collection('configuracoes').create<Configuracoes>({
        user: userId,
        percentual_imobiliaria: data.percentual_imobiliaria ?? 50,
        percentual_corretor: data.percentual_corretor ?? 40,
        percentual_captador: data.percentual_captador ?? 10,
        percentual_comissao_padrao: data.percentual_comissao_padrao ?? 6,
      })
    }
  },
}

// Vendas Service with automatic commission distribution & cashflow integration
export const VendaService = {
  async getAll(filter?: string): Promise<Venda[]> {
    return await pb.collection('vendas').getFullList<Venda>({
      filter,
      sort: '-data_venda',
      expand: 'corretor,captador,captadores',
    })
  },
  async getById(id: string): Promise<Venda> {
    return await pb.collection('vendas').getOne<Venda>(id, {
      expand: 'corretor,captador,captadores',
    })
  },
  async create(data: {
    titulo_imovel: string
    cliente: string
    corretor: string
    captador?: string
    captadores?: string[]
    valor_vgv?: number
    percentual_comissao?: number
    valor_comissao?: number
    tipo_venda?: 'venda' | 'locacao' | 'administracao'
    data_recebimento?: string
    is_valor_fixo?: boolean
    pct_imobiliaria?: number
    pct_corretor?: number
    pct_captador?: number
    forma_pagamento?: FormaPagamento
    situacao_recebimento?: SituacaoRecebimento
    valor_recebido?: number
    valor_previsto_imobiliaria?: number
    data_venda: string
    status: 'realizada' | 'pendente' | 'cancelada'
    userId?: string
    recebimento_inicial?: {
      valor: number
      data: string
    }
  }): Promise<Venda> {
    const resolvedUserId = (data.userId || pb.authStore.record?.id || '').trim()
    if (!resolvedUserId) {
      throw new Error('Usuário não autenticado')
    }

    let config: Configuracoes | null = null
    try {
      config = await ConfigService.getForUser(resolvedUserId)
    } catch {
      /* ignore */
    }

    const valor_vgv =
      data.valor_vgv !== undefined && data.valor_vgv !== null ? round2(Number(data.valor_vgv)) : 0
    let valor_comissao = round2(
      data.valor_comissao !== undefined && data.valor_comissao !== null
        ? Number(data.valor_comissao)
        : (valor_vgv * (Number(data.percentual_comissao) || 0)) / 100,
    )

    let percentual_comissao =
      data.percentual_comissao !== undefined && data.percentual_comissao !== null
        ? Number(data.percentual_comissao)
        : 0

    // Quando modo valor_fixo sem percentual: percentual_comissao = valor_comissao/valor_vgv*100 se vgv>0, senão 0
    if (data.is_valor_fixo && (!percentual_comissao || percentual_comissao <= 0)) {
      percentual_comissao = valor_vgv > 0 ? (valor_comissao / valor_vgv) * 100 : 0
    }

    const forma = data.forma_pagamento || 'Centralizada'

    // Normalizar captadores
    const captadoresList =
      data.captadores && data.captadores.length > 0
        ? data.captadores.filter(Boolean)
        : data.captador && data.captador.trim().length > 0
          ? [data.captador.trim()]
          : []
    const primaryCaptador = captadoresList.length > 0 ? captadoresList[0] : undefined

    // Cálculo da divisão total prevista (previsto da imobiliária líquido de imposto)
    const pctImobConfig = data.pct_imobiliaria ?? config?.percentual_imobiliaria ?? 50
    const pctCorrConfig =
      data.pct_corretor ??
      (captadoresList.length > 0 ? (config?.percentual_corretor ?? 40) : 100 - pctImobConfig)
    const pctCaptConfig =
      data.pct_captador ?? (captadoresList.length > 0 ? (config?.percentual_captador ?? 10) : 0)

    const divisaoPrevista = calcularDivisaoComissao({
      valorBase: valor_comissao,
      formaPagamento: forma,
      temCaptador: captadoresList.length > 0,
      numCaptadores: captadoresList.length,
      pctImobConfig,
      pctCorrConfig,
      pctCaptConfig,
      aliquotaImposto: 6,
    })

    // O valor previsto a receber pela imobiliária é seu líquido após o imposto de 6%
    const valorPrevistoImob = round2(
      data.valor_previsto_imobiliaria ?? divisaoPrevista.valorImobiliariaLiquido,
    )

    // Recebimento inicial (se fornecido via prop direta ou recebimento_inicial)
    const valorRecebidoInicial = round2(
      data.recebimento_inicial && data.recebimento_inicial.valor > 0
        ? data.recebimento_inicial.valor
        : Number(data.valor_recebido || 0),
    )
    const dataRecebimentoInicial =
      data.recebimento_inicial?.data || data.data_recebimento || data.data_venda

    // Situação DERIVADA (sem digitação manual)
    const situacaoDerivada: SituacaoRecebimento =
      valorRecebidoInicial >= valorPrevistoImob && valorPrevistoImob > 0
        ? 'Recebida'
        : valorRecebidoInicial > 0
          ? 'Parcial'
          : 'A Receber'

    // Gerar código único de referência da negociação sequencial por ano: VENDA-{ano}-XXXX
    let codigo_referencia = ''
    try {
      const anoVenda = (data.data_venda || new Date().toISOString()).substring(0, 4)
      const countResult = await pb.collection('vendas').getList(1, 1, {
        filter: `codigo_referencia ~ "VENDA-${anoVenda}-"`,
      })
      const nextSeq = (countResult.totalItems + 1).toString().padStart(4, '0')
      codigo_referencia = `VENDA-${anoVenda}-${nextSeq}`
    } catch (e) {
      console.warn('Erro ao gerar codigo_referencia da venda:', e)
    }

    // Não enviar string vazia "" em relações opcionais: omitir o campo (undefined) quando vazio
    const createPayload: Record<string, unknown> = {
      titulo_imovel: data.titulo_imovel,
      cliente: data.cliente || '',
      tipo_venda: data.tipo_venda || 'venda',
      data_recebimento: dataRecebimentoInicial,
      is_valor_fixo: Boolean(data.is_valor_fixo),
      forma_pagamento: forma,
      situacao_recebimento: situacaoDerivada,
      valor_recebido: valorRecebidoInicial,
      valor_previsto_imobiliaria: valorPrevistoImob,
      pct_imobiliaria: pctImobConfig,
      pct_corretor: pctCorrConfig,
      pct_captador: pctCaptConfig,
      data_venda: data.data_venda,
      status: data.status,
      user: resolvedUserId,
      valor_comissao,
      percentual_comissao,
      codigo_referencia: codigo_referencia || undefined,
    }

    if (data.corretor && data.corretor.trim().length > 0) {
      createPayload.corretor = data.corretor.trim()
    }
    if (primaryCaptador) {
      createPayload.captador = primaryCaptador
    }
    if (captadoresList.length > 0) {
      createPayload.captadores = captadoresList
    }
    if (valor_vgv > 0 || !data.is_valor_fixo) {
      createPayload.valor_vgv = valor_vgv
    }

    let record: Venda
    try {
      record = await pb.collection('vendas').create<Venda>(createPayload)
    } catch (e) {
      throw erroAmigavel(e, 'a venda')
    }

    // Criar comissões previstas (status pendente / a pagar) para corretor e captadores
    // e comissão imobiliária (prevista / a receber se não recebida)
    try {
      // 1. Comissão imobiliária
      await pb.collection('comissoes').create({
        venda: record.id,
        parte: 'imobiliaria',
        percentual: divisaoPrevista.pctImobiliaria,
        valor: divisaoPrevista.valorImobiliariaLiquido,
        status: valorRecebidoInicial >= valorPrevistoImob ? 'recebida' : 'pendente',
        data_recebimento: valorRecebidoInicial > 0 ? dataRecebimentoInicial : undefined,
        user: resolvedUserId,
      })

      // 2. Comissão Corretor (a pagar / pendente)
      if (divisaoPrevista.valorCorretor > 0 && data.corretor) {
        await pb.collection('comissoes').create({
          venda: record.id,
          parte: 'corretor',
          corretor: data.corretor,
          percentual: divisaoPrevista.pctCorretor,
          valor: divisaoPrevista.valorCorretor,
          status: 'pendente',
          user: resolvedUserId,
        })
      }

      // 3. Comissão Captador (a pagar / pendente)
      if (divisaoPrevista.valorCaptadorTotal > 0 && captadoresList.length > 0) {
        for (const cId of captadoresList) {
          await pb.collection('comissoes').create({
            venda: record.id,
            parte: 'captador',
            corretor: cId,
            percentual: divisaoPrevista.pctPorCaptador,
            valor: divisaoPrevista.valorPorCaptador,
            status: 'pendente',
            user: resolvedUserId,
          })
        }
      }
    } catch (errCom) {
      console.warn('Erro ao registrar comissões previstas:', errCom)
    }

    // Se houver recebimento inicial (ou se a venda for realizada com valor inicial > 0)
    // criar transação de entrada e saídas de caixa correspondentes à regra
    if (valorRecebidoInicial > 0) {
      const tagForma = forma === 'Separada' ? ' [Separada]' : ' [Centralizada]'
      const codRef = codigo_referencia ? ` [${codigo_referencia}]` : ''

      // No modo Separada, entra só a parte da imobiliária (valorRecebidoInicial);
      // No modo Centralizada, se foi informado o valor recebido inicial, registra esse valor
      await pb.collection('transacoes').create({
        tipo: 'entrada',
        descricao: `Recebimento inicial de comissão${codRef} - ${data.titulo_imovel}${tagForma}`,
        categoria: 'comissao',
        valor: valorRecebidoInicial,
        data: dataRecebimentoInicial,
        data_competencia: data.data_venda,
        data_vencimento: dataRecebimentoInicial,
        status: 'Pago',
        consolidado: true,
        venda: record.id,
        user: resolvedUserId,
      })

      // Se modo Centralizada, gerar também saídas de repasse pendentes no caixa
      if (forma === 'Centralizada') {
        let corretorNome = 'Corretor'
        if (data.corretor) {
          try {
            const cRec = await pb.collection('corretores').getOne<Corretor>(data.corretor)
            corretorNome = cRec.nome
          } catch {
            /* ignore */
          }
        }
        if (divisaoPrevista.valorCorretor > 0) {
          await pb.collection('transacoes').create({
            tipo: 'saida',
            descricao: `Repasse comissão corretor (${corretorNome}) [Centralizada]${codRef} - ${data.titulo_imovel}`,
            categoria: 'repasse',
            valor: divisaoPrevista.valorCorretor,
            data: dataRecebimentoInicial,
            data_competencia: data.data_venda,
            data_vencimento: dataRecebimentoInicial,
            status: 'Pendente',
            consolidado: false,
            venda: record.id,
            user: resolvedUserId,
          })
        }
        if (divisaoPrevista.valorCaptadorTotal > 0 && captadoresList.length > 0) {
          for (const cId of captadoresList) {
            let captNome = 'Captador'
            try {
              const captRec = await pb.collection('corretores').getOne<Corretor>(cId)
              captNome = captRec.nome
            } catch {
              /* ignore */
            }
            await pb.collection('transacoes').create({
              tipo: 'saida',
              descricao: `Repasse comissão captador (${captNome}) [Centralizada]${codRef} - ${data.titulo_imovel}`,
              categoria: 'repasse',
              valor: divisaoPrevista.valorPorCaptador,
              data: dataRecebimentoInicial,
              data_competencia: data.data_venda,
              data_vencimento: dataRecebimentoInicial,
              status: 'Pendente',
              consolidado: false,
              venda: record.id,
              user: resolvedUserId,
            })
          }
        }
      }

      // Gerar saída de imposto (6% sobre a parte da imobiliária) no fluxo
      if (divisaoPrevista.valorImposto > 0) {
        await pb.collection('transacoes').create({
          tipo: 'saida',
          descricao: `Imposto Simples Nacional (6% s/ parte Imob)${codRef} - ${data.titulo_imovel}`,
          categoria: 'imposto',
          valor: divisaoPrevista.valorImposto,
          data: dataRecebimentoInicial,
          data_competencia: data.data_venda,
          data_vencimento: dataRecebimentoInicial,
          status: 'Pendente',
          consolidado: false,
          venda: record.id,
          user: resolvedUserId,
        })
      }
    }

    return record
  },
  async update(
    id: string,
    data: Partial<Venda> & {
      forma_pagamento?: FormaPagamento
      situacao_recebimento?: SituacaoRecebimento
      valor_recebido?: number
      pct_imobiliaria?: number
      pct_corretor?: number
      pct_captador?: number
    },
    userId: string,
  ): Promise<Venda> {
    let prev: Venda
    try {
      prev = await pb.collection('vendas').getOne<Venda>(id, {
        expand: 'corretor,captador,captadores',
      })
    } catch (e) {
      throw erroAmigavel(e, 'a venda')
    }
    const isValorFixo =
      data.is_valor_fixo !== undefined ? Boolean(data.is_valor_fixo) : Boolean(prev.is_valor_fixo)
    const valor_vgv = data.valor_vgv !== undefined ? data.valor_vgv : prev.valor_vgv
    const percentual_comissao =
      data.percentual_comissao !== undefined ? data.percentual_comissao : prev.percentual_comissao
    const valor_comissao = round2(
      data.valor_comissao !== undefined
        ? data.valor_comissao
        : isValorFixo
          ? prev.valor_comissao
          : (valor_vgv * percentual_comissao) / 100,
    )

    const forma = data.forma_pagamento ?? prev.forma_pagamento ?? 'Centralizada'
    const valorPrevistoImob = round2(
      data.valor_previsto_imobiliaria ?? prev.valor_previsto_imobiliaria ?? valor_comissao,
    )

    let novoValorRecebido = round2(
      data.valor_recebido !== undefined
        ? Number(data.valor_recebido)
        : Number(prev.valor_recebido ?? 0),
    )

    // Situação derivada automaticamente
    const situacao: SituacaoRecebimento =
      novoValorRecebido >= valorPrevistoImob && valorPrevistoImob > 0
        ? 'Recebida'
        : novoValorRecebido > 0
          ? 'Parcial'
          : 'A Receber'

    const prevValorRecebido = round2(Number(prev.valor_recebido ?? 0))
    const diferencaRecebida = round2(novoValorRecebido - prevValorRecebido)

    let captadoresList: string[] = []
    if (data.captadores !== undefined) {
      captadoresList = data.captadores.filter(Boolean)
    } else if (data.captador !== undefined) {
      captadoresList = data.captador ? [data.captador] : []
    } else if (prev.captadores && prev.captadores.length > 0) {
      captadoresList = prev.captadores
    } else if (prev.captador) {
      captadoresList = [prev.captador]
    }

    const primaryCaptador = captadoresList.length > 0 ? captadoresList[0] : null

    let updated: Venda
    try {
      updated = await pb.collection('vendas').update<Venda>(id, {
        ...data,
        captador: primaryCaptador,
        captadores: captadoresList,
        valor_comissao,
        forma_pagamento: forma,
        situacao_recebimento: situacao,
        valor_recebido: novoValorRecebido,
      })
    } catch (e) {
      throw erroAmigavel(e, 'a venda')
    }

    const statusNovo = data.status ?? prev.status
    const corretorId = data.corretor ?? prev.corretor
    const titulo = data.titulo_imovel ?? prev.titulo_imovel
    const cliente = data.cliente ?? prev.cliente
    const dataVenda = data.data_venda ?? prev.data_venda
    const dataRecebimento = data.data_recebimento ?? prev.data_recebimento ?? dataVenda

    // Se antes não era realizada e agora virou realizada
    if (statusNovo === 'realizada' && prev.status !== 'realizada' && novoValorRecebido > 0) {
      await this.processarRecebimentoVenda({
        vendaId: id,
        tituloImovel: titulo,
        clienteNome: cliente,
        corretorId,
        captadorId: primaryCaptador || undefined,
        captadoresIds: captadoresList,
        formaPagamento: forma,
        valorBase: novoValorRecebido,
        valorTotalComissao: valor_comissao,
        pctImob: data.pct_imobiliaria,
        pctCorr: data.pct_corretor,
        pctCapt: data.pct_captador,
        dataVenda: dataRecebimento,
        dataCompetencia: dataVenda,
        userId,
        ehComplementar: false,
      })
    } else if (statusNovo === 'realizada' && diferencaRecebida > 0) {
      // Edição de venda que aumentou o valor recebido: gerar fluxos sobre a diferença
      await this.processarRecebimentoVenda({
        vendaId: id,
        tituloImovel: titulo,
        clienteNome: cliente,
        corretorId,
        captadorId: primaryCaptador || undefined,
        captadoresIds: captadoresList,
        formaPagamento: forma,
        valorBase: diferencaRecebida,
        valorTotalComissao: valor_comissao,
        pctImob: data.pct_imobiliaria,
        pctCorr: data.pct_corretor,
        pctCapt: data.pct_captador,
        dataVenda: dataRecebimento,
        dataCompetencia: dataVenda,
        userId,
        ehComplementar: true,
      })
    }

    return updated
  },
  async delete(id: string): Promise<boolean> {
    // Delete associated transactions and commissions
    const [transacoes, commissions] = await Promise.all([
      pb.collection('transacoes').getFullList<Transacao>({ filter: `venda = "${id}"` }),
      pb.collection('comissoes').getFullList<Comissao>({ filter: `venda = "${id}"` }),
    ])

    for (const t of transacoes) {
      await pb.collection('transacoes').delete(t.id)
    }

    for (const c of commissions) {
      await pb.collection('comissoes').delete(c.id)
    }

    return await pb.collection('vendas').delete(id)
  },
  async processarRecebimentoVenda(params: {
    vendaId: string
    tituloImovel: string
    clienteNome?: string
    corretorId: string
    captadorId?: string
    captadoresIds?: string[]
    formaPagamento?: FormaPagamento
    valorBase: number // valor recebido efetivamente (ou parcela complementar)
    valorTotalComissao: number
    pctImob?: number
    pctCorr?: number
    pctCapt?: number
    dataVenda: string
    dataCompetencia?: string
    userId: string
    ehComplementar?: boolean
  }) {
    const {
      vendaId,
      tituloImovel,
      corretorId,
      captadorId,
      captadoresIds,
      formaPagamento = 'Centralizada',
      valorBase,
      pctImob: paramPctImob,
      pctCorr: paramPctCorr,
      pctCapt: paramPctCapt,
      dataVenda,
      dataCompetencia,
      userId,
      ehComplementar,
    } = params

    if (valorBase <= 0) return

    let config: Configuracoes | null = null
    if (userId) {
      config = await ConfigService.getForUser(userId)
    }

    // Identificar lista de captadores (seja array ou single id)
    let captadores: string[] = []
    if (captadoresIds && captadoresIds.length > 0) {
      captadores = captadoresIds.filter(Boolean)
    } else if (captadorId && captadorId.trim().length > 0) {
      captadores = [captadorId]
    }

    const numCaptadores = captadores.length
    const hasCaptador = numCaptadores > 0

    // Percentuais: se vierem customizados no form usa eles, senão usa config do usuário
    const pctImob = paramPctImob ?? config?.percentual_imobiliaria ?? 50
    const pctCorr =
      paramPctCorr ?? (hasCaptador ? (config?.percentual_corretor ?? 40) : 100 - pctImob)
    const pctCaptTotal = paramPctCapt ?? (hasCaptador ? (config?.percentual_captador ?? 10) : 0)

    // Usar cálculo centralizado e padronizado
    // Se recebimento parcial (ou comissão total > valorBase recebido nesta etapa),
    // calcular a divisão total da comissão e escalar proporcionalmente pela fração recebida,
    // garantindo exatamente a mesma base e fórmula da prévia ao vivo.
    const ehParcialOuFracionado =
      params.valorTotalComissao > 0 && (valorBase < params.valorTotalComissao || ehComplementar)

    let valCorr = 0
    let valCaptTotal = 0
    let valImobTotal = 0
    let valImposto = 0
    let valPorCaptador = 0
    let pctPorCaptador = 0
    let calc = calcularDivisaoComissao({
      valorBase,
      formaPagamento,
      temCaptador: hasCaptador,
      numCaptadores,
      pctImobConfig: pctImob,
      pctCorrConfig: pctCorr,
      pctCaptConfig: pctCaptTotal,
      aliquotaImposto: 6,
    })

    if (ehParcialOuFracionado) {
      const calcTotal = calcularDivisaoComissao({
        valorBase: params.valorTotalComissao,
        formaPagamento,
        temCaptador: hasCaptador,
        numCaptadores,
        pctImobConfig: pctImob,
        pctCorrConfig: pctCorr,
        pctCaptConfig: pctCaptTotal,
        aliquotaImposto: 6,
      })
      const frac = valorBase / params.valorTotalComissao
      valCorr = calcTotal.valorCorretor * frac
      valCaptTotal = calcTotal.valorCaptadorTotal * frac
      valImobTotal = calcTotal.valorImobiliariaLiquido * frac
      valImposto = calcTotal.valorImposto * frac
      valPorCaptador = calcTotal.valorPorCaptador * frac
      pctPorCaptador = calcTotal.pctPorCaptador
      calc = {
        ...calcTotal,
        valorBase,
        baseCalculoPartes: calcTotal.baseCalculoPartes * frac,
        valorImposto: valImposto,
        baseImposto: calcTotal.baseImposto * frac,
        valorImobiliariaLiquido: valImobTotal,
        valorImobiliariaBruto: calcTotal.valorImobiliariaBruto * frac,
        valorCorretor: valCorr,
        valorCaptadorTotal: valCaptTotal,
        valorPorCaptador: valPorCaptador,
      }
    } else {
      valCorr = calc.valorCorretor
      valCaptTotal = calc.valorCaptadorTotal
      valImobTotal = calc.valorImobiliariaLiquido
      valImposto = calc.valorImposto
      valPorCaptador = calc.valorPorCaptador
      pctPorCaptador = calc.pctPorCaptador
    }

    const dataIso = dataVenda || new Date().toISOString()
    const prefixoDesc = ehComplementar
      ? 'Recebimento complementar comissão'
      : 'Recebimento comissão'

    // Obter dados do corretor e dos captadores para descrição legível
    let corretorNome = 'Corretor'
    const captadoresNomes: Record<string, string> = {}

    try {
      if (corretorId) {
        const cRec = await pb.collection('corretores').getOne<Corretor>(corretorId)
        corretorNome = cRec.nome
      }
      for (const cId of captadores) {
        try {
          const captRec = await pb.collection('corretores').getOne<Corretor>(cId)
          captadoresNomes[cId] = captRec.nome
        } catch {
          captadoresNomes[cId] = 'Captador'
        }
      }
    } catch {
      /* intentionally ignored */
    }

    // 1. Criar transação de Entrada (categoria "comissao")
    // MODO SEPARADA: ENTRA APENAS a parte da imobiliária (calc.valorImobiliariaBruto)
    // MODO CENTRALIZADA: ENTRA a comissão bruta total recebida (valorBase)
    const valorEntradaCaixa = round2(
      formaPagamento === 'Separada' ? calc.valorImobiliariaBruto : valorBase,
    )

    const tagForma = formaPagamento === 'Separada' ? ' [Separada]' : ' [Centralizada]'
    await pb.collection('transacoes').create({
      tipo: 'entrada',
      descricao: `${prefixoDesc} - ${tituloImovel}${tagForma}`,
      categoria: 'comissao',
      valor: valorEntradaCaixa,
      data: dataIso,
      data_competencia: dataCompetencia || dataIso,
      data_vencimento: dataIso,
      status: 'Pago',
      consolidado: true,
      venda: vendaId,
      user: userId,
    })

    // 2. Gerar Saída Pendente para Corretor SOMENTE no modo Centralizada!
    // No modo Separada, o corretor recebe direto do cliente — NÃO gera transação no caixa.
    if (formaPagamento === 'Centralizada' && valCorr > 0) {
      await pb.collection('transacoes').create({
        tipo: 'saida',
        descricao: `Repasse comissão corretor (${corretorNome}) [Centralizada] - ${tituloImovel}${ehComplementar ? ' (Complementar)' : ''}`,
        categoria: 'repasse',
        valor: round2(valCorr),
        data: dataIso,
        data_competencia: dataCompetencia || dataIso,
        data_vencimento: dataIso,
        status: 'Pendente',
        consolidado: false,
        venda: vendaId,
        user: userId,
      })
    }

    // 3. Gerar Saída Pendente para cada Captador SOMENTE no modo Centralizada!
    // No modo Separada, captadores recebem direto do cliente — NÃO geram transação no caixa.
    if (formaPagamento === 'Centralizada' && hasCaptador && valCaptTotal > 0) {
      for (const cId of captadores) {
        const nomeCapt = captadoresNomes[cId] || 'Captador'
        const descDivisao = numCaptadores > 1 ? ` (${pctPorCaptador.toFixed(1)}% cada)` : ''

        await pb.collection('transacoes').create({
          tipo: 'saida',
          descricao: `Repasse comissão captador (${nomeCapt})${descDivisao} [Centralizada] - ${tituloImovel}${ehComplementar ? ' (Complementar)' : ''}`,
          categoria: 'repasse',
          valor: round2(valPorCaptador),
          data: dataIso,
          data_competencia: dataCompetencia || dataIso,
          data_vencimento: dataIso,
          status: 'Pendente',
          consolidado: false,
          venda: vendaId,
          user: userId,
        })
      }
    }

    // 4. Gerar Saída Pendente de Imposto (6% incidente exclusivamente sobre a parte da imobiliária)
    if (valImposto > 0) {
      const descImposto = `Imposto Simples Nacional (6% s/ parte Imob) - ${tituloImovel}${ehComplementar ? ' (Complementar)' : ''}`

      await pb.collection('transacoes').create({
        tipo: 'saida',
        descricao: descImposto,
        categoria: 'imposto',
        valor: round2(valImposto),
        data: dataIso,
        data_competencia: dataCompetencia || dataIso,
        data_vencimento: dataIso,
        status: 'Pendente',
        consolidado: false,
        venda: vendaId,
        user: userId,
      })
    }

    // 5. Registrar também em comissoes para histórico e relatórios de comissão (se ainda não existirem para esta venda)
    try {
      const comissoesExistentes = await pb.collection('comissoes').getFullList<Comissao>({
        filter: `venda = "${vendaId}"`,
      })
      if (comissoesExistentes.length === 0) {
        // Imobiliária (registra valor líquido que restou para a imobiliária)
        await pb.collection('comissoes').create({
          venda: vendaId,
          parte: 'imobiliaria',
          percentual: calc.pctImobiliaria,
          valor: round2(valImobTotal),
          status: 'recebida',
          data_recebimento: dataIso,
          user: userId,
        })

        // Corretor
        if (valCorr > 0) {
          await pb.collection('comissoes').create({
            venda: vendaId,
            parte: 'corretor',
            corretor: corretorId,
            percentual: calc.pctCorretor,
            valor: round2(valCorr),
            status: 'pendente',
            user: userId,
          })
        }

        // Captadores (lançamento individual para cada corretor captador)
        if (hasCaptador && valCaptTotal > 0) {
          for (const cId of captadores) {
            await pb.collection('comissoes').create({
              venda: vendaId,
              parte: 'captador',
              corretor: cId,
              percentual: pctPorCaptador,
              valor: round2(valPorCaptador),
              status: 'pendente',
              user: userId,
            })
          }
        }
      }
    } catch (e) {
      console.warn('Erro ao verificar/criar comissões no recebimento complementar:', e)
    }
  },

  // Registrar recebimento complementar ou direto na tela de Vendas
  async registrarRecebimentoVenda(params: {
    vendaId: string
    valor: number
    dataRecebimento?: string
    userId: string
    origem?: 'manual' | 'extrato'
  }): Promise<Venda> {
    const { vendaId, valor, dataRecebimento, userId } = params
    const v = await pb.collection('vendas').getOne<Venda>(vendaId)

    const dataIso = dataRecebimento
      ? dataRecebimento.includes('T')
        ? dataRecebimento
        : new Date(dataRecebimento + 'T12:00:00Z').toISOString()
      : new Date().toISOString()

    const novoValorRecebido = round2((v.valor_recebido || 0) + valor)
    const valorPrevisto = v.valor_previsto_imobiliaria ?? v.valor_comissao
    const novaSituacao: SituacaoRecebimento =
      novoValorRecebido >= valorPrevisto
        ? 'Recebida'
        : novoValorRecebido > 0
          ? 'Parcial'
          : 'A Receber'

    // Atualizar venda
    let updated: Venda
    try {
      updated = await pb.collection('vendas').update<Venda>(vendaId, {
        valor_recebido: novoValorRecebido,
        situacao_recebimento: novaSituacao,
        data_recebimento: dataIso,
      })
    } catch (e) {
      throw erroAmigavel(e, 'o recebimento')
    }

    // Criar entrada no fluxo de caixa (transacao)
    const tagForma = v.forma_pagamento === 'Separada' ? ' [Separada]' : ' [Centralizada]'
    const codRef = v.codigo_referencia ? ` [${v.codigo_referencia}]` : ''
    await pb.collection('transacoes').create({
      tipo: 'entrada',
      descricao: `Recebimento de venda${codRef} - ${v.titulo_imovel}${tagForma}`,
      categoria: 'comissao',
      valor: round2(valor),
      data: dataIso,
      data_competencia: v.data_venda || dataIso,
      data_vencimento: dataIso,
      status: 'Pago',
      consolidado: true,
      venda: vendaId,
      user: userId,
    })

    return updated
  },

  // Vincular uma transação de entrada existente (ex: importada do extrato) a uma venda
  async vincularTransacaoAVenda(params: {
    transacaoId: string
    vendaId: string
    userId: string
  }): Promise<{ venda: Venda; transacao: Transacao }> {
    const { transacaoId, vendaId, userId } = params
    const [transacao, venda] = await Promise.all([
      pb.collection('transacoes').getOne<Transacao>(transacaoId),
      pb.collection('vendas').getOne<Venda>(vendaId),
    ])

    const valorEntrada = round2(transacao.valor)
    const novoValorRecebido = round2((venda.valor_recebido || 0) + valorEntrada)
    const valorPrevisto = venda.valor_previsto_imobiliaria ?? venda.valor_comissao
    const novaSituacao: SituacaoRecebimento =
      novoValorRecebido >= valorPrevisto
        ? 'Recebida'
        : novoValorRecebido > 0
          ? 'Parcial'
          : 'A Receber'

    // 1. Atualizar a venda com o novo valor_recebido e situação derivada
    let updatedVenda: Venda
    try {
      updatedVenda = await pb.collection('vendas').update<Venda>(vendaId, {
        valor_recebido: novoValorRecebido,
        situacao_recebimento: novaSituacao,
        data_recebimento: transacao.data || venda.data_recebimento,
      })
    } catch (e) {
      throw erroAmigavel(e, 'o recebimento')
    }

    // 2. Atualizar a transação vinculando à venda e ajustando descrição/categoria
    const codRef = venda.codigo_referencia ? ` [${venda.codigo_referencia}]` : ''
    const updatedTransacao = await pb.collection('transacoes').update<Transacao>(transacaoId, {
      venda: vendaId,
      categoria: 'comissao',
      descricao: `${transacao.descricao}${codRef}`,
      consolidado: true,
      status: 'Pago',
      user: transacao.user || userId,
    })

    return { venda: updatedVenda, transacao: updatedTransacao }
  },
}

// Comissoes Service
export const ComissaoService = {
  async getAll(filter?: string): Promise<Comissao[]> {
    return await pb.collection('comissoes').getFullList<Comissao>({
      filter,
      sort: '-created',
      expand: 'venda,corretor,venda.corretor,venda.captador,venda.captadores',
    })
  },
  async registrarRecebimento(comissaoId: string, userId: string): Promise<void> {
    const comissao = await pb.collection('comissoes').getOne<Comissao>(comissaoId, {
      expand: 'venda',
    })

    const now = new Date()
    const todayIso = now.toISOString()
    const year = now.getFullYear()

    // 1. Mark commission as recebida
    await pb.collection('comissoes').update(comissaoId, {
      status: 'recebida',
      data_recebimento: todayIso,
    })

    const vendaTitulo = comissao.expand?.venda?.titulo_imovel || 'Imóvel'
    const clienteNome = comissao.expand?.venda?.cliente || 'Cliente'

    // 2. Create entry transaction (comissao)
    await pb.collection('transacoes').create({
      tipo: 'entrada',
      descricao: `Recebimento comissão - ${vendaTitulo}`,
      categoria: 'comissao',
      valor: round2(comissao.valor),
      data: todayIso,
      status: 'Pago',
      consolidado: true,
      venda: comissao.venda,
      comissao: comissao.id,
      user: userId,
    })

    // 3. Generate unique invoice number NF-YYYY-NNNN
    const countNFs = await pb.collection('notas_fiscais').getList(1, 1, {
      filter: `numero ~ "NF-${year}"`,
      sort: '-created',
    })
    const nextNum = (countNFs.totalItems + 1).toString().padStart(4, '0')
    const nfNumero = `NF-${year}-${nextNum}`

    // 4. Calculate 6% tax
    const taxa = 6
    const valorImposto = round2((comissao.valor * taxa) / 100)

    // 5. Create invoice
    await pb.collection('notas_fiscais').create({
      numero: nfNumero,
      venda: comissao.venda,
      cliente: clienteNome,
      valor: round2(comissao.valor),
      taxa,
      valor_imposto: valorImposto,
      data_emissao: todayIso,
      status: 'emitida',
      user: userId,
    })

    // 6. Create exit transaction for tax (imposto)
    await pb.collection('transacoes').create({
      tipo: 'saida',
      descricao: `Imposto Simples Nacional (6%) - ${nfNumero}`,
      categoria: 'imposto',
      valor: valorImposto,
      data: todayIso,
      status: 'Pendente',
      consolidado: false,
      venda: comissao.venda,
      user: userId,
    })
  },
  async registrarPagamento(comissaoId: string, userId: string): Promise<void> {
    const comissao = await pb.collection('comissoes').getOne<Comissao>(comissaoId, {
      expand: 'venda,corretor',
    })

    const now = new Date()
    const todayIso = now.toISOString()

    // 1. Mark commission as paga
    await pb.collection('comissoes').update(comissaoId, {
      status: 'paga',
      data_recebimento: todayIso,
    })

    // 2. AÇÃO 3: NUNCA criar nova transação no fluxo!
    // Se modo Centralizada e parte !== 'imobiliaria', apenas localizar a transação de repasse
    // pendente já gerada pela venda e marcá-la como paga/consolidada.
    const formaPagamento = comissao.expand?.venda?.forma_pagamento || 'Centralizada'
    if (formaPagamento === 'Centralizada' && comissao.parte !== 'imobiliaria' && comissao.venda) {
      try {
        const transacoesVenda = await pb.collection('transacoes').getFullList<Transacao>({
          filter: `venda = "${comissao.venda}" && categoria = "repasse" && tipo = "saida"`,
        })

        // Encontrar a transação de repasse correspondente com mesmo valor (ou vinculada à comissão)
        const transacaoCorrespondente = transacoesVenda.find(
          (t) =>
            t.comissao === comissao.id || Math.abs(Number(t.valor) - Number(comissao.valor)) < 0.01,
        )

        if (transacaoCorrespondente) {
          await pb.collection('transacoes').update(transacaoCorrespondente.id, {
            status: 'Pago',
            consolidado: true,
            comissao: comissao.id,
          })
        }
      } catch (err) {
        console.warn('Erro ao atualizar transação de repasse correspondente:', err)
      }
    }
  },
  async markAsPaid(comissaoId: string): Promise<void> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Usuário não autenticado')
    return this.registrarPagamento(comissaoId, userId)
  },
}

// Metas VGV Service
export const MetaVGVService = {
  async getAll(): Promise<MetaVGV[]> {
    return await pb.collection('metas_vgv').getFullList<MetaVGV>({
      sort: '-data_inicio',
    })
  },
  async create(data: Partial<MetaVGV>): Promise<MetaVGV> {
    return await pb.collection('metas_vgv').create<MetaVGV>(data)
  },
  async update(id: string, data: Partial<MetaVGV>): Promise<MetaVGV> {
    return await pb.collection('metas_vgv').update<MetaVGV>(id, data)
  },
  async delete(id: string): Promise<boolean> {
    return await pb.collection('metas_vgv').delete(id)
  },
}

export const MetaService = {
  async getAll(): Promise<MetaVGV[]> {
    return await pb.collection('metas_vgv').getFullList<MetaVGV>({
      sort: '-data_inicio',
    })
  },
  async create(data: Partial<MetaVGV>): Promise<MetaVGV> {
    return await pb.collection('metas_vgv').create<MetaVGV>(data)
  },
  async update(id: string, data: Partial<MetaVGV>): Promise<MetaVGV> {
    return await pb.collection('metas_vgv').update<MetaVGV>(id, data)
  },
  async delete(id: string): Promise<boolean> {
    return await pb.collection('metas_vgv').delete(id)
  },
}

// Transacoes Service
export const TransacaoService = {
  async getAll(filter?: string): Promise<Transacao[]> {
    return await pb.collection('transacoes').getFullList<Transacao>({
      filter,
      sort: '-data',
      expand: 'venda,comissao',
    })
  },
  async create(data: Partial<Transacao>): Promise<Transacao> {
    const payload: Partial<Transacao> = {
      ...data,
      status: data.status || (data.consolidado ? 'Pago' : 'Pendente'),
    }
    if (data.valor !== undefined) {
      payload.valor = round2(data.valor)
    }
    return await pb.collection('transacoes').create<Transacao>(payload)
  },
  async createRecorrente(data: {
    tipo: TransacaoTipo
    descricao: string
    categoria: TransacaoCategoria
    valor: number
    data: string // YYYY-MM-DD or ISO
    data_competencia_iso?: string // ISO string of starting competence
    data_vencimento?: string // YYYY-MM-DD or ISO
    recorrencia_meses: number
    user: string
  }): Promise<Transacao[]> {
    const totalMeses = Math.max(1, Math.min(60, Math.floor(Number(data.recorrencia_meses) || 1)))
    const baseDescricao = data.descricao?.trim() || 'Transação'
    const valor = Number(data.valor)

    const baseRegistroDate = data.data.includes('T')
      ? new Date(data.data)
      : new Date(data.data + 'T12:00:00Z')

    const baseVencDate = data.data_vencimento
      ? data.data_vencimento.includes('T')
        ? new Date(data.data_vencimento)
        : new Date(data.data_vencimento + 'T12:00:00Z')
      : null

    const baseCompDate = data.data_competencia_iso ? new Date(data.data_competencia_iso) : null

    const createdRecords: Transacao[] = []

    for (let i = 0; i < totalMeses; i++) {
      const registroDate = i === 0 ? baseRegistroDate : addMonthsToDate(baseRegistroDate, i)
      const vencDate = baseVencDate ? addMonthsToDate(baseVencDate, i) : undefined
      const compDate = baseCompDate ? addMonthsToDate(baseCompDate, i) : undefined

      const parcelaSuffix = totalMeses > 1 ? ` (${i + 1}/${totalMeses})` : ''
      const descFinal = `${baseDescricao}${parcelaSuffix}`

      const payload: Partial<Transacao> = {
        tipo: data.tipo,
        descricao: descFinal,
        categoria: data.categoria,
        valor: round2(valor),
        data: registroDate.toISOString(),
        data_competencia: compDate ? compDate.toISOString() : undefined,
        data_vencimento: vencDate ? vencDate.toISOString() : undefined,
        consolidado: false,
        status: 'Pendente',
        user: data.user,
      }
      const rec = await this.create(payload)
      createdRecords.push(rec)
    }

    return createdRecords
  },
  async update(id: string, data: Partial<Transacao>): Promise<Transacao> {
    const payload = { ...data }
    if (payload.valor !== undefined) {
      payload.valor = round2(payload.valor)
    }
    const updated = await pb.collection('transacoes').update<Transacao>(id, payload)

    // Se houver despesa vinculada e o status mudou, sincronizar despesa
    if (updated.despesa && (data.status !== undefined || data.consolidado !== undefined)) {
      try {
        const nextStatus =
          data.status === 'Pago' || (data.consolidado && data.status !== 'Pendente')
            ? 'Pago'
            : data.status === 'Cancelado'
              ? 'Cancelado'
              : 'Pendente'
        await pb.collection('despesas').update(updated.despesa, { status: nextStatus })
      } catch (e) {
        console.warn('Erro ao sincronizar despesa a partir da transação:', e)
      }
    }

    return updated
  },
  async delete(id: string): Promise<boolean> {
    return await pb.collection('transacoes').delete(id)
  },
  async getOne(id: string): Promise<Transacao> {
    return await pb.collection('transacoes').getOne<Transacao>(id, { expand: 'venda,comissao' })
  },
}

// Helper to add months preserving day or clamping to end of month (using UTC for date-only consistency)
function addMonthsToDate(date: Date, monthsToAdd: number): Date {
  const result = new Date(date.getTime())
  const originalDay = result.getUTCDate()
  const currentMonth = result.getUTCMonth()
  const currentYear = result.getUTCFullYear()

  const targetTotalMonths = currentMonth + monthsToAdd
  const targetYear = currentYear + Math.floor(targetTotalMonths / 12)
  const targetMonth = ((targetTotalMonths % 12) + 12) % 12

  // Set to 1st of target month first
  result.setUTCFullYear(targetYear)
  result.setUTCMonth(targetMonth, 1)

  // Find max days in the target month (day 0 of targetMonth + 1 in targetYear)
  const maxDaysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
  result.setUTCDate(Math.min(originalDay, maxDaysInTargetMonth))

  return result
}

// Despesas Service
export const DespesaService = {
  async getAll(filter?: string): Promise<Despesa[]> {
    return await pb.collection('despesas').getFullList<Despesa>({
      filter,
      sort: '-data_vencimento,-data',
    })
  },
  async create(data: Partial<Despesa>, userId: string): Promise<Despesa> {
    const isPaid = data.status === 'Pago'
    const record = await pb.collection('despesas').create<Despesa>({
      ...data,
      user: userId,
    })

    // Automatically create exit transaction linked to the expense
    try {
      await pb.collection('transacoes').create({
        tipo: 'saida',
        descricao: record.descricao,
        categoria: record.categoria,
        valor: round2(record.valor),
        data: record.data,
        data_competencia: record.data_competencia || null,
        data_vencimento: record.data_vencimento || null,
        status: record.status || 'Pendente',
        observacoes: record.observacoes || '',
        consolidado: isPaid,
        despesa: record.id,
        user: userId,
      })
    } catch (e) {
      console.warn('Erro ao criar transação para despesa:', e)
    }

    return record
  },
  async createRecorrente(
    data: {
      descricao?: string
      categoria: DespesaCategoria
      valor: number
      data_registro?: string
      data_competencia_mes?: string // YYYY-MM
      data_vencimento: string // YYYY-MM-DD
      status?: 'Pendente' | 'Pago' | 'Cancelado'
      recorrencia_meses: number
      observacoes?: string
    },
    userId: string,
  ): Promise<Despesa[]> {
    const totalMeses = Math.max(1, Math.min(60, Math.floor(Number(data.recorrencia_meses) || 1)))
    const baseDescricao = data.descricao?.trim() || ''
    const status = data.status || 'Pendente'
    const valor = Number(data.valor)
    const categoria = data.categoria || 'outros'
    const observacoes = data.observacoes?.trim() || ''

    // Data de vencimento base
    const baseVencDate = data.data_vencimento
      ? data.data_vencimento.includes('T')
        ? new Date(data.data_vencimento)
        : new Date(data.data_vencimento + 'T12:00:00Z')
      : new Date()

    // Data de competência base
    let baseCompDate: Date
    if (data.data_competencia_mes) {
      const [anoStr, mesStr] = data.data_competencia_mes.split('-')
      baseCompDate = new Date(Date.UTC(parseInt(anoStr, 10), parseInt(mesStr, 10) - 1, 1, 12, 0, 0))
    } else {
      // Usa o mês e ano do vencimento ou data atual
      baseCompDate = new Date(
        Date.UTC(baseVencDate.getUTCFullYear(), baseVencDate.getUTCMonth(), 1, 12, 0, 0),
      )
    }

    const baseRegistroDate = data.data_registro
      ? data.data_registro.includes('T')
        ? new Date(data.data_registro)
        : new Date(data.data_registro + 'T12:00:00Z')
      : new Date()

    const createdRecords: Despesa[] = []

    for (let i = 0; i < totalMeses; i++) {
      // Incrementar 1 mês para cada parcela subsequente
      const vencDate = addMonthsToDate(baseVencDate, i)
      const compDate = addMonthsToDate(baseCompDate, i)

      // Data de registro para parcelas futuras
      const registroDate = i === 0 ? baseRegistroDate : addMonthsToDate(baseRegistroDate, i)

      const parcelaSuffix = totalMeses > 1 ? ` (${i + 1}/${totalMeses})` : ''
      const descFinal = baseDescricao
        ? `${baseDescricao}${parcelaSuffix}`
        : totalMeses > 1
          ? `Despesa (${i + 1}/${totalMeses})`
          : 'Despesa'

      const despesaPayload: Partial<Despesa> = {
        descricao: descFinal,
        categoria,
        valor,
        data: registroDate.toISOString(),
        data_competencia: compDate.toISOString(),
        data_vencimento: vencDate.toISOString(),
        recorrente: totalMeses > 1,
        frequencia: totalMeses > 1 ? 'mensal' : undefined,
        ativa: true,
        status,
        observacoes,
      }

      const rec = await this.create(despesaPayload, userId)
      createdRecords.push(rec)
    }

    return createdRecords
  },
  async update(id: string, data: Partial<Despesa>): Promise<Despesa> {
    const updated = await pb.collection('despesas').update<Despesa>(id, data)

    // Sincronizar transações vinculadas se o status, valor, descricao, data ou categoria mudou
    try {
      const linkedTransacoes = await pb.collection('transacoes').getFullList<Transacao>({
        filter: `despesa = "${id}"`,
      })

      const isPaid = data.status === 'Pago'
      const tPayload: Partial<Transacao> = {}
      if (data.status !== undefined) {
        tPayload.status = data.status
        tPayload.consolidado = isPaid
      }
      if (data.descricao !== undefined) tPayload.descricao = data.descricao
      if (data.valor !== undefined) tPayload.valor = round2(data.valor)
      if (data.categoria !== undefined) tPayload.categoria = data.categoria
      if (data.data !== undefined) tPayload.data = data.data
      if (data.data_competencia !== undefined) tPayload.data_competencia = data.data_competencia
      if (data.data_vencimento !== undefined) tPayload.data_vencimento = data.data_vencimento

      if (Object.keys(tPayload).length > 0) {
        for (const lt of linkedTransacoes) {
          await pb.collection('transacoes').update(lt.id, tPayload)
        }
      }
    } catch (e) {
      console.warn('Erro ao sincronizar transações vinculadas à despesa:', e)
    }

    return updated
  },
  async delete(id: string): Promise<boolean> {
    // Excluir também transações vinculadas
    try {
      const linkedTransacoes = await pb.collection('transacoes').getFullList<Transacao>({
        filter: `despesa = "${id}"`,
      })
      for (const lt of linkedTransacoes) {
        await pb.collection('transacoes').delete(lt.id)
      }
    } catch (e) {
      console.warn('Erro ao excluir transações vinculadas à despesa:', e)
    }

    return await pb.collection('despesas').delete(id)
  },
}

// Notas Fiscais Service
export const NotaFiscalService = {
  async getAll(filter?: string): Promise<NotaFiscal[]> {
    return await pb.collection('notas_fiscais').getFullList<NotaFiscal>({
      filter,
      sort: '-data_emissao',
      expand: 'venda',
    })
  },
  async create(data: {
    numero?: string
    venda?: string
    cliente: string
    valor: number
    taxa?: number
    data_emissao: string
    userId: string
  }): Promise<NotaFiscal> {
    const year = new Date(data.data_emissao).getFullYear()
    let numero = data.numero
    if (!numero || numero.trim() === '') {
      const countNFs = await pb.collection('notas_fiscais').getList(1, 1, {
        filter: `numero ~ "NF-${year}"`,
        sort: '-created',
      })
      const nextNum = (countNFs.totalItems + 1).toString().padStart(4, '0')
      numero = `NF-${year}-${nextNum}`
    }

    const taxa = data.taxa ?? 6
    const valor_imposto = (data.valor * taxa) / 100

    return await pb.collection('notas_fiscais').create<NotaFiscal>({
      numero,
      venda: data.venda || null,
      cliente: data.cliente,
      valor: data.valor,
      taxa,
      valor_imposto,
      data_emissao: data.data_emissao,
      status: 'emitida',
      user: data.userId,
    })
  },
  async cancel(id: string): Promise<NotaFiscal> {
    return await pb.collection('notas_fiscais').update<NotaFiscal>(id, {
      status: 'cancelada',
    })
  },
}

// Fechamentos Service
export const FechamentoService = {
  async getAll(): Promise<Fechamento[]> {
    return await pb.collection('fechamentos').getFullList<Fechamento>({
      sort: '-ano,-mes',
    })
  },
  async getByMonthYear(mes: number, ano: number): Promise<Fechamento | null> {
    try {
      return await pb
        .collection('fechamentos')
        .getFirstListItem<Fechamento>(`mes = ${mes} && ano = ${ano}`)
    } catch {
      return null
    }
  },
  async getByMesAno(mes: number, ano: number): Promise<Fechamento | null> {
    return this.getByMonthYear(mes, ano)
  },
  async fecharMes(params: {
    mes: number
    ano: number
    receita_bruta?: number
    despesas?: number
    impostos?: number
    resultado_liquido?: number
    total_vgv?: number
    total_comissoes?: number
    total_entradas?: number
    total_saidas?: number
    lucro_liquido?: number
    snapshot?: any
    userId?: string
    fechado_por?: string
  }): Promise<Fechamento> {
    const now = new Date().toISOString()
    const userId = params.userId || params.fechado_por || pb.authStore.record?.id || ''
    const record = await pb.collection('fechamentos').create<Fechamento>({
      mes: params.mes,
      ano: params.ano,
      receita_bruta: params.receita_bruta ?? params.total_entradas ?? 0,
      despesas: params.despesas ?? params.total_saidas ?? 0,
      impostos: params.impostos ?? 0,
      resultado_liquido: params.resultado_liquido ?? params.lucro_liquido ?? 0,
      snapshot: params.snapshot ?? {},
      status: 'fechado',
      total_vgv: params.total_vgv,
      total_comissoes: params.total_comissoes,
      total_entradas: params.total_entradas,
      total_saidas: params.total_saidas,
      lucro_liquido: params.lucro_liquido,
      data_fechamento: now,
      fechado_em: now,
      fechado_por: userId,
      user: userId,
    })

    // Mark transactions in this month as consolidado
    try {
      const startIso = new Date(Date.UTC(params.ano, params.mes - 1, 1)).toISOString().split('T')[0]
      const endIso = new Date(Date.UTC(params.ano, params.mes, 0, 23, 59, 59))
        .toISOString()
        .split('T')[0]

      const transacoes = await pb.collection('transacoes').getFullList({
        filter: `data >= "${startIso} 00:00:00.000Z" && data <= "${endIso} 23:59:59.999Z"`,
      })

      for (const t of transacoes) {
        await pb.collection('transacoes').update(t.id, { consolidado: true })
      }
    } catch {
      /* intentionally ignored */
    }

    return record
  },
  async reabrirMes(id: string): Promise<boolean> {
    return await pb.collection('fechamentos').delete(id)
  },
}

// Categorias Financeiras Service
/**
 * Mapa de categorias salvo ao ZERAR um mês no Fluxo de Caixa: a migration grava
 * (tipo|dia|valor → categoria) para reaplicar, por casamento valor+tipo+dia, as
 * categorias nos lançamentos reimportados pela tela de importação. Só categorias
 * — as descrições voltam a ser as originais do extrato.
 */
export const ExtratoCategoriasMapService = {
  async getNaoAplicadosPorMes(mes: string): Promise<Array<ExtratoCategoriasMap>> {
    return await pb.collection('extrato_categorias_map').getFullList<ExtratoCategoriasMap>({
      filter: `mes = "${mes}" && aplicado != true`,
      sort: 'chave',
    })
  },
  async marcarAplicado(ids: string[]): Promise<void> {
    await Promise.all(
      ids.map((id) => pb.collection('extrato_categorias_map').update(id, { aplicado: true })),
    )
  },
}

// Busca uma transação pelo id (usada ao reaplicar categorias do mapa após import)
export const TransacaoServiceExtras = {
  async getOne(id: string): Promise<Transacao> {
    return await pb.collection('transacoes').getOne<Transacao>(id)
  },
}

// Registro espelhado em `transacoes_backup` (migration 0022): os campos
// relevantes de `transacoes` + metadados da origem do backup.
export interface TransacaoBackupPayload {
  tipo: TransacaoTipo
  descricao: string
  valor: number
  data: string
  data_competencia?: string
  data_vencimento?: string
  status?: string
  categoria?: string
  observacoes?: string
  consolidado?: boolean
  venda?: string
  comissao?: string
  despesa?: string
  user: string
  transacao_original: string
  mes_referencia: string // 'YYYY-MM'
  origem_backup: string
}

/**
 * MARCA que identifica lançamentos criados pela importação de extrato SICOOB.
 * Somente transações cuja `observacoes` contém esta marca são candidatas a
 * backup/substituição — lançamentos manuais, vendas e comissões NUNCA são
 * tocados (regra do usuário: nada se perde).
 */
export const MARCA_IMPORTADO_SICOOB = 'Importado via Extrato Bancário SICOOB'

/** true quando a transação foi criada pela importação do extrato SICOOB */
export function isTransacaoImportadaSicoob(t: Pick<Transacao, 'observacoes'>): boolean {
  return (t.observacoes || '').includes(MARCA_IMPORTADO_SICOOB)
}

/**
 * BackupService — grava em `transacoes_backup` um espelho imutável de CADA
 * transação que será apagada/substituída no fluxo de importação de extrato.
 *
 * Regras (regra do usuário: nada se perde):
 *  - Só transações com a marca "Importado via Extrato Bancário SICOOB" nas
 *    observacoes. Lançamentos manuais, vendas e comissões nunca entram no
 *    backup e nunca são apagados por este caminho.
 *  - O backup NÃO apaga nada — apenas espelha. A exclusão fica a cargo do
 *    chamador, DEPOIS que o backup confirmar.
 */
export const BackupService = {
  /** Espelha as transações informadas em `transacoes_backup`. */
  async backupTransacoes(
    transacoes: Transacao[],
    origemBackup = 'importacao-extrato',
  ): Promise<number> {
    const candidatas = transacoes.filter(isTransacaoImportadaSicoob)
    if (candidatas.length === 0) return 0

    let gravados = 0
    for (const t of candidatas) {
      const mesReferencia = (t.data_competencia || t.data || '').slice(0, 7) // 'YYYY-MM'
      const payload: TransacaoBackupPayload = {
        tipo: t.tipo,
        descricao: (t.descricao || '').slice(0, 500),
        valor: round2(t.valor || 0),
        data: t.data,
        data_competencia: t.data_competencia,
        data_vencimento: t.data_vencimento,
        status: t.status || (t.consolidado ? 'Pago' : 'Pendente'),
        categoria: t.categoria || '',
        observacoes: t.observacoes || '',
        consolidado: t.consolidado ?? false,
        venda: t.venda || '',
        comissao: t.comissao || '',
        despesa: t.despesa || '',
        user: t.user,
        transacao_original: t.id,
        mes_referencia: mesReferencia,
        origem_backup: origemBackup,
      }
      try {
        await pb.collection('transacoes_backup').create(payload)
        gravados++
      } catch (e) {
        console.error('Erro ao gravar backup da transação', t.id, e)
        throw erroAmigavel(
          e,
          'Backup pré-importação (transacoes_backup) — NENHUM lançamento será apagado',
        )
      }
    }
    return gravados
  },

  /**
   * Fluxo completo de substituição: espelha em `transacoes_backup` TODAS as
   * transações importadas (marca SICOOB) informadas e DEPOIS as apaga.
   * Chamado ANTES de qualquer criação de novos lançamentos — se o backup
   * falhar, nada é apagado.
   */
  async substituirImportadas(
    transacoes: Transacao[],
    origemBackup = 'importacao-extrato',
  ): Promise<{ backup: number; excluidas: number }> {
    const candidatas = transacoes.filter(isTransacaoImportadaSicoob)
    const backup = await BackupService.backupTransacoes(candidatas, origemBackup)
    for (const t of candidatas) {
      await pb.collection('transacoes').delete(t.id)
    }
    return { backup, excluidas: candidatas.length }
  },
}

/**
 * ImportacoesExtratoService — histórico de importações de extrato (ETAPA 2,
 * coleção `importacoes_extrato`, migration 0023). O app só CRIA registros;
 * update/delete são bloqueados por regra de coleção (histórico de auditoria).
 */
export const ImportacoesExtratoService = {
  async getAll(): Promise<ImportacaoExtrato[]> {
    return await pb.collection('importacoes_extrato').getFullList<ImportacaoExtrato>({
      sort: '-created',
    })
  },
  async create(data: Partial<ImportacaoExtrato>): Promise<ImportacaoExtrato> {
    return await pb.collection('importacoes_extrato').create<ImportacaoExtrato>(data)
  },
}

export const CategoriaService = {
  async getAll(): Promise<CategoriaFinanceira[]> {
    return await pb.collection('categorias').getFullList<CategoriaFinanceira>({
      sort: 'nome',
    })
  },
  async getAtivas(tipo?: CategoriaTipo): Promise<CategoriaFinanceira[]> {
    let filter = 'ativo = true'
    if (tipo && tipo !== 'ambos') {
      filter += ` && (tipo = "${tipo}" || tipo = "ambos")`
    }
    return await pb.collection('categorias').getFullList<CategoriaFinanceira>({
      filter,
      sort: 'nome',
    })
  },
  async create(data: {
    nome: string
    tipo: CategoriaTipo
    cor?: string
    ativo?: boolean
    user?: string
  }): Promise<CategoriaFinanceira> {
    const payload = {
      nome: data.nome.trim(),
      tipo: data.tipo,
      cor: data.cor || '#E63946',
      ativo: data.ativo ?? true,
      user: data.user || pb.authStore.record?.id || undefined,
    }
    return await pb.collection('categorias').create<CategoriaFinanceira>(payload)
  },
  async update(id: string, data: Partial<CategoriaFinanceira>): Promise<CategoriaFinanceira> {
    return await pb.collection('categorias').update<CategoriaFinanceira>(id, data)
  },
  async delete(id: string): Promise<boolean> {
    return await pb.collection('categorias').delete(id)
  },
  async countUso(
    nomeOuId: string,
  ): Promise<{ transacoes: number; despesas: number; total: number }> {
    try {
      const clean = nomeOuId.trim()
      const [tList, dList] = await Promise.all([
        pb.collection('transacoes').getFullList({
          filter: `categoria = "${clean}"`,
          fields: 'id',
        }),
        pb.collection('despesas').getFullList({
          filter: `categoria = "${clean}"`,
          fields: 'id',
        }),
      ])
      return {
        transacoes: tList.length,
        despesas: dList.length,
        total: tList.length + dList.length,
      }
    } catch {
      return { transacoes: 0, despesas: 0, total: 0 }
    }
  },
}
