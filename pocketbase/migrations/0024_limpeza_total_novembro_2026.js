// LIMPEZA DEFINITIVA DE NOVEMBRO/2026 NO FLUXO DE CAIXA (pedido verbatim do
// usuário, 15/12/2026): "Exclua todos os lançamentos financeiros referentes a
// novembro de 2026, incluindo entradas, saídas, movimentações importadas e
// lançamentos manuais. Antes da exclusão, faça um backup dos registros e
// informe os dados da venda cadastrada manualmente. O fluxo de caixa de
// novembro deverá ficar completamente zerado, pronto para uma nova importação
// do extrato bancário."
//
// Diferenças em relação à 0021 (que preservava lançamentos com vínculo de
// venda): DESTA VEZ o usuário autorizou excluir TAMBÉM os lançamentos manuais
// de novembro — incluindo a transação de R$ 6.500,00 "Venda do Carlos"
// [VENDA-2026-0007] (vínculo vnax5kpt1w9xyrw). O CADASTRO da venda (coleção
// `vendas`), sua comissão (coleção `comissoes`), imóveis, clientes e corretores
// NÃO são tocados — apenas a transação do fluxo de caixa é removida (a venda
// continua registrada na tela de Vendas; nada é apagado lá).
//
// O que esta migration faz:
//  1. Coleta TODAS as transações de novembro/2026 (campo `data`, sem filtro de
//     marca de importação — inclui manuais), até 500 registros.
//  2. Grava um backup registro a registro em `transacoes_backup` com
//     origem_backup = 'limpeza_novembro_2026' (distinguindo de backups de
//     importação) e transacao_original = id do registro excluído.
//  3. Exclui as transações de novembro. Idempotente: em execução futura (ou em
//     banco vazio/copias do projeto) não há nada em novembro e a migration é
//     no-op.
//  4. GATE: após a exclusão, qualquer transação de novembro restante aborta a
//     migration com erro claro.
//
// Não toca em vendas, imóveis, clientes, corretores, categorias,
// importacoes_extrato, extrato_categorias_map, config ou outros meses.

migrate(
  (app) => {
    const MES = '2026-11'
    const ORIGEM = 'limpeza_novembro_2026'

    const colBackup = app.findCollectionByNameOrId('transacoes_backup')

    const novembro = app.findRecordsByFilter(
      'transacoes',
      "data >= '2026-11-01 00:00:00' && data <= '2026-11-30 23:59:59'",
      'data',
      500,
      0,
    )

    if (novembro.length === 0) {
      console.log('0024: nenhum lançamento de novembro/2026 no fluxo de caixa — nada a fazer.')
      return
    }

    // ---- 1+2. Backup registro a registro, ATOMICAMENTE ANTES da exclusão ----
    let backupados = 0
    app.runInTransaction((txApp) => {
      for (const t of novembro) {
        try {
          txApp.findRecordsByFilter(
            'transacoes_backup',
            `transacao_original = '${t.id}' && origem_backup = '${ORIGEM}'`,
            '',
            1,
            0,
          )
          continue // já backupado em execução anterior — não duplica
        } catch (_) {
          /* não existe — grava abaixo */
        }

        const b = new Record(colBackup)
        b.set('tipo', t.getString('tipo'))
        b.set('descricao', t.getString('descricao') || '')
        b.set('valor', t.getFloat('valor'))
        b.set('data', t.getDateTime('data').string())
        const comp = t.getDateTime('data_competencia')
        if (comp && comp.string()) b.set('data_competencia', comp.string())
        const venc = t.getDateTime('data_vencimento')
        if (venc && venc.string()) b.set('data_vencimento', venc.string())
        const status = (t.getString('status') || '').trim()
        if (status) b.set('status', status)
        b.set('categoria', t.getString('categoria') || '')
        b.set('observacoes', t.getString('observacoes') || '')
        b.set('consolidado', t.getBool('consolidado'))
        b.set('venda', t.getString('venda') || '')
        b.set('comissao', t.getString('comissao') || '')
        b.set('despesa', t.getString('despesa') || '')
        b.set('user', t.getString('user'))
        b.set('transacao_original', t.id)
        b.set('mes_referencia', MES)
        b.set('origem_backup', ORIGEM)
        txApp.save(b)
        backupados++
      }

      // ---- 3. Exclusão (dentro da MESMA transação do backup) ----
      for (const t of novembro) {
        try {
          const rec = txApp.findRecordById('transacoes', t.id)
          txApp.delete(rec)
        } catch (_) {
          // já removido em execução anterior — idempotente
        }
      }
    })

    // ---- 4. GATE: novembro deve ter ficado com ZERO transações ----
    const restantes = app.findRecordsByFilter(
      'transacoes',
      "data >= '2026-11-01 00:00:00' && data <= '2026-11-30 23:59:59'",
      'data',
      500,
      0,
    )
    if (restantes.length > 0) {
      const lista = restantes
        .map((t) => `${t.id} ${t.getString('tipo')} ${t.getFloat('valor')}`)
        .join(' | ')
      throw new Error(
        `0024: gate de segurança — ${restantes.length} lançamento(s) de novembro permaneceram: ${lista}`,
      )
    }

    console.log(
      `0024: OK — ${novembro.length} lançamento(s) de novembro removido(s); ` +
        `${backupados} backup(s) gravado(s) em transacoes_backup (origem: ${ORIGEM}). ` +
        `Vendas, imóveis, clientes e corretores intactos.`,
    )
  },
  (app) => {
    // down: sem reversão de dados — o backup permanece em transacoes_backup
    // para recuperação manual pelo suporte (regra do projeto: backup nunca é
    // apagado automaticamente).
  },
)
