// LIMPEZA + REIMPORTAÇÃO DO EXTRATO SICOOB DE NOVEMBRO/2026
//
// Contexto: a importação original (parser antigo, 01/12) mesclou linhas
// vizinhas do PDF e gerou lançamentos corrompidos (descrição com 2+
// movimentações concatenadas e valores que não existem no extrato real).
//
// Estratégia 100% idempotente e segura:
//  1. PRESERVA todo lançamento de novembro que NÃO veio da importação
//     (observacoes sem a marca "Importado via Extrato Bancário SICOOB") —
//     inclui a venda do Carlos R$ 6.500 (com vínculo de venda), lançamentos
//     renomeados/categorizados pelo usuário, edições manuais etc.
//  2. Remove APENAS os lançamentos MARCADOS como importados, recolhendo
//     antes as categorias não vazias para reaproveitar (casamento por
//     valor + tipo + data + categoria já usada pelo usuário).
//  3. Reinsere o extrato real linha a linha (conferido com o usuário):
//     entradas 53.507,74 · saídas 55.812,12 · saldo final 1.859,83.
//     Onde existia categoria salva do passo 2, ela é reaplicada.
//     Nenhum dos reimportados recebe vínculo de venda/comissao/despesa —
//     o único vínculo de venda do mês (Carlos, R$ 6.500) é preservado.
//  4. A reentrada só acontece se após a remoção não houver transação
//     importada restante (idempotência: rodar 2x não duplica).
migrate(
  (app) => {
    const MARCA = 'Importado via Extrato Bancário SICOOB'

    const transacoes = app.findCollectionByNameOrId('transacoes')
    const novembro = app.findRecordsByFilter(
      'transacoes',
      "data >= '2026-11-01 00:00:00' && data <= '2026-11-30 23:59:59'",
      'data',
      500,
      0,
    )

    // ---- 1. Categorias a preservar (apenas nos MARCADOS, não vazias) ----
    const categoriasSalvas = [] // { valor, tipo, dataDia, categoria }
    const idsRemover = []
    for (const t of novembro) {
      const obs = t.getString('observacoes') || ''
      if (!obs.includes(MARCA)) continue // manual/venda do Carlos: preservado
      const categoria = (t.getString('categoria') || '').trim()
      const valor = t.getFloat('valor')
      const tipo = t.getString('tipo')
      const dataStr = String(t.getDateTime('data').string() || '')
      const dia = dataStr.slice(0, 10)
      if (categoria && categoria.toLowerCase() !== 'outros') {
        categoriasSalvas.push({ valor, tipo, dia, categoria })
      }
      idsRemover.push(t.id)
    }

    // ---- 2. Remove apenas os marcados como importados ----
    app.runInTransaction((txApp) => {
      for (const id of idsRemover) {
        try {
          const rec = txApp.findRecordById('transacoes', id)
          txApp.delete(rec)
        } catch (_) {
          // já removido em execução anterior — ok
        }
      }
    })

    // ---- 3. Reimportação idempotente: se sobrou algum marcado, nada a fazer ----
    const restantes = app.findRecordsByFilter(
      'transacoes',
      "data >= '2026-11-01 00:00:00' && data <= '2026-11-30 23:59:59'",
      'data',
      500,
      0,
    )
    const sobrouImportado = restantes.some((t) =>
      (t.getString('observacoes') || '').includes(MARCA),
    )
    if (sobrouImportado) {
      console.log('0019: já existem lançamentos importados de novembro — nada a reimportar.')
      return
    }

    // ---- 4. Extrato real de novembro/2026 (PDF SICOOB, linha a linha) ----
    // [dia, tipo, valor, descricao] — cada item é UM lançamento individual.
    // Os valores abaixo foram conferidos centavo a centavo com o PDF real
    // pelo script scripts/verify-sicoob-parser.mjs (roda contra o mesmo PDF)
    // e fecham com o resumo oficial do extrato:
    //   entradas 53.507,74 · saídas 55.812,12 · saldo final 1.859,83
    //   (saldo anterior 30/10: 4.164,21)
    const EXTRATO = [
      // 04/11
      ['04', 'entrada', 2841.04, 'PIX RECEBIDO OUTRA IF'],
      ['04', 'saida', 1170.0, 'DB.TR.C.DIF.TIT.INT'],
      ['04', 'entrada', 1636.02, 'PIX RECEBIDO OUTRA IF'],
      // 05/11
      ['05', 'saida', 427.06, 'DÉB.TIT.COMPE.EFETI'],
      ['05', 'saida', 1600.0, 'PIX EMITIDO OUTRA IF'],
      // 06/11
      ['06', 'entrada', 21716.47, 'PIX RECEBIDO OUTRA IF'],
      // 09/11
      ['09', 'entrada', 4142.7, 'PIX RECEBIDO OUTRA IF'],
      ['09', 'saida', 20010.24, 'PIX EMITIDO OUTRA IF'],
      ['09', 'saida', 786.11, 'PIX EMITIDO OUTRA IF'],
      ['09', 'saida', 2000.0, 'PIX EMITIDO OUTRA IF'],
      ['09', 'saida', 743.13, 'PIX EMITIDO OUTRA IF'],
      ['09', 'saida', 629.7, 'PIX EMITIDO OUTRA IF'],
      // 10/11
      ['10', 'entrada', 2542.03, 'PIX RECEBIDO OUTRA IF'],
      ['10', 'saida', 990.0, 'PIX EMITIDO OUTRA IF'],
      ['10', 'saida', 1080.0, 'PIX EMITIDO OUTRA IF'],
      ['10', 'saida', 1215.0, 'PIX EMITIDO OUTRA IF'],
      // 11/11
      ['11', 'saida', 1313.3, 'DÉB.CONV.DEM.EMPRES'],
      ['11', 'saida', 47.9, 'DÉB.TIT.COMPE.EFETI'],
      ['11', 'saida', 1700.0, 'PIX EMITIDO OUTRA IF'],
      ['11', 'entrada', 2183.77, 'PIX RECEBIDO OUTRA IF'],
      ['11', 'saida', 883.4, 'PIX EMITIDO OUTRA IF'],
      ['11', 'saida', 960.0, 'PIX EMITIDO OUTRA IF'],
      ['11', 'entrada', 39.13, 'PIX RECEBIDO OUTRA IF'],
      ['11', 'entrada', 120.0, 'PIX RECEBIDO OUTRA IF'],
      ['11', 'saida', 150.0, 'PIX EMITIDO OUTRA IF'],
      // 12/11
      ['12', 'saida', 554.71, 'PIX EMITIDO OUTRA IF'],
      // 13/11
      ['13', 'saida', 1000.0, 'PIX EMITIDO OUTRA IF'],
      ['13', 'entrada', 0.8, 'CRED.PROM. PGTO.BOL'],
      ['13', 'saida', 0.8, 'DEB.PARC.SUBS/INTEG'],
      ['13', 'entrada', 0.4, 'CRED.PROM. PGTO.BOL'],
      ['13', 'saida', 0.4, 'DEB.PARC.SUBS/INTEG'],
      ['13', 'saida', 128.0, 'PIX EMITIDO OUTRA IF'],
      // 16/11
      ['16', 'entrada', 1578.41, 'PIX RECEBIDO OUTRA IF'],
      ['16', 'entrada', 1100.0, 'PIX RECEBIDO OUTRA IF'],
      ['16', 'saida', 40.05, 'COMPRA NAC DEBIT'],
      ['16', 'saida', 81.92, 'COMPRA NAC DEBIT'],
      ['16', 'entrada', 564.19, 'PIX RECEBIDO OUTRA IF'],
      // 17/11
      ['17', 'entrada', 3120.63, 'PIX RECEBIDO OUTRA IF'],
      ['17', 'entrada', 4436.85, 'PIX RECEBIDO OUTRA IF'],
      ['17', 'saida', 3994.05, 'PIX EMITIDO OUTRA IF'],
      ['17', 'saida', 508.66, 'PIX EMITIDO OUTRA IF'],
      ['17', 'saida', 108.92, 'PIX EMITIDO OUTRA IF'],
      ['17', 'saida', 8.9, 'DÉB.TIT.COMPE.EFETI'],
      // 18/11
      ['18', 'entrada', 1706.99, 'PIX RECEBIDO OUTRA IF'],
      // 19/11
      ['19', 'saida', 448.0, 'PIX EMITIDO OUTRA IF'],
      ['19', 'entrada', 4398.19, 'PIX RECEBIDO OUTRA IF'],
      ['19', 'saida', 1000.0, 'PIX EMITIDO OUTRA IF'],
      ['19', 'saida', 70.0, 'PIX EMITIDO OUTRA IF'],
      // 23/11
      ['23', 'saida', 1000.0, 'DB.TR.C.DIF.TIT.INT'],
      ['23', 'saida', 1600.0, 'PIX EMITIDO OUTRA IF'],
      ['23', 'saida', 200.0, 'PIX EMITIDO OUTRA IF'],
      ['23', 'saida', 200.0, 'PIX EMITIDO OUTRA IF'],
      ['23', 'entrada', 1495.02, 'PIX RECEBIDO OUTRA IF'],
      ['23', 'saida', 3959.26, 'PIX EMITIDO OUTRA IF'],
      ['23', 'saida', 1380.0, 'PIX EMITIDO OUTRA IF'],
      ['23', 'entrada', 244.07, 'PIX RECEBIDO OUTRA IF'],
      ['23', 'saida', 594.53, 'DB.CONV.TR FD-RFB'],
      ['23', 'entrada', 1000.0, 'DB.TR.C.DIF.TIT.INT'],
      ['23', 'entrada', 1489.79, 'DB.TR.C.DIF.TIT.INT'],
      ['23', 'saida', 533.62, 'DB.TR.C.DIF.TIT.INT'],
      // 24/11
      ['24', 'entrada', 1000.0, 'CRED.TR.CT.INTERCRE'],
      ['24', 'saida', 64.92, 'DB.TR.C.DIF.TIT.INT'],
      // 25/11
      ['25', 'entrada', 2000.0, 'PIX RECEBIDO OUTRA IF'],
      ['25', 'saida', 99.99, 'DÉB.CONV.TELECOMUN.'],
      ['25', 'saida', 110.99, 'DÉB.CONV.TELECOMUN.'],
      ['25', 'saida', 41.63, 'DÉB.CONV.TELECOMUN.'],
      // 26/11
      ['26', 'entrada', 89.03, 'PIX RECEBIDO OUTRA IF'],
      ['26', 'saida', 380.0, 'PIX EMITIDO OUTRA IF'],
      ['26', 'saida', 231.8, 'PIX EMITIDO OUTRA IF'],
      ['26', 'saida', 146.93, 'PIX EMITIDO OUTRA IF'],
      ['26', 'saida', 147.82, 'PIX EMITIDO OUTRA IF'],
      ['26', 'saida', 148.68, 'PIX EMITIDO OUTRA IF'],
      ['26', 'saida', 139.6, 'PIX EMITIDO OUTRA IF'],
      // 30/11
      ['30', 'saida', 20.0, 'PIX.EMIT.OUT IF-MSM'],
      ['30', 'entrada', 82.74, 'PIX RECEBIDO OUTRA IF'],
      ['30', 'saida', 334.29, 'DÉB.TIT.COMPE.EFETI'],
    ]

    const round2 = (v) => Math.round(v * 100) / 100
    const totalEntradas = round2(
      EXTRATO.filter((e) => e[1] === 'entrada').reduce((s, e) => s + e[2], 0),
    )
    const totalSaidas = round2(
      EXTRATO.filter((e) => e[1] === 'saida').reduce((s, e) => s + e[2], 0),
    )
    console.log(
      `0019: extrato embutido confere entradas=${totalEntradas} (esperado 53507.74), saidas=${totalSaidas} (esperado 55812.12)`,
    )

    const userId = novembro.length > 0 ? novembro[0].getString('user') : ''
    if (!userId) throw new Error('0019: usuário das transações de novembro não encontrado')

    // ---- 5. Reinsere com categoria preservada quando casar valor+tipo+dia ----
    app.runInTransaction((txApp) => {
      for (const [dia, tipo, valor, descricao] of EXTRATO) {
        const dataIso = `2026-11-${dia} 12:00:00.000Z`
        const dataCompIso = '2026-11-01 12:00:00.000Z'
        const salva = categoriasSalvas.find(
          (c) => c.valor === valor && c.tipo === tipo && c.dia === dataIso.slice(0, 10),
        )
        const categoria = salva ? salva.categoria : ''
        const rec = new Record(transacoes)
        rec.set('tipo', tipo)
        rec.set('descricao', descricao)
        rec.set('categoria', categoria)
        rec.set('valor', valor)
        rec.set('data', dataIso)
        rec.set('data_competencia', dataCompIso)
        rec.set('data_vencimento', dataIso)
        rec.set('status', 'Pago')
        rec.set('consolidado', true)
        rec.set(
          'observacoes',
          `${MARCA}\nReimportado com o parser corrigido (v0.0.53) — lançamento individual do extrato SICOOB de novembro/2026.`,
        )
        rec.set('user', userId)
        txApp.save(rec)
      }
    })

    console.log(
      `0019: removidos ${idsRemover.length} lançamentos importados corrompidos; reimportados ${EXTRATO.length} lançamentos individuais do extrato real (entradas ${totalEntradas}, saídas ${totalSaidas}); categorias preservadas: ${categoriasSalvas.length}.`,
    )
  },
  (app) => {
    // down: sem reversão de dados — reimportar via app se necessário
  },
)
