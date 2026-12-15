// LIMPEZA FINAL DE NOVEMBRO/2026 — VENDAS E COMISSÕES (pedido verbatim do
// usuário, autorização explícita): "Exclua todos os lançamentos financeiros
// referentes a novembro de 2026... Excluir os registros de vendas e comissões
// referentes ao período que será reconstruído."
//
// As limpezas anteriores (0019, 0021, 0024) removeram apenas transacoes do
// fluxo de caixa; a venda manual VENDA-2026-0007 (id vnax5kpt1w9xyrw, Studio
// My Place 1409, cliente Rainne, corretor Carlos Oliveira, VGV 145.000,
// comissão imobiliária 6.500, situacao Recebida) continuou cadastrada com
// data_venda 01/11/2026 e seguia alimentando o dashboard (VGV R$ 145.000).
//
// Bug corrigido aqui (causa do backup vazio da 0024): `findRecordsByFilter`
// NÃO lança erro quando não encontra nada — retorna array vazio. A 0024 usava
// try { find...; continue } catch { grava }, o que pulava TODO registro. Aqui
// a idempotência usa a LISTA retornada, nunca try/catch de ausência, e a
// exclusão só roda se o backup gravar TODOS os registros elegíveis —
// qualquer falha de backup aborta antes de apagar qualquer coisa.
//
// O que esta migration faz:
//  1. Estende o select `tipo` de transacoes_backup com 'vendas' e 'comissoes'
//     (a coleção já existia só com entrada|saida; o backup reutiliza a mesma
//     coleção, exigida pelo task, com origem_backup='limpeza_novembro_2026_vendas').
//  2. BACKUP PRIMEIRO, na MESMA transação da exclusão (backup antes de excluir).
//  3. EXCLUI de `vendas` todo registro com data_venda em novembro/2026.
//  4. EXCLUI de `comissoes` todo registro cuja VENDA seja de novembro/2026 —
//     o critério é a DATA DA VENDA, não a data do recebimento (comissões de
//     vendas de outros meses ficam, mesmo recebidas em novembro).
//  5. EXCLUI (com backup) transacoes residuais de novembro.
//  6. GATES: após a exclusão, vendas/comissoes/transacoes de novembro = ZERO;
//     qualquer resíduo aborta com erro explícito.
//
// PRESERVA integralmente: imoveis, clientes, corretores, config, categorias
// (incl. extrato_categorias_map), regras financeiras e TODOS os demais meses.
// Idempotente: sem registros de novembro, é no-op. O down não restaura dados —
// o backup permanece em transacoes_backup (regra do projeto: backup nunca é
// apagado automaticamente).

