// O campo select `situacao_recebimento` de vendas só aceitava 'Recebido' e 'Parcial',
// mas o código do app deriva e grava os valores 'A Receber' (venda sem recebimento
// inicial) e 'Recebida' (recebida integralmente) — PocketBase rejeitava o create
// com 400 "Failed to create record.". Esta migração amplia os valores permitidos
// para os mesmos usados pela aplicação e normaliza os registros legados.
migrate(
  (app) => {
    const vendas = app.findCollectionByNameOrId('vendas')
    const field = vendas.fields.getByName('situacao_recebimento')
    if (field) {
      field.values = ['A Receber', 'Parcial', 'Recebida', 'Recebido']
      app.save(vendas)
    }

    // Normalização de registros legados (opcional, idempotente):
    // 'Recebido' -> 'Recebida' para alinhar com o vocabulário derivado do app.
    app
      .db()
      .newQuery(
        `UPDATE vendas SET situacao_recebimento = 'Recebida' WHERE situacao_recebimento = 'Recebido'`,
      )
      .execute()
  },
  (app) => {
    // Reverte: normaliza de volta para o vocabulário antigo e restaura os valores.
    app
      .db()
      .newQuery(
        `UPDATE vendas SET situacao_recebimento = 'Recebido' WHERE situacao_recebimento = 'Recebida'`,
      )
      .execute()
    app
      .db()
      .newQuery(
        `UPDATE vendas SET situacao_recebimento = '' WHERE situacao_recebimento = 'A Receber'`,
      )
      .execute()
    const vendas = app.findCollectionByNameOrId('vendas')
    const field = vendas.fields.getByName('situacao_recebimento')
    if (field) {
      field.values = ['Recebido', 'Parcial']
      app.save(vendas)
    }
  },
)
