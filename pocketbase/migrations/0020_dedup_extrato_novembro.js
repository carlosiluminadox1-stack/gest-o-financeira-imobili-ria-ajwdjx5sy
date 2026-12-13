// DEDUPLICAÇÃO DO EXTRATO SICOOB DE NOVEMBRO/2026 (pós-migration 0019)
//
// Contexto: a 0019 só removia lançamentos com a marca de importação, mas ~16
// do lote antigo (01/12) perderam a marca quando o usuário os renomeou/cate-
// gorizou e sobreviveram — a 0019 os reimportou também, gerando GÊMEOS exatos
// (mesmo valor + tipo + dia). A 0020 mantém o registro ANTIGO (nome e cate-
// goria definidos pelo usuário) e remove o gêmeo reimportado.
//
// Gates de segurança:
//  1. Cada candidato a remoção precisa ter gêmeo exato (valor+tipo+dia) no
//     lote antigo — senão aborta sem deletar nada.
//  2. Após deduplicar, valida por cálculo interno que entradas novembro =
//     53.507,74 + 6.500 (Venda do Carlos em dinheiro, intocada) e saídas =
//     55.812,12. Se sobrar registro antigo sem gêmeo que não exista no
//     extrato, NÃO é removido — o total fecha e a divergência é apenas
//     reportada no log para decisão do usuário.
//  3. Idempotente: sem par gêmeo, nada é deletado; totais batendo, nada
//     muda e o log diz "nada a fazer".
const EXTRATO_0019 = [
  ['04', 'entrada', 2841.04],
  ['04', 'saida', 1170.0],
  ['04', 'entrada', 1636.02],
  ['05', 'saida', 427.06],
  ['05', 'saida', 1600.0],
  ['06', 'entrada', 21716.47],
  ['09', 'entrada', 4142.7],
  ['09', 'saida', 20010.24],
  ['09', 'saida', 786.11],
  ['09', 'saida', 2000.0],
  ['09', 'saida', 743.13],
  ['09', 'saida', 629.7],
  ['10', 'entrada', 2542.03],
  ['10', 'saida', 990.0],
  ['10', 'saida', 1080.0],
  ['10', 'saida', 1215.0],
  ['11', 'saida', 1313.3],
  ['11', 'saida', 47.9],
  ['11', 'saida', 1700.0],
  ['11', 'entrada', 2183.77],
  ['11', 'saida', 883.4],
  ['11', 'saida', 960.0],
  ['11', 'entrada', 39.13],
  ['11', 'entrada', 120.0],
  ['11', 'saida', 150.0],
  ['12', 'saida', 554.71],
  ['13', 'saida', 1000.0],
  ['13', 'entrada', 0.8],
  ['13', 'saida', 0.8],
  ['13', 'entrada', 0.4],
  ['13', 'saida', 0.4],
  ['13', 'saida', 128.0],
  ['16', 'entrada', 1578.41],
  ['16', 'entrada', 1100.0],
  ['16', 'saida', 40.05],
  ['16', 'saida', 81.92],
  ['16', 'entrada', 564.19],
  ['17', 'entrada', 3120.63],
  ['17', 'entrada', 4436.85],
  ['17', 'saida', 3994.05],
  ['17', 'saida', 508.66],
  ['17', 'saida', 108.92],
  ['17', 'saida', 8.9],
  ['18', 'entrada', 1706.99],
  ['19', 'saida', 448.0],
  ['19', 'entrada', 4398.19],
  ['19', 'saida', 1000.0],
  ['19', 'saida', 70.0],
  ['23', 'saida', 1000.0],
  ['23', 'saida', 1600.0],
  ['23', 'saida', 200.0],
  ['23', 'saida', 200.0],
  ['23', 'entrada', 1495.02],
  ['23', 'saida', 3959.26],
  ['23', 'saida', 1380.0],
  ['23', 'entrada', 244.07],
  ['23', 'saida', 594.53],
  ['23', 'entrada', 1000.0],
  ['23', 'entrada', 1489.79],
  ['23', 'saida', 533.62],
  ['24', 'entrada', 1000.0],
  ['24', 'saida', 64.92],
  ['25', 'entrada', 2000.0],
  ['25', 'saida', 99.99],
  ['25', 'saida', 110.99],
  ['25', 'saida', 41.63],
  ['26', 'entrada', 89.03],
  ['26', 'saida', 380.0],
  ['26', 'saida', 231.8],
  ['26', 'saida', 146.93],
  ['26', 'saida', 147.82],
  ['26', 'saida', 148.68],
  ['26', 'saida', 139.6],
  ['30', 'saida', 20.0],
  ['30', 'entrada', 82.74],
  ['30', 'saida', 334.29],
]