migrate(
  (app) => {
    const MES = '2026-11'
    const ORIGEM = 'limpeza_novembro_2026_vendas'

    const FILTRO_TRANSACOES = "data >= '2026-11-01 00:00:00' && data <= '2026-11-30 23:59:59'"
    const FILTRO_VENDAS =
      "data_venda >= '2026-11-01 00:00:00' && data_venda <= '2026-11-30 23:59:59'"

    // ---- 1. Estende o select `tipo` da coleção de backup (idempotente) ----
    const colBackup = app.findCollectionByNameOrId('transacoes_backup')
    const fTipo = colBackup.fields.getByName('tipo')
    if (fTipo && fTipo.values.indexOf('vendas') === -1) {
      fTipo.values = fTipo.values.concat(['vendas', 'comissoes'])
      app.save(colBackup)
    }

    // ID de relation com fallback (getString pode vir vazio em campo relation)
    const relId = (rec, campo) => {
      const s = rec.getString(campo)
      if (s) return s
      try {
        const slice = rec.getStringSlice(campo)
        if (slice && slice.length > 0 && slice[0]) return String(slice[0])
      } catch (_) {}
      return ''
    }

    // DateTime válido (zero do PB = "0001-01-01...")
    const dataValida = (rec, campo, fallback) => {
      try {
        const s = rec.getDateTime(campo).string()
        if (s && s.indexOf('0001-') !== 0) return s
      } catch (_) {}
      return fallback
    }

    // ---- Coleta: o que vai ser excluído ----
    const vendasNov = app.findRecordsByFilter('vendas', FILTRO_VENDAS, 'data_venda', 500, 0)
    const vendasNovIds = new Set(vendasNov.map((v) => v.id))
    const transacoesNov = app.findRecordsByFilter('transacoes', FILTRO_TRANSACOES, 'data', 500, 0)
    const comissoesNov = app
      .findRecordsByFilter('comissoes', '', '-created', 500, 0)
      .filter((c) => vendasNovIds.has(relId(c, 'venda')))

    if (vendasNov.length === 0 && comissoesNov.length === 0 && transacoesNov.length === 0) {
      console.log(
        `0025: nenhum registro de novembro/2026 em vendas, comissoes ou transacoes — nada a fazer.`,
      )
      return
    }

    // IDs já backupados nesta origem (idempotência por LISTA, sem try/catch)
    const jaBackupados = new Set(
      app
        .findRecordsByFilter('transacoes_backup', `origem_backup = '${ORIGEM}'`, '', 500, 0)
        .map((b) => `${b.getString('tipo')}:${b.getString('transacao_original')}`),
    )

    // ---- 2. BACKUP — ANTES de qualquer exclusão, na MESMA transação ----
    let backupados = 0
    app.runInTransaction((txApp) => {
      const gravarBackup = (record, colecao, extra) => {
        const chave = `${colecao}:${record.id}`
        if (jaBackupados.has(chave)) return

        const userId = relId(record, 'user')
        if (!userId) {
          throw new Error(
            `0025: registro ${colecao}/${record.id} sem user — backup ABORTADO; nada foi excluído.`,
          )
        }

        const b = new Record(colBackup)
        b.set('tipo', colecao)
        b.set('descricao', extra.descricao)
        b.set('valor', extra.valor)
        b.set('data', extra.data)
        b.set('status', extra.status || '')
        b.set('categoria', extra.categoria || '')
        b.set('observacoes', extra.observacoes || '')
        b.set('consolidado', false)
        b.set('user', userId)
        b.set('transacao_original', record.id)
        b.set('mes_referencia', MES)
        b.set('origem_backup', ORIGEM)
        txApp.save(b)
        backupados++
      }

      for (const v of vendasNov) {
        gravarBackup(v, 'vendas', {
          descricao:
            `[vendas] ${v.getString('codigo_referencia')} — ${v.getString('titulo_imovel')}` +
            ` (cliente ${v.getString('cliente') || '—'})`.trim(),
          valor: v.getFloat('valor_vgv'),
          data: dataValida(v, 'data_venda', '2026-11-01 12:00:00.000Z'),
          status: 'Pago',
          categoria: 'Venda novembro/2026',
          observacoes: JSON.stringify({
            codigo_referencia: v.getString('codigo_referencia'),
            titulo_imovel: v.getString('titulo_imovel'),
            cliente: v.getString('cliente'),
            corretor: relId(v, 'corretor'),
            captador: relId(v, 'captador'),
            valor_vgv: v.getFloat('valor_vgv'),
            valor_comissao: v.getFloat('valor_comissao'),
            valor_previsto_imobiliaria: v.getFloat('valor_previsto_imobiliaria'),
            valor_recebido: v.getFloat('valor_recebido'),
            percentual_comissao: v.getFloat('percentual_comissao'),
            situacao_recebimento: v.getString('situacao_recebimento'),
            status: v.getString('status'),
            forma_pagamento: v.getString('forma_pagamento'),
            tipo_venda: v.getString('tipo_venda'),
            data_venda: dataValida(v, 'data_venda', ''),
            data_recebimento: dataValida(v, 'data_recebimento', ''),
          }),
        })
      }

      for (const c of comissoesNov) {
        gravarBackup(c, 'comissoes', {
          descricao: `[comissoes] parte ${c.getString('parte')} — venda ${relId(c, 'venda')}`,
          valor: c.getFloat('valor'),
          data: dataValida(
            c,
            'data_recebimento',
            dataValida(c, 'created', '2026-11-01 12:00:00.000Z'),
          ),
          status: '',
          categoria: 'Comissão novembro/2026',
          observacoes: JSON.stringify({
            venda: relId(c, 'venda'),
            parte: c.getString('parte'),
            corretor: relId(c, 'corretor'),
            percentual: c.getFloat('percentual'),
            valor: c.getFloat('valor'),
            status: c.getString('status'),
            data_recebimento: dataValida(c, 'data_recebimento', ''),
          }),
        })
      }

      for (const t of transacoesNov) {
        gravarBackup(t, 'transacoes', {
          descricao: `[transacoes] ${t.getString('descricao')}`,
          valor: t.getFloat('valor'),
          data: dataValida(t, 'data', '2026-11-01 12:00:00.000Z'),
          status: t.getString('status'),
          categoria: t.getString('categoria'),
          observacoes: t.getString('observacoes'),
        })
      }

      // GATE de backup: nada é excluído se o backup não cobrir TUDO
      const elegiveis = vendasNov.length + comissoesNov.length + transacoesNov.length
      if (backupados !== elegiveis) {
        throw new Error(
          `0025: backup incompleto — esperado ${elegiveis}, gravado ${backupados}. ` +
            `Exclusão ABORTADA; nenhum registro foi apagado.`,
        )
      }

      // ---- 3+4+5. Exclusão, dentro da MESMA transação do backup ----
      for (const c of comissoesNov) {
        try {
          txApp.delete(txApp.findRecordById('comissoes', c.id))
        } catch (_) {
          /* já removido em execução anterior — idempotente */
        }
      }
      for (const v of vendasNov) {
        try {
          txApp.delete(txApp.findRecordById('vendas', v.id))
        } catch (_) {
          /* já removido — idempotente */
        }
      }
      for (const t of transacoesNov) {
        try {
          txApp.delete(txApp.findRecordById('transacoes', t.id))
        } catch (_) {
          /* já removido — idempotente */
        }
      }
    })

    // ---- 6. GATES finais: novembro deve ter ficado em ZERO em todas ----
    const confVendas = app.findRecordsByFilter('vendas', FILTRO_VENDAS, '', 500, 0)
    const confTrans = app.findRecordsByFilter('transacoes', FILTRO_TRANSACOES, '', 500, 0)
    const confComis = app
      .findRecordsByFilter('comissoes', '', '-created', 500, 0)
      .filter((c) => vendasNovIds.has(relId(c, 'venda')))

    if (confVendas.length > 0 || confTrans.length > 0 || confComis.length > 0) {
      throw new Error(
        `0025: gate de segurança — após a exclusão permaneceram ` +
          `${confVendas.length} venda(s), ${confComis.length} comissão(ões) e ` +
          `${confTrans.length} transação(ões) de novembro/2026.`,
      )
    }

    console.log(
      `0025: OK — ${vendasNov.length} venda(s), ${comissoesNov.length} comissão(ões) e ` +
        `${transacoesNov.length} transação(ões) de novembro/2026 excluídos; ` +
        `${backupados} registro(s) em transacoes_backup (origem: ${ORIGEM}). ` +
        `Imóveis, clientes, corretores, categorias e demais meses intactos.`,
    )
  },
  (app) => {
    // down: sem reversão de dados — o backup permanece em transacoes_backup
    // (origem_backup='limpeza_novembro_2026_vendas') para recuperação manual.
  },
)
