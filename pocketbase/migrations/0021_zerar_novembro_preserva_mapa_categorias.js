// ZERAR O MÊS DE NOVEMBRO/2026 NO FLUXO DE CAIXA (decisão do usuário: "excluir
// tudo desse mês, subir o PDF e fazer novamente").
//
// Contexto: a importação original corrompeu os dados (linhas mescladas), a 0019
// reimportou o extrato linha a linha, mas ~9 lançamentos antigos renomeados
// pelo usuário (sem a marca de importado) sobreviveram e ficaram como "gêmeos"
// dos reimportados. O usuário decidiu recomeçar novembro do zero: NADA do mês
// permanece exceto lançamentos vinculados a venda (principalmente a entrada de
// R$ 6.500 "Venda do Carlos", recebida em espécie, que NÃO está no extrato).
//
// O que esta migration faz:
//  1. Coleta as CATEGORIAS (nunca descrições) de todos os registros de novembro
//     a remover que tenham categoria útil (não vazia, não "outros") e grava o
//     mapa na collection auxiliar `extrato_categorias_map` no formato
//     { mes: '2026-11', chave: 'saida|2026-11-05|427.06', categoria: 'X' }.
//  2. Remove TODOS os lançamentos de novembro/2026 SEM vínculo de venda
//     (campo `venda` vazio). Idempotente: se nada sobrar, nada a fazer.
//  3. GATE: após a exclusão, qualquer registro de novembro restante SEM vínculo
//     de venda aborta a migration com erro claro (nada fica "meio limpo").
//
// O usuário reimporta o PDF de novembro pela tela de importação do sistema; a
// tela (ImportarExtratoModal) reaplica este mapa por casamento
// tipo + dia + valor nas linhas recém-criadas (apenas categorias).

migrate(
  (app) => {
    const MES = '2026-11'
    const MARCA_MAPA = 'mapa categorias zerar-novembro'

    // ---- 0. Collection auxiliar (idempotente) ----
    let colMapa
    try {
      colMapa = app.findCollectionByNameOrId('extrato_categorias_map')
    } catch (_) {
      colMapa = new Collection({
        name: 'extrato_categorias_map',
        type: 'base',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          {
            name: 'user',
            type: 'relation',
            required: true,
            collectionId: '_pb_users_auth_',
            maxSelect: 1,
          },
          { name: 'mes', type: 'text', required: true, min: 7, max: 7 },
          { name: 'chave', type: 'text', required: true, max: 100 },
          { name: 'categoria', type: 'text', required: true, max: 100 },
          { name: 'aplicado', type: 'bool' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE INDEX idx_extrato_categorias_map_mes ON extrato_categorias_map (mes)'],
      })
      app.save(colMapa)
    }

    const novembro = app.findRecordsByFilter(
      'transacoes',
      "data >= '2026-11-01 00:00:00' && data <= '2026-11-30 23:59:59'",
      'data',
      500,
      0,
    )

    const round2 = (v) => Math.round(v * 100) / 100
    const diaDe = (t) => String(t.getDateTime('data').string() || '').slice(0, 10)
    const catUtil = (t) => {
      const c = (t.getString('categoria') || '').trim()
      return c && c.toLowerCase() !== 'outros' ? c : ''
    }

    // ---- 1. Coleta categorias dos registros sem vínculo de venda ----
    const mapaNovo = [] // { user, chave, categoria }
    const idsRemover = []
    for (const t of novembro) {
      if ((t.getString('venda') || '').trim() !== '') continue // vínculo de venda: preservado
      const cat = catUtil(t)
      if (cat) {
        mapaNovo.push({
          user: t.getString('user'),
          chave: `${t.getString('tipo')}|${diaDe(t)}|${t.getFloat('valor')}`,
          categoria: cat,
        })
      }
      idsRemover.push(t.id)
    }

    if (idsRemover.length === 0) {
      console.log('0021: nenhum lançamento de novembro sem vínculo de venda — nada a fazer.')
      return
    }

    // ---- 2. Persiste o mapa de categorias (idempotente por user+mes+chave) ----
    app.runInTransaction((txApp) => {
      for (const m of mapaNovo) {
        const existentes = txApp.findRecordsByFilter(
          'extrato_categorias_map',
          `mes = '${MES}' && chave = "${m.chave}"`,
          '',
          1,
          0,
        )
        if (existentes.length > 0) continue
        const rec = new Record(colMapa)
        rec.set('user', m.user)
        rec.set('mes', MES)
        rec.set('chave', m.chave)
        rec.set('categoria', m.categoria)
        txApp.save(rec)
      }
    })

    // ---- 3. Remove todos os lançamentos de novembro sem vínculo de venda ----
    app.runInTransaction((txApp) => {
      for (const id of idsRemover) {
        try {
          const rec = txApp.findRecordById('transacoes', id)
          if ((rec.getString('venda') || '').trim() !== '') continue // re-checa dentro da tx
          txApp.delete(rec)
        } catch (_) {
          // já removido em execução anterior — idempotente
        }
      }
    })

    // ---- 4. GATE: após a exclusão, só vínculo de venda pode sobrar em novembro ----
    const restantes = app.findRecordsByFilter(
      'transacoes',
      "data >= '2026-11-01 00:00:00' && data <= '2026-11-30 23:59:59'",
      'data',
      500,
      0,
    )
    const sobraSemVinculo = restantes.filter((t) => (t.getString('venda') || '').trim() === '')
    if (sobraSemVinculo.length > 0) {
      const lista = sobraSemVinculo
        .map(
          (t) =>
            `${diaDe(t)} ${t.getString('tipo')} ${t.getFloat('valor')} "${t.getString('descricao')}"`,
        )
        .join(' | ')
      throw new Error(
        `0021: gate de segurança — após a exclusão, ${sobraSemVinculo.length} lançamento(s) de novembro sem vínculo de venda permaneceram: ${lista}`,
      )
    }

    console.log(
      `0021: OK — ${idsRemover.length} lançamento(s) de novembro removido(s); ` +
        `${mapaNovo.length} categoria(s) salva(s) em extrato_categorias_map; ` +
        `restantes em novembro: ${restantes.length} (todos vinculados a venda).`,
    )
  },
  (app) => {
    // down: sem reversão de dados — o mês é recomeçado pelo usuário pela tela
    // de importação; o mapa de categorias permanece para reaplicação.
  },
)