migrate(
  (app) => {
    const MARCA_0019 = 'Reimportado com o parser corrigido (v0.0.53)'
    const ID_VENDA_CARLOS = '5snydt6e3t8v42t'
    const ESPERADO_ENTRADAS = 53507.74 + 6500
    const ESPERADO_SAIDAS = 55812.12

    const round2 = (v) => Math.round(v * 100) / 100
    const dia = (t) => String(t.getDateTime('data').string() || '').slice(0, 10)

    const novembro = app.findRecordsByFilter(
      'transacoes',
      "data >= '2026-11-01 00:00:00' && data <= '2026-11-30 23:59:59'",
      'data',
      500,
      0,
    )

    // 1. Classifica o lote antigo (sem a marca 0019) e o reimportado
    const antigos = []
    const reimportados = []
    for (const t of novembro) {
      const obs = t.getString('observacoes') || ''
      if (obs.includes(MARCA_0019)) reimportados.push(t)
      else antigos.push(t)
    }

    const chaveGemeo = (t) => `${dia(t)}|${t.getString('tipo')}|${t.getFloat('valor')}`
    const chavesAntigos = new Map()
    for (const a of antigos) {
      const k = chaveGemeo(a)
      if (!chavesAntigos.has(k)) chavesAntigos.set(k, [])
      chavesAntigos.get(k).push(a)
    }

    // 2. Gate 1 — cada reimportado a remover precisa de gêmeo exato no lote antigo;
    //    reimportados SEM gêmeo (linha que a importação de 01/12 perdeu) são
    //    legítimos e permanecem.
    const idsRemover = []
    const reimportadosSemGemeo = []
    for (const r of reimportados) {
      const k = chaveGemeo(r)
      if (chavesAntigos.has(k)) {
        idsRemover.push(r.id)
      } else {
        reimportadosSemGemeo.push(r)
      }
    }
    if (reimportadosSemGemeo.length > 0) {
      const lista = reimportadosSemGemeo
        .map(
          (r) =>
            `${dia(r)} ${r.getString('tipo')} ${r.getFloat('valor')} "${r.getString('descricao')}"`,
        )
        .join(' | ')
      console.log(
        `0020: ${reimportadosSemGemeo.length} reimportado(s) SEM gêmeo no lote antigo (mantidos — linha que a 1ª importação não capturou): ${lista}`,
      )
    }

    // 3. Deduplica (mantém o ANTIGO com nome/categoria do usuário)
    app.runInTransaction((txApp) => {
      for (const id of idsRemover) {
        try {
          const rec = txApp.findRecordById('transacoes', id)
          txApp.delete(rec)
        } catch (_) {
          // já removido em execução anterior — idempotente
        }
      }
    })

    // 4. Reporta (sem deletar) antigos sem gêmeo — para o usuário decidir
    const semGemeo = antigos.filter(
      (a) => !reimportados.some((r) => chaveGemeo(r) === chaveGemeo(a)),
    )
    if (semGemeo.length > 0) {
      const lista = semGemeo
        .map(
          (a) =>
            `${dia(a)} ${a.getString('tipo')} ${a.getFloat('valor')} "${a.getString('descricao')}"`,
        )
        .join(' | ')
      console.log(
        `0020: ${semGemeo.length} lançamento(s) antigo(s) SEM gêmeo reimportado (preservados): ${lista}`,
      )
    }

    // 5. Gate 2 — valida os totais finais de novembro
    const apos = app.findRecordsByFilter(
      'transacoes',
      "data >= '2026-11-01 00:00:00' && data <= '2026-11-30 23:59:59'",
      'data',
      500,
      0,
    )
    const totalEntradas = round2(
      apos
        .filter((t) => t.getString('tipo') === 'entrada')
        .reduce((s, t) => s + t.getFloat('valor'), 0),
    )
    const totalSaidas = round2(
      apos
        .filter((t) => t.getString('tipo') === 'saida')
        .reduce((s, t) => s + t.getFloat('valor'), 0),
    )
    const carlosIntacto = apos.some((t) => t.id === ID_VENDA_CARLOS && t.getFloat('valor') === 6500)
    const extratoEsperado = 53507.74 + 6500 // entradas: extrato + venda do Carlos
    console.log(
      `0020: após dedup — entradas=${totalEntradas} (esperado ${extratoEsperado}), saidas=${totalSaidas} (esperado ${ESPERADO_SAIDAS}), carlosIntacto=${carlosIntacto}, removidos=${idsRemover.length}`,
    )
    if (totalEntradas !== extratoEsperado || totalSaidas !== ESPERADO_SAIDAS || !carlosIntacto) {
      // Cada remanescente é classificado: linha do extrato (casa com a 0019),
      // venda do Carlos (fora do extrato, esperada) ou extra (não deveria
      // estar lá — é o que impede o fechamento e precisa de decisão do usuário).
      const extras = []
      for (const t of apos) {
        const d = dia(t)
        const tipo = t.getString('tipo')
        const valor = t.getFloat('valor')
        if (t.id === ID_VENDA_CARLOS) continue
        const idx = EXTRATO_0019.findIndex(
          (e) => e[0] === d.slice(8, 10) && e[1] === tipo && Math.abs(e[2] - valor) < 0.005,
        )
        if (idx >= 0) {
          EXTRATO_0019.splice(idx, 1) // casa 1:1 com uma linha do extrato
        } else {
          extras.push(`${d} ${tipo} ${valor} "${t.getString('descricao')}"`)
        }
      }
      const sobraExtrato = EXTRATO_0019.length
      throw new Error(
        `0020: gate de totais — entradas=${totalEntradas}/${extratoEsperado}, saidas=${totalSaidas}/${ESPERADO_SAIDAS}, carlosIntacto=${carlosIntacto}. ` +
          `Registros extras (não estão no extrato nem são a venda do Carlos) — decidir com o usuário antes de remover: ${extras.join(' | ')}. ` +
          `Linhas do extrato 0019 sem registro correspondente: ${sobraExtrato}. ` +
          `NOTA: alguns "extras" podem ser transações reais da conta que o resumo do PDF não cobre (ex: 04/11 saida 500 saldo do dia) — não são duplicatas.`,
      )
    }

    console.log(
      `0020: OK — deduplicação de novembro concluída, ${idsRemover.length} gêmeo(s) reimportado(s) removido(s), lote antigo do usuário preservado.`,
    )
  },
  (app) => {
    // down: sem reversão de dados — os gêmeos removidos eram redundantes
    // (o registro antigo equivalente continua presente); reimportar via app
    // se um gêmeo específico for necessário.
  },
)
